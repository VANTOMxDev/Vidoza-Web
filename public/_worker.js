// Vidoza Web — extraction backend (Cloudflare Pages advanced mode / Worker).
//
// Self-contained, dependency-free ES module. Export:
//   handleApi(request, env) -> Promise<Response|null>
// Handles:
//   POST /api/analyse   {url} -> AnalysisResult | {errorAr}
//   GET  /api/download  ?u=<media url>&name=<filename>&platform=<id>
//   GET  /api/latest-app -> 302 to the newest GitHub release APK
// Returns null for every other path so the caller can serve assets.
//
// Bundling into public/_worker.js: this file has NO imports, so it can be
// inlined verbatim above the existing default export in _worker.js
// (drop the `export` keyword on handleApi when inlining, or keep it —
// named exports alongside the default export are fine in a Worker), then
// in the fetch handler, before env.ASSETS.fetch:
//   const api = await handleApi(request, env)
//   if (api) return api
// Alternatively keep it as a separate module and `import { handleApi }
// from './worker-api.js'` IF the deploy uploads both files; the current
// direct-upload deploy copies public/_worker.js only, so inlining is the
// safe route today.
//
// Security model (SECURITY.md): this is an SSRF surface, so every fetch is
// https-only, host-allowlisted (platform hosts for analyse, known media
// CDN suffixes for download), private/loopback/link-local/metadata hosts
// are blocked by name and IP literal, redirects are followed manually
// (<=5) with every hop re-validated, analyse fetches time out (~15s) and
// page reads are stream-capped (~4MB, partial body kept for parsing),
// CORS is restricted to the site origin / same-origin, and both endpoints
// are rate-limited per IP in memory. Note: Workers cannot resolve DNS to
// check the resolved IP, so DNS-rebinding to a private address cannot be
// detected here — the strict host allowlists (only real platform/CDN
// hostnames, never user-chosen hosts) are the mitigation.
// No login, no user cookies, no third-party downloader services.

const SITE_ORIGIN = 'https://vidoza-web.pages.dev'
const PAGE_CAP_BYTES = 4 * 1024 * 1024
const MAX_REDIRECTS = 5
const FETCH_TIMEOUT_MS = 15_000
const DOWNLOAD_MAX_BYTES = 500 * 1024 * 1024

const UA_DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const UA_MOBILE =
  'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'
const UA_FB_CRAWLER = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'
const UA_GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'

const PLATFORM_HOSTS = {
  instagram: ['instagram.com'],
  facebook: ['facebook.com', 'fb.watch', 'fb.com'],
  x: ['x.com', 'twitter.com', 't.co'],
  pinterest: ['pinterest.com', 'pin.it'],
  threads: ['threads.com', 'threads.net'],
  tiktok: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
  youtube: ['youtube.com', 'youtu.be', 'm.youtube.com'],
  snapchat: ['snapchat.com'],
}
const ALL_PLATFORM_HOSTS = Object.values(PLATFORM_HOSTS).flat()

// Media CDN suffixes allowed through the download proxy. tiktok.com is
// included because TikTok playAddr URLs live on *.tiktok.com hosts
// (e.g. v16-webapp-prime.us.tiktok.com, proven in the Android app);
// the proxy additionally refuses non-media content types, so HTML pages
// on those hosts are never proxied.
const CDN_SUFFIXES = [
  'googlevideo.com', 'ytimg.com',
  'fbcdn.net', 'cdninstagram.com',
  'twimg.com', 'pinimg.com',
  'tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokv.com', 'tiktok.com', 'muscdn.com',
  'snapchat.com', 'sc-cdn.net',
  'akamaized.net',
]

const PLATFORM_REFERER = {
  instagram: 'https://www.instagram.com/',
  facebook: 'https://www.facebook.com/',
  x: 'https://x.com/',
  pinterest: 'https://www.pinterest.com/',
  threads: 'https://www.threads.com/',
  tiktok: 'https://www.tiktok.com/',
  youtube: 'https://www.youtube.com/',
  snapchat: 'https://www.snapchat.com/',
}

class ApiError extends Error {
  constructor(status, errorAr) {
    super(errorAr)
    this.status = status
    this.errorAr = errorAr
  }
}
const err = (status, ar) => new ApiError(status, ar)

// ---------------------------------------------------------------- helpers

function hostMatches(host, suffixes) {
  host = host.toLowerCase()
  return suffixes.some((s) => host === s || host.endsWith('.' + s))
}

function isPrivateHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') ||
      h.endsWith('.internal') || h === 'metadata.google.internal') return true
  // IPv6 literal
  if (h.includes(':')) {
    return h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') ||
      /^fe[89ab]/.test(h) || h.startsWith('::ffff:127.') || h.startsWith('::ffff:10.') ||
      h.startsWith('::ffff:192.168.')
  }
  // IPv4 literal (URL parser normalises decimal/octal forms to dotted quad)
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    return a === 0 || a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224
  }
  if (/^\d+$/.test(h)) return true // bare numeric host
  return false
}

/** Validate a URL for fetching: https, not private, host in `suffixes`. */
function validateFetchUrl(raw, suffixes, errorAr) {
  let u
  try { u = new URL(raw) } catch { throw err(400, errorAr) }
  if (u.protocol !== 'https:' || u.username || u.password ||
      isPrivateHost(u.hostname) || !hostMatches(u.hostname, suffixes)) {
    throw err(400, errorAr)
  }
  return u
}

function detectPlatform(hostname) {
  for (const [id, hosts] of Object.entries(PLATFORM_HOSTS)) {
    if (hostMatches(hostname, hosts)) return id
  }
  return null
}

// In-memory per-IP rate limit (per isolate; best-effort by design).
const rateBuckets = new Map()
function rateLimit(ip, kind, limit) {
  const now = Date.now()
  const key = kind + ':' + ip
  const arr = (rateBuckets.get(key) || []).filter((t) => now - t < 60_000)
  if (arr.length >= limit) {
    throw err(429, 'طلبات كتير في وقت قصير. استنى دقيقة وجرّب تاني.')
  }
  arr.push(now)
  rateBuckets.set(key, arr)
  if (rateBuckets.size > 5000) { // crude bound on memory
    for (const [k, v] of rateBuckets) if (!v.length || now - v[v.length - 1] > 60_000) rateBuckets.delete(k)
  }
}

function clientIp(request) {
  return request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'local'
}

function corsOrigin(request) {
  const origin = request.headers.get('origin')
  if (!origin) return null // same-origin navigation / non-browser: no CORS needed
  if (origin === SITE_ORIGIN) return origin
  try {
    if (new URL(origin).host === new URL(request.url).host) return origin
  } catch { /* fall through */ }
  return '' // disallowed
}

function jsonResponse(request, status, obj) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  const origin = corsOrigin(request)
  if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers['Vary'] = 'Origin' }
  return new Response(JSON.stringify(obj), { status, headers })
}

/** Read a response body as text, stream-capped; partial body is kept. */
async function readCappedText(response, cap = PAGE_CAP_BYTES) {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > cap) {
        chunks.push(value.subarray(0, value.byteLength - (total - cap)))
        try { await reader.cancel() } catch { /* ignore */ }
        break
      }
      chunks.push(value)
    }
  } catch { /* keep what we have */ }
  const buf = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0))
  let off = 0
  for (const c of chunks) { buf.set(c, off); off += c.byteLength }
  return new TextDecoder('utf-8', { fatal: false }).decode(buf)
}

function collectCookies(headers) {
  const out = []
  try {
    const list = typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : (headers.get('set-cookie') ? [headers.get('set-cookie')] : [])
    for (const c of list) {
      const pair = c.split(';')[0].trim()
      if (pair.includes('=')) out.push(pair)
    }
  } catch { /* ignore */ }
  return out
}

/**
 * Fetch with manual redirects (<=5), re-validating every hop against
 * `suffixes`, https-only, with a timeout. Returns
 * {status, headers, finalUrl, text, cookies} — text is capped.
 * Throws ApiError(502) on network failure unless `soft` (returns null).
 */
async function safeFetch(rawUrl, { headers = {}, method = 'GET', body, suffixes, timeoutMs = FETCH_TIMEOUT_MS, cap = PAGE_CAP_BYTES, soft = false } = {}) {
  let url = validateFetchUrl(rawUrl, suffixes, 'الرابط مش صالح أو مش من منصة مدعومة.')
  const cookies = []
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let response
    try {
      const h = { ...headers }
      if (cookies.length && !h.Cookie && !h.cookie) h.Cookie = cookies.join('; ')
      response = await fetch(url.toString(), {
        method: hop === 0 ? method : 'GET',
        headers: h,
        body: hop === 0 ? body : undefined,
        redirect: 'manual',
        signal: controller.signal,
      })
    } catch {
      clearTimeout(timer)
      if (soft) return null
      throw err(502, 'تعذر الاتصال بالمنصة. جرّب مرة تانية بعد شوية.')
    }
    clearTimeout(timer)
    for (const c of collectCookies(response.headers)) {
      const name = c.split('=')[0]
      const i = cookies.findIndex((x) => x.split('=')[0] === name)
      if (i >= 0) cookies[i] = c; else cookies.push(c)
    }
    const location = response.headers.get('location')
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      try { await response.body?.cancel() } catch { /* ignore */ }
      if (hop === MAX_REDIRECTS) break
      // Re-validate the redirect target exactly like the initial URL.
      try {
        url = validateFetchUrl(new URL(location, url).toString(), suffixes,
          'الرابط حوّل لمكان غير مدعوم.')
      } catch (e) {
        if (soft) return null
        throw e
      }
      continue
    }
    const text = await readCappedText(response, cap)
    return { status: response.status, headers: response.headers, finalUrl: url.toString(), text, cookies }
  }
  if (soft) return null
  throw err(502, 'الرابط بيحوّل كتير ومش قادر أوصل للمحتوى.')
}

const pageHeaders = (ua) => ({
  'User-Agent': ua,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
})

function unescapeHtml(s) {
  if (!s) return s
  return s.replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/').replace(/\\\\"/g, '"').replace(/\\\\/g, '')
}

function meta(html, prop) {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop.replace(/[:]/g, '\\:')}["'][^>]+content=["']([^"']*)["']`, 'i')
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop.replace(/[:]/g, '\\:')}["']`, 'i')
  const m = html.match(re) || html.match(re2)
  return m ? unescapeHtml(m[1]) : undefined
}

/** Extract a balanced {...} or [...] JSON span starting at index `start`. */
function balancedSpan(text, start) {
  const open = text[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0, inStr = false, esc = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (inStr) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inStr = false
    } else if (c === '"') inStr = true
    else if (c === open) depth++
    else if (c === close) { depth--; if (depth === 0) return text.slice(start, i + 1) }
  }
  return null
}

/** Find `"key":[...]` / `"key":{...}` and JSON.parse the value. */
function jsonValueAfter(html, key, fromIndex = 0) {
  const marker = `"${key}":`
  let idx = html.indexOf(marker, fromIndex)
  while (idx >= 0) {
    let i = idx + marker.length
    while (html[i] === ' ') i++
    if (html.startsWith('null', i)) return { value: null, index: idx }
    if (html[i] === '[' || html[i] === '{') {
      const span = balancedSpan(html, i)
      if (span) {
        try { return { value: JSON.parse(span), index: idx } } catch { /* try next */ }
      }
    }
    idx = html.indexOf(marker, idx + 1)
  }
  return null
}

function httpsOnly(u) {
  return typeof u === 'string' && u.startsWith('https://') ? u : undefined
}

function dedupeVariants(variants) {
  const seen = new Set()
  return variants.filter((v) => v && v.url && !seen.has(v.url) && seen.add(v.url))
}

function codecName(mimeOrCodecs) {
  if (!mimeOrCodecs) return undefined
  const s = String(mimeOrCodecs)
  if (/avc1|h264/i.test(s)) return 'H.264'
  if (/vp9|vp09/i.test(s)) return 'VP9'
  if (/av01/i.test(s)) return 'AV1'
  if (/hev1|hvc1|bytevc1/i.test(s)) return 'HEVC'
  if (/mp4a/i.test(s)) return 'AAC'
  if (/opus/i.test(s)) return 'Opus'
  return undefined
}

// ------------------------------------------------- Instagram / Threads core

/** Variants from a parsed video_versions array (type 101 preferred first). */
function videoVersionsVariants(list) {
  if (!Array.isArray(list)) return []
  const variants = list
    .filter((v) => v && httpsOnly(v.url))
    .map((v) => ({
      label: v.height ? `${v.height}p` : 'فيديو',
      width: v.width || undefined,
      height: v.height || undefined,
      codec: 'H.264',
      url: v.url,
      _type: v.type,
    }))
  variants.sort((a, b) => (a._type === 101 ? -1 : 0) - (b._type === 101 ? -1 : 0) ||
    (b.height || 0) - (a.height || 0))
  return dedupeVariants(variants).map(({ _type, ...v }) => v)
}

function imageVersionsVariants(obj) {
  const cands = obj && Array.isArray(obj.candidates) ? obj.candidates : []
  const variants = cands
    .filter((c) => c && httpsOnly(c.url))
    .map((c) => ({
      label: c.width && c.height ? `${c.width}x${c.height}` : 'صورة',
      width: c.width || undefined,
      height: c.height || undefined,
      url: c.url,
    }))
    .sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0))
  return dedupeVariants(variants)
}

/**
 * Items from an IG/Threads page. Handles carousel_media children in
 * original order; otherwise the single video_versions / image_versions2
 * block closest to `anchorIndex` (the post's "code" marker on Threads,
 * 0 on Instagram where the first block is the post itself).
 */
function metaPlatformItems(html, anchorIndex = null) {
  const carousel = jsonValueAfter(html, 'carousel_media')
  if (carousel && Array.isArray(carousel.value) && carousel.value.length > 1 &&
      (anchorIndex === null || Math.abs(carousel.index - anchorIndex) < 200_000)) {
    const items = []
    carousel.value.forEach((child, i) => {
      if (!child || typeof child !== 'object') return
      const vv = videoVersionsVariants(child.video_versions)
      const iv = imageVersionsVariants(child.image_versions2)
      if (vv.length) {
        items.push({ id: String(child.pk || child.id || i), position: i, isVideo: true,
          thumbnailUrl: iv[0]?.url, variants: vv })
      } else if (iv.length) {
        items.push({ id: String(child.pk || child.id || i), position: i, isVideo: false,
          thumbnailUrl: iv[0].url, variants: iv })
      }
    })
    if (items.length) return items
  }
  // Collect every video_versions / image_versions2 block with its offset,
  // take the one closest to the anchor so a related post never wins.
  const blocks = []
  for (const key of ['video_versions', 'image_versions2']) {
    let from = 0
    for (;;) {
      const found = jsonValueAfter(html, key, from)
      if (!found) break
      blocks.push({ key, ...found })
      from = found.index + key.length + 3
      if (blocks.length > 40) break
    }
  }
  if (!blocks.length) return []
  if (anchorIndex !== null) {
    blocks.sort((a, b) => Math.abs(a.index - anchorIndex) - Math.abs(b.index - anchorIndex))
  } // no anchor: page order — the first block is the post itself
  const video = blocks.find((b) => b.key === 'video_versions' &&
    (anchorIndex === null || Math.abs(b.index - anchorIndex) < 120_000))
  const image = blocks.find((b) => b.key === 'image_versions2')
  if (video) {
    const variants = videoVersionsVariants(video.value)
    if (variants.length) {
      return [{ id: '0', position: 0, isVideo: true,
        thumbnailUrl: image ? imageVersionsVariants(image.value)[0]?.url : undefined,
        variants }]
    }
  }
  if (image) {
    const variants = imageVersionsVariants(image.value)
    if (variants.length) {
      return [{ id: '0', position: 0, isVideo: false, thumbnailUrl: variants[0].url, variants }]
    }
  }
  return []
}

async function extractInstagram(url) {
  let page = null
  for (const ua of [UA_FB_CRAWLER, UA_GOOGLEBOT]) {
    page = await safeFetch(url, { headers: pageHeaders(ua), suffixes: ALL_PLATFORM_HOSTS, soft: true })
    if (page && page.status < 400 &&
        (page.text.includes('video_versions') || page.text.includes('image_versions2'))) break
  }
  if (!page || page.status >= 400) {
    throw err(502, 'تعذر فتح رابط إنستجرام. ممكن يكون المحتوى خاص أو اتحذف.')
  }
  const html = page.text
  const items = metaPlatformItems(html)
  const ogVideo = httpsOnly(meta(html, 'og:video') || meta(html, 'og:video:secure_url'))
  const ogImage = httpsOnly(meta(html, 'og:image'))
  if (!items.length && ogVideo) {
    items.push({ id: '0', position: 0, isVideo: true, thumbnailUrl: ogImage,
      variants: [{ label: 'فيديو', url: ogVideo }] })
  }
  if (!items.length) {
    throw err(422, 'المحتوى ده مش متاح علنًا من غير تسجيل دخول (حساب خاص أو ستوري أو محذوف). جرّب رابط منشور أو ريلز عام.')
  }
  if (!items[0].thumbnailUrl && ogImage) items[0].thumbnailUrl = ogImage
  const username = html.match(/"username"\s*:\s*"([^"]+)"/)?.[1]
  return {
    platform: 'instagram',
    title: meta(html, 'og:description') || meta(html, 'og:title'),
    account: username ? '@' + username : undefined,
    items,
  }
}

async function extractThreads(url) {
  let page = null
  for (const ua of [UA_GOOGLEBOT, UA_FB_CRAWLER]) {
    page = await safeFetch(url, { headers: pageHeaders(ua), suffixes: ALL_PLATFORM_HOSTS, soft: true })
    if (page && page.status < 400 &&
        (page.text.includes('video_versions') || page.text.includes('image_versions2'))) break
  }
  if (!page || page.status >= 400) {
    throw err(502, 'تعذر فتح رابط ثريدز. ممكن يكون المنشور خاص أو اتحذف.')
  }
  const html = page.text
  const finalUrl = page.finalUrl
  const code = finalUrl.match(/\/(?:post|t)\/([A-Za-z0-9_-]+)/)?.[1]
  let anchor = null
  if (code) {
    const idx = html.indexOf(`"code":"${code}"`)
    if (idx >= 0) anchor = idx
  }
  const items = metaPlatformItems(html, anchor)
  if (!items.length) {
    throw err(422, 'تعذر استخراج وسائط منشور ثريدز ده. تأكد إنه عام وفيه فيديو أو صورة، وجرّب تاني.')
  }
  const ogImage = httpsOnly(meta(html, 'og:image'))
  if (!items[0].thumbnailUrl && ogImage) items[0].thumbnailUrl = ogImage
  const account = finalUrl.match(/\/@([^/]+)/)?.[1] ||
    html.match(/"username"\s*:\s*"([^"]+)"/)?.[1]
  return {
    platform: 'threads',
    title: meta(html, 'og:description') || meta(html, 'og:title'),
    account: account ? '@' + account : undefined,
    items,
  }
}

// ------------------------------------------------------------------ Facebook

function facebookDashVariants(html) {
  // The manifest ships as a JSON-escaped string
  // ("dash_manifest_xml_string":"\\u003CMPD ... FBQualityLabel=\\"720p\\" ..."),
  // so decode that string first, then parse the XML Representations.
  let manifest = ''
  const m = html.match(/"dash_manifest_xml_string"\s*:\s*"((?:[^"\\]|\\.)*)"/)
  if (m) {
    try { manifest = JSON.parse('"' + m[1] + '"') } catch { /* fall through */ }
  }
  if (!manifest) {
    manifest = unescapeHtml(html).replace(/\\u003[cC]/g, '<').replace(/\\"/g, '"')
  }
  const reps = []
  for (const r of manifest.matchAll(
      /<Representation\b([^>]*)>[\s\S]*?<BaseURL>(https:\/\/[^<]+)<\/BaseURL>/g)) {
    const attrs = r[1]
    const attr = (name) => attrs.match(new RegExp(name + '="([^"]*)"'))?.[1]
    reps.push({ url: unescapeHtml(r[2]), label: attr('FBQualityLabel'),
      width: Number(attr('width')) || undefined,
      height: Number(attr('height')) || undefined,
      mime: attr('mimeType') || '', codecs: attr('codecs') || '' })
  }
  const audio = reps.find((r) => r.mime.startsWith('audio/') || r.url.includes('/m412/'))
  const variants = reps
    .filter((r) => !r.mime.startsWith('audio/') && !r.url.includes('/m412/'))
    .map((r) => ({
      label: r.label || (r.height ? `${r.height}p` : 'فيديو'),
      width: r.width, height: r.height,
      codec: codecName(r.codecs) || 'H.264',
      url: r.url,
      // DASH video Representations are video-only; the m412
      // Representation is the AAC audio track.
      ...(audio ? { audioUrl: audio.url } : {}),
    }))
  return dedupeVariants(variants).sort((a, b) => (b.height || 0) - (a.height || 0))
}

function facebookPhotoItems(html, ogImage) {
  // Public photo posts/albums embed "photo_image":{uri,height,width}
  // blocks. Related posts further down the page embed their own, so keep
  // only the cluster around the first occurrence of the og:image photo
  // (the post's own cover), deduped by CDN filename id, page order kept.
  const entries = []
  const re = /"photo_image":\{"uri":"(https:[^"]+)","height":(\d+),"width":(\d+)\}/g
  for (const m of html.matchAll(re)) {
    const uri = unescapeHtml(m[1])
    if (!/scontent|fbcdn/.test(uri)) continue
    const id = uri.match(/\/(\d+)_\d+_\d+_n\./)?.[1] || uri
    entries.push({ id, uri, width: Number(m[3]), height: Number(m[2]), index: m.index })
  }
  if (!entries.length) return []
  const ogId = ogImage?.match(/\/(\d+)_\d+_\d+_n\./)?.[1]
  const anchor = (ogId && entries.find((e) => e.id === ogId)) || entries[0]
  const cluster = entries.filter(
    (e) => e.index >= anchor.index - 60_000 && e.index <= anchor.index + 300_000)
  const byId = new Map()
  for (const e of cluster) {
    const prev = byId.get(e.id)
    if (!prev || e.width * e.height > prev.width * prev.height) byId.set(e.id, e)
  }
  return [...byId.values()]
    .sort((a, b) => a.index - b.index)
    .slice(0, 30)
    .map((e, i) => ({
      id: e.id, position: i, isVideo: false, thumbnailUrl: e.uri,
      variants: [{ label: `${e.width}x${e.height}`, width: e.width, height: e.height, url: e.uri }],
    }))
}

async function extractFacebook(url) {
  // Facebook serves different pages per UA and per egress region: the
  // crawler UA gets og tags, Googlebot often gets the full embedded JSON
  // (photo_image blocks), and some regions get a login wall. Try all and
  // keep the richest page instead of stopping at the first og:image.
  let page = null
  let bestScore = -1
  const urlVariants = [url]
  try {
    const u = new URL(url)
    if (u.hostname === 'www.facebook.com' || u.hostname === 'facebook.com') {
      u.hostname = 'web.facebook.com'
      urlVariants.push(u.toString())
    }
  } catch { /* keep original only */ }
  for (const ua of [UA_GOOGLEBOT, UA_FB_CRAWLER, UA_DESKTOP]) {
   for (const variantUrl of urlVariants) {
    const candidate = await safeFetch(variantUrl, {
      headers: pageHeaders(ua), suffixes: ALL_PLATFORM_HOSTS, soft: true })
    if (!candidate || candidate.status >= 400) continue
    const t = candidate.text
    const score =
      (t.includes('FBQualityLabel') || t.includes('hd_src') ? 4 : 0) +
      (t.includes('"photo_image"') ? 3 : 0) +
      (t.includes('og:video') ? 2 : 0) +
      (t.includes('og:image') ? 1 : 0)
    if (score > bestScore) { page = candidate; bestScore = score }
    if (bestScore >= 4) break
   }
   if (bestScore >= 4) break
  }
  if (!page) {
    throw err(502, 'تعذر فتح رابط فيسبوك. ممكن يكون المحتوى خاص أو اتحذف.')
  }
  const html = page.text
  const title = meta(html, 'og:title')
  const ogImage = httpsOnly(meta(html, 'og:image'))
  const dash = facebookDashVariants(html)
  const account = title?.match(/\|\s*(.+?)\s+on Facebook\s*$/)?.[1]
  if (dash.length) {
    return { platform: 'facebook', title, account, items: [
      { id: '0', position: 0, isVideo: true, thumbnailUrl: ogImage, variants: dash }] }
  }
  const clean = unescapeHtml(html)
  const hd = clean.match(/"hd_src"\s*:\s*"(https:\/\/[^"]+)"/)?.[1]
  const sd = clean.match(/"sd_src"\s*:\s*"(https:\/\/[^"]+)"/)?.[1]
  const ogVideo = httpsOnly(meta(html, 'og:video') || meta(html, 'og:video:secure_url'))
  const variants = dedupeVariants([
    hd && { label: 'HD', url: hd },
    sd && { label: 'SD', url: sd },
    ogVideo && { label: 'فيديو', url: ogVideo },
  ].filter(Boolean))
  if (variants.length) {
    return { platform: 'facebook', title, account, items: [
      { id: '0', position: 0, isVideo: true, thumbnailUrl: ogImage, variants }] }
  }
  const photos = facebookPhotoItems(html, ogImage)
  if (photos.length) {
    return { platform: 'facebook', title, account, items: photos }
  }
  // Embed fallback: datacenter egress often gets a login wall on the post
  // page itself, but the official embed page still renders public photos.
  const embed = await safeFetch(
    'https://www.facebook.com/plugins/post.php?href=' +
      encodeURIComponent(url) + '&show_text=true&width=500',
    { headers: pageHeaders(UA_DESKTOP), suffixes: ALL_PLATFORM_HOSTS, soft: true })
  if (embed && embed.status < 400) {
    const seen = new Map()
    for (const m of embed.text.matchAll(
        /https:\/\/scontent[^"'\\\s]+/g)) {
      const uri = unescapeHtml(m[0])
      // t39.30808-1 / cp0 = profile pictures and avatars, never post media.
      if (uri.includes('t39.30808-1') || uri.includes('cp0_')) continue
      const id = uri.match(/\/(\d+)_\d+_\d+_n\./)?.[1]
      if (!id) continue
      const size = Number(uri.match(/ctp=[ps](\d+)x(\d+)/)?.[1] || 0)
      const prev = seen.get(id)
      if (!prev || size > prev.size) seen.set(id, { uri, size, index: m.index })
    }
    const items = [...seen.entries()]
      .sort((a, b) => a[1].index - b[1].index)
      .slice(0, 30)
      .map(([id, e], i) => ({
        id, position: i, isVideo: false, thumbnailUrl: e.uri,
        variants: [{ label: 'صورة', url: e.uri }],
      }))
    if (items.length) return { platform: 'facebook', title, account, items }
  }
  if (ogImage && /scontent|fbcdn/.test(ogImage)) {
    return { platform: 'facebook', title, account, items: [
      { id: '0', position: 0, isVideo: false, thumbnailUrl: ogImage,
        variants: [{ label: 'صورة', url: ogImage }] }] }
  }
  throw err(422, 'تعذر استخراج وسائط من رابط فيسبوك ده. ممكن يكون المحتوى خاص أو داخل جروب مغلق، أو فيسبوك حاجب خادم الموقع مؤقتًا رغم إن المنشور عام. جرّب مرة تانية أو استخدم التطبيق.')
}

// ------------------------------------------------------------------------- X

function syndicationToken(id) {
  // Publicly documented token derivation used by embed widgets.
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
}

async function extractX(rawUrl) {
  // Normalise share links: drop tracking params (?a=…&s=20&t=…) that can
  // make X serve a degraded page; the status id is all we need.
  let url = rawUrl
  try { const u = new URL(rawUrl); u.search = ''; u.hash = ''; url = u.toString() } catch { /* keep raw */ }
  let tweetId = url.match(/\/status(?:es)?\/(\d+)/)?.[1]
  let pageFallback = null
  if (!tweetId) {
    // t.co / share short link: resolve redirects first.
    pageFallback = await safeFetch(url, {
      headers: pageHeaders(UA_DESKTOP), suffixes: ALL_PLATFORM_HOSTS, soft: true })
    tweetId = pageFallback?.finalUrl.match(/\/status(?:es)?\/(\d+)/)?.[1]
    if (!tweetId) throw err(400, 'الرابط المدخل مش رابط منشور إكس صالح.')
  }
  // 1) Syndication API (public embed endpoint, no login).
  for (const token of [syndicationToken(tweetId), 'a', 'x']) {
    const res = await safeFetch(
      `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=${token}`,
      { headers: { 'User-Agent': UA_DESKTOP, Accept: 'application/json' },
        suffixes: ['twimg.com'], soft: true })
    if (!res || res.status >= 400) continue
    let data
    try { data = JSON.parse(res.text) } catch { continue }
    const media = Array.isArray(data.mediaDetails) ? data.mediaDetails : []
    const items = []
    media.forEach((md, i) => {
      if (!md) return
      if (md.type === 'video' || md.type === 'animated_gif') {
        const variants = (md.video_info?.variants || [])
          .filter((v) => v && v.content_type === 'video/mp4' && httpsOnly(v.url))
          .map((v) => {
            const wh = v.url.match(/\/(\d+)x(\d+)\//)
            return {
              label: wh ? `${wh[2]}p` : 'فيديو',
              width: wh ? Number(wh[1]) : undefined,
              height: wh ? Number(wh[2]) : undefined,
              codec: 'H.264', url: v.url,
            }
          })
          .sort((a, b) => (b.height || 0) - (a.height || 0))
        if (variants.length) {
          items.push({ id: String(md.id_str || i), position: i, isVideo: true,
            thumbnailUrl: httpsOnly(md.media_url_https), variants: dedupeVariants(variants) })
        }
      } else if (md.type === 'photo' && httpsOnly(md.media_url_https)) {
        const orig = md.media_url_https.replace(/\?name=\w+$/, '') +
          (md.media_url_https.includes('?') ? '&name=orig' : '?name=orig')
        items.push({ id: String(md.id_str || i), position: i, isVideo: false,
          thumbnailUrl: md.media_url_https, variants: [{ label: 'أصلية', url: orig }] })
      }
    })
    if (items.length) {
      const durMs = media.find((md) => md?.video_info?.duration_millis)?.video_info.duration_millis
      return {
        platform: 'x',
        title: typeof data.text === 'string' ? data.text.slice(0, 300) : undefined,
        account: data.user?.screen_name ? '@' + data.user.screen_name : undefined,
        durationSeconds: durMs ? Math.round(durMs / 1000) : undefined,
        items,
      }
    }
    break // API answered but no media: page fallback below
  }
  // 2) Public tweet page with desktop UA (proven in the Android app).
  const page = pageFallback && pageFallback.text.includes('twimg')
    ? pageFallback
    : await safeFetch(url, { headers: pageHeaders(UA_DESKTOP), suffixes: ALL_PLATFORM_HOSTS, soft: true })
  if (page && page.status < 400) {
    const clean = unescapeHtml(page.text)
    const variants = dedupeVariants(
      [...clean.matchAll(/https:\/\/video\.twimg\.com\/[^"'\s\\]+\.mp4[^"'\s\\]*/g)].map((m) => {
        const wh = m[0].match(/\/(\d+)x(\d+)\//)
        return { label: wh ? `${wh[2]}p` : 'فيديو',
          width: wh ? Number(wh[1]) : undefined, height: wh ? Number(wh[2]) : undefined,
          codec: 'H.264', url: m[0].replace(/\\+$/, '') }
      })).sort((a, b) => (b.height || 0) - (a.height || 0))
    const ogImage = httpsOnly(meta(clean, 'og:image'))
    if (variants.length) {
      return { platform: 'x', title: meta(clean, 'og:description') || meta(clean, 'og:title'),
        items: [{ id: tweetId, position: 0, isVideo: true, thumbnailUrl: ogImage, variants }] }
    }
    const ogVideo = httpsOnly(meta(clean, 'og:video') || meta(clean, 'og:video:secure_url'))
    if (ogVideo) {
      return { platform: 'x', title: meta(clean, 'og:title'),
        items: [{ id: tweetId, position: 0, isVideo: true, thumbnailUrl: ogImage,
          variants: [{ label: 'فيديو', url: ogVideo }] }] }
    }
    const photoIds = [...new Set(
      [...clean.matchAll(/pbs\.twimg\.com\/media\/([A-Za-z0-9_-]+)(?:\.(jpg|png|webp))?/g)]
        .map((m) => m[1] + '|' + (m[2] === 'png' ? 'png' : 'jpg')))]
    if (photoIds.length) {
      return { platform: 'x', title: meta(clean, 'og:title'),
        items: photoIds.slice(0, 4).map((p, i) => {
          const [id, fmt] = p.split('|')
          const u = `https://pbs.twimg.com/media/${id}?format=${fmt}&name=orig`
          return { id, position: i, isVideo: false, thumbnailUrl: u,
            variants: [{ label: 'أصلية', url: u }] }
        }) }
    }
  }
  throw err(422, 'تعذر استخراج وسائط من منشور إكس ده. تأكد إنه عام ومش محذوف وفيه فيديو أو صورة.')
}

// ----------------------------------------------------------------- Pinterest

async function extractPinterest(url) {
  // Normalize share/feedback links to the canonical pin page.
  const pinId = String(url).match(/\/pin\/(\d+)/)?.[1]
  if (pinId) url = `https://www.pinterest.com/pin/${pinId}/`
  const page = await safeFetch(url, {
    headers: pageHeaders(UA_DESKTOP), suffixes: ALL_PLATFORM_HOSTS, soft: true })
  if (!page || page.status >= 400) {
    throw err(502, 'تعذر فتح رابط بينترست. ممكن يكون الـ Pin خاص أو اتحذف، أو بينترست حاجبة الطلب مؤقتًا.')
  }
  const html = page.text
  const clean = unescapeHtml(html)
  const title = meta(html, 'og:title') ||
    clean.match(/"title"\s*:\s*"([^"]{3,200}?)"/)?.[1]
  const ogImage = httpsOnly(meta(html, 'og:image'))
  // Video pins: video_list entries "V_720P":{"url":"https://...mp4",...}
  const videoVariants = []
  for (const m of clean.matchAll(/"V_(\d+)P"\s*:\s*\{[^}]*?"url"\s*:\s*"(https:\/\/[^"]+\.mp4[^"]*)"/g)) {
    videoVariants.push({ label: `${m[1]}p`, height: Number(m[1]), codec: 'H.264', url: m[2] })
  }
  if (!videoVariants.length) {
    // Current format: v1.pinimg.com/videos/iht/<codec>/<hash path>_<width>w.mp4
    // expMp4 is the H.264+AAC progressive encode; other folders are HEVC/AV1.
    const byHash = new Map()
    for (const m of clean.matchAll(
      /https:\/\/v1\.pinimg\.com\/videos\/iht\/[\w-]+\/((?:[0-9a-f]{2}\/){3}([0-9a-f]{32}))_(\d+)w(?:_t1)?\.mp4/g)) {
      const entry = byHash.get(m[2]) || { path: m[1], widths: new Set(), count: 0 }
      entry.widths.add(Number(m[3])); entry.count++
      byHash.set(m[2], entry)
    }
    const main = [...byHash.values()].sort((a, b) => b.count - a.count)[0]
    if (main) {
      // expMp4 serves the standard width ladder up to the largest listed.
      const maxW = Math.max(...main.widths)
      for (const w of [720, 540, 360, 240].filter((x) => x <= maxW)) {
        videoVariants.push({ label: `${w}w`, height: w, codec: 'H.264',
          url: `https://v1.pinimg.com/videos/iht/expMp4/${main.path}_${w}w.mp4` })
      }
    }
  }
  if (!videoVariants.length) {
    const anyMp4 = clean.match(/https:\/\/(?:v1\.pinimg\.com|i\.pinimg\.com)\/videos\/[^"'\s]+\.mp4[^"'\s]*/)?.[0]
    if (anyMp4) {
      videoVariants.push({ label: 'فيديو', codec: 'H.264', url: anyMp4 })
    }
  }
  if (videoVariants.length) {
    const items = [
      { id: '0', position: 0, isVideo: true, thumbnailUrl: ogImage,
        variants: dedupeVariants(videoVariants).sort((a, b) => (b.height || 0) - (a.height || 0)) }]
    if (ogImage) {
      items.push({ id: '1', position: 1, isVideo: false, thumbnailUrl: ogImage,
        variants: [{ label: 'صورة الغلاف', url: ogImage.replace('/736x/', '/originals/') }] })
    }
    return { platform: 'pinterest', title, items }
  }
  // Image pins: images.orig, else first large sized pinimg -> /originals/.
  let orig = clean.match(/"orig"\s*:\s*\{[^}]*?"url"\s*:\s*"(https:\/\/i\.pinimg\.com\/originals\/[^"]+)"/)?.[1]
  if (!orig) {
    const sized = clean.match(
      /https:\/\/i\.pinimg\.com\/(?:1200x|736x|564x|474x)\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32}\.(?:jpg|png|webp))/)
    if (sized) orig = `https://i.pinimg.com/originals/${sized[1]}`
  }
  const imageUrl = orig || ogImage
  if (imageUrl) {
    return { platform: 'pinterest', title, items: [
      { id: '0', position: 0, isVideo: false,
        thumbnailUrl: orig ? orig.replace('/originals/', '/736x/') : ogImage,
        variants: [{ label: 'أصلية', url: imageUrl }] }] }
  }
  throw err(422, 'تعذر استخراج وسائط من الـ Pin ده. تأكد إنه عام ومتاح وجرّب تاني.')
}

// -------------------------------------------------------------------- TikTok

function deepFind(obj, key, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 8) return undefined
  if (obj[key] && typeof obj[key] === 'object') return obj[key]
  for (const v of Object.values(obj)) {
    const found = deepFind(v, key, depth + 1)
    if (found) return found
  }
  return undefined
}

function parseTikTokItem(html) {
  const scriptMatch = html.match(
    /<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/)
  if (scriptMatch) {
    try {
      const item = deepFind(JSON.parse(scriptMatch[1]), 'itemStruct')
      if (item) return item
    } catch { /* fall through */ }
  }
  const sigi = html.match(/<script[^>]+id="SIGI_STATE"[^>]*>([\s\S]*?)<\/script>/)
  if (sigi) {
    try {
      const data = JSON.parse(sigi[1])
      if (data.ItemModule) return Object.values(data.ItemModule)[0] || null
    } catch { /* fall through */ }
  }
  return null
}

async function extractTikTok(url) {
  const page = await safeFetch(url, {
    headers: { ...pageHeaders(UA_MOBILE), Referer: 'https://www.tiktok.com/' },
    suffixes: ALL_PLATFORM_HOSTS, soft: true })
  if (!page || page.status >= 400) {
    throw err(502, 'تعذر فتح رابط تيك توك. ممكن يكون الفيديو خاص أو اتحذف.')
  }
  const item = parseTikTokItem(page.text)
  const author = item.author?.uniqueId ? '@' + item.author.uniqueId : undefined
  const title = typeof item.desc === 'string' && item.desc.trim() ? item.desc.trim() : undefined
  // Photo / slideshow post.
  const images = item.imagePost?.images
  if (Array.isArray(images) && images.length) {
    const items = []
    images.forEach((img, i) => {
      const u = httpsOnly(img?.imageURL?.urlList?.[0])
      if (u) items.push({ id: String(i), position: i, isVideo: false, thumbnailUrl: u,
        variants: [{ label: 'صورة', url: u }] })
    })
    if (items.length) return { platform: 'tiktok', title, account: author, items }
  }
  const video = item.video || {}
  const duration = Number(video.duration) || undefined
  const variants = []
  const seenLabels = new Set()
  const pushVariant = (u, label, sizeBytes, sizeEstimated) => {
    if (!httpsOnly(u)) return
    variants.push({
      label, width: video.width || undefined, height: video.height || undefined,
      codec: 'H.264', ...(sizeBytes ? { sizeBytes, sizeEstimated: !!sizeEstimated } : {}),
      url: u,
    })
  }
  if (Array.isArray(video.bitrateInfo)) {
    for (const entry of video.bitrateInfo) {
      const u = entry?.PlayAddr?.UrlList?.[0]
      const gear = entry?.GearName || (video.height ? `${video.height}p` : 'فيديو')
      if (seenLabels.has(gear)) continue
      seenLabels.add(gear)
      const dataSize = Number(entry?.PlayAddr?.DataSize) || 0
      const estimated = !dataSize && entry?.Bitrate && duration
        ? Math.round((entry.Bitrate * duration) / 8) : 0
      pushVariant(u, gear, dataSize || estimated, !dataSize && !!estimated)
    }
  }
  pushVariant(video.playAddr, video.height ? `${video.height}p` : 'فيديو')
  pushVariant(video.downloadAddr, 'جودة التحميل')
  pushVariant(video.playAddrH264, 'H.264')
  const finalVariants = dedupeVariants(variants)
  if (!finalVariants.length) {
    throw err(422, 'تعذر استخراج رابط فيديو تيك توك ده. تأكد إنه عام وجرّب تاني.')
  }
  return {
    platform: 'tiktok', title, account: author, durationSeconds: duration,
    items: [{ id: String(item.id || '0'), position: 0, isVideo: true,
      thumbnailUrl: httpsOnly(video.originCover || video.cover || video.dynamicCover),
      variants: finalVariants }],
  }
}

// ------------------------------------------------------------------- YouTube

const YT_CLIENTS = [
  { name: 'ANDROID_VR', ua: 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    client: { clientName: 'ANDROID_VR', clientVersion: '1.65.10', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L' } },
  { name: 'IOS', ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)',
    client: { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iOS', osVersion: '18.3.0' } },
  { name: 'ANDROID', ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
    client: { clientName: 'ANDROID', clientVersion: '20.10.38', osName: 'Android', osVersion: '14', androidSdkVersion: 34 } },
  { name: 'ANDROID_VR', ua: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    client: { clientName: 'ANDROID_VR', clientVersion: '1.60.19', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L' } },
  { name: 'MWEB', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    client: { clientName: 'MWEB', clientVersion: '2.20261210', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iOS', osVersion: '18.3.0' } },
]

function youtubeId(url) {
  const u = new URL(url)
  if (hostMatches(u.hostname, ['youtu.be'])) return u.pathname.split('/')[1] || null
  if (u.searchParams.get('v')) return u.searchParams.get('v')
  const m = u.pathname.match(/\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{6,})/)
  return m ? m[1] : null
}

async function extractYouTube(url) {
  const videoId = youtubeId(url)
  if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
    throw err(400, 'الرابط المدخل مش رابط فيديو يوتيوب صالح.')
  }
  // Datacenter egress IPs are flagged intermittently: the same public
  // video can hit the LOGIN_REQUIRED bot wall on one request and pass
  // on the next. Retry the whole chain with a FRESH watch page (new
  // visitorData session) before giving up — proven intermittent on a
  // public Shorts link 2026-12-13.
  const reasons = []
  for (let round = 0; round < 6; round++) {
    const attempt = await tryYouTubeOnce(videoId, round)
    if (attempt.result) return attempt.result
    if (attempt.reason) reasons.push(attempt.reason)
  }
  const allReasons = reasons.join(' | ')
  // oEmbed answers for public videos even when the player clients are
  // bot-walled, so it separates "public but server blocked" from a
  // truly private/removed video.
  const oembed = await safeFetch(
    `https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + videoId)}&format=json`,
    { headers: pageHeaders(UA_DESKTOP), suffixes: ALL_PLATFORM_HOSTS, soft: true })
  const isPublic = !!oembed && oembed.status === 200
  const botWall = isPublic || /sign in|login|bot/i.test(allReasons)
  const restricted = !botWall && /private|age|unavailable|not available|removed/i.test(allReasons)
  throw err(422, botWall
    ? 'يوتيوب حاجب خادم الموقع مؤقتًا (فحص تسجيل دخول على مراكز البيانات) رغم إن الفيديو عام. جرّب مرة تانية بعد شوية أو استخدم التطبيق.'
    : restricted
      ? 'الفيديو ده خاص أو مقيّد بالعمر أو غير متاح علنًا من غير تسجيل دخول. جرّب فيديو عام تاني أو استخدم التطبيق.'
      : 'تعذر استخراج روابط فيديو يوتيوب ده حاليًا. جرّب مرة تانية أو استخدم التطبيق.')
}

async function tryYouTubeOnce(videoId, round = 0) {
  // Watch page first: it carries the session VISITOR_DATA that lifts the
  // LOGIN_REQUIRED / bot wall for the Innertube player clients (vc21).
  // Consent cookies stop the watch page redirecting to consent.google.com
  // from some datacenter regions (that hop is outside the allowlist).
  const consentCookie = 'CONSENT=YES+cb.20240101-00-p0.en+FX+667; SOCS=CAISHAgCEhJnd3NfMjAyNDAxMDEtMF9SQzIaAmVuIAEaBgiA_LyaBg'
  const locales = [['en', 'EG'], ['ar', 'EG'], ['en', 'US'], ['en', 'GB']]
  const [hl, gl] = locales[round % locales.length]
  let page = await safeFetch(
    `https://www.youtube.com/watch?v=${videoId}&hl=${hl}&gl=${gl}`,
    { headers: { ...pageHeaders(UA_DESKTOP), Cookie: consentCookie },
      suffixes: ALL_PLATFORM_HOSTS, soft: true })
  if (!page || page.status >= 400) {
    page = await safeFetch(
      `https://www.youtube.com/watch?v=${videoId}&hl=${hl}&gl=${gl}&persist_gl=1`,
      { headers: { ...pageHeaders(UA_MOBILE), Cookie: consentCookie },
        suffixes: ALL_PLATFORM_HOSTS, soft: true })
  }
  if (!page || page.status >= 400) return { reason: 'watch page HTTP ' + (page?.status || 'network') }
  const apiKey = page.text.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1]
  let visitorData = page.text.match(/"VISITOR_DATA":"([^"]+)"/)?.[1] ||
    page.text.match(/"visitorData":"([^"]+)"/)?.[1] || ''
  visitorData = visitorData.replace(/\\u([0-9a-fA-F]{4})/g,
    (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/[^A-Za-z0-9_=-]/g, '')
  if (!apiKey) return { reason: 'no INNERTUBE_API_KEY on watch page' }

  let lastReason = ''
  const clients = YT_CLIENTS.map((_, i) => YT_CLIENTS[(i + round) % YT_CLIENTS.length])
  for (const attempt of clients) {
    const payload = {
      context: { client: { ...attempt.client, hl, gl,
        ...(visitorData ? { visitorData } : {}) } },
      videoId,
      playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } },
      contentCheckOk: true, racyCheckOk: true,
    }
    const res = await safeFetch(
      `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
      { method: 'POST', body: JSON.stringify(payload),
        headers: { 'User-Agent': attempt.ua, 'Content-Type': 'application/json',
          'X-YouTube-Client-Name': attempt.name, 'X-YouTube-Client-Version': attempt.client.clientVersion },
        suffixes: ALL_PLATFORM_HOSTS, soft: true })
    if (!res || res.status >= 400) { lastReason = 'HTTP ' + (res?.status || 'شبكة'); continue }
    let data
    try { data = JSON.parse(res.text) } catch { continue }
    const status = data.playabilityStatus?.status
    if (status !== 'OK') {
      lastReason = data.playabilityStatus?.reason || status || ''
      continue
    }
    const streaming = data.streamingData || {}
    const progressive = Array.isArray(streaming.formats) ? streaming.formats : []
    const adaptive = Array.isArray(streaming.adaptiveFormats) ? streaming.adaptiveFormats : []
    const audioFormats = adaptive
      .filter((f) => f && httpsOnly(f.url) && String(f.mimeType || '').startsWith('audio/'))
      .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))
    const bestAudio = audioFormats.find((f) => /mp4a/.test(f.mimeType)) || audioFormats[0]
    const toVariant = (f, withAudio) => ({
      label: f.qualityLabel || (f.height ? `${f.height}p` : 'فيديو'),
      width: f.width || undefined, height: f.height || undefined,
      codec: codecName(f.mimeType),
      ...(f.contentLength ? { sizeBytes: Number(f.contentLength) } : {}),
      url: f.url,
      ...(withAudio && bestAudio ? { audioUrl: bestAudio.url } : {}),
    })
    // Progressive (video+audio in one file) first, then adaptive
    // video-only formats carrying the best audio URL for muxing.
    // Ciphered formats have no direct url and are skipped.
    const variants = dedupeVariants([
      ...progressive.filter((f) => f && httpsOnly(f.url)).map((f) => toVariant(f, false)),
      ...adaptive
        .filter((f) => f && httpsOnly(f.url) && String(f.mimeType || '').startsWith('video/'))
        .sort((a, b) => (b.height || 0) - (a.height || 0))
        .map((f) => toVariant(f, true)),
    ])
    if (!variants.length) { lastReason = 'لا توجد روابط مباشرة'; continue }
    const details = data.videoDetails || {}
    const thumbs = details.thumbnail?.thumbnails || []
    return { result: {
      platform: 'youtube',
      title: details.title || undefined,
      account: details.author || undefined,
      durationSeconds: details.lengthSeconds ? Number(details.lengthSeconds) : undefined,
      items: [{ id: videoId, position: 0, isVideo: true,
        thumbnailUrl: httpsOnly(thumbs[thumbs.length - 1]?.url), variants }],
    } }
  }
  return { reason: lastReason }
}

// ------------------------------------------------------------------ Snapchat

async function extractSnapchat(url) {
  const page = await safeFetch(url, {
    headers: pageHeaders(UA_DESKTOP), suffixes: ALL_PLATFORM_HOSTS, soft: true })
  if (!page) throw err(502, 'تعذر الاتصال بسناب شات. تأكد من الاتصال وجرّب تاني.')
  // Snapchat's payload is escaped JSON inside the flight data
  // (\"rawSnapId\":\"...\"), so unescape quotes before matching.
  const html = unescapeHtml(page.text).replace(/\\"/g, '"')
  const spotlightId = page.finalUrl.match(/\/spotlight\/([A-Za-z0-9_-]+)/)?.[1] ||
    url.match(/\/spotlight\/([A-Za-z0-9_-]+)/)?.[1]
  if (spotlightId) {
    if (html.includes('data-resolved="unavailable"')) {
      throw err(422, 'فيديو Spotlight ده مش متاح علنًا — ممكن يكون اتحذف أو بقى خاص. جرّب رابط Spotlight عام تاني.')
    }
    const idx = html.indexOf(`"rawSnapId":"${spotlightId}"`)
    if (idx < 0) {
      throw err(422, 'فيديو Spotlight ده مش متاح علنًا من غير تسجيل دخول. جرّب رابط Spotlight عام تاني.')
    }
    const window_ = html.slice(Math.max(0, idx - 300), idx + 4000)
    const field = (name) => window_.match(new RegExp(`"${name}"\\s*:\\s*"([^"]*)"`))?.[1]
    const videoUrl = httpsOnly(field('videoUrl'))
    if (!videoUrl) {
      throw err(422, 'فيديو Spotlight ده مش متاح علنًا من غير تسجيل دخول (سناب شات مخبي رابط الفيديو). جرّب رابط تاني أو استخدم التطبيق.')
    }
    const username = field('postingUsername')
    return {
      platform: 'snapchat',
      title: field('caption') || undefined,
      account: username ? '@' + username : undefined,
      items: [{ id: spotlightId, position: 0, isVideo: true,
        thumbnailUrl: httpsOnly(field('posterUrl')), variants: [{ label: 'فيديو', url: videoUrl }] }],
    }
  }
  // Public profile: spotlight videos + story/highlight sequence items,
  // merged in page order.
  const found = []
  for (const m of html.matchAll(/"videoUrl"\s*:\s*"(https:\/\/[^"]+)"/g)) {
    found.push({ offset: m.index, url: m[1], isVideo: true })
  }
  for (const m of html.matchAll(/"kind"\s*:\s*"(video|image)"[^}]*?"src"\s*:\s*"(https:\/\/[^"]+)"/g)) {
    found.push({ offset: m.index, url: m[2], isVideo: m[1] !== 'image' })
  }
  const posters = [...html.matchAll(/"posterUrl"\s*:\s*"(https:\/\/[^"]+)"/g)].map((m) => m[1])
  const ordered = [...new Map(
    found.sort((a, b) => a.offset - b.offset).map((f) => [f.url, f])).values()].slice(0, 50)
  if (!ordered.length) {
    throw err(422, page.status === 404
      ? 'رابط سناب شات ده مش متاح علنًا من غير تسجيل دخول (القصص خاصة بأصحابها). جرّب رابط Spotlight أو بروفايل عام.'
      : 'تعذر استخراج وسائط من سناب شات. تأكد إن المحتوى عام وجرّب رابط Spotlight أو بروفايل عام.')
  }
  const username = html.match(/data-testid="user-profile-handle"[^>]*>([^<]+)</)?.[1]?.trim() ||
    page.finalUrl.match(/\/@([^/]+)/)?.[1] || page.finalUrl.match(/\/add\/([^/]+)/)?.[1]
  return {
    platform: 'snapchat',
    title: username ? `Snapchat — @${username.replace(/^@/, '')}` : 'Snapchat',
    account: username ? (username.startsWith('@') ? username : '@' + username) : undefined,
    items: ordered.map((f, i) => ({
      id: String(i), position: i, isVideo: f.isVideo,
      thumbnailUrl: posters[i], variants: [{ label: f.isVideo ? 'فيديو' : 'صورة', url: f.url }],
    })),
  }
}

// ------------------------------------------------------------------ download

function sanitiseFilename(name, contentType) {
  let base = String(name || 'vidoza-media')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ').trim().slice(0, 120) || 'vidoza-media'
  if (!/\.[A-Za-z0-9]{2,5}$/.test(base)) {
    const ext = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'image/jpeg': '.jpg',
      'image/png': '.png', 'image/webp': '.webp', 'audio/mp4': '.m4a',
      'audio/mpeg': '.mp3' }[(contentType || '').split(';')[0].trim()] || '.mp4'
    base += ext
  }
  return base
}

async function handleDownload(request) {
  const params = new URL(request.url).searchParams
  const target = params.get('u') || ''
  const platform = (params.get('platform') || '').toLowerCase()
  let url = validateFetchUrl(target, CDN_SUFFIXES,
    'رابط التحميل مش من شبكة وسائط معروفة، فمش هقدر أنزّله.')
  const headers = {
    'User-Agent': platform === 'tiktok' ? UA_MOBILE : UA_DESKTOP,
    Accept: '*/*',
    ...(PLATFORM_REFERER[platform] ? { Referer: PLATFORM_REFERER[platform] } : {}),
  }
  const range = request.headers.get('range')
  if (range && /^bytes=\d*-\d*$/.test(range.trim())) headers.Range = range.trim()

  // TikTok's CDN requires the video-page session cookies
  // (tt_chain_token) plus the Referer above (proven in the Android app);
  // a homepage session alone still 403s (verified locally). The analyse
  // step cannot hand its session to this stateless proxy, so when the
  // frontend passes &src=<original TikTok post URL> we open a fresh
  // session on that page and also try its freshly issued candidate URLs
  // (the app's chain). Without src we still try a homepage session.
  const candidates = [url]
  if (platform === 'tiktok') {
    const src = params.get('src')
    if (src) {
      const srcUrl = validateFetchUrl(src, PLATFORM_HOSTS.tiktok,
        'رابط مصدر تيك توك مش صالح.')
      const page = await safeFetch(srcUrl.toString(), {
        headers: { ...pageHeaders(UA_MOBILE), Referer: 'https://www.tiktok.com/' },
        suffixes: ALL_PLATFORM_HOSTS, soft: true })
      if (page?.cookies?.length) headers.Cookie = page.cookies.join('; ')
      const fresh = page ? parseTikTokItem(page.text)?.video : null
      for (const u of [fresh?.playAddr, fresh?.downloadAddr, fresh?.playAddrH264]) {
        if (httpsOnly(u)) {
          try { candidates.push(validateFetchUrl(u, CDN_SUFFIXES, '')) } catch { /* skip */ }
        }
      }
    } else {
      const session = await safeFetch('https://www.tiktok.com/', {
        headers: pageHeaders(UA_MOBILE), suffixes: ALL_PLATFORM_HOSTS,
        cap: 64 * 1024, soft: true })
      if (session?.cookies?.length) headers.Cookie = session.cookies.join('; ')
    }
  }

  let response = null
  for (const candidate of candidates) {
    url = candidate
    response = await fetchCandidate()
    if (response && (response.status === 200 || response.status === 206)) break
    try { await response?.body?.cancel() } catch { /* ignore */ }
  }

  async function fetchCandidate() {
  let response = null
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 20_000)
    try {
      response = await fetch(url.toString(), { headers, redirect: 'manual', signal: controller.signal })
    } catch {
      clearTimeout(timer)
      return null
    }
    clearTimeout(timer) // headers received: let the body stream freely
    const location = response.headers.get('location')
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      try { await response.body?.cancel() } catch { /* ignore */ }
      if (hop === MAX_REDIRECTS) throw err(502, 'رابط الوسائط بيحوّل كتير.')
      url = validateFetchUrl(new URL(location, url).toString(), CDN_SUFFIXES,
        'رابط التحميل حوّل لمكان غير معروف، فمش هقدر أنزّله.')
      continue
    }
    break
  }
  return response
  }
  if (!response || (response.status !== 200 && response.status !== 206)) {
    try { await response?.body?.cancel() } catch { /* ignore */ }
    throw err(502, response?.status === 403 || response?.status === 410
      ? 'رابط الوسائط انتهى أو المنصة رفضته. حلّل الرابط من جديد وجرّب التحميل فورًا.'
      : 'تعذر تحميل الملف من المنصة. حلّل الرابط من جديد وجرّب تاني.')
  }
  const contentType = response.headers.get('content-type') || ''
  if (!/^(video|image|audio)\//.test(contentType) &&
      !contentType.startsWith('application/octet-stream')) {
    try { await response.body?.cancel() } catch { /* ignore */ }
    throw err(502, 'المنصة رجّعت محتوى مش ملف وسائط، فمش هنزّله.')
  }
  const contentRange = response.headers.get('content-range')
  const totalFromRange = contentRange?.match(/\/(\d+)$/)?.[1]
  const declared = Number(totalFromRange || response.headers.get('content-length')) || 0
  if (declared > DOWNLOAD_MAX_BYTES) {
    try { await response.body?.cancel() } catch { /* ignore */ }
    throw err(413, 'الملف أكبر من الحد المسموح للتحميل من الموقع (500MB). استخدم التطبيق للملفات الكبيرة.')
  }
  const filename = sanitiseFilename(params.get('name'), contentType)
  const out = new Headers()
  out.set('Content-Type', contentType)
  out.set('Content-Disposition',
    `attachment; filename="${filename.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename)}`)
  out.set('Cache-Control', 'no-store')
  out.set('X-Content-Type-Options', 'nosniff')
  for (const h of ['content-length', 'content-range', 'accept-ranges']) {
    const v = response.headers.get(h)
    if (v) out.set(h, v)
  }
  if (!out.has('accept-ranges')) out.set('Accept-Ranges', 'bytes')
  const origin = corsOrigin(request)
  if (origin) { out.set('Access-Control-Allow-Origin', origin); out.set('Vary', 'Origin') }
  return new Response(response.body, { status: response.status, headers: out })
}

// -------------------------------------------------------------------- router

const EXTRACTORS = {
  instagram: extractInstagram,
  facebook: extractFacebook,
  x: extractX,
  pinterest: extractPinterest,
  threads: extractThreads,
  tiktok: extractTikTok,
  youtube: extractYouTube,
  snapchat: extractSnapchat,
}

// ------------------------------------------------------- latest app release

// The header "حمّل التطبيق" button points at /api/latest-app so it always
// downloads the newest GitHub release APK with no manual link edit when a
// new release is published. Asset names are versioned
// (Vidoza-v1.0-vc28.apk), so /releases/latest/download/<name> cannot be
// used; the GitHub API tells us the current asset name. The lookup is
// cached briefly (in-isolate + Cache-Control) to respect GitHub's
// unauthenticated rate limits, and any API failure falls back to the last
// known release so the button never breaks.
const LATEST_APP_FALLBACK =
  'https://github.com/VANTOMxDev/Vidoza-Web/releases/download/v1.0-vc28/Vidoza-v1.0-vc28.apk'
const LATEST_APP_CACHE_MS = 5 * 60 * 1000
let latestAppCache = { url: null, at: 0, ttl: 0 }

async function latestAppUrl() {
  const now = Date.now()
  if (latestAppCache.url && now - latestAppCache.at < latestAppCache.ttl) {
    return latestAppCache.url
  }
  let url = LATEST_APP_FALLBACK
  let ttl = 60 * 1000 // retry soon after a failed lookup
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    const res = await fetch(
      'https://api.github.com/repos/VANTOMxDev/Vidoza-Web/releases/latest',
      { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Vidoza-Web' },
        signal: controller.signal })
    clearTimeout(timer)
    if (res.ok) {
      const data = await res.json()
      const apks = (Array.isArray(data.assets) ? data.assets : []).filter(
        (a) => a && typeof a.name === 'string' && /\.apk$/i.test(a.name) &&
          typeof a.browser_download_url === 'string' &&
          a.browser_download_url.startsWith('https://github.com/'))
      const asset = apks.find((a) => /vidoza/i.test(a.name)) || apks[0]
      if (asset) { url = asset.browser_download_url; ttl = LATEST_APP_CACHE_MS }
    }
  } catch { /* fall back to the last known release */ }
  latestAppCache = { url, at: now, ttl }
  return url
}

async function handleLatestApp() {
  const url = await latestAppUrl()
  return new Response(null, {
    status: 302,
    headers: {
      Location: url,
      'Cache-Control': 'public, max-age=300, s-maxage=300',
    },
  })
}

export async function handleApi(request, env) {
  const { pathname } = new URL(request.url)
  if (pathname !== '/api/analyse' && pathname !== '/api/download' &&
      pathname !== '/api/latest-app') return null
  try {
    const origin = corsOrigin(request)
    if (origin === '') throw err(403, 'الطلب ده مش مسموح من الموقع ده.')
    if (request.method === 'OPTIONS') {
      const headers = { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Range', 'Access-Control-Max-Age': '86400' }
      if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers['Vary'] = 'Origin' }
      return new Response(null, { status: 204, headers })
    }
    const ip = clientIp(request)
    if (pathname === '/api/analyse') {
      if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
      rateLimit(ip, 'analyse', 20)
      const raw = await readCappedText(request, 16 * 1024)
      let body
      try { body = JSON.parse(raw) } catch { throw err(400, 'بيانات الطلب مش سليمة.') }
      const rawUrl = typeof body?.url === 'string' ? body.url.trim() : ''
      const url = validateFetchUrl(rawUrl, ALL_PLATFORM_HOSTS,
        'الرابط مش صالح أو مش من منصة مدعومة. الصق رابط عام من إحدى المنصات الثمانية.')
      const platform = detectPlatform(url.hostname)
      if (!platform) throw err(400, 'المنصة دي مش مدعومة.')
      const result = await EXTRACTORS[platform](url.toString())
      if (!result.items?.length) throw err(422, 'ملقيتش وسائط قابلة للتحميل في الرابط ده.')
      return jsonResponse(request, 200, result)
    }
    if (pathname === '/api/latest-app') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        throw err(405, 'طريقة الطلب مش صحيحة.')
      }
      rateLimit(ip, 'latest-app', 30)
      return await handleLatestApp()
    }
    // /api/download
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw err(405, 'طريقة الطلب مش صحيحة.')
    }
    rateLimit(ip, 'download', 30)
    return await handleDownload(request)
  } catch (e) {
    if (e instanceof ApiError) return jsonResponse(request, e.status, { errorAr: e.errorAr })
    return jsonResponse(request, 500, { errorAr: 'حصلت مشكلة غير متوقعة في الخادم. جرّب مرة تانية.' })
  }
}

// Adds security headers to every response. The static _headers file is kept
// too, but direct-upload deployments do not always apply it, so this Worker
// is the reliable path. No user URL is fetched here — assets only.
const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; " +
    "style-src-attr 'unsafe-inline'; font-src 'self'; " +
    "img-src 'self' data: https:; connect-src 'self'; object-src 'none'; " +
    "base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'Cross-Origin-Opener-Policy': 'same-origin',
  // Trusted Types in report-only: React DOM assigns innerHTML internally,
  // so enforcement would break rendering; report-only surfaces violations safely.
  'Content-Security-Policy-Report-Only': "require-trusted-types-for 'script'; trusted-types default",
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === '/google9f88f1c849061b17.html') {
      return new Response('google-site-verification: google9f88f1c849061b17.html', {
        headers: { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY_HEADERS },
      })
    }
    const api = await handleApi(request, env)
    if (api) return api
    const response = await env.ASSETS.fetch(request)
    const headers = new Headers(response.headers)
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value)
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/assets/')) {
      headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  },
}
