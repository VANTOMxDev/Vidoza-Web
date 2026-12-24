// Vidoza Web — extraction backend (Cloudflare Pages advanced mode / Worker).
//
// Self-contained, dependency-free ES module. Export:
//   handleApi(request, env) -> Promise<Response|null>
// Handles:
//   POST /api/analyse   {url} -> AnalysisResult | {errorAr, diagnostic}
//   Phase 5A: Platform Health Monitor + Smart Download Diagnostics
//   are fed by real analyse/download outcomes (see DIAGNOSTICS /
//   deriveHealthState); admin stats carry health, state history and
//   the sanitized diagnostic log. No synthetic platform probing.
//   GET  /api/download  ?u=<media url>&name=<filename>&platform=<id>
//   GET  /api/latest-app -> 302 to the newest GitHub release APK
//   GET  /api/content    -> admin-dashboard content overrides ({} = defaults)
//   GET  /api/app-announcement -> dashboard-sent app notice (app polls on open)
//   POST /api/app-stats  {platform,kind,ok} -> aggregate app counters (source='app')
//   POST /api/crash-report {versionCode,androidSdk,deviceModel,
//        exceptionClass,message,frames,timestampMs} -> opt-in app
//        crash report (default OFF in app; sanitized, no personal data)
//   GET  /api/admin/stats     -> aggregate-only stats + platform status (authed)
//   /api/admin/*         -> private dashboard auth + content editing (D1)
// Returns null for every other path so the caller can serve assets.
// handlePage(request, env) serves /admin and (phase 2) editable static
// pages; returns null for everything else.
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
// Overall server-side analyse deadline: below the web client's 30s
// abort, so a slow platform chain (YouTube especially) fails with a
// clear timeout instead of running on after the client gave up.
const ANALYSE_DEADLINE_MS = 25_000
const DOWNLOAD_MAX_BYTES = 500 * 1024 * 1024
// SEC-W01: signed download authorizations live this long (reusable for
// Range/preview until expiry, then the user re-analyses).
const DOWNLOAD_SIG_TTL_S = 60 * 60
// SEC-W02: overall stream deadline + inactivity limit for downloads.
const DOWNLOAD_DEADLINE_MS = 10 * 60 * 1000
const DOWNLOAD_INACTIVITY_MS = 30 * 1000

/** Integer env override, clamped. Used for limits so staging/tests can
 *  tighten (never loosen past the hard caps) without code edits. */
function envInt(env, name, def, min, max) {
  const v = Number(env && env[name])
  if (!Number.isFinite(v) || v <= 0) return def
  return Math.min(max, Math.max(min, Math.floor(v)))
}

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

// Per-extractor fetch allowlists (WS8 isolation): an extractor may only
// fetch its own platform's hosts (+ the one public embed/CDN host it
// genuinely needs), never another platform's. A cross-platform
// redirect is refused instead of being followed and misattributed to
// the original platform's stats/health.
const PLATFORM_FETCH_HOSTS = {
  instagram: ['instagram.com'],
  facebook: ['facebook.com', 'fb.watch', 'fb.com'],
  x: ['x.com', 'twitter.com', 't.co', 'twimg.com'],
  pinterest: ['pinterest.com', 'pin.it'],
  threads: ['threads.com', 'threads.net'],
  tiktok: ['tiktok.com'],
  youtube: ['youtube.com', 'youtu.be'],
  snapchat: ['snapchat.com', 'sc-cdn.net'],
}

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
  constructor(status, errorAr, headers, diagCode, retryable) {
    super(errorAr)
    this.status = status
    this.errorAr = errorAr
    this.headers = headers || null
    // Phase 5A: optional explicit Smart Diagnostics code (see
    // DIAGNOSTICS below). When absent, diagnoseError() classifies from
    // status + message, so older throw sites keep working unchanged.
    this.diagCode = diagCode || null
    // Explicit retryable override for configuration errors, where
    // retrying the same request cannot help until the owner fixes
    // the setup (undefined = derive from status/diagnostic).
    this.retryable = retryable
  }
}
const err = (status, ar, headers, diagCode, retryable) =>
  new ApiError(status, ar, headers, diagCode, retryable)

// ------------------------------------------------- unified error contract
// Every API error body (media, admin, public) carries, additively:
//   errorAr   Arabic message (unchanged; older clients keep working)
//   errorCode stable machine code (diagnostic code on media paths,
//             HTTP-derived code elsewhere)
//   requestId opaque id, also returned as the X-Request-Id header,
//             so a user report can be matched to one request
//   retryable whether retrying the same request can plausibly help
//   retryAfterSeconds  only when a Retry-After header is present
// Media errors additionally keep diagnostic {code,labelAr,
// suggestionAr,retryable} exactly as before.
function newRequestId() {
  try { return crypto.randomUUID() } catch { return randomHex(16) }
}
const HTTP_ERROR_CODES = {
  400: 'invalid_request', 401: 'unauthorized', 403: 'forbidden',
  404: 'not_found', 405: 'method_not_allowed', 409: 'conflict',
  413: 'payload_too_large', 422: 'unprocessable_content',
  429: 'rate_limit', 499: 'client_closed_request',
  500: 'internal_error', 502: 'bad_gateway',
  503: 'service_unavailable', 504: 'timeout',
}
function httpErrorCode(status) {
  return HTTP_ERROR_CODES[status] || (status >= 500 ? 'internal_error' : 'invalid_request')
}
function errorContractBody(status, errorAr, opts = {}) {
  const body = {
    errorAr,
    errorCode: opts.errorCode || httpErrorCode(status),
    requestId: opts.requestId || newRequestId(),
    retryable: opts.retryable != null ? opts.retryable
      : status === 429 || status >= 500,
  }
  if (Number.isFinite(opts.retryAfterSeconds)) {
    body.retryAfterSeconds = opts.retryAfterSeconds
  }
  if (opts.diagnostic) body.diagnostic = opts.diagnostic
  return body
}

// Allowed methods per known API path. Drives the Allow header on 405s
// and lets handleAdmin answer 405 method_not_allowed (not 404) when a
// known path is called with a wrong method. OPTIONS is handled
// globally in handleApi and appended to Allow there.
const API_ALLOWED_METHODS = {
  '/api/analyse': ['POST'],
  '/api/download': ['GET', 'HEAD'],
  '/api/latest-app': ['GET', 'HEAD'],
  '/api/content': ['GET', 'HEAD'],
  '/api/app-announcement': ['GET', 'HEAD'],
  '/api/platform-status': ['GET', 'HEAD'],
  '/api/app-stats': ['POST'],
  '/api/crash-report': ['POST'],
  '/api/ads': ['GET', 'HEAD'],
  '/ads.txt': ['GET', 'HEAD'],
  '/api/admin/state': ['GET'],
  '/api/admin/setup': ['POST'],
  '/api/admin/login': ['POST'],
  '/api/admin/logout': ['POST'],
  '/api/admin/content': ['GET', 'POST'],
  '/api/admin/restore': ['POST'],
  '/api/admin/app-announcement': ['GET', 'POST'],
  '/api/admin/stats': ['GET'],
  '/api/admin/security': ['GET'],
  '/api/admin/security/change-password': ['POST'],
  '/api/admin/security/sessions/close': ['POST'],
  '/api/admin/security/clear-cache': ['POST'],
  '/api/admin/ads': ['GET', 'POST'],
  '/api/admin/seo': ['GET', 'POST'],
  '/api/admin/maintenance': ['GET', 'POST'],
  '/api/admin/winter': ['GET', 'POST'],
  '/api/admin/alerts': ['GET'],
  '/api/admin/alerts/action': ['POST'],
  '/api/admin/crash-reports': ['GET'],
  '/api/admin/alerts/config': ['POST'],
  '/api/admin/export': ['POST'],
  '/api/admin/import': ['POST'],
  '/api/admin/changelog': ['GET'],
  '/api/admin/diagnostics': ['GET', 'POST'],
}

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
    const retryAfter = Math.max(1, Math.ceil((60_000 - (now - arr[0])) / 1000))
    throw err(429, 'طلبات كتير في وقت قصير. استنى دقيقة وجرّب تاني.',
      { 'Retry-After': String(retryAfter) })
  }
  arr.push(now)
  rateBuckets.set(key, arr)
  if (rateBuckets.size > 5000) { // crude bound on memory
    for (const [k, v] of rateBuckets) if (!v.length || now - v[v.length - 1] > 60_000) rateBuckets.delete(k)
  }
}

function clientIp(request) {
  // SEC-W03: only Cloudflare's own header is trusted. X-Forwarded-For is
  // client-spoofable and is never used for limiting decisions.
  return request.headers.get('cf-connecting-ip') || 'local'
}

// SEC-W03 durable rate limiting: fixed 60s windows in D1 so the limit
// holds across isolates/colos (the in-memory limiter above stays as a
// cheap first layer). Buckets are keyed by a truncated SHA-256 of the
// IP — raw IPs are never stored. If D1 is absent or errors, limiting
// degrades to the in-memory layer only (documented residual risk).
let rateSchemaReady = new WeakMap()
function ensureRateSchema(db) {
  if (!rateSchemaReady.has(db)) {
    rateSchemaReady.set(db, db.prepare(
      'CREATE TABLE IF NOT EXISTS rate_limits (' +
      'bucket TEXT PRIMARY KEY, window_start INTEGER NOT NULL, ' +
      'count INTEGER NOT NULL DEFAULT 0)').run()
      .catch((e) => { rateSchemaReady.delete(db); throw e }))
  }
  return rateSchemaReady.get(db)
}
async function ipBucketKey(ip) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip))
  return [...new Uint8Array(digest)].slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0')).join('')
}
const RATE_LIMIT_DEFAULTS = {
  analyse: 20, download: 30, 'app-stats': 120, 'crash-report': 10,
  'admin-login': 20, 'admin-setup': 10, 'admin-change-password': 10,
}
async function durableRateLimit(env, ip, kind) {
  const limit = envInt(env, 'RATE_LIMIT_' + kind.toUpperCase().replace(/-/g, '_'),
    RATE_LIMIT_DEFAULTS[kind] || 60, 1, 100000)
  rateLimit(ip, kind, limit) // in-memory first layer (also 429s)
  const db = dbOf(env)
  if (!db) return
  // Preview/Production isolation: never write counters into a
  // database whose attestation does not prove it is this
  // deployment's; degrade to the in-memory layer only.
  if (!(await d1WritesAllowed(env))) return
  const now = Date.now()
  const windowStart = Math.floor(now / 60_000) * 60_000
  try {
    await ensureRateSchema(db)
    const bucket = kind + ':' + (await ipBucketKey(ip))
    const row = await db.prepare(
      'INSERT INTO rate_limits (bucket, window_start, count) VALUES (?, ?, 1) ' +
      'ON CONFLICT(bucket) DO UPDATE SET ' +
      'count = CASE WHEN rate_limits.window_start < ? THEN 1 ELSE rate_limits.count + 1 END, ' +
      'window_start = CASE WHEN rate_limits.window_start < ? THEN ? ELSE rate_limits.window_start END ' +
      'RETURNING count, window_start')
      .bind(bucket, windowStart, windowStart, windowStart, windowStart).first()
    if (row && row.count > limit) {
      const retryAfter = Math.max(1, Math.ceil((windowStart + 60_000 - now) / 1000))
      throw err(429, 'طلبات كتير في وقت قصير. استنى دقيقة وجرّب تاني.',
        { 'Retry-After': String(retryAfter) })
    }
    // Opportunistic cleanup of stale buckets (bounded, best-effort).
    if (Math.random() < 0.01) {
      await db.prepare('DELETE FROM rate_limits WHERE window_start < ?')
        .bind(now - 3600_000).run()
    }
  } catch (e) {
    if (e instanceof ApiError) throw e
    // D1 hiccup: in-memory layer already applied; never fail the request
    // solely because the durable counter is unavailable.
  }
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
  // Correlate every JSON response with one opaque request id. Error
  // bodies carry the same id; success bodies are unchanged.
  headers['X-Request-Id'] =
    obj && typeof obj.requestId === 'string' ? obj.requestId : newRequestId()
  const origin = corsOrigin(request)
  if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers['Vary'] = 'Origin' }
  return new Response(JSON.stringify(obj), { status, headers })
}

/** Read a response body as text, stream-capped; partial body is kept. */
async function readCappedText(response, cap = PAGE_CAP_BYTES, deadlineMs = FETCH_TIMEOUT_MS) {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  const deadline = Date.now() + deadlineMs
  try {
    for (;;) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) { try { await reader.cancel() } catch { /* ignore */ } break }
      let timer
      const { done, value } = await Promise.race([
        reader.read(),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve({ done: true, value: undefined, timedOut: true }), remaining)
        }),
      ])
      clearTimeout(timer)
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

/** Longest allowlisted suffix matching `host` — the cookie scope. */
function cookieScope(host, suffixes) {
  const matches = (suffixes || []).filter(
    (x) => host === x || host.endsWith('.' + x))
  matches.sort((a, b) => b.length - a.length)
  return matches[0] || host
}

/** Network-failure error recorded on the analyse ctx by safeFetch, or
 *  null. Lets extractors tell "could not reach the platform"
 *  (timeout/connection) apart from an HTTP answer that means the
 *  content is private/gated — a network failure is never reported to
 *  the user as private content. */
function networkErr(ctx, platformAr) {
  if (ctx && ctx.lastNetworkError === 'timeout') {
    return err(504,
      `المنصة (${platformAr}) اتأخرت في الرد ومهلة الاتصال انتهت. جرّب مرة تانية بعد شوية.`,
      null, 'timeout')
  }
  if (ctx && ctx.lastNetworkError === 'connection') {
    return err(502,
      `تعذر الاتصال بـ${platformAr} دلوقتي (مشكلة شبكة عند خادم الموقع أو المنصة). جرّب مرة تانية بعد شوية.`,
      null, 'connection')
  }
  return null
}

/**
 * Fetch with manual redirects (<=5), re-validating every hop against
 * `suffixes`, https-only, with a timeout. Returns
 * {status, headers, finalUrl, text, cookies} — text is capped.
 * Throws ApiError on network failure unless `soft` (returns null and
 * records ctx.lastNetworkError = 'timeout' | 'connection').
 * `ctx` (analyse only) carries the overall deadline + abort signal:
 * every hop is bounded by the time left, and a client disconnect /
 * deadline aborts the upstream fetch instead of letting it run on.
 * Cookies are scoped to the allowlisted suffix that set them and are
 * never sent to a different platform/host scope.
 */
async function safeFetch(rawUrl, { headers = {}, method = 'GET', body, suffixes, timeoutMs = FETCH_TIMEOUT_MS, cap = PAGE_CAP_BYTES, soft = false, ctx = null } = {}) {
  let url = validateFetchUrl(rawUrl, suffixes, 'الرابط مش صالح أو مش من منصة مدعومة.')
  const cookiesByScope = new Map() // scope -> Map(name -> pair)
  const remainingMs = () => ctx && ctx.deadlineAt
    ? ctx.deadlineAt - Date.now() : Infinity
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const budget = Math.min(timeoutMs, remainingMs())
    if (budget <= 0 || (ctx && ctx.signal && ctx.signal.aborted)) {
      if (ctx) ctx.lastNetworkError = 'timeout'
      if (soft) return null
      throw err(504, 'مهلة الاتصال بالمنصة انتهت. جرّب مرة تانية بعد شوية.', null, 'timeout')
    }
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, budget)
    const onCtxAbort = () => controller.abort()
    if (ctx && ctx.signal) {
      if (ctx.signal.aborted) controller.abort()
      else ctx.signal.addEventListener('abort', onCtxAbort, { once: true })
    }
    let response
    try {
      const h = { ...headers }
      if (!h.Cookie && !h.cookie) {
        const scoped = []
        for (const [scope, jar] of cookiesByScope) {
          if (url.hostname === scope || url.hostname.endsWith('.' + scope)) {
            scoped.push(...jar.values())
          }
        }
        if (scoped.length) h.Cookie = scoped.join('; ')
      }
      response = await fetch(url.toString(), {
        method: hop === 0 ? method : 'GET',
        headers: h,
        body: hop === 0 ? body : undefined,
        redirect: 'manual',
        signal: controller.signal,
      })
    } catch {
      clearTimeout(timer)
      if (ctx && ctx.signal) ctx.signal.removeEventListener('abort', onCtxAbort)
      const code = timedOut || (ctx && ctx.signal && ctx.signal.aborted)
        ? 'timeout' : 'connection'
      if (ctx) ctx.lastNetworkError = code
      if (soft) return null
      throw code === 'timeout'
        ? err(504, 'مهلة الاتصال بالمنصة انتهت. جرّب مرة تانية بعد شوية.', null, 'timeout')
        : err(502, 'تعذر الاتصال بالمنصة. جرّب مرة تانية بعد شوية.', null, 'connection')
    }
    clearTimeout(timer)
    if (ctx && ctx.signal) ctx.signal.removeEventListener('abort', onCtxAbort)
    const scope = cookieScope(url.hostname, suffixes)
    for (const c of collectCookies(response.headers)) {
      if (!cookiesByScope.has(scope)) cookiesByScope.set(scope, new Map())
      cookiesByScope.get(scope).set(c.split('=')[0], c)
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
        if (ctx) ctx.lastBlockedRedirect = true
        if (soft) return null
        throw e
      }
      continue
    }
    const text = await readCappedText(response, cap,
      Math.max(1, Math.min(timeoutMs, remainingMs())))
    const finalScope = cookieScope(url.hostname, suffixes)
    const cookies = [...(cookiesByScope.get(finalScope)?.values() || [])]
    return { status: response.status, headers: response.headers, finalUrl: url.toString(), text, cookies }
  }
  if (soft) return null
  throw err(502, 'الرابط بيحوّل كتير ومش قادر أوصل للمحتوى.', null, 'extraction_failed')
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
      // No codec claim: video_versions mixes H.264/HEVC encodes and
      // carries no codec field, so a default would be a guess.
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

async function extractInstagram(url, ctx) {
  let page = null
  for (const ua of [UA_FB_CRAWLER, UA_GOOGLEBOT]) {
    page = await safeFetch(url, { headers: pageHeaders(ua), suffixes: PLATFORM_FETCH_HOSTS.instagram, ctx, soft: true })
    if (page && page.status < 400 &&
        (page.text.includes('video_versions') || page.text.includes('image_versions2'))) break
  }
  if (!page) throw networkErr(ctx, 'إنستجرام') ||
    err(502, 'تعذر فتح رابط إنستجرام. جرّب مرة تانية بعد شوية.', null, 'connection')
  if (page.status >= 400) {
    throw err(502, 'تعذر فتح رابط إنستجرام. ممكن يكون المحتوى خاص أو اتحذف.', null, 'content_private')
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
    throw err(422, 'المحتوى ده مش متاح علنًا من غير تسجيل دخول (حساب خاص أو ستوري أو محذوف). جرّب رابط منشور أو ريلز عام.', null, 'authentication_required')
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

async function extractThreads(url, ctx) {
  let page = null
  for (const ua of [UA_GOOGLEBOT, UA_FB_CRAWLER]) {
    page = await safeFetch(url, { headers: pageHeaders(ua), suffixes: PLATFORM_FETCH_HOSTS.threads, ctx, soft: true })
    if (page && page.status < 400 &&
        (page.text.includes('video_versions') || page.text.includes('image_versions2'))) break
  }
  if (!page) throw networkErr(ctx, 'ثريدز') ||
    err(502, 'تعذر فتح رابط ثريدز. جرّب مرة تانية بعد شوية.', null, 'connection')
  if (page.status >= 400) {
    throw err(502, 'تعذر فتح رابط ثريدز. ممكن يكون المنشور خاص أو اتحذف.', null, 'content_private')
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
    throw err(422, 'تعذر استخراج وسائط منشور ثريدز ده. تأكد إنه عام وفيه فيديو أو صورة، وجرّب تاني.', null, 'extraction_failed')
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
    // Word-boundary: plain width="…" also matches inside bandwidth="…",
    // which shipped width=3640877 and collapsed the preview picture
    // (aspect-ratio ~5000:1) on share/v/1bzjgrUHLR, 2026-12-23.
    const attr = (name) =>
      attrs.match(new RegExp('(?:^|\\s)' + name + '="([^"]*)"'))?.[1]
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
      codec: codecName(r.codecs), // undefined when the manifest omits it
      url: r.url,
      // DASH video Representations are video-only; the m412
      // Representation is the AAC audio track.
      ...(audio ? { audioUrl: audio.url } : {}),
    }))
  // One variant per quality label, most compatible codec first: the
  // same manifest can carry VP9 and H.264 renditions, and VP9-in-MP4
  // does not play everywhere the merged download lands.
  const rank = (c) => ({ 'H.264': 0, VP9: 1, AV1: 2, HEVC: 3 })[c] ?? 4
  const byLabel = new Map()
  for (const v of dedupeVariants(variants)) {
    const prev = byLabel.get(v.label)
    if (!prev || rank(v.codec) < rank(prev.codec)) byLabel.set(v.label, v)
  }
  return [...byLabel.values()].sort((a, b) => (b.height || 0) - (a.height || 0))
}

/** Video thumbnail embedded in the page JSON when og:image is absent
 *  (some egress regions get the DASH manifest with no og tags at all,
 *  which left a black numbered box instead of the cover). */
function facebookThumbnail(html) {
  const clean = unescapeHtml(html)
  const pref = clean.match(
    /"preferred_thumbnail"\s*:\s*\{"image"\s*:\s*\{"uri"\s*:\s*"(https:\/\/[^"]+)"/)?.[1]
  if (pref && /scontent|fbcdn/.test(pref)) return pref
  const thumb = clean.match(
    /"video_thumbnail"\s*:\s*\{"uri"\s*:\s*"(https:\/\/[^"]+)"/)?.[1]
  if (thumb && /scontent|fbcdn/.test(thumb)) return thumb
  // Last resort: the video cover frame itself (t15.5256-10) anywhere
  // in the page/embed JSON; avatars are t39.30808-1, never this.
  return clean.match(
    /(https:\/\/scontent[^"'\\\s]*t15\.5256-10[^"'\\\s]*\.jpg[^"'\\\s]*)/)?.[1]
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

async function extractFacebook(url, ctx) {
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
      // Share links (share/v/…) redirect www/web to a login wall whose
      // `next` story URL carries no video id, but mbasic resolves the
      // same share link straight to the reel page with the DASH
      // manifest (proven 2026-12-23 on share/v/1bzjgrUHLR).
      for (const host of ['business.facebook.com', 'touch.facebook.com',
          'mbasic.facebook.com']) {
        const v = new URL(url)
        v.hostname = host
        urlVariants.push(v.toString())
      }
      u.hostname = 'web.facebook.com'
      urlVariants.push(u.toString())
    }
  } catch { /* keep original only */ }
  const storyUrls = new Set()
  const canonicalUrls = new Set()
  // og tags can be missing from the richest (DASH) page while another
  // UA/variant carries them; keep the first cover/title seen anywhere.
  let anyOgImage
  let anyTitle
  for (const ua of [UA_GOOGLEBOT, UA_FB_CRAWLER, UA_DESKTOP]) {
   for (const variantUrl of urlVariants) {
    const candidate = await safeFetch(variantUrl, {
      headers: pageHeaders(ua), suffixes: PLATFORM_FETCH_HOSTS.facebook, ctx, soft: true })
    if (!candidate) continue
    // Share links login-wall server IPs, but the redirect's `next`
    // parameter still carries the canonical story URL (story_fbid+id).
    try {
      if (/facebook\.com\/(reel\/|watch|.*\/videos\/)/.test(candidate.finalUrl)) {
        canonicalUrls.add(candidate.finalUrl.split('?')[0])
      }
      const next = new URL(candidate.finalUrl).searchParams.get('next')
      if (next && /facebook\.com\/(story\.php|.*\/posts\/|reel\/|watch)/.test(next)) {
        storyUrls.add(next)
      }
    } catch { /* no next */ }
    if (candidate.status >= 400) continue
    const t = candidate.text
    anyOgImage ??= httpsOnly(meta(t, 'og:image')) || facebookThumbnail(t)
    anyTitle ??= meta(t, 'og:title')
    const score =
      (t.includes('FBQualityLabel') || t.includes('hd_src') ? 4 : 0) +
      (t.includes('"photo_image"') ? 3 : 0) +
      (t.includes('og:video') ? 2 : 0) +
      (t.includes('og:image') ? 1 : 0)
    if (score > bestScore) { page = candidate; bestScore = score }
    // Stop early only once media AND a cover are in hand; a DASH page
    // without og:image must not end the search (black thumbnail box).
    if (bestScore >= 4 && anyOgImage) break
   }
   if (bestScore >= 4 && anyOgImage) break
  }
  if (!page) throw networkErr(ctx, 'فيسبوك') ||
    err(502, 'تعذر فتح رابط فيسبوك. ممكن يكون المحتوى خاص أو اتحذف.', null, 'content_private')
  const html = page.text
  const title = meta(html, 'og:title') || anyTitle
  const ogImage = httpsOnly(meta(html, 'og:image')) ||
    facebookThumbnail(html) || anyOgImage
  const dash = facebookDashVariants(html)
  const account = title?.match(/\|\s*(.+?)\s+on Facebook\s*$/)?.[1]
  if (dash.length) {
    let cover = ogImage
    if (!cover) {
      // Some egress regions get the manifest with no og tags and no
      // preferred_thumbnail; the official embed of the canonical
      // reel/story URL still carries the t15.5256-10 cover frame.
      const mediaId = html.match(/media_id=(\d{5,})/)?.[1] ||
        html.match(/"video_id"\s*:\s*(\d{5,})/)?.[1]
      if (mediaId) canonicalUrls.add(`https://www.facebook.com/reel/${mediaId}/`)
      for (const target of [...canonicalUrls, ...storyUrls]) {
        const embed = await safeFetch(
          'https://www.facebook.com/plugins/video.php?href=' +
            encodeURIComponent(target) + '&show_text=false&width=500',
          { headers: pageHeaders(UA_DESKTOP),
            suffixes: PLATFORM_FETCH_HOSTS.facebook, ctx, soft: true })
        if (!embed || embed.status >= 400) continue
        cover = httpsOnly(meta(embed.text, 'og:image')) ||
          facebookThumbnail(embed.text) ||
          unescapeHtml(embed.text).match(
            /(https:\/\/scontent[^"'\\\s]*t15\.5256-10[^"'\\\s]*)/)?.[1]
        if (cover) break
      }
    }
    return { platform: 'facebook', title, account, items: [
      { id: '0', position: 0, isVideo: true, thumbnailUrl: cover, variants: dash }] }
  }
  const clean = unescapeHtml(html)
  const hd = clean.match(/"hd_src"\s*:\s*"(https:\/\/[^"]+)"/)?.[1]
  const sd = clean.match(/"sd_src"\s*:\s*"(https:\/\/[^"]+)"/)?.[1]
  const ogVideo = httpsOnly(meta(html, 'og:video') || meta(html, 'og:video:secure_url'))
  // hd_src/sd_src are not always progressive: on reels hd_src is the
  // video-only DASH track (/m366/) and sd_src the audio track
  // (/m412/) — pairing them keeps download/preview honest about the
  // separate sound instead of labelling the audio file "SD video".
  const hdAudio = sd && sd.includes('/m412/') ? sd : undefined
  const variants = dedupeVariants([
    hd && { label: 'HD', url: hd, ...(hdAudio ? { audioUrl: hdAudio } : {}) },
    sd && !hdAudio && { label: 'SD', url: sd },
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
  // Story-embed fallback: the official video embed renders a public
  // story's DASH manifest even when every page variant login-walled
  // (proven 2026-12-23: plugins/video.php?href=story.php?story_fbid=…
  // returned FBQualityLabel + hd_src for share/v/1bzjgrUHLR).
  for (const storyUrl of storyUrls) {
    const embedVideo = await safeFetch(
      'https://www.facebook.com/plugins/video.php?href=' +
        encodeURIComponent(storyUrl) + '&show_text=false&width=500',
      { headers: pageHeaders(UA_DESKTOP),
        suffixes: PLATFORM_FETCH_HOSTS.facebook, ctx, soft: true })
    if (!embedVideo || embedVideo.status >= 400) continue
    const eHtml = embedVideo.text
    const eTitle = meta(eHtml, 'og:title') || title
    const eImage = httpsOnly(meta(eHtml, 'og:image')) ||
      facebookThumbnail(eHtml) || ogImage
    const eDash = facebookDashVariants(eHtml)
    if (eDash.length) {
      return { platform: 'facebook', title: eTitle, account, items: [
        { id: '0', position: 0, isVideo: true, thumbnailUrl: eImage,
          variants: eDash }] }
    }
    const eClean = unescapeHtml(eHtml)
    const eHd = eClean.match(/"hd_src"\s*:\s*"(https:\/\/[^"]+)"/)?.[1]
    const eSd = eClean.match(/"sd_src"\s*:\s*"(https:\/\/[^"]+)"/)?.[1]
    const eAudio = eSd && eSd.includes('/m412/') ? eSd : undefined
    const eVariants = dedupeVariants([
      eHd && { label: 'HD', url: eHd, ...(eAudio ? { audioUrl: eAudio } : {}) },
      eSd && !eAudio && { label: 'SD', url: eSd },
    ].filter(Boolean))
    if (eVariants.length) {
      return { platform: 'facebook', title: eTitle, account, items: [
        { id: '0', position: 0, isVideo: true, thumbnailUrl: eImage,
          variants: eVariants }] }
    }
  }
  // Embed fallback: datacenter egress often gets a login wall on the post
  // page itself, but the official embed page still renders public photos.
  const embed = await safeFetch(
    'https://www.facebook.com/plugins/post.php?href=' +
      encodeURIComponent(url) + '&show_text=true&width=500',
    { headers: pageHeaders(UA_DESKTOP), suffixes: PLATFORM_FETCH_HOSTS.facebook, ctx, soft: true })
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
  throw err(422, 'تعذر استخراج وسائط من رابط فيسبوك ده. ممكن يكون المحتوى خاص أو داخل جروب مغلق، أو فيسبوك حاجب خادم الموقع مؤقتًا رغم إن المنشور عام. جرّب مرة تانية أو استخدم التطبيق.', null, 'platform_refused')
}

// ------------------------------------------------------------------------- X

function syndicationToken(id) {
  // Publicly documented token derivation used by embed widgets.
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
}

async function extractX(rawUrl, ctx) {
  // Normalise share links: drop tracking params (?a=…&s=20&t=…) that can
  // make X serve a degraded page; the status id is all we need.
  let url = rawUrl
  try { const u = new URL(rawUrl); u.search = ''; u.hash = ''; url = u.toString() } catch { /* keep raw */ }
  let tweetId = url.match(/\/status(?:es)?\/(\d+)/)?.[1]
  let pageFallback = null
  if (!tweetId) {
    // t.co / share short link: resolve redirects first.
    pageFallback = await safeFetch(url, {
      headers: pageHeaders(UA_DESKTOP), suffixes: PLATFORM_FETCH_HOSTS.x, ctx, soft: true })
    tweetId = pageFallback?.finalUrl.match(/\/status(?:es)?\/(\d+)/)?.[1]
    if (!tweetId) throw err(400, 'الرابط المدخل مش رابط منشور إكس صالح.', null, 'invalid_link')
  }
  // 1) Syndication API (public embed endpoint, no login).
  for (const token of [syndicationToken(tweetId), 'a', 'x']) {
    const res = await safeFetch(
      `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=${token}`,
      { headers: { 'User-Agent': UA_DESKTOP, Accept: 'application/json' },
        suffixes: ['twimg.com'], soft: true, ctx })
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
              url: v.url,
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
  // 2) FxTwitter public API fallback. Proven 2026-12-20 on
  // x.com/planetoftechs/status/2133780249460523459: syndication answers
  // 403 {"error":"Forbidden."} to server IPs and the public page carries
  // no twimg media, while api.fxtwitter.com returns the same public
  // post's media with direct twimg URLs. Media URLs are accepted only
  // on twimg.com hosts, so a compromised/mirrored response cannot point
  // the download proxy anywhere else.
  const fx = await safeFetch(`https://api.fxtwitter.com/status/${tweetId}`, {
    headers: { 'User-Agent': UA_DESKTOP, Accept: 'application/json' },
    suffixes: ['fxtwitter.com'], soft: true, ctx })
  if (fx && fx.status < 400) {
    let tweet = null
    try { tweet = JSON.parse(fx.text)?.tweet } catch { /* fall through */ }
    if (tweet && String(tweet.id) === tweetId && Array.isArray(tweet.media?.all)) {
      const twimg = (u) => {
        if (!httpsOnly(u)) return undefined
        try {
          const h = new URL(u).hostname
          return h === 'twimg.com' || h.endsWith('.twimg.com') ? u : undefined
        } catch { return undefined }
      }
      const items = []
      tweet.media.all.forEach((md, i) => {
        if (!md) return
        if (md.type === 'video' || md.type === 'gif') {
          const variants = dedupeVariants((md.variants || [])
            .filter((v) => v && v.content_type === 'video/mp4' && twimg(v.url))
            .map((v) => {
              const wh = v.url.match(/\/(\d+)x(\d+)\//)
              return { label: wh ? `${wh[2]}p` : 'فيديو',
                width: wh ? Number(wh[1]) : undefined,
                height: wh ? Number(wh[2]) : undefined, url: v.url }
            })).sort((a, b) => (b.height || 0) - (a.height || 0))
          if (!variants.length && twimg(md.url)) {
            variants.push({ label: md.height ? `${md.height}p` : 'فيديو',
              width: Number(md.width) || undefined,
              height: Number(md.height) || undefined, url: md.url })
          }
          if (variants.length) {
            items.push({ id: String(md.id || i), position: i, isVideo: true,
              thumbnailUrl: twimg(md.thumbnail_url), variants })
          }
        } else if (md.type === 'photo' && twimg(md.url)) {
          const orig = md.url.includes('?') ? md.url : md.url + '?name=orig'
          items.push({ id: String(md.id || i), position: i, isVideo: false,
            thumbnailUrl: md.url, variants: [{ label: 'أصلية', url: orig }] })
        }
      })
      if (items.length) {
        const dur = tweet.media.all.find((md) => md?.duration)?.duration
        return {
          platform: 'x',
          title: typeof tweet.text === 'string' ? tweet.text.slice(0, 300) : undefined,
          account: tweet.author?.screen_name ? '@' + tweet.author.screen_name : undefined,
          durationSeconds: dur ? Math.round(dur) : undefined,
          items,
        }
      }
    }
  }
  // 3) Public tweet page with desktop UA (proven in the Android app).
  const page = pageFallback && pageFallback.text.includes('twimg')
    ? pageFallback
    : await safeFetch(url, { headers: pageHeaders(UA_DESKTOP), suffixes: PLATFORM_FETCH_HOSTS.x, ctx, soft: true })
  if (page && page.status < 400) {
    const clean = unescapeHtml(page.text)
    const variants = dedupeVariants(
      [...clean.matchAll(/https:\/\/video\.twimg\.com\/[^"'\s\\]+\.mp4[^"'\s\\]*/g)].map((m) => {
        const wh = m[0].match(/\/(\d+)x(\d+)\//)
        return { label: wh ? `${wh[2]}p` : 'فيديو',
          width: wh ? Number(wh[1]) : undefined, height: wh ? Number(wh[2]) : undefined,
          url: m[0].replace(/\\+$/, '') }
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
  if (!page) throw networkErr(ctx, 'إكس') ||
    err(502, 'تعذر فتح رابط إكس. جرّب مرة تانية بعد شوية.', null, 'connection')
  throw err(422, 'تعذر استخراج وسائط من منشور إكس ده. تأكد إنه عام ومش محذوف وفيه فيديو أو صورة.', null, 'extraction_failed')
}

// ----------------------------------------------------------------- Pinterest

// Pinterest intermittently auth-gates the pin page for server IPs
// (redirect to /login/?auth_gate=1 with no media in the HTML), which
// broke sent/share pins even though they are public. The public widget
// endpoint below returns the same pin JSON without login, so it is the
// primary source whenever the pin id is known; page scraping stays as
// the fallback (it also covers story/idea pins the widget omits).
async function pinterestPinInfo(pinId, ctx) {
  const res = await safeFetch(
    `https://widgets.pinterest.com/v3/pidgets/pins/info/?pin_ids=${pinId}`,
    { headers: pageHeaders(UA_DESKTOP), suffixes: ['pinterest.com'], soft: true, ctx })
  if (!res || res.status >= 400) return null
  try {
    const data = JSON.parse(res.text)?.data?.[0]
    return data && String(data.id) === String(pinId) ? data : null
  } catch { return null }
}

// Story/Idea pins carry no top-level `videos` (it is null and
// is_video is false — proven 2026-12-20 on pin 966022188855082513,
// pin.it/4YqfZNwKX, which analysed as a still image). Their mp4s live
// under story_pin_data.pages[].blocks[] (video_data / video), and
// video_data.video_list nests each rendition one level deeper
// (V_720P: { V_720P: {url…}, V_HLSV4: {url…} }). Collect every
// video_list in the payload and flatten nested renditions.
function pinterestVideoLists(info) {
  const lists = [info.videos?.video_list, info.video?.video_list]
  for (const page of info.story_pin_data?.pages || []) {
    lists.push(page?.video?.video_list)
    for (const block of page?.blocks || []) {
      lists.push(block?.video_data?.video_list, block?.video?.video_list,
        block?.video_data_v2?.video_list)
    }
  }
  return lists.filter((l) => l && typeof l === 'object')
}

function pinterestMp4s(info) {
  const out = []
  const walk = (key, v, depth) => {
    if (!v || typeof v !== 'object' || depth > 3) return
    if (typeof v.url === 'string' && v.url.includes('.mp4')) {
      out.push({ key, url: v.url, width: Number(v.width) || 0,
        height: Number(v.height) || 0, duration: Number(v.duration) || 0,
        thumbnail: httpsOnly(v.thumbnail),
        codec: codecName(v.codec || v.mimeType || v.mime_type) })
      return
    }
    for (const [k, child] of Object.entries(v)) walk(k, child, depth + 1)
  }
  for (const list of pinterestVideoLists(info)) {
    for (const [k, v] of Object.entries(list)) walk(k, v, 0)
  }
  return out
}

function pinterestResultFromInfo(info) {
  const title = unescapeHtml(String(info.description || '')).trim() || undefined
  const img564 = httpsOnly(info.images?.['564x']?.url)
  const cover = img564 ? img564.replace('/564x/', '/originals/') : undefined
  const thumb = img564 ? img564.replace('/564x/', '/736x/') : undefined
  // Group renditions by video signature so a multi-page Idea pin
  // yields one item per distinct video, not one per rendition.
  const groups = new Map()
  for (const v of pinterestMp4s(info)) {
    const sig = v.url.match(/([0-9a-f]{32})/)?.[1] || v.url
    if (!groups.has(sig)) groups.set(sig, [])
    if (!groups.get(sig).some((x) => x.url === v.url)) groups.get(sig).push(v)
  }
  if (groups.size) {
    const items = []
    let totalDurMs = 0
    for (const mp4s of groups.values()) {
      const videoVariants = []
      // expMp4 serves the standard width ladder up to the largest listed.
      const exp = mp4s.map((v) => v.url.match(
        /https:\/\/v1\.pinimg\.com\/videos\/iht\/expMp4\/((?:[0-9a-f]{2}\/){3}[0-9a-f]{32})_(\d+)w\.mp4/))
        .find(Boolean)
      if (exp) {
        // Ladder is bounded by the expMp4 file width itself, not the
        // source width in metadata (1080 source, 720w file): widths
        // above the listed file may not exist on the CDN.
        const expW = Number(exp[2])
        const widths = [...new Set([expW, 720, 540, 360, 240]
          .filter((x) => x <= expW))].sort((a, b) => b - a)
        for (const w of widths) {
          // expMp4 ladder is keyed by WIDTH (…_720w.mp4) and is the
          // H.264+AAC progressive encode; the height is not stated by
          // the URL, so it is left unknown instead of storing width
          // in the height field.
          videoVariants.push({ label: `${w}w`, width: w, codec: 'H.264',
            url: `https://v1.pinimg.com/videos/iht/expMp4/${exp[1]}_${w}w.mp4` })
        }
      } else {
        for (const v of mp4s) {
          const keyP = Number(v.key.match(/V_(\d+)P/)?.[1]) || 0
          const h = v.height || keyP
          videoVariants.push({
            label: h ? `${h}p` : (v.width ? `${v.width}w` : 'فيديو'),
            width: v.width || undefined, height: h || undefined,
            ...(v.codec ? { codec: v.codec } : {}), url: v.url })
        }
      }
      totalDurMs += Math.max(...mp4s.map((v) => v.duration))
      items.push({ id: String(items.length), position: items.length,
        isVideo: true,
        thumbnailUrl: mp4s.find((v) => v.thumbnail)?.thumbnail || thumb,
        variants: dedupeVariants(videoVariants).sort((a, b) =>
          (b.height || b.width || 0) - (a.height || a.width || 0)) })
    }
    if (cover) {
      items.push({ id: String(items.length), position: items.length,
        isVideo: false, thumbnailUrl: thumb,
        variants: [{ label: 'صورة الغلاف', url: cover }] })
    }
    return { platform: 'pinterest', title, items,
      durationSeconds: totalDurMs ? Math.round(totalDurMs / 1000) : undefined }
  }
  if (cover) {
    return { platform: 'pinterest', title, items: [
      { id: '0', position: 0, isVideo: false, thumbnailUrl: thumb,
        variants: [{ label: 'أصلية', url: cover }] }] }
  }
  return null
}

function parsePinterestPage(html) {
  const clean = unescapeHtml(html)
  const title = meta(html, 'og:title') ||
    clean.match(/"title"\s*:\s*"([^"]{3,200}?)"/)?.[1]
  const ogImage = httpsOnly(meta(html, 'og:image'))
  // Video pins: video_list entries "V_720P":{"url":"https://...mp4",...}
  const videoVariants = []
  for (const m of clean.matchAll(/"V_(\d+)P"\s*:\s*\{[^}]*?"url"\s*:\s*"(https:\/\/[^"]+\.mp4[^"]*)"/g)) {
    videoVariants.push({ label: `${m[1]}p`, height: Number(m[1]), url: m[2] })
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
        videoVariants.push({ label: `${w}w`, width: w, codec: 'H.264',
          url: `https://v1.pinimg.com/videos/iht/expMp4/${main.path}_${w}w.mp4` })
      }
    }
  }
  if (!videoVariants.length) {
    const anyMp4 = clean.match(/https:\/\/(?:v1\.pinimg\.com|i\.pinimg\.com)\/videos\/[^"'\s]+\.mp4[^"'\s]*/)?.[0]
    if (anyMp4) {
      videoVariants.push({ label: 'فيديو', url: anyMp4 }) // codec unknown
    }
  }
  if (videoVariants.length) {
    const items = [
      { id: '0', position: 0, isVideo: true, thumbnailUrl: ogImage,
        variants: dedupeVariants(videoVariants).sort((a, b) =>
          (b.height || b.width || 0) - (a.height || a.width || 0)) }]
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
  return null
}

async function extractPinterest(url, ctx) {
  // Normalize share/feedback links to the canonical pin page.
  let pinId = String(url).match(/\/pin\/(\d+)/)?.[1]
  let page = null
  if (!pinId) {
    // pin.it short link: resolve it; the pin id may only appear in the
    // final URL (or in the auth-gate login redirect's `next` parameter).
    page = await safeFetch(url, {
      headers: pageHeaders(UA_DESKTOP), suffixes: PLATFORM_FETCH_HOSTS.pinterest, ctx, soft: true })
    if (page) {
      let final = page.finalUrl || ''
      try { final = decodeURIComponent(final) } catch { /* malformed % escape: use raw URL */ }
      pinId = final.match(/\/pin\/(\d+)/)?.[1]
    }
  }
  if (pinId) {
    const info = await pinterestPinInfo(pinId, ctx)
    const fromInfo = info && pinterestResultFromInfo(info)
    if (fromInfo) return fromInfo
  }
  if (!page) {
    const target = pinId ? `https://www.pinterest.com/pin/${pinId}/` : url
    page = await safeFetch(target, {
      headers: pageHeaders(UA_DESKTOP), suffixes: PLATFORM_FETCH_HOSTS.pinterest, ctx, soft: true })
  }
  if (!page) throw networkErr(ctx, 'بينترست') ||
    err(502, 'تعذر فتح رابط بينترست. جرّب مرة تانية بعد شوية.', null, 'connection')
  if (page.status >= 400) {
    throw err(502, 'تعذر فتح رابط بينترست. ممكن يكون الـ Pin خاص أو اتحذف، أو بينترست حاجبة الطلب مؤقتًا.', null, 'platform_refused')
  }
  const parsed = parsePinterestPage(page.text)
  if (parsed) return parsed
  const gated = /auth_gate|\/(login|signup)\//.test(page.finalUrl || '')
  throw err(422, gated
    ? 'بينترست حاجبة خادم الموقع عن الـ Pin ده مؤقتًا رغم إنه عام. جرّب مرة تانية بعد شوية أو استخدم التطبيق.'
    : 'تعذر استخراج وسائط من الـ Pin ده. تأكد إنه عام ومتاح وجرّب تاني.',
    null, gated ? 'authentication_required' : 'extraction_failed')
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

// TikTok answers region-restricted videos with HTTP 200 and NO
// itemStruct: the rehydration JSON carries only a status block
// (mobile: webapp.reflow.video.detail {statusCode:10231}, desktop:
// webapp.video-detail {statusCode:10231,
// statusMsg:"cross_border_violation"} — proven live 2026-12-17 on
// @.music.live10/video/7717451089615916294; oEmbed still answered,
// so the video exists and is public, just not served to the
// server's region). Reading item.author on the null item used to
// crash the analyse handler into a generic 500.
function parseTikTokStatus(html) {
  const scriptMatch = html.match(
    /<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/)
  if (!scriptMatch) return null
  try {
    const scope = JSON.parse(scriptMatch[1])?.__DEFAULT_SCOPE__ || {}
    const detail = scope['webapp.reflow.video.detail'] || scope['webapp.video-detail']
    if (!detail || typeof detail !== 'object') return null
    return {
      code: Number(detail.statusCode) || 0,
      msg: typeof detail.statusMsg === 'string' ? detail.statusMsg
        : typeof detail.statusMessage === 'string' ? detail.statusMessage : '',
    }
  } catch { return null }
}

async function extractTikTok(url, ctx) {
  const page = await safeFetch(url, {
    headers: { ...pageHeaders(UA_MOBILE), Referer: 'https://www.tiktok.com/' },
    suffixes: PLATFORM_FETCH_HOSTS.tiktok, ctx, soft: true })
  if (!page) throw networkErr(ctx, 'تيك توك') ||
    err(502, 'تعذر فتح رابط تيك توك. جرّب مرة تانية بعد شوية.', null, 'connection')
  if (page.status >= 400) {
    throw err(502, 'تعذر فتح رابط تيك توك. ممكن يكون الفيديو خاص أو اتحذف.', null, 'content_private')
  }
  const item = parseTikTokItem(page.text)
  if (!item) {
    const status = parseTikTokStatus(page.text)
    if (status && (status.code === 10231 || status.msg === 'cross_border_violation')) {
      throw err(422,
        'تيك توك مقيّد الفيديو ده جغرافيًا، فمش متاح لخادم الموقع رغم إنه عام. جرّب تنزيله من تطبيق Vidoza على موبايلك.',
        null, 'region_restricted')
    }
    throw err(422,
      'تعذر استخراج وسائط فيديو تيك توك ده. ممكن يكون خاص أو اتحذف أو مقيّد. تأكد إنه عام وجرّب تاني أو استخدم التطبيق.',
      null, 'extraction_failed')
  }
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
  const pushVariant = (u, label, sizeBytes, sizeEstimated, codec) => {
    if (!httpsOnly(u)) return
    variants.push({
      label, width: video.width || undefined, height: video.height || undefined,
      // bitrateInfo gears mix H.264/HEVC; only playAddrH264 is known.
      ...(codec ? { codec } : {}),
      ...(sizeBytes ? { sizeBytes, sizeEstimated: !!sizeEstimated } : {}),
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
  pushVariant(video.playAddrH264, 'H.264', 0, false, 'H.264')
  const finalVariants = dedupeVariants(variants)
  if (!finalVariants.length) {
    throw err(422, 'تعذر استخراج رابط فيديو تيك توك ده. تأكد إنه عام وجرّب تاني.', null, 'extraction_failed')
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

async function extractYouTube(url, ctx) {
  const videoId = youtubeId(url)
  if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
    throw err(400, 'الرابط المدخل مش رابط فيديو يوتيوب صالح.', null, 'invalid_link')
  }
  // Datacenter egress IPs are flagged intermittently: the same public
  // video can hit the LOGIN_REQUIRED bot wall on one request and pass
  // on the next. Retry the whole chain with a FRESH watch page (new
  // visitorData session) before giving up — proven intermittent on a
  // public Shorts link 2026-12-13.
  const reasons = []
  for (let round = 0; round < 6; round++) {
    const attempt = await tryYouTubeOnce(videoId, round, ctx)
    if (attempt.result) return attempt.result
    if (attempt.reason) reasons.push(attempt.reason)
  }
  const allReasons = reasons.join(' | ')
  // oEmbed answers for public videos even when the player clients are
  // bot-walled, so it separates "public but server blocked" from a
  // truly private/removed video.
  const oembed = await safeFetch(
    `https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + videoId)}&format=json`,
    { headers: pageHeaders(UA_DESKTOP), suffixes: PLATFORM_FETCH_HOSTS.youtube, ctx, soft: true })
  const isPublic = !!oembed && oembed.status === 200
  if (!isPublic && ctx && ctx.lastNetworkError &&
      reasons.every((r) => /network|HTTP network|شبكة/.test(r))) {
    throw networkErr(ctx, 'يوتيوب')
  }
  const botWall = isPublic || /sign in|login|bot/i.test(allReasons)
  const restricted = !botWall && /private|age|unavailable|not available|removed/i.test(allReasons)
  throw err(422, botWall
    ? 'يوتيوب حاجب خادم الموقع مؤقتًا (فحص تسجيل دخول على مراكز البيانات) رغم إن الفيديو عام. جرّب مرة تانية بعد شوية أو استخدم التطبيق.'
    : restricted
      ? 'الفيديو ده خاص أو مقيّد بالعمر أو غير متاح علنًا من غير تسجيل دخول. جرّب فيديو عام تاني أو استخدم التطبيق.'
      : 'تعذر استخراج روابط فيديو يوتيوب ده حاليًا. جرّب مرة تانية أو استخدم التطبيق.',
    null, botWall ? 'authentication_required'
      : restricted ? 'content_private' : 'extraction_failed')
}

async function tryYouTubeOnce(videoId, round = 0, ctx) {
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
      suffixes: PLATFORM_FETCH_HOSTS.youtube, ctx, soft: true })
  if (!page || page.status >= 400) {
    page = await safeFetch(
      `https://www.youtube.com/watch?v=${videoId}&hl=${hl}&gl=${gl}&persist_gl=1`,
      { headers: { ...pageHeaders(UA_MOBILE), Cookie: consentCookie },
        suffixes: PLATFORM_FETCH_HOSTS.youtube, ctx, soft: true })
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
        suffixes: PLATFORM_FETCH_HOSTS.youtube, ctx, soft: true })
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

// Proven 2026-12-20 on snapchat.com/t/fHFx3Gvc (story share landing on
// a public profile): the page still lists Spotlight videos whose
// SpotlightSharing rendition on cf-st.sc-cdn.net answers 404, so
// analysis presented items whose download then failed 502. A HEAD
// check drops only definitively dead (404/410) media; network errors
// and other statuses keep the item (download stays the honest judge).
async function snapchatMediaAlive(mediaUrl, ctx) {
  const r = await safeFetch(mediaUrl, {
    method: 'HEAD', headers: pageHeaders(UA_DESKTOP),
    suffixes: PLATFORM_FETCH_HOSTS.snapchat, ctx, soft: true, timeoutMs: 4000 })
  return !(r && (r.status === 404 || r.status === 410))
}

async function extractSnapchat(url, ctx) {
  const page = await safeFetch(url, {
    headers: pageHeaders(UA_DESKTOP), suffixes: PLATFORM_FETCH_HOSTS.snapchat, ctx, soft: true })
  if (!page) throw networkErr(ctx, 'سناب شات') ||
    err(502, 'تعذر الاتصال بسناب شات. تأكد من الاتصال وجرّب تاني.', null, 'connection')
  // Snapchat's payload is escaped JSON inside the flight data
  // (\"rawSnapId\":\"...\"), so unescape quotes before matching.
  const html = unescapeHtml(page.text).replace(/\\"/g, '"')
  const spotlightId = page.finalUrl.match(/\/spotlight\/([A-Za-z0-9_-]+)/)?.[1] ||
    url.match(/\/spotlight\/([A-Za-z0-9_-]+)/)?.[1]
  if (spotlightId) {
    if (html.includes('data-resolved="unavailable"')) {
      throw err(422, 'فيديو Spotlight ده مش متاح علنًا — ممكن يكون اتحذف أو بقى خاص. جرّب رابط Spotlight عام تاني.', null, 'content_deleted')
    }
    const idx = html.indexOf(`"rawSnapId":"${spotlightId}"`)
    if (idx < 0) {
      throw err(422, 'فيديو Spotlight ده مش متاح علنًا من غير تسجيل دخول. جرّب رابط Spotlight عام تاني.', null, 'authentication_required')
    }
    const window_ = html.slice(Math.max(0, idx - 300), idx + 4000)
    const field = (name) => window_.match(new RegExp(`"${name}"\\s*:\\s*"([^"]*)"`))?.[1]
    const videoUrl = httpsOnly(field('videoUrl'))
    if (!videoUrl) {
      throw err(422, 'فيديو Spotlight ده مش متاح علنًا من غير تسجيل دخول (سناب شات مخبي رابط الفيديو). جرّب رابط تاني أو استخدم التطبيق.', null, 'authentication_required')
    }
    if (!(await snapchatMediaAlive(videoUrl, ctx))) {
      throw err(422, 'فيديو Spotlight ده مش متاح علنًا — ممكن يكون اتحذف أو بقى خاص. جرّب رابط Spotlight عام تاني.', null, 'content_deleted')
    }
    const username = field('postingUsername')
    // Snapchat emits the literal "$undefined" when there is no caption.
    const caption = field('caption')
    return {
      platform: 'snapchat',
      title: caption && !['$undefined', 'undefined', 'null'].includes(caption.trim().toLowerCase())
        ? caption : undefined,
      account: username ? '@' + username : undefined,
      items: [{ id: spotlightId, position: 0, isVideo: true,
        thumbnailUrl: httpsOnly(field('posterUrl')), variants: [{ label: 'فيديو', url: videoUrl }] }],
    }
  }
  // Public profile: spotlight videos + story/highlight sequence items,
  // merged in page order.
  const found = []
  for (const m of html.matchAll(/"videoUrl"\s*:\s*"(https:\/\/[^"]+)"/g)) {
    found.push({ offset: m.index, url: m[1], isVideo: true, spotlight: true })
  }
  for (const m of html.matchAll(/"kind"\s*:\s*"(video|image)"[^}]*?"src"\s*:\s*"(https:\/\/[^"]+)"/g)) {
    found.push({ offset: m.index, url: m[2], isVideo: m[1] !== 'image', spotlight: false })
  }
  // posterUrl belongs to the Spotlight video objects, in their order —
  // assigning posters by overall item index shifted every thumbnail by
  // one whenever a story item came first (proven on the same link).
  const posters = [...html.matchAll(/"posterUrl"\s*:\s*"(https:\/\/[^"]+)"/g)].map((m) => m[1])
  let posterIdx = 0
  for (const f of found.filter((x) => x.spotlight).sort((a, b) => a.offset - b.offset)) {
    f.thumbnailUrl = posters[posterIdx++]
  }
  const deduped = [...new Map(
    found.sort((a, b) => a.offset - b.offset).map((f) => [f.url, f])).values()]
  // Drop Spotlight items whose media is definitively dead (404/410)
  // before the 50-item cap, so live story items fill their place.
  // Bounded: at most 24 HEAD checks, in parallel; any beyond that are
  // kept unvalidated rather than silently hidden.
  const toCheck = deduped.filter((f) => f.spotlight).slice(0, 24)
  const alive = await Promise.all(toCheck.map((f) => snapchatMediaAlive(f.url, ctx)))
  const dead = new Set(toCheck.filter((_, i) => !alive[i]).map((f) => f.url))
  const ordered = deduped.filter((f) => !dead.has(f.url)).slice(0, 50)
  if (!ordered.length) {
    throw err(422, page.status === 404
      ? 'رابط سناب شات ده مش متاح علنًا من غير تسجيل دخول (القصص خاصة بأصحابها). جرّب رابط Spotlight أو بروفايل عام.'
      : 'تعذر استخراج وسائط من سناب شات. تأكد إن المحتوى عام وجرّب رابط Spotlight أو بروفايل عام.',
      null, page.status === 404 ? 'unsupported_content' : 'extraction_failed')
  }
  const username = html.match(/data-testid="user-profile-handle"[^>]*>([^<]+)</)?.[1]?.trim() ||
    page.finalUrl.match(/\/@([^/]+)/)?.[1] || page.finalUrl.match(/\/add\/([^/]+)/)?.[1]
  return {
    platform: 'snapchat',
    title: username ? `Snapchat — @${username.replace(/^@/, '')}` : 'Snapchat',
    account: username ? (username.startsWith('@') ? username : '@' + username) : undefined,
    items: ordered.map((f, i) => ({
      id: String(i), position: i, isVideo: f.isVideo,
      thumbnailUrl: f.thumbnailUrl || (f.isVideo ? undefined : f.url),
      variants: [{ label: f.isVideo ? 'فيديو' : 'صورة', url: f.url }],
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

// SEC-W01 signed download authorization. The analyse response carries a
// per-media-URL token `exp.hmacHex` where the HMAC (server secret from
// env DOWNLOAD_SIGNING_SECRET, never in code/frontend) binds the exact
// media URL + platform + expiry. Reusable until expiry so Range and
// preview keep working; tampering with u/platform/exp fails.
async function hmacTextHex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
function downloadSecret(env) {
  const secret = env && env.DOWNLOAD_SIGNING_SECRET
  return typeof secret === 'string' && secret.length >= 32 ? secret : null
}
async function signDownloadUrl(env, platform, mediaUrl, nowMs = Date.now()) {
  const secret = downloadSecret(env)
  if (!secret) return null
  const exp = Math.floor(nowMs / 1000) + DOWNLOAD_SIG_TTL_S
  const sig = await hmacTextHex(secret, `v1\n${platform}\n${exp}\n${mediaUrl}`)
  return `${exp}.${sig}`
}
async function verifyDownloadSig(env, platform, mediaUrl, token, nowMs = Date.now()) {
  const secret = downloadSecret(env)
  if (!secret) throw err(503, 'خدمة التحميل مش مهيأة دلوقتي. جرّب بعد شوية أو استخدم التطبيق.', null, 'configuration_error', false)
  const m = typeof token === 'string' && token.match(/^(\d{10})\.([0-9a-f]{64})$/)
  if (!m) throw err(403, 'رابط التحميل مش مصرح. حلّل الرابط من جديد وجرّب التحميل من النتيجة.')
  const exp = Number(m[1])
  if (exp * 1000 < nowMs) {
    throw err(403, 'رابط التحميل انتهت صلاحيته. حلّل الرابط من جديد وجرّب تاني.')
  }
  const expected = await hmacTextHex(secret, `v1\n${platform}\n${exp}\n${mediaUrl}`)
  if (!timingSafeEqual(expected, m[2])) {
    throw err(403, 'رابط التحميل مش مصرح. حلّل الرابط من جديد وجرّب التحميل من النتيجة.')
  }
}
/** Sign every variant url/audioUrl in an analysis result (in place). */
async function signAnalysisResult(env, result) {
  if (!downloadSecret(env)) {
    throw err(503, 'خدمة التحميل مش مهيأة دلوقتي. جرّب بعد شوية أو استخدم التطبيق.', null, 'configuration_error', false)
  }
  for (const item of result.items || []) {
    for (const v of item.variants || []) {
      if (v.url) v.sig = await signDownloadUrl(env, result.platform, v.url)
      if (v.audioUrl) v.audioSig = await signDownloadUrl(env, result.platform, v.audioUrl)
    }
  }
  return result
}

// SEC-W02 actual streaming cap: counts real bytes delivered, aborts the
// upstream fetch past the cap / overall deadline / inactivity limit,
// bounded memory (chunk-at-a-time, no buffering of the whole file).
function cappedDownloadStream(upstreamBody, controller,
  { maxBytes, deadlineMs, inactivityMs, onError }) {
  const reader = upstreamBody.getReader()
  let delivered = 0
  let errorReported = false
  const startedAt = Date.now()
  let lastChunkAt = startedAt
  // Phase 5A: report a mid-stream transfer failure exactly once (never
  // on downstream cancel) so health/diagnostics see it. The callback
  // receives only a fixed code + elapsed ms — no URL or file data.
  const reportError = (code) => {
    if (errorReported || typeof onError !== 'function') return
    errorReported = true
    try { onError(code, Date.now() - startedAt) } catch { /* ignore */ }
  }
  const stopUpstream = async () => {
    try { controller.abort() } catch { /* ignore */ }
    try { await reader.cancel() } catch { /* ignore */ }
  }
  return new ReadableStream({
    async pull(out) {
      const now = Date.now()
      const wait = Math.min(
        deadlineMs - (now - startedAt),
        inactivityMs - (now - lastChunkAt))
      if (wait <= 0) { reportError('timeout'); await stopUpstream(); out.error(new Error('download stream timeout')); return }
      let timer
      try {
        const { done, value } = await Promise.race([
          reader.read(),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('download stream timeout')), wait) }),
        ])
        clearTimeout(timer)
        if (done) { out.close(); return }
        delivered += value.byteLength
        lastChunkAt = Date.now()
        if (delivered > maxBytes) {
          reportError('storage')
          await stopUpstream()
          out.error(new Error('download exceeds size cap'))
          return
        }
        out.enqueue(value)
      } catch (e) {
        clearTimeout(timer)
        reportError(/timeout/.test(e?.message || '') ? 'timeout' : 'transfer_failed')
        await stopUpstream()
        out.error(e)
      }
    },
    async cancel() { await stopUpstream() },
  })
}

async function handleDownload(request, env, ctx, countDownload) {
  const params = new URL(request.url).searchParams
  const target = params.get('u') || ''
  const platform = (params.get('platform') || '').toLowerCase()
  if (!PLATFORM_HOSTS[platform]) throw err(400, 'المنصة مش معروفة.')
  await verifyDownloadSig(env, platform, target, params.get('sig'))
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
  // Pinterest: some pins have no servable /originals/ image (Akamai
  // 403, proven 2026-12-20 on pin.it/2cQTvzoc0) while the same image
  // serves fine at /1200x/ and /736x/. Fall back down the size ladder
  // for the exact signed image only.
  if (platform === 'pinterest' && url.hostname === 'i.pinimg.com' &&
      url.pathname.startsWith('/originals/')) {
    for (const size of ['1200x', '736x']) {
      const fallback = new URL(url)
      fallback.pathname = url.pathname.replace('/originals/', `/${size}/`)
      candidates.push(fallback)
    }
  }
  if (platform === 'tiktok') {
    const src = params.get('src')
    if (src) {
      const srcUrl = validateFetchUrl(src, PLATFORM_HOSTS.tiktok,
        'رابط مصدر تيك توك مش صالح.')
      const page = await safeFetch(srcUrl.toString(), {
        headers: { ...pageHeaders(UA_MOBILE), Referer: 'https://www.tiktok.com/' },
        suffixes: PLATFORM_HOSTS.tiktok, soft: true })
      if (page?.cookies?.length) headers.Cookie = page.cookies.join('; ')
      const fresh = page ? parseTikTokItem(page.text)?.video : null
      for (const u of [fresh?.playAddr, fresh?.downloadAddr, fresh?.playAddrH264]) {
        if (httpsOnly(u)) {
          try { candidates.push(validateFetchUrl(u, CDN_SUFFIXES, '')) } catch { /* skip */ }
        }
      }
    } else {
      const session = await safeFetch('https://www.tiktok.com/', {
        headers: pageHeaders(UA_MOBILE), suffixes: PLATFORM_HOSTS.tiktok,
        cap: 64 * 1024, soft: true })
      if (session?.cookies?.length) headers.Cookie = session.cookies.join('; ')
    }
  }

  let response = null
  let streamController = null
  for (const candidate of candidates) {
    url = candidate
    // Fresh controller per candidate: a header timeout on one candidate
    // must not abort the fallback candidates that follow it.
    streamController = new AbortController()
    response = await fetchCandidate(streamController)
    if (response && (response.status === 200 || response.status === 206)) break
    try { await response?.body?.cancel() } catch { /* ignore */ }
  }

  async function fetchCandidate(streamController) {
  let response = null
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = streamController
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
      if (hop === MAX_REDIRECTS) throw err(502, 'رابط الوسائط بيحوّل كتير.', null, 'transfer_failed')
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
      : 'تعذر تحميل الملف من المنصة. حلّل الرابط من جديد وجرّب تاني.',
      null, response?.status === 403 || response?.status === 410
        ? 'platform_refused' : 'transfer_failed')
  }
  const contentType = response.headers.get('content-type') || ''
  if (!/^(video|image|audio)\//.test(contentType) &&
      !contentType.startsWith('application/octet-stream')) {
    try { await response.body?.cancel() } catch { /* ignore */ }
    throw err(502, 'المنصة رجّعت محتوى مش ملف وسائط، فمش هنزّله.', null, 'transfer_failed')
  }
  const contentRange = response.headers.get('content-range')
  const totalFromRange = contentRange?.match(/\/(\d+)$/)?.[1]
  const declared = Number(totalFromRange || response.headers.get('content-length')) || 0
  const maxBytes = envInt(env, 'VIDOZA_DOWNLOAD_MAX_BYTES',
    DOWNLOAD_MAX_BYTES, 1024, DOWNLOAD_MAX_BYTES)
  if (declared > maxBytes) {
    try { await response.body?.cancel() } catch { /* ignore */ }
    throw err(413, 'الملف أكبر من الحد المسموح للتحميل من الموقع (500MB). استخدم التطبيق للملفات الكبيرة.', null, 'storage')
  }
  const filename = sanitiseFilename(params.get('name'), contentType)
  const out = new Headers()
  out.set('Content-Type', contentType)
  const disposition = params.get('inline') === '1' ? 'inline' : 'attachment'
  out.set('Content-Disposition',
    `${disposition}; filename="${filename.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename)}`)
  out.set('Cache-Control', 'no-store')
  out.set('X-Content-Type-Options', 'nosniff')
  out.set('X-Request-Id', newRequestId())
  for (const h of ['content-length', 'content-range', 'accept-ranges']) {
    const v = response.headers.get(h)
    if (v) out.set(h, v)
  }
  if (!out.has('accept-ranges')) out.set('Accept-Ranges', 'bytes')
  const origin = corsOrigin(request)
  if (origin) { out.set('Access-Control-Allow-Origin', origin); out.set('Vary', 'Origin') }
  const body = response.body
    ? cappedDownloadStream(response.body, streamController, {
        maxBytes,
        deadlineMs: envInt(env, 'VIDOZA_DOWNLOAD_DEADLINE_MS',
          DOWNLOAD_DEADLINE_MS, 100, DOWNLOAD_DEADLINE_MS),
        inactivityMs: envInt(env, 'VIDOZA_DOWNLOAD_INACTIVITY_MS',
          DOWNLOAD_INACTIVITY_MS, 100, DOWNLOAD_INACTIVITY_MS),
        // Mid-stream failure: health + diagnostic log only; the daily
        // download counter already counted this download's start, so
        // it must not be counted twice (countDaily: false).
        onError: countDownload
          ? (code, elapsedMs) => recordStat(env, ctx, platform, 'download',
              false, code, 'web', { latencyMs: elapsedMs, countDaily: false })
          : undefined,
      })
    : null
  return new Response(body, { status: response.status, headers: out })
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
// (Vidoza-v1.0-vc31.apk), so /releases/latest/download/<name> cannot be
// used; the GitHub API tells us the current asset name. The lookup is
// cached briefly (in-isolate + Cache-Control) to respect GitHub's
// unauthenticated rate limits, and any API failure falls back to the last
// known release so the button never breaks.
const LATEST_APP_FALLBACK =
  'https://github.com/VANTOMxDev/Vidoza-Web/releases/download/v1.0-vc31/Vidoza-v1.0-vc31.apk'
const LATEST_APP_CACHE_MS = 20 * 60 * 1000
let latestAppCache = { url: null, at: 0, ttl: 0 }

async function latestAppUrl(env) {
  const now = Date.now()
  if (latestAppCache.url && now - latestAppCache.at < latestAppCache.ttl) {
    return latestAppCache.url
  }
  let url = null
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
      if (asset) {
        url = asset.browser_download_url
        ttl = LATEST_APP_CACHE_MS
        // Persist last-known-good so a later GitHub API failure (rate
        // limit) never sends visitors to a stale release.
        const db = dbOf(env)
        if (db && await d1WritesAllowed(env)) {
          try { await storePut(db, 'latestApp', url) } catch { /* best effort */ }
        }
      }
    }
  } catch { /* fall through to last-known-good */ }
  if (!url) {
    const db = dbOf(env)
    if (db) {
      try {
        const saved = await storeGet(db, 'latestApp')
        if (saved && saved.startsWith('https://github.com/')) url = saved
      } catch { /* ignore */ }
    }
  }
  if (!url) url = LATEST_APP_FALLBACK
  latestAppCache = { url, at: now, ttl }
  return url
}

async function handleLatestApp(env) {
  const url = await latestAppUrl(env)
  return new Response(null, {
    status: 302,
    headers: {
      Location: url,
      'Cache-Control': 'public, max-age=600, s-maxage=600',
      'X-Request-Id': newRequestId(),
    },
  })
}


// ------------------------------------------------------- admin dashboard
//
// Private content dashboard at /admin (static page, noindex, unlinked).
// Storage: Cloudflare D1 database bound as CONTENT_DB — one JSON content
// document plus auth/session/backup keys. No Supabase, no visitor data.
//   GET  /api/content          public overrides ({} when unset -> defaults)
//   GET  /api/admin/state      {setupRequired, authed, csrf?}
//   POST /api/admin/setup      first run only: set the admin password
//   POST /api/admin/login      {password} -> signed session cookie
//   POST /api/admin/logout
//   GET  /api/admin/content    authed: {content, defaults, backups}
//   POST /api/admin/content    authed+CSRF: validate, backup, save
//   POST /api/admin/restore    authed+CSRF: {backupId}
//   GET  /api/app-announcement public: {enabled:false} or the live notice
//   GET  /api/admin/app-announcement  authed: current notice state
//   POST /api/admin/app-announcement  authed+CSRF: send (new id) / toggle
//   GET  /api/admin/stats?days=7|30   authed: aggregate stats + status
//   GET  /api/admin/security          authed: sessions + failed logins
//   POST /api/admin/security/change-password  authed+CSRF
//   POST /api/admin/security/sessions/close   authed+CSRF
//   GET  /api/admin/seo               authed: SEO overrides + defaults
//   POST /api/admin/seo               authed+CSRF: save SEO overrides
//   GET  /api/admin/maintenance       authed: maintenance mode state
//   POST /api/admin/maintenance       authed+CSRF: toggle + message
//   GET  /api/admin/alerts            authed: unified alerts center + threshold
//   POST /api/admin/alerts/action     authed+CSRF: read/clear (soft dismiss)
//   POST /api/admin/alerts/config     authed+CSRF: failure threshold
//   POST /api/admin/export            authed+CSRF: content export JSON
//   POST /api/admin/import            authed+CSRF: preview / import JSON
//   GET  /api/admin/changelog         authed: admin change log (no secrets)
//   GET  /api/admin/diagnostics       authed: last system diagnostics report
//   POST /api/admin/diagnostics       authed+CSRF: run diagnostics now
// Maintenance mode (off by default): public pages serve a 503
// maintenance page and analyse/download pause with an honest error,
// while /admin + admin APIs, /api/content, /api/app-announcement and
// /api/latest-app keep working so the owner can turn it off and app
// users still get notices/updates. Alerts are in-dashboard only (no
// external channel chosen yet): a platform failing N times in a row
// opens an alert that auto-resolves on its next success.
// Announcement bar scheduling: content.announcement may carry startAt /
// endAt (epoch ms, entered as Africa/Cairo wall time in the dashboard);
// /api/content evaluates the window server-side and returns the effective
// enabled flag, so no client clock or cron is involved. SEO overrides
// (per-page title/description) live under their own D1 key and are applied
// server-side to the served HTML; unedited pages are served byte-identical.
// Password is stored only as a salted, versioned PBKDF2 hash record
// in D1 (v2 chained format; see parsePasswordKdf). Sessions
// are random ids in D1 with an HMAC-signed cookie (HttpOnly, Secure,
// SameSite=Strict, 12h). Editable texts are plain text only; the site
// renders them escaped (React / worker escaping), links are https-only.
// (D1, not KV: auth/session reads must be strongly consistent.)
// If the D1 binding is missing the public site is unaffected (defaults)
// and admin endpoints answer 503.

const CONTENT_DEFAULTS = /*DEFAULTS:START*/
{
  "announcement": {
    "enabled": false,
    "text": "",
    "url": "",
    "startAt": null,
    "endAt": null
  },
  "home": {
    "appDesc": "الزر العائم، التقاط الحافظة، مدير تنزيلات بيستعيد مهامه، معاينة بصوت، وتنزيل فعلي من المنصات الثمانية. الموقع بيحلل وبينزّل من المتصفح، والتطبيق بيضيف الزر العائم ومدير التنزيلات ودمج الصوت تلقائيًا.",
    "appTitle": "التجربة الكاملة في تطبيق أندرويد",
    "faq": [
      {
        "a": "أيوه، الموقع مربوط بمحرك استخراج: الصق الرابط، اختر الجودة ونوع التنزيل، ونزّل. بعض المنصات ممكن تحجب خادم الموقع أحيانًا، وساعتها التطبيق هو البديل الأقوى.",
        "q": "الموقع بينزّل فعلًا؟"
      },
      {
        "a": "لا. المحتوى العام بس، ومفيش طلب كلمة سر أو حساب في أي خطوة.",
        "q": "محتاج أسجل دخول؟"
      },
      {
        "a": "إنستجرام، فيسبوك، إكس، بينترست، ثريدز، تيك توك، يوتيوب، وسناب شات.",
        "q": "إيه المنصات المدعومة؟"
      },
      {
        "a": "مفيش تخزين دائم عندنا لا لسجل ولا لملفات، توفيرًا للمساحة. سجل الروابط مؤقت في جلستك بس وبيتمسح تلقائيًا أول ما تقفل الصفحة.",
        "q": "بياناتي بتتخزن فين؟"
      },
      {
        "a": "أيوه، اختر «صوت فقط» وهينزل ملف MP3 بيتحوّل في متصفحك، أو اختر «الاثنان معًا» للفيديو والصوت. لو التحويل فشل لأي سبب، هينزل بالصيغة الأصلية M4A مع تنبيه صريح.",
        "q": "أقدر أنزّل الصوت بس؟"
      },
      {
        "a": "بتشوف كل العناصر بترتيبها الأصلي، تحدد اللي عايزه أو تنزّل الكل مرة واحدة ZIP.",
        "q": "المنشور اللي فيه صور وفيديوهات كتير بينزل كله؟"
      },
      {
        "a": "لأن يوتيوب وفيسبوك بيفصلوا الصوت عن الفيديو في الجودات العالية. من الموقع بينزلوا ملفين موسومين بوضوح، وتطبيق Vidoza بيدمجهم تلقائيًا في ملف واحد.",
        "q": "ليه الجودة العالية أحيانًا بتنزل ملفين؟"
      },
      {
        "a": "الموقع مجاني ومن غير حساب. حد حجم الملف الواحد من الموقع 500MB، والملفات الأكبر أنسب لها التطبيق.",
        "q": "الموقع مجاني؟ وفيه حد لحجم التنزيل؟"
      }
    ],
    "faqTitle": "أسئلة سريعة",
    "features": [
      {
        "body": "الصق أو شارك الرابط، والبرنامج يتعرف على المنصة ويبدأ لوحده من غير ما تختار تبويب.",
        "title": "اكتشاف تلقائي"
      },
      {
        "body": "الدقة والحجم والترميز زي ما المصدر بيقدمهم فعلًا، والحجم التقديري مكتوب عليه تقديري.",
        "title": "جودات حقيقية"
      },
      {
        "body": "كل الصور والفيديوهات في المنشور الواحد بترتيبها الأصلي، حدد اللي عايزه أو نزّل الكل.",
        "title": "منشورات متعددة"
      },
      {
        "body": "نزّل الفيديو بصوته، أو الصوت لوحده MP3، أو الاثنين معًا، حتى من منشور متعدد.",
        "title": "فيديو وصوت"
      },
      {
        "body": "المحتوى العام بس، من غير ما تدي البرنامج حسابك أو كلمة سرك أبدًا.",
        "title": "من غير تسجيل دخول"
      },
      {
        "body": "لو رابط وقف، هتعرف السبب بالعربي والخطوة الجاية، مش رسالة فشل عامة.",
        "title": "تشخيص واضح"
      }
    ],
    "featuresTitle": "ليه Vidoza؟",
    "footerTagline": "نزّل المحتوى العام اللي ليك حق تنزيله، واحترم حقوق أصحابه.",
    "heroDesc": "تحميل فيديو وصور وصوت من 8 منصات، باكتشاف تلقائي للمنصة وجودات حقيقية واختيار فيديو أو صوت أو الاثنين، من غير تسجيل دخول.",
    "heroTitle": "الصق الرابط، وخلّي Vidoza يتعرف عليه",
    "howTitle": "بيشتغل إزاي؟",
    "platformsDesc": "إصلاح أي منصة ما بيأثرش على الباقي، وده نفس مبدأ Platform Engine في التطبيق.",
    "platformsTitle": "8 منصات، محرك مستقل لكل منصة",
    "steps": [
      {
        "body": "من أي منصة من الثمانية، أو حتى من نص طويل فيه الرابط.",
        "title": "انسخ الرابط"
      },
      {
        "body": "المنصة بتتكتشف تلقائيًا ومراحل التحليل باينة قدامك.",
        "title": "الصقه هنا"
      },
      {
        "body": "الجودة ونوع التنزيل والعناصر، ونزّل من الموقع مباشرة أو افتح الرابط في التطبيق.",
        "title": "اختر ونزّل"
      }
    ]
  },
  "links": {
    "facebook": "https://www.facebook.com/share/1DmMKQmwLF/",
    "instagram": "",
    "telegram": "",
    "tiktok": "",
    "whatsapp": "",
    "x": "",
    "youtube": ""
  },
  "linksVisibility": {
    "facebook": true,
    "instagram": true,
    "telegram": true,
    "tiktok": true,
    "whatsapp": true,
    "x": true,
    "youtube": true
  },
  "pages": {
    "instagram": {
      "heroTitle": "تنزيل فيديو وريلز إنستجرام",
      "heroLead": "ريلز إنستجرام ومنشوراته العامة هي أكتر محتوى بيتلصق في Vidoza. الصق رابط الريل أو المنشور، وهيتعرف عليه تلقائيًا ويعرض لك الجودات الفعلية اللي إنستجرام بيقدمها للفيديو، مع اختيار تنزيل الفيديو بصوته أو الصوت لوحده أو الاثنين معًا.",
      "cards": [
        {
          "title": "أنواع الروابط المدعومة",
          "body": "ريلز: instagram.com/reel/…\nمنشورات فيديو وصور: instagram.com/p/…\nمنشورات متعددة (كاروسيل): كل الصور والفيديوهات بترتيبها الأصلي\nروابط المشاركة القصيرة اللي فيها igsh بتتنضف تلقائيًا قبل التحليل"
        },
        {
          "title": "خطوات التنزيل",
          "body": "افتح الريل أو المنشور في إنستجرام ودوس مشاركة ثم نسخ الرابط.\nالصقه في خانة الرابط في الصفحة الرئيسية، والتحليل هيبدأ لوحده.\nاختر الجودة ونوع التنزيل: فيديو، صوت فقط، أو الاثنان.\nفي الكاروسيل حدد العناصر اللي عايزها أو نزّل الكل مرة واحدة ZIP."
        },
        {
          "title": "الجودة والصوت",
          "body": "إنستجرام بيقدم الفيديو غالبًا بعدة دقات (من 360p لحد أعلى دقة متاحة للمصدر)، وVidoza بيعرض الدقة والحجم والترميز زي ما هما فعلًا، والحجم التقديري مكتوب عليه «تقريبي». الصور بتنزل بأعلى دقة متاحة للمنشور العام."
        },
        {
          "title": "الحدود بصراحة",
          "body": "الستوريز والهايلايتس مقيدة بتسجيل الدخول عند إنستجرام، فمش متاحة من غير حساب، وVidoza ما بيطلبش حسابك أبدًا.\nالحسابات الخاصة والمحتوى المحذوف أو المقيد بالعمر بيترفض برسالة عربية واضحة.\nأحيانًا إنستجرام بيحجب خوادم المواقع مؤقتًا؛ لو حصل، تطبيق Vidoza على أندرويد هو البديل الأقوى لأنه بيشتغل من شبكتك."
        }
      ],
      "faqTitle": "أسئلة سريعة عن إنستجرام",
      "faq": [
        {
          "q": "أقدر أنزّل صوت الريل لوحده؟",
          "a": "أيوه، اختر «صوت فقط» وهينزل ملف MP3 بيتحوّل في متصفحك من نفس الريل. لو التحويل فشل، هينزل بالصيغة الأصلية M4A مع تنبيه صريح."
        },
        {
          "q": "الكاروسيل بينزل كله ولا عنصر واحد؟",
          "a": "بتشوف كل العناصر بترتيبها، تحدد اللي عايزه، أو تنزّل الكل ZIP مرة واحدة."
        },
        {
          "q": "محتاج حساب إنستجرام؟",
          "a": "لا، المحتوى العام بس ومن غير أي تسجيل دخول."
        },
        {
          "q": "أقدر أنزّل أكتر من رابط مرة واحدة؟",
          "a": "أيوه، الصق أكتر من رابط في خانة الرابط في الصفحة الرئيسية وهيتحللوا معًا، وكل رابط بيظهر بعناصره وجوداته لوحده."
        }
      ],
      "crossTitle": "التجربة الكاملة في تطبيق Android",
      "crossBody": "الزر العائم، التقاط الحافظة، مدير تنزيلات بيسيبك تكمل بعد قفل التطبيق، ودمج الصوت مع الفيديو تلقائيًا في الجودات العالية."
    },
    "facebook": {
      "heroTitle": "تنزيل فيديو وريلز فيسبوك",
      "heroLead": "روابط فيسبوك ليها أشكال كتير: ريلز، فيديو عادي، وروابط مشاركة قصيرة. Vidoza بيفك رابط المشاركة لحد ما يوصل للفيديو الأصلي، وبيعرض الجودات المتاحة، وبيجمع الصوت مع الفيديو لأن فيسبوك بيقدمهم منفصلين في الجودات العالية.",
      "cards": [
        {
          "title": "أنواع الروابط المدعومة",
          "body": "ريلز: facebook.com/reel/…\nفيديو: facebook.com/watch أو facebook.com/…/videos/…\nروابط مشاركة: facebook.com/share/v/… وshare/r وshare/p\nروابط قصيرة: fb.watch/…\nمنشورات صور وألبومات عامة"
        },
        {
          "title": "خطوات التنزيل",
          "body": "انسخ رابط الفيديو أو الريل من فيسبوك، حتى لو رابط مشاركة.\nالصقه في Vidoza، وهيتحل لحد الفيديو الأصلي ويبدأ التحليل تلقائيًا.\nاختر الجودة: العالية بتنزل فيديو وصوت، أو اختر صوت فقط.\nدوس تنزيل، والملف هيوصلك بصوته."
        },
        {
          "title": "الجودة والصوت",
          "body": "فيسبوك بيقدم غالبًا جودة عالية (720p أو أعلى حسب المصدر) ونسخة أخف، والصوت بييجي في مسار منفصل. Vidoza بيعرض كل جودة بحجمها الحقيقي، والجودة العالية ممكن تنزل ملفين موسومين (فيديو وصوت) من الموقع، بينما التطبيق بيدمجهم في ملف واحد تلقائيًا."
        },
        {
          "title": "الحدود بصراحة",
          "body": "الفيديوهات الخاصة أو اللي في مجموعات مغلقة مش متاحة من غير حساب، وVidoza ما بيطلبش حسابك.\nالبث المباشر الجاري والمحتوى المقيد بالعمر أو المنطقة بيترفض برسالة واضحة.\nألبومات الصور بتنزل بترتيب الصفحة زي ما فيسبوك بيعرضها."
        }
      ],
      "faqTitle": "أسئلة سريعة عن فيسبوك",
      "faq": [
        {
          "q": "رابط المشاركة share/v بيشتغل؟",
          "a": "أيوه، بيتحل تلقائيًا لحد الريل أو الفيديو الأصلي قبل التحليل."
        },
        {
          "q": "ليه الفيديو ممكن ينزل من غير صوت؟",
          "a": "لأن فيسبوك بيفصل الصوت في الجودات العالية؛ اختر «الاثنان معًا» أو استخدم التطبيق للدمج التلقائي."
        },
        {
          "q": "أقدر أنزّل من مجموعة؟",
          "a": "المجموعات العامة بس؛ المغلقة محتاجة عضوية وحساب، وده بره نطاق Vidoza."
        },
        {
          "q": "أقدر أنزّل صوت الفيديو بس MP3؟",
          "a": "أيوه، اختر «صوت فقط» وهينزل ملف MP3 بيتحوّل في متصفحك. لو التحويل فشل، هينزل بالصيغة الأصلية M4A مع تنبيه صريح."
        }
      ],
      "crossTitle": "التجربة الكاملة في تطبيق Android",
      "crossBody": "الزر العائم، التقاط الحافظة، مدير تنزيلات بيسيبك تكمل بعد قفل التطبيق، ودمج الصوت مع الفيديو تلقائيًا في الجودات العالية."
    },
    "x": {
      "heroTitle": "تنزيل فيديو وصور إكس",
      "heroLead": "فيديوهات إكس بتتقدم بعدة دقات جاهزة، وVidoza بيعرضها كلها قبل التنزيل عشان تختار بين الحجم والجودة. المنشور اللي فيه أكتر من صورة أو فيديو بيظهر كله بترتيبه الأصلي.",
      "cards": [
        {
          "title": "أنواع الروابط المدعومة",
          "body": "منشورات: x.com/…/status/…\nروابط تويتر القديمة: twitter.com/…/status/…\nروابط مختصرة: t.co/… بتتحل للمنشور الأصلي\nمنشورات فيها لحد 4 صور أو فيديو وصور معًا"
        },
        {
          "title": "خطوات التنزيل",
          "body": "انسخ رابط المنشور من إكس.\nالصقه في Vidoza والتحليل هيبدأ تلقائيًا.\nاختر الدقة المناسبة من الجودات المعروضة بأحجامها.\nنزّل الفيديو بصوته، أو الصوت لوحده، أو الصور بجودتها الأصلية."
        },
        {
          "title": "الجودة والصوت",
          "body": "إكس بيقدم الفيديو عادة في 3 أو 4 دقات (من 360p لحد 720p أو أعلى للفيديوهات الطويلة)، وكل نسخة فيها الصوت مدمج أصلًا، فالتنزيل بيوصلك ملف واحد جاهز. الصور بتنزل بالنسخة الأصلية عالية الدقة."
        },
        {
          "title": "الحدود بصراحة",
          "body": "الحسابات المحمية (المقفولة) والمحتوى الحساس المقيد مش متاح من غير حساب.\nالمنشورات المحذوفة أو اللي صاحبها قيدها بتترفض برسالة عربية واضحة.\nمساحات Spaces الصوتية والبث المباشر مش مدعومة حاليًا."
        }
      ],
      "faqTitle": "أسئلة سريعة عن إكس",
      "faq": [
        {
          "q": "روابط twitter.com القديمة شغالة؟",
          "a": "أيوه، بتتعرف وتتحلل زي روابط x.com بالظبط."
        },
        {
          "q": "الصورة بتنزل بجودة أصلية؟",
          "a": "أيوه، بنطلب النسخة الأصلية من إكس مش المصغرة."
        },
        {
          "q": "الفيديو الطويل بينزل كامل؟",
          "a": "لو المنشور عام والفيديو متاح، بينزل كامل بالجودة اللي تختارها، لحد حد حجم الموقع 500MB."
        },
        {
          "q": "أقدر أنزّل صوت الفيديو بس؟",
          "a": "أيوه، اختر «صوت فقط» وهينزل ملف MP3 بيتحوّل في متصفحك من نفس الفيديو، أو نزّل الفيديو بصوته المدمج كاملًا."
        }
      ],
      "crossTitle": "التجربة الكاملة في تطبيق Android",
      "crossBody": "الزر العائم، التقاط الحافظة، مدير تنزيلات بيسيبك تكمل بعد قفل التطبيق، ودمج الصوت مع الفيديو تلقائيًا في الجودات العالية."
    },
    "pinterest": {
      "heroTitle": "تنزيل صور وفيديو بينترست",
      "heroLead": "أهم حاجة في بينترست هي الصورة الأصلية مش النسخة المصغرة اللي بتظهر في الخلاصة. Vidoza بيجيب البن العام وبيعرض الصورة بدقتها الأصلية، ولو البن فيديو بيعرض جوداته المتاحة للتنزيل.",
      "cards": [
        {
          "title": "أنواع الروابط المدعومة",
          "body": "بنز: pinterest.com/pin/…\nروابط قصيرة: pin.it/… بتتحل للبن الأصلي\nبنز صور وبنز فيديو وIdea Pins العامة"
        },
        {
          "title": "خطوات التنزيل",
          "body": "انسخ رابط البن من بينترست.\nالصقه في Vidoza، وهيتعرف عليه ويبدأ التحليل لوحده.\nللصورة: نزّل النسخة الأصلية مباشرة. للفيديو: اختر الجودة ونوع التنزيل."
        },
        {
          "title": "الجودة والصوت",
          "body": "الصور بتنزل من مجلد originals عند بينترست، يعني أعلى دقة رفعها صاحب البن، مش مقاسات العرض 474 أو 736. فيديوهات البنز بتتقدم بدقات متعددة حسب المصدر، وVidoza بيعرض المتاح فعلًا بحجمه."
        },
        {
          "title": "الحدود بصراحة",
          "body": "البوردات السرية والبنز الخاصة مش متاحة من غير حساب.\nبعض البنز بتشير لموقع خارجي من غير وسائط مباشرة، وساعتها بيظهر تنبيه واضح.\nاحترم حقوق أصحاب الصور، خصوصًا لو هتستخدمها تجاريًا."
        }
      ],
      "faqTitle": "أسئلة سريعة عن بينترست",
      "faq": [
        {
          "q": "الصورة بتنزل أصلية ولا مصغرة؟",
          "a": "أصلية، بأعلى دقة متاحة للبن العام."
        },
        {
          "q": "روابط pin.it شغالة؟",
          "a": "أيوه، بتتحل تلقائيًا لحد البن."
        },
        {
          "q": "أقدر أنزّل بورد كامل؟",
          "a": "حاليًا بن واحد في كل مرة، عشان كل تنزيل يكون مقصود وواضح."
        },
        {
          "q": "البن اللي فيه فيديو بينزل بصوته؟",
          "a": "أيوه، فيديوهات البنز العامة بتنزل بصوتها بالجودة اللي تختارها من الجودات المتاحة."
        }
      ],
      "crossTitle": "التجربة الكاملة في تطبيق Android",
      "crossBody": "الزر العائم، التقاط الحافظة، مدير تنزيلات بيسيبك تكمل بعد قفل التطبيق، ودمج الصوت مع الفيديو تلقائيًا في الجودات العالية."
    },
    "threads": {
      "heroTitle": "تنزيل فيديو وصور ثريدز",
      "heroLead": "منشورات ثريدز العامة، سواء فيديو أو صور متعددة، بتتحلل في Vidoza بترتيب عناصرها الأصلي. وروابط المشاركة اللي بتطلع من التطبيق بتتحل لحد المنشور نفسه قبل التحليل.",
      "cards": [
        {
          "title": "أنواع الروابط المدعومة",
          "body": "منشورات: threads.com/@user/post/…\nالنطاق القديم: threads.net/@user/post/…\nروابط مشاركة: threads.com/share/…\nمنشورات متعددة الصور والفيديوهات بترتيبها"
        },
        {
          "title": "خطوات التنزيل",
          "body": "انسخ رابط المنشور من ثريدز.\nالصقه في Vidoza والتحليل هيبدأ تلقائيًا.\nحدد العناصر اللي عايزها من المنشور أو نزّل الكل.\nاختر فيديو أو صوت أو الاثنين للعناصر المرئية."
        },
        {
          "title": "الجودة والصوت",
          "body": "ثريدز بيقدم الفيديو بجودات متعددة حسب المصدر، والصور بدقة عالية. Vidoza بيعرض كل عنصر في المنشور لوحده بجوداته، عشان تنزّل اللي محتاجه بس بدل المنشور كله."
        },
        {
          "title": "الحدود بصراحة",
          "body": "الحسابات الخاصة ومنشوراتها مش متاحة من غير متابعة وحساب.\nالمنشورات المحذوفة أو المقيدة بتترفض برسالة واضحة.\nالردود اللي فيها وسائط بتتحلل من رابط الرد نفسه لو كان عامًا."
        }
      ],
      "faqTitle": "أسئلة سريعة عن ثريدز",
      "faq": [
        {
          "q": "رابط share من التطبيق بيشتغل؟",
          "a": "أيوه، بيتحل للمنشور الأصلي تلقائيًا."
        },
        {
          "q": "الصور المتعددة بتنزل بترتيبها؟",
          "a": "أيوه، بنفس ترتيب ظهورها في المنشور."
        },
        {
          "q": "محتاج حساب ثريدز أو إنستجرام؟",
          "a": "لا، المحتوى العام بس."
        },
        {
          "q": "أقدر أنزّل عنصر واحد من المنشور؟",
          "a": "أيوه، كل صورة أو فيديو في المنشور بيظهر لوحده، فتقدر تنزّل عنصر واحد أو تحدد أكتر من عنصر أو تنزّل الكل ZIP."
        }
      ],
      "crossTitle": "التجربة الكاملة في تطبيق Android",
      "crossBody": "الزر العائم، التقاط الحافظة، مدير تنزيلات بيسيبك تكمل بعد قفل التطبيق، ودمج الصوت مع الفيديو تلقائيًا في الجودات العالية."
    },
    "tiktok": {
      "heroTitle": "تنزيل فيديو تيك توك",
      "heroLead": "فيديوهات تيك توك العامة بتنزل في Vidoza بصوتها وبأعلى جودة بيقدمها المصدر، وكمان منشورات الصور (السلايدشو) بتظهر كل صورها بترتيبها مع إمكانية تنزيل الصوت المرافق.",
      "cards": [
        {
          "title": "أنواع الروابط المدعومة",
          "body": "فيديو: tiktok.com/@user/video/…\nروابط قصيرة: vt.tiktok.com/… وvm.tiktok.com/…\nمنشورات صور وسلايدشو: tiktok.com/@user/photo/…"
        },
        {
          "title": "خطوات التنزيل",
          "body": "انسخ رابط الفيديو من تيك توك.\nالصقه في Vidoza، وهيتعرف عليه ويبدأ التحليل لوحده.\nاختر تنزيل الفيديو بصوته، أو الصوت لوحده، أو صور السلايدشو."
        },
        {
          "title": "الجودة والصوت",
          "body": "تيك توك بيقدم الفيديو عادة بنسخة رئيسية واحدة عالية الجودة مع الصوت مدمج، وأحيانًا نسخ أخف لسرعات أبطأ. Vidoza بيعرض المتاح فعلًا من المصدر بحجمه، من غير وعود بدقات مش موجودة."
        },
        {
          "title": "الحدود بصراحة",
          "body": "الفيديوهات الخاصة أو اللي صاحبها منع التنزيل منها ممكن تترفض.\nالمحتوى المقيد بالمنطقة أو العمر مش متاح من غير حساب.\nتيك توك بيغير طرق الحماية باستمرار، فلو رابط وقف جرّب التطبيق اللي بيشتغل من شبكتك."
        }
      ],
      "faqTitle": "أسئلة سريعة عن تيك توك",
      "faq": [
        {
          "q": "الفيديو بينزل بصوته؟",
          "a": "أيوه، الصوت مدمج في نسخة تيك توك الأصلية."
        },
        {
          "q": "السلايدشو الصور بتنزل كلها؟",
          "a": "أيوه، كل الصور بترتيبها، وتقدر تنزّل الصوت المرافق لوحده."
        },
        {
          "q": "الروابط القصيرة vt شغالة؟",
          "a": "أيوه، بتتحل للفيديو الأصلي تلقائيًا."
        },
        {
          "q": "أقدر أنزّل صوت الفيديو بس MP3؟",
          "a": "أيوه، اختر «صوت فقط» وهينزل الصوت ملف MP3 بيتحوّل في متصفحك، وده بيشمل الصوت المرافق للسلايدشو كمان."
        }
      ],
      "crossTitle": "التجربة الكاملة في تطبيق Android",
      "crossBody": "الزر العائم، التقاط الحافظة، مدير تنزيلات بيسيبك تكمل بعد قفل التطبيق، ودمج الصوت مع الفيديو تلقائيًا في الجودات العالية."
    },
    "youtube": {
      "heroTitle": "تنزيل فيديو وShorts يوتيوب",
      "heroLead": "يوتيوب بيقدم أكتر عدد جودات بين المنصات: من 144p لحد أعلى دقة رفعها صاحب الفيديو. Vidoza بيعرض الجودات الفعلية كلها بالدقة والحجم والترميز، وتقدر تنزّل الفيديو أو الصوت لوحده أو الاثنين.",
      "cards": [
        {
          "title": "أنواع الروابط المدعومة",
          "body": "فيديو: youtube.com/watch?v=…\nروابط قصيرة: youtu.be/…\nShorts: youtube.com/shorts/…\nروابط الموبايل: m.youtube.com/…"
        },
        {
          "title": "خطوات التنزيل",
          "body": "انسخ رابط الفيديو أو الـShort من يوتيوب.\nالصقه في Vidoza والتحليل هيبدأ تلقائيًا ويعرض الجودات.\nاختر الدقة: الجودات المتوسطة فيها الصوت مدمج، والعالية الصوت منفصل.\nنزّل فيديو أو صوت فقط أو الاثنين معًا."
        },
        {
          "title": "الجودة والصوت",
          "body": "الجودات لحد 720p غالبًا فيها الصوت مدمج في ملف واحد. الجودات الأعلى (1080p فأكثر) يوتيوب بيقدمها من غير صوت مع مسار صوت منفصل، فمن الموقع بتنزل ملفين موسومين بوضوح، وتطبيق Vidoza بيدمجهم تلقائيًا في ملف واحد. الترميزات VP9 وAV1 بتتوسم باسمها عشان تعرف توافق جهازك."
        },
        {
          "title": "الحدود بصراحة",
          "body": "الفيديوهات الخاصة والمقيدة بالعمر أو الأعضاء فقط مش متاحة من غير حساب.\nالمحتوى المحمي بحقوق نشر صارمة أو المقيد بالمنطقة ممكن يترفض.\nحد حجم التنزيل من الموقع 500MB للملف، والفيديوهات الطويلة جدًا أنسب لها التطبيق."
        }
      ],
      "faqTitle": "أسئلة سريعة عن يوتيوب",
      "faq": [
        {
          "q": "الـShorts بتنزل؟",
          "a": "أيوه، زي أي فيديو وبجوداتها المتاحة."
        },
        {
          "q": "أقدر أنزّل الصوت بس MP3؟",
          "a": "أيوه، اختر «صوت فقط» وهينزل ملف MP3 بيتحوّل في متصفحك. لو التحويل فشل لأي سبب، هينزل بالصيغة الأصلية M4A مع تنبيه صريح."
        },
        {
          "q": "ليه 1080p بتنزل ملفين؟",
          "a": "لأن يوتيوب بيفصل الصوت في الجودات العالية؛ التطبيق بيدمجهم في ملف واحد."
        },
        {
          "q": "أقدر أنزّل أكتر من فيديو مرة واحدة؟",
          "a": "أيوه، الصق أكتر من رابط في خانة الرابط وهيتحللوا معًا، وتختار جودة كل فيديو لوحده قبل التنزيل."
        }
      ],
      "crossTitle": "التجربة الكاملة في تطبيق Android",
      "crossBody": "الزر العائم، التقاط الحافظة، مدير تنزيلات بيسيبك تكمل بعد قفل التطبيق، ودمج الصوت مع الفيديو تلقائيًا في الجودات العالية."
    },
    "snapchat": {
      "heroTitle": "تنزيل فيديو سناب شات وSpotlight",
      "heroLead": "المحتوى العام في سناب شات، زي Spotlight والبروفايلات العامة، ممكن يتحلل ويتنزل في Vidoza من رابطه العام. المحتوى الخاص والستوريز الشخصية بره النطاق تمامًا.",
      "cards": [
        {
          "title": "أنواع الروابط المدعومة",
          "body": "Spotlight: snapchat.com/spotlight/…\nبروفايلات عامة: snapchat.com/@user\nروابط مشاركة عامة من التطبيق"
        },
        {
          "title": "خطوات التنزيل",
          "body": "انسخ رابط الـSpotlight أو البروفايل العام من سناب شات.\nالصقه في Vidoza والتحليل هيبدأ تلقائيًا.\nاختر تنزيل الفيديو بصوته أو الصوت لوحده."
        },
        {
          "title": "الجودة والصوت",
          "body": "سناب شات بيقدم المحتوى العام غالبًا بجودة واحدة رئيسية، وVidoza بيعرضها بحجمها الحقيقي من غير اختراع جودات إضافية. لو البروفايل العام فيه أكتر من فيديو، بيظهروا بترتيب المصدر."
        },
        {
          "title": "الحدود بصراحة",
          "body": "الستوريز الخاصة والسنابات الشخصية مش متاحة أبدًا من غير حساب صاحبها، وVidoza ما بيطلبش حسابات.\nبعض روابط Spotlight ما بتعرضش ملف وسائط علنًا، وساعتها بيظهر تنبيه صريح بدل تنزيل وهمي.\nالمحتوى اللي اختفى أو انتهت مدته بيترفض برسالة واضحة."
        }
      ],
      "faqTitle": "أسئلة سريعة عن سناب شات",
      "faq": [
        {
          "q": "أقدر أنزّل ستوري صديقي؟",
          "a": "لا، الستوريز الخاصة مش متاحة، والمحتوى العام بس هو المدعوم."
        },
        {
          "q": "Spotlight بينزل بصوته؟",
          "a": "أيوه لو الرابط العام عارض ملف الوسائط، بينزل بصوته."
        },
        {
          "q": "محتاج حساب سناب شات؟",
          "a": "لا، الروابط العامة بس."
        },
        {
          "q": "أقدر أنزّل الصوت بس؟",
          "a": "أيوه لو الفيديو العام متاح للتنزيل، اختر «صوت فقط» وهينزل ملف MP3 بيتحوّل في متصفحك."
        }
      ],
      "crossTitle": "التجربة الكاملة في تطبيق Android",
      "crossBody": "الزر العائم، التقاط الحافظة، مدير تنزيلات بيسيبك تكمل بعد قفل التطبيق، ودمج الصوت مع الفيديو تلقائيًا في الجودات العالية."
    },
    "privacy": {
      "heroTitle": "سياسة الخصوصية",
      "heroLead": "باختصار: سجلك مؤقت ويتم حذفه تلقائيًا، ولا نخزّن روابطك أو ملفاتك بشكل دائم.",
      "cards": [
        {
          "title": "السجل مؤقت ويتم حذفه تلقائيًا",
          "body": "سجل الروابط التي تحلّلها في هذا الموقع مؤقت: يُحفظ في جلسة متصفحك فقط، ويتم حذفه تلقائيًا عند إغلاق الصفحة أو التبويب، توفيرًا لمساحة التخزين."
        },
        {
          "title": "لا تخزين دائم",
          "body": "لا نخزّن روابطك أو ملفاتك بشكل دائم على خوادمنا، ولا نطلب حسابًا أو كلمة مرور لاستخدام الموقع."
        },
        {
          "title": "الروابط التي تلصقها",
          "body": "اكتشاف المنصة من الرابط يتم داخل متصفحك. لا نبيع بياناتك ولا نشاركها لأغراض إعلانية، ولا توجد كوكيز تسويقية أو أدوات تتبع."
        },
        {
          "title": "التواصل",
          "body": "لأي سؤال عن الخصوصية، تواصل مع المطوّر عبر صفحة VANTOM."
        }
      ],
      "crossTitle": "راجع شروط الاستخدام كمان",
      "crossBody": "الشروط بتوضّح الاستخدام المسؤول وحدود المحتوى المقيد، بنفس البساطة والصراحة."
    },
    "terms": {
      "heroTitle": "شروط الاستخدام",
      "heroLead": "باستخدامك Vidoza فأنت توافق على الشروط دي، وهي معمولة لحمايتك وحماية أصحاب المحتوى.",
      "cards": [
        {
          "title": "الاستخدام المسؤول",
          "body": "Vidoza أداة لتنزيل الفيديو والصوت من المصادر المدعومة. نزّل المحتوى العام الذي لك حق تنزيله فقط، واحترم حقوق الملكية الفكرية لأصحاب المحتوى وشروط كل منصة."
        },
        {
          "title": "المحتوى المقيد",
          "body": "لا يدعم الموقع تجاوز تسجيل الدخول أو الخصوصية أو القيود العمرية أو الإقليمية. المحتوى الخاص أو المقيد يظل غير متاح، ولا نطلب كلمة مرورك أبدًا."
        },
        {
          "title": "السجل والتخزين",
          "body": "السجل مؤقت ويتم حذفه تلقائيًا عند إغلاق الصفحة، ولا يوجد تخزين دائم لروابطك أو ملفاتك على خوادمنا، توفيرًا لمساحة التخزين."
        },
        {
          "title": "إخلاء المسؤولية",
          "body": "تُقدَّم الأداة كما هي، وقد تتغير إتاحة بعض المصادر بتغيّر سياسات المنصات. أنت مسؤول عن استخدامك للمحتوى الذي تنزّله."
        }
      ],
      "crossTitle": "راجع سياسة الخصوصية كمان",
      "crossBody": "الخصوصية بتوضّح إن السجل مؤقت وبيتمسح تلقائيًا، ومفيش تخزين دائم لروابطك أو ملفاتك."
    }
  }
}
/*DEFAULTS:END*/

// __Host- prefix: browser only accepts it with Secure + Path=/ and no
// Domain, which sessionCookie() already satisfies. The legacy name is
// still read (never issued) so the owner's open session survives the
// rename; logout clears both.
const ADMIN_COOKIE = '__Host-vidoza_admin'
const LEGACY_ADMIN_COOKIE = 'vidoza_admin'
const SESSION_TTL_S = 12 * 60 * 60
// Idle timeout inside the 12h absolute cap: a session unused for this
// long is revoked server-side. Sessions created before this shipped
// get a fresh idle window on their first request (grace), so the
// owner's current login is not broken by the upgrade itself.
const SESSION_IDLE_MS = 4 * 60 * 60 * 1000
// Concurrent-session cap: a new login beyond this revokes the oldest
// other sessions (single-owner dashboard; stolen-cookie blast radius).
const MAX_ADMIN_SESSIONS = 5
// Policy for NEW passwords only (setup / change). Login never checks
// length, so an existing shorter password keeps working until the
// owner chooses to change it.
const PASSWORD_MIN_LENGTH = 12
const PASSWORD_MAX_LENGTH = 200
// D1 schema version recorded in schema_meta after migrations run.
// Bump when ensureSchema/migrations change shape; a database recorded
// as NEWER than this code understands fails closed (rollback guard)
// instead of being written by older code.
const SCHEMA_VERSION = 1
// Password KDF (Phase 02, versioned format — see parsePasswordKdf):
// Cloudflare Workers rejects a single deriveBits call above 100,000
// iterations (NotSupportedError) — that silently broke the earlier
// upgrade in production while Node tests passed (owner logout/login
// 2026-12-18 did not upgrade). pbkdf2Hex therefore chains rounds of at
// most PBKDF2_MAX_PER_CALL iterations, feeding each round's output
// into the next. A 600,000 total is 6 chained 100,000 rounds: it is
// NOT standard single-call PBKDF2-HMAC-SHA256 at 600,000 iterations
// and must never be reported as such. At <=100,000 total the first
// (only) round IS plain standard PBKDF2-HMAC-SHA256, so legacy hashes
// in that range verify unchanged.
const PBKDF2_ITERATIONS = 600_000
const PBKDF2_MAX_PER_CALL = 100_000
// Hard ceiling for a stored iteration count: anything above this is a
// malformed/corrupt auth record and is rejected BEFORE deriving, so a
// tampered record cannot turn login into a CPU denial of service.
const PBKDF2_MAX_ITERATIONS = 2_000_000
const PBKDF2_KDF_ALGORITHM = 'PBKDF2-HMAC-SHA256-CHAINED'
const PBKDF2_STANDARD_ALGORITHM = 'PBKDF2-HMAC-SHA256'
const PBKDF2_KDF_VERSION = 2
const MAX_BACKUPS = 10

function dbOf(env) {
  return env && env.CONTENT_DB ? env.CONTENT_DB : null
}

// ------------------------------------------ Preview/Production isolation
// Preview and Production must never share a D1 database (audit WS3).
//
// HARD LIMIT, verified against Cloudflare's docs (2026-12-19): the
// runtime D1 binding exposes NO trustworthy identity. The documented
// D1Database surface is methods only — prepare/batch/exec/dump/
// withSession (https://developers.cloudflare.com/d1/worker-api/
// d1-database/) — with no database id/name property, and nothing in
// a query result (meta.served_by etc.) identifies the database.
// CF_PAGES_BRANCH is likewise not runtime proof: Cloudflare
// documents it as a BUILD-time system variable that can be
// overridden (https://developers.cloudflare.com/pages/
// configuration/build-configuration); a direct-upload deployment may
// not have it at runtime at all, and a manually set runtime copy is
// just another operator-typed string.
//
// Therefore every env value below is a CLAIM / expectation, never
// proof — in particular the UUIDs. The previous guard treated
// consistent claims as identity, so a preview deployment whose
// CONTENT_DB binding actually pointed at the production database
// still passed as long as its env vars *said* "preview" with a
// non-production UUID. That is the hole this design closes:
//
//   VIDOZA_ENVIRONMENT          expected role: 'production' |
//                               'preview' (required claim)
//   CF_PAGES_BRANCH             optional claim; when present it
//                               must be valid and consistent with
//                               the role ('main' = production).
//                               Absent is fine — it proves nothing
//                               either way, so requiring it only
//                               broke direct-upload deploys.
//   VIDOZA_D1_DATABASE_ID       expected UUID of the database bound
//                               to THIS deployment (required claim)
//   VIDOZA_PRODUCTION_D1_DATABASE_ID
//                               expected UUID of the production
//                               database (required claim, identical
//                               in both environments)
//   VIDOZA_D1_ATTESTATION_SECRET
//                               REQUIRED secret (>= 32 chars, per-
//                               environment, never in the database).
//                               Attestation v2 must carry a valid
//                               HMAC-SHA256 signature + attestationId
//                               + issuedAt/expiresAt (<=90 days);
//                               missing/expired/unsigned fails closed.
//
// PROOF is a deployment-time attestation stored INSIDE the physical
// database itself, seeded out-of-band at provisioning/deploy time
// against that specific database (never by this Worker — code that
// could mint its own attestation could attest a misbound database):
//
//   wrangler d1 execute <db-name> --remote --command \
//     "CREATE TABLE IF NOT EXISTS schema_meta \
//        (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER); \
//      INSERT INTO schema_meta (k, v, updated_at) VALUES \
//        ('d1_identity_attestation', \
//         '{\"v\":1,\"environment\":\"preview\",\"databaseId\":\"<uuid>\"}', \
//         unixepoch()*1000) \
//      ON CONFLICT(k) DO UPDATE SET v=excluded.v, \
//        updated_at=excluded.updated_at"
//
// (environment/databaseId = that database's own role/UUID; add
// "sig":"<hex hmac-sha256>" over the canonical string
// "vidoza-d1-attestation-v1\n<environment>\n<databaseId-lowercase>"
// when the secret is configured.) The guard reads that row from the
// actually-bound CONTENT_DB with a read-only probe — deliberately
// NOT via ensureSchema/storeGet, so verification itself performs no
// write to a possibly-wrong database — and requires it to match the
// claims. A preview bound to production now reads production's
// attestation and is refused, whatever its env vars claim.
//
// FAIL CLOSED: missing/invalid/conflicting claims, missing binding,
// or missing/invalid/mismatched/unverifiable attestation all refuse
// admin mutations (503 configuration_error) and pause best-effort
// public D1 writes (stats, durable rate-limit counters, latest-app
// cache, crash reports). Public reads and logout are never guarded.
// MIGRATION ORDER: seed the attestation row in BOTH databases
// BEFORE deploying this code; until then the above writes pause
// (public site + logout keep working), which is the intended
// fail-closed behaviour, not a legacy "unset passes" path.
//
// RESIDUAL LIMITS (explicit): (1) anyone with direct write access
// to a database can forge/replace its attestation — that is
// operator-level trust, the same level that can rebind CONTENT_DB;
// the optional HMAC only helps if the secret is kept out of the
// hands of whoever can write the row. (2) Clone/restore/backup-copy
// carries the attestation with the data: restoring production into
// a preview database keeps it blocked (correct) until the owner
// re-attests it as preview out-of-band. (3) Logout stays exempt and
// deletes its own session row even under a bad identity — closing a
// session must always work; that single-row delete is the accepted
// exemption. (4) Read paths may still run ensureSchema DDL on a
// database that has not recorded the current schema version; on an
// already-migrated database (production) that path is one read.
// Results/errors carry state + variable NAMES only — ID values and
// the secret are never returned, logged or put in error text.
const D1_UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/
const D1_ATTESTATION_KEY = 'd1_identity_attestation'
// DB objects whose identity verified this isolate; schema DDL may
// only write to these (zero-write before proof).
const attestedDbs = new WeakSet()
const ATTESTATION_MAX_LIFETIME_MS = 90*24*3600_000

function environmentClaims(env) {
  return {
    declared: String((env && env.VIDOZA_ENVIRONMENT) || '')
      .trim().toLowerCase(),
    branch: String((env && env.CF_PAGES_BRANCH) || '').trim(),
    boundId: String((env && env.VIDOZA_D1_DATABASE_ID) || '').trim(),
    productionId:
      String((env && env.VIDOZA_PRODUCTION_D1_DATABASE_ID) || '').trim(),
  }
}

/** Synchronous claim-consistency check ONLY. A consistent claim set
 *  returns claimsOk:true but ok:false / attested:false — claims are
 *  operator-typed strings and never prove which database is bound.
 *  Only verifyEnvironmentAttestation() can return ok:true. */
function environmentGuard(env) {
  const { declared, branch, boundId, productionId } =
    environmentClaims(env)
  const base = { declared: declared || null, branch: branch || null,
    ok: false, claimsOk: false, attested: false }
  if (!declared) return { ...base, state: 'unset' }
  if (declared !== 'production' && declared !== 'preview') {
    return { ...base, state: 'invalid' }
  }
  const isProductionDeployment = declared === 'production'
  if (branch) {
    if (!BRANCH_RE.test(branch) || branch.includes('..') ||
        branch.includes('//') || branch.endsWith('/') ||
        branch.endsWith('.')) {
      return { ...base, state: 'invalid-branch', isProductionDeployment }
    }
    if ((branch === 'main') !== isProductionDeployment) {
      return { ...base, state: 'conflict', isProductionDeployment }
    }
  }
  const missing = []
  if (!boundId) missing.push('VIDOZA_D1_DATABASE_ID')
  if (!productionId) missing.push('VIDOZA_PRODUCTION_D1_DATABASE_ID')
  if (missing.length) {
    return { ...base, state: 'd1-identity-missing',
      isProductionDeployment, missing }
  }
  const invalid = []
  if (!D1_UUID_RE.test(boundId)) invalid.push('VIDOZA_D1_DATABASE_ID')
  if (!D1_UUID_RE.test(productionId)) {
    invalid.push('VIDOZA_PRODUCTION_D1_DATABASE_ID')
  }
  if (invalid.length) {
    return { ...base, state: 'd1-identity-invalid',
      isProductionDeployment, invalid }
  }
  const boundIsProduction =
    boundId.toLowerCase() === productionId.toLowerCase()
  if (declared === 'preview' && boundIsProduction) {
    return { ...base, state: 'preview-bound-to-production-d1',
      isProductionDeployment }
  }
  if (declared === 'production' && !boundIsProduction) {
    return { ...base, state: 'production-d1-mismatch',
      isProductionDeployment }
  }
  return { ...base, state: 'claims-consistent-unattested',
    claimsOk: true, isProductionDeployment }
}

function attestationMessage(a) {
  // Canonical serialization: fixed field order, newline-joined.
  return ['vidoza-d1-attestation-v2', 'vidoza', a.environment,
    String(a.databaseId).toLowerCase(), a.attestationId, a.nonce,
    a.kid, a.issuedAt, a.expiresAt].join('\n')
}

/** Full guard: claims + attestation read from the actually-bound
 *  database. This is the only path that can return ok:true. */
async function verifyEnvironmentAttestation(env) {
  const claims = environmentGuard(env)
  if (!claims.claimsOk) return claims
  const { declared, boundId } = environmentClaims(env)
  const db = dbOf(env)
  if (!db || typeof db.prepare !== 'function') {
    return { ...claims, state: 'd1-binding-missing' }
  }
  let row
  try {
    // Read-only probe on purpose: no ensureSchema (DDL writes)
    // before identity is proven.
    const probe = await db.prepare('SELECT v FROM schema_meta WHERE k = ?')
      .bind(D1_ATTESTATION_KEY).all()
    const rows = (probe && probe.results) || []
    if (rows.length > 1) {
      return { ...claims, state: 'attestation-conflicting' }
    }
    row = rows[0] || null
  } catch (e) {
    const msg = String((e && e.message) || e)
    return { ...claims, state: /no such table/i.test(msg)
      ? 'attestation-missing' : 'attestation-unreadable' }
  }
  if (!row || typeof row.v !== 'string' || !row.v) {
    return { ...claims, state: 'attestation-missing' }
  }
  let att
  try { att = JSON.parse(row.v) } catch { att = null }
  if (!att || typeof att !== 'object' || Array.isArray(att) ||
      att.v !== 2 ||
      (att.environment !== 'production' &&
        att.environment !== 'preview') ||
      typeof att.databaseId !== 'string' ||
      !D1_UUID_RE.test(att.databaseId) ||
      typeof att.attestationId !== 'string' ||
      !D1_UUID_RE.test(att.attestationId) ||
      typeof att.nonce !== 'string' || !D1_UUID_RE.test(att.nonce) ||
      typeof att.kid !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(att.kid) ||
      !Number.isSafeInteger(att.issuedAt) ||
      !Number.isSafeInteger(att.expiresAt) ||
      typeof att.sig !== 'string' || !/^[0-9a-f]{64}$/.test(att.sig)) {
    return { ...claims, state: 'attestation-invalid' }
  }
  const expectedKid = env && env.VIDOZA_D1_ATTESTATION_KEY_ID
  if (typeof expectedKid !== 'string' || !expectedKid ||
      att.kid !== expectedKid) {
    return { ...claims, state: 'attestation-key-unknown',
      invalid: ['VIDOZA_D1_ATTESTATION_KEY_ID'] }
  }
  const secret = env && env.VIDOZA_D1_ATTESTATION_SECRET
  if (typeof secret !== 'string' || secret.length < 32) {
    return { ...claims, state: 'attestation-secret-required',
      invalid: ['VIDOZA_D1_ATTESTATION_SECRET'] }
  }
  const nowMs = Date.now()
  if (att.issuedAt > nowMs + 300_000 ||
      att.expiresAt <= att.issuedAt ||
      att.expiresAt - att.issuedAt > ATTESTATION_MAX_LIFETIME_MS) {
    return { ...claims, state: 'attestation-invalid' }
  }
  if (att.expiresAt <= nowMs) {
    return { ...claims, state: 'attestation-expired' }
  }
  const expected = await hmacTextHex(secret, attestationMessage(att))
  if (!timingSafeEqual(expected, att.sig)) {
    return { ...claims, state: 'attestation-signature-invalid' }
  }
  if (att.environment !== declared) {
    // The classic misbind: env claims preview, the bound database
    // attests production (or vice versa). Refuse either way.
    return { ...claims, state: 'attestation-environment-mismatch' }
  }
  if (att.databaseId.toLowerCase() !== boundId.toLowerCase()) {
    return { ...claims, state: 'attestation-database-mismatch' }
  }
  attestedDbs.add(db)
  return { ...claims, state: 'ok', ok: true, attested: true,
    signed: true }
}

async function assertEnvironmentGuard(env) {
  const guard = await verifyEnvironmentAttestation(env)
  if (!guard.ok) {
    // State name + variable names only; never an ID/secret value.
    const names = [...(guard.missing || []), ...(guard.invalid || [])]
    throw err(503,
      'إعدادات البيئة متعارضة أو غير مكتملة (Preview/Production). اترفضت الكتابة حمايةً لبيانات الإنتاج. راجع VIDOZA_ENVIRONMENT وVIDOZA_D1_DATABASE_ID وVIDOZA_PRODUCTION_D1_DATABASE_ID وربط قاعدة البيانات وصف إثبات الهوية d1_identity_attestation المزروع وقت التهيئة جوه قاعدة البيانات نفسها.' +
        ` (${guard.state}${names.length ? ': ' + names.join(', ') : ''})`,
      null, 'configuration_error', false)
  }
  return guard
}

// Best-effort public writes (stats / durable rate limits / caches)
// check this instead of asserting: unattested => skip the write,
// keep serving. Cached per bound-db object for 60s so public
// traffic does not add a D1 read per request; admin mutations
// always verify fresh via assertEnvironmentGuard above.
let attestationCache = new WeakMap()
async function d1WritesAllowed(env) {
  const db = dbOf(env)
  if (!db || typeof db.prepare !== 'function') return false
  if (!environmentGuard(env).claimsOk) return false
  const { declared, branch, boundId, productionId } =
    environmentClaims(env)
  const secret = env && env.VIDOZA_D1_ATTESTATION_SECRET
  // In-memory cache key only; never logged or returned.
  const fingerprint = [declared, branch, boundId.toLowerCase(),
    productionId.toLowerCase(),
    typeof secret === 'string' ? secret : '',
    String((env && env.VIDOZA_D1_ATTESTATION_KEY_ID) || '')].join('|')
  const now = Date.now()
  const hit = attestationCache.get(db)
  if (hit && hit.fingerprint === fingerprint && hit.expiresAt > now) {
    return hit.ok
  }
  let ok = false
  try { ok = (await verifyEnvironmentAttestation(env)).ok } catch { ok = false }
  attestationCache.set(db, { fingerprint, expiresAt: now + 60_000, ok })
  return ok
}

let schemaReadyByDb = new WeakMap()

/** One-time migration for databases created before the web/app split:
 *  recreate stats_daily/platform_status with `source` in the primary
 *  key (existing rows become source='web') and add alerts.source.
 *  No-op once migrated. */
async function migrateStatsSource(db) {
  const hasSource = async (table) => {
    const { results } = await db.prepare(`PRAGMA table_info(${table})`).all()
    return (results || []).some((c) => c.name === 'source')
  }
  if (!(await hasSource('stats_daily'))) {
    await db.prepare(
      'CREATE TABLE stats_daily_new (' +
      'day TEXT NOT NULL, platform TEXT NOT NULL, ' +
      "source TEXT NOT NULL DEFAULT 'web', " +
      'analyses INTEGER NOT NULL DEFAULT 0, analyse_ok INTEGER NOT NULL DEFAULT 0, ' +
      'analyse_fail INTEGER NOT NULL DEFAULT 0, downloads INTEGER NOT NULL DEFAULT 0, ' +
      'download_ok INTEGER NOT NULL DEFAULT 0, download_fail INTEGER NOT NULL DEFAULT 0, ' +
      'PRIMARY KEY (day, platform, source))').run()
    await db.prepare(
      'INSERT INTO stats_daily_new (day, platform, source, analyses, analyse_ok,' +
      ' analyse_fail, downloads, download_ok, download_fail)' +
      " SELECT day, platform, 'web', analyses, analyse_ok, analyse_fail," +
      ' downloads, download_ok, download_fail FROM stats_daily').run()
    await db.prepare('DROP TABLE stats_daily').run()
    await db.prepare('ALTER TABLE stats_daily_new RENAME TO stats_daily').run()
  }
  if (!(await hasSource('platform_status'))) {
    await db.prepare(
      'CREATE TABLE platform_status_new (' +
      'platform TEXT NOT NULL, ' +
      "source TEXT NOT NULL DEFAULT 'web', " +
      'last_success_at INTEGER, last_failure_at INTEGER, ' +
      'last_failure_reason TEXT, last_event_at INTEGER, ' +
      'consecutive_failures INTEGER NOT NULL DEFAULT 0, ' +
      'PRIMARY KEY (platform, source))').run()
    await db.prepare(
      'INSERT INTO platform_status_new (platform, source, last_success_at,' +
      ' last_failure_at, last_failure_reason, last_event_at, consecutive_failures)' +
      " SELECT platform, 'web', last_success_at, last_failure_at," +
      ' last_failure_reason, last_event_at, consecutive_failures' +
      ' FROM platform_status').run()
    await db.prepare('DROP TABLE platform_status').run()
    await db.prepare('ALTER TABLE platform_status_new RENAME TO platform_status').run()
  }
  if (!(await hasSource('alerts'))) {
    await db.prepare(
      "ALTER TABLE alerts ADD COLUMN source TEXT NOT NULL DEFAULT 'web'").run()
  }
}

/** Phase 5A migration: add Reliability Engine columns to an existing
 *  platform_status table (additive only, no data loss). No-op on a
 *  fresh database, whose CREATE TABLE already carries the columns. */
/** ADD COLUMN that tolerates a concurrent isolate winning the same
 *  migration first (observed live 2026-12-18: two admin GETs 500'd
 *  once during the auth_streak migration, then recovered). Only the
 *  duplicate-column outcome is swallowed; real errors still throw. */
async function addColumnIfMissing(db, table, name, type) {
  try {
    await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`).run()
  } catch (e) {
    if (!/duplicate column/i.test(String(e && e.message || e))) throw e
  }
}

async function migrateHealthColumns(db) {
  const { results } = await db.prepare('PRAGMA table_info(platform_status)').all()
  const have = new Set((results || []).map((c) => c.name))
  const wanted = {
    health_state: 'TEXT', health_since: 'INTEGER',
    last_latency_ms: 'INTEGER',
    latency_sum_ms: 'INTEGER NOT NULL DEFAULT 0',
    latency_count: 'INTEGER NOT NULL DEFAULT 0',
    success_count: 'INTEGER NOT NULL DEFAULT 0',
    failure_count: 'INTEGER NOT NULL DEFAULT 0',
    fault_streak: 'INTEGER NOT NULL DEFAULT 0',
    unsupported_streak: 'INTEGER NOT NULL DEFAULT 0',
    auth_streak: 'INTEGER NOT NULL DEFAULT 0',
    last_error_code: 'TEXT',
  }
  for (const [name, type] of Object.entries(wanted)) {
    if (!have.has(name)) {
      await addColumnIfMissing(db, 'platform_status', name, type)
    }
  }
}

/** Alerts-center migration (additive only): read/dismissed state on
 *  platform alerts + crash reports, plus alert_state for virtual items
 *  (sent app announcement, system notices) that have no row of their
 *  own. Clearing in the center is a soft dismiss — the underlying
 *  rows are never hard-deleted here. No-op once migrated. */
async function migrateAlertCenterColumns(db) {
  for (const table of ['alerts', 'crash_reports']) {
    const { results } = await db.prepare(`PRAGMA table_info(${table})`).all()
    const have = new Set((results || []).map((c) => c.name))
    for (const name of ['read_at', 'dismissed_at']) {
      if (!have.has(name)) {
        await addColumnIfMissing(db, table, name, 'INTEGER')
      }
    }
  }
  await db.prepare(
    'CREATE TABLE IF NOT EXISTS alert_state (' +
    'item_key TEXT PRIMARY KEY, read_at INTEGER, dismissed_at INTEGER)').run()
}

function ensureSchema(db) {
  if (!schemaReadyByDb.has(db)) {
    schemaReadyByDb.set(db, (async () => {
      // Schema versioning + cold-isolate fast path: once migrations
      // have recorded the current version, one read replaces ~15 DDL
      // statements and PRAGMA probes on every cold isolate (fewer D1
      // statements; see docs/REMEDIATION-WS3-WS10.md). A database
      // recorded as newer than this code fails closed. Missing
      // schema_meta (fresh or pre-versioning database) falls through
      // to the full idempotent DDL + migrations below.
      let recordedVersion = null
      try {
        const row = await db.prepare(
          "SELECT v FROM schema_meta WHERE k = 'schema_version'").first()
        recordedVersion = row ? Number(row.v) : null
      } catch { recordedVersion = null }
      if (Number.isFinite(recordedVersion) && recordedVersion != null) {
        if (recordedVersion > SCHEMA_VERSION) {
          throw err(503,
            'قاعدة البيانات بإصدار أحدث من الكود الحالي. اترفض التشغيل حمايةً للبيانات.')
        }
        if (recordedVersion === SCHEMA_VERSION) return
      }
      if (!attestedDbs.has(db)) {
        // Zero-write before identity proof: schema DDL/migration is
        // a mutation, so an unattested (possibly misbound/cloned)
        // database is never written by read paths either.
        throw err(503, 'هوية قاعدة البيانات غير مثبتة.', null,
          'configuration_error', false)
      }
      await db.prepare(
        'CREATE TABLE IF NOT EXISTS db (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)').run()
      // Aggregate-only statistics: daily counters per platform and the
      // last success/failure per platform. No IPs, user agents, URLs,
      // cookies or any per-visitor data is ever stored here.
      // Counters/status are classified by source: 'web' (website
      // analyse/download) vs 'app' (aggregate events the Android app
      // reports to /api/app-stats). Rows predating the split are 'web'.
      await db.prepare(
        'CREATE TABLE IF NOT EXISTS stats_daily (' +
        'day TEXT NOT NULL, platform TEXT NOT NULL, ' +
        "source TEXT NOT NULL DEFAULT 'web', " +
        'analyses INTEGER NOT NULL DEFAULT 0, analyse_ok INTEGER NOT NULL DEFAULT 0, ' +
        'analyse_fail INTEGER NOT NULL DEFAULT 0, downloads INTEGER NOT NULL DEFAULT 0, ' +
        'download_ok INTEGER NOT NULL DEFAULT 0, download_fail INTEGER NOT NULL DEFAULT 0, ' +
        'PRIMARY KEY (day, platform, source))').run()
      await db.prepare(
        'CREATE TABLE IF NOT EXISTS platform_status (' +
        'platform TEXT NOT NULL, ' +
        "source TEXT NOT NULL DEFAULT 'web', " +
        'last_success_at INTEGER, last_failure_at INTEGER, ' +
        'last_failure_reason TEXT, last_event_at INTEGER, ' +
        'consecutive_failures INTEGER NOT NULL DEFAULT 0, ' +
        // Phase 5A Reliability Engine (additive; existing rows keep
        // working and the new counters simply start from zero):
        'health_state TEXT, health_since INTEGER, ' +
        'last_latency_ms INTEGER, latency_sum_ms INTEGER NOT NULL DEFAULT 0, ' +
        'latency_count INTEGER NOT NULL DEFAULT 0, ' +
        'success_count INTEGER NOT NULL DEFAULT 0, ' +
        'failure_count INTEGER NOT NULL DEFAULT 0, ' +
        'fault_streak INTEGER NOT NULL DEFAULT 0, ' +
        'unsupported_streak INTEGER NOT NULL DEFAULT 0, ' +
        'auth_streak INTEGER NOT NULL DEFAULT 0, last_error_code TEXT, ' +
        'PRIMARY KEY (platform, source))').run()
      // Phase 5A: health-state change history (aggregate only).
      await db.prepare(
        'CREATE TABLE IF NOT EXISTS platform_health_history (' +
        'id INTEGER PRIMARY KEY AUTOINCREMENT, platform TEXT NOT NULL, ' +
        "source TEXT NOT NULL DEFAULT 'web', " +
        'from_state TEXT, to_state TEXT NOT NULL, at INTEGER NOT NULL, ' +
        'error_code TEXT)').run()
      // Phase 5A: separate technical diagnostic log. Fixed fields only
      // (platform/source/kind/code/http status/latency) — never URLs,
      // filenames, IPs, cookies or any visitor data.
      await db.prepare(
        'CREATE TABLE IF NOT EXISTS diagnostic_logs (' +
        'id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, ' +
        'platform TEXT NOT NULL, ' +
        "source TEXT NOT NULL DEFAULT 'web', " +
        'kind TEXT NOT NULL, code TEXT NOT NULL, http_status INTEGER, ' +
        'latency_ms INTEGER)').run()
      // In-dashboard failure alerts (aggregate platform state only).
      await db.prepare(
        'CREATE TABLE IF NOT EXISTS alerts (' +
        'id INTEGER PRIMARY KEY AUTOINCREMENT, platform TEXT NOT NULL, ' +
        "source TEXT NOT NULL DEFAULT 'web', " +
        'started_at INTEGER NOT NULL, resolved_at INTEGER, reason TEXT, ' +
        'peak_failures INTEGER NOT NULL DEFAULT 0, ' +
        'threshold INTEGER NOT NULL DEFAULT 5, read_at INTEGER, ' +
        'dismissed_at INTEGER)').run()
      // Admin change log («سجل التغييرات»): time + section + summary of
      // every dashboard change, so the owner can see what changed and
      // when. Never stores passwords, secrets, session ids or IPs.
      await db.prepare(
        'CREATE TABLE IF NOT EXISTS admin_changelog (' +
        'id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, ' +
        'section TEXT NOT NULL, action TEXT NOT NULL, summary TEXT NOT NULL)').run()
      // Opt-in app crash reports (vc44, default OFF in the app):
      // minimal technical fields only, sanitized server-side too.
      // No URLs, accounts, IPs or user agents are stored.
      await db.prepare(
        'CREATE TABLE IF NOT EXISTS crash_reports (' +
        'id INTEGER PRIMARY KEY AUTOINCREMENT, received_at INTEGER NOT NULL, ' +
        'version_code INTEGER NOT NULL, android_sdk INTEGER NOT NULL, ' +
        'device_model TEXT NOT NULL, exception_class TEXT NOT NULL, ' +
        'message TEXT NOT NULL, frames TEXT NOT NULL, client_ts INTEGER, ' +
        'read_at INTEGER, dismissed_at INTEGER)').run()
      await migrateStatsSource(db)
      await migrateHealthColumns(db)
      await migrateAlertCenterColumns(db)
      await db.prepare(
        'CREATE TABLE IF NOT EXISTS schema_meta (' +
        'k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER)').run()
      await db.prepare(
        'INSERT INTO schema_meta (k, v, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(k) DO UPDATE SET v = excluded.v, ' +
        'updated_at = excluded.updated_at')
        .bind('schema_version', String(SCHEMA_VERSION), Date.now()).run()
    })().catch((e) => { schemaReadyByDb.delete(db); throw e }))
  }
  return schemaReadyByDb.get(db)
}
async function storeGet(db, key) {
  await ensureSchema(db)
  const row = await db.prepare('SELECT v, exp FROM db WHERE k = ?').bind(key).first()
  if (!row) return null
  if (row.exp && row.exp < Date.now()) {
    if (attestedDbs.has(db)) await storeDelete(db, key)
    return null
  }
  return row.v
}
async function storePut(db, key, value, ttlSeconds) {
  await ensureSchema(db)
  const exp = ttlSeconds ? Date.now() + ttlSeconds * 1000 : null
  await db.prepare(
    'INSERT INTO db (k, v, exp) VALUES (?, ?, ?) ' +
    'ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp')
    .bind(key, value, exp).run()
}
async function storeDelete(db, key) {
  await ensureSchema(db)
  await db.prepare('DELETE FROM db WHERE k = ?').bind(key).run()
}
async function storeKeys(db, prefix) {
  await ensureSchema(db)
  const { results } = await db.prepare(
    'SELECT k FROM db WHERE k LIKE ? ORDER BY k').bind(prefix + '%').all()
  return (results || []).map((r) => r.k)
}

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}
function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16)
  return out
}
function randomHex(n) {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(n)))
}
function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function pbkdf2Hex(password, saltHex, iterations) {
  // Chained rounds (see PBKDF2_MAX_PER_CALL): round 1 is plain
  // PBKDF2-HMAC-SHA256(password, salt) so hashes stored at <=100,000
  // iterations verify exactly as before. Later rounds derive from the
  // previous round's 32-byte output with a round-tagged salt, so a
  // 600,000-iteration hash costs 6 x 100,000 iterations of work and no
  // single deriveBits call exceeds the Workers ceiling.
  const salt = hexToBytes(saltHex)
  let material = new TextEncoder().encode(password)
  let remaining = Math.max(1, Math.floor(iterations) || 1)
  for (let round = 0; remaining > 0; round++) {
    const chunk = Math.min(PBKDF2_MAX_PER_CALL, remaining)
    const roundSalt = round === 0 ? salt
      : new Uint8Array([...salt, round])
    const key = await crypto.subtle.importKey(
      'raw', material, 'PBKDF2', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: roundSalt, iterations: chunk },
      key, 256)
    material = new Uint8Array(bits)
    remaining -= chunk
  }
  return bytesToHex(material)
}

// ------------------------------------------ password KDF record format
// Current (v2, written by setup / change-password / login upgrade):
//   auth.kdf = { algorithm: 'PBKDF2-HMAC-SHA256-CHAINED', version: 2,
//                iterations: 600000, salt: <hex >=16 bytes>,
//                hash: <64 hex chars = 32 bytes> }
//   auth.salt / auth.hash / auth.iterations mirror kdf exactly, so a
//   rollback to pre-v2 code (which reads only the top-level fields
//   and derives the same chained rounds) still verifies the password.
// Legacy implicit (v1, no auth.kdf): top-level salt/hash/iterations
// only. iterations <= 100,000 is plain standard PBKDF2-HMAC-SHA256;
// iterations > 100,000 is the same chained construction as v2, just
// unlabelled. Verification accepts both, rejects anything malformed
// (unknown algorithm/version, non-integer or >2,000,000 iterations,
// salt under 16 bytes or non-hex, hash not 32-byte hex, top-level
// fields disagreeing with kdf) BEFORE deriving, and compares in
// constant time. A successful login against legacy or <600,000
// records rewrites the record as v2 (fresh salt) in the same auth
// storePut that records lastLoginAt; sessions are untouched.
function validKdfFields(salt, hash, iterations) {
  return typeof salt === 'string' && salt.length >= 32 &&
    salt.length <= 256 && salt.length % 2 === 0 &&
    /^[0-9a-fA-F]+$/.test(salt) &&
    typeof hash === 'string' && /^[0-9a-fA-F]{64}$/.test(hash) &&
    Number.isInteger(iterations) && iterations >= 1 &&
    iterations <= PBKDF2_MAX_ITERATIONS
}
function parsePasswordKdf(auth) {
  if (!auth || typeof auth !== 'object' || Array.isArray(auth)) return null
  if (auth.kdf !== undefined) {
    const kdf = auth.kdf
    if (!kdf || typeof kdf !== 'object' || Array.isArray(kdf)) return null
    if (kdf.algorithm !== PBKDF2_KDF_ALGORITHM ||
        kdf.version !== PBKDF2_KDF_VERSION ||
        !validKdfFields(kdf.salt, kdf.hash, kdf.iterations)) return null
    // Rollback-compat mirror, when present, must agree with kdf; a
    // disagreement means a corrupt/tampered record, not a choice of
    // two hashes to try.
    if (auth.salt !== undefined &&
        String(auth.salt).toLowerCase() !== kdf.salt.toLowerCase()) return null
    if (auth.hash !== undefined &&
        String(auth.hash).toLowerCase() !== kdf.hash.toLowerCase()) return null
    if (auth.iterations !== undefined &&
        auth.iterations !== kdf.iterations) return null
    return { algorithm: PBKDF2_KDF_ALGORITHM, version: PBKDF2_KDF_VERSION,
      iterations: kdf.iterations, salt: kdf.salt.toLowerCase(),
      hash: kdf.hash.toLowerCase(), explicit: true }
  }
  if (!validKdfFields(auth.salt, auth.hash, auth.iterations)) return null
  return {
    algorithm: auth.iterations <= PBKDF2_MAX_PER_CALL
      ? PBKDF2_STANDARD_ALGORITHM : PBKDF2_KDF_ALGORITHM,
    version: 1, iterations: auth.iterations,
    salt: auth.salt.toLowerCase(), hash: auth.hash.toLowerCase(),
    explicit: false,
  }
}
function passwordKdfNeedsUpgrade(kdf) {
  return !!kdf && (kdf.version !== PBKDF2_KDF_VERSION ||
    kdf.iterations < PBKDF2_ITERATIONS)
}
/** Honest, secret-free description for the security endpoint /
 *  diagnostics: algorithm + version + iterations, never salt/hash. */
function passwordKdfInfo(auth) {
  const kdf = parsePasswordKdf(auth)
  if (!kdf) {
    return { algorithm: 'unknown', version: null, iterations: 0,
      targetIterations: PBKDF2_ITERATIONS, upgradePending: true,
      malformed: true }
  }
  return { algorithm: kdf.algorithm, version: kdf.version,
    iterations: kdf.iterations, targetIterations: PBKDF2_ITERATIONS,
    upgradePending: passwordKdfNeedsUpgrade(kdf), malformed: false }
}
async function verifyPassword(password, auth) {
  const kdf = parsePasswordKdf(auth)
  if (!kdf) return { ok: false, malformed: true, kdf: null, needsUpgrade: false }
  if (typeof password !== 'string') {
    return { ok: false, malformed: false, kdf, needsUpgrade: false }
  }
  const computed = await pbkdf2Hex(password, kdf.salt, kdf.iterations)
  const ok = timingSafeEqual(computed, kdf.hash)
  return { ok, malformed: false, kdf,
    needsUpgrade: ok && passwordKdfNeedsUpgrade(kdf) }
}
/** Hash `password` as a fresh v2 record (unique random salt) and
 *  write it into `auth`, keeping the legacy top-level mirror synced.
 *  Fields are assigned only after derivation succeeds, so a failure
 *  leaves the previous record intact. */
async function applyPasswordKdf(auth, password) {
  const salt = randomHex(16)
  const hash = await pbkdf2Hex(password, salt, PBKDF2_ITERATIONS)
  auth.kdf = { algorithm: PBKDF2_KDF_ALGORITHM,
    version: PBKDF2_KDF_VERSION, iterations: PBKDF2_ITERATIONS, salt, hash }
  auth.salt = salt
  auth.hash = hash
  auth.iterations = PBKDF2_ITERATIONS
  return auth.kdf
}
function malformedAuthError() {
  return err(503,
    'إعدادات كلمة سر الأدمن المخزنة مش سليمة، فاترفض تسجيل الدخول حمايةً للحساب. راجع سجل الأمان قبل أي محاولة تانية.',
    null, 'configuration_error', false)
}

async function hmacHex(secretHex, message) {
  const key = await crypto.subtle.importKey(
    'raw', hexToBytes(secretHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))
  return bytesToHex(new Uint8Array(sig))
}

function parseCookies(request) {
  const out = {}
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim()
  }
  return out
}

function sessionCookie(value, maxAge) {
  return `${ADMIN_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`
}

// ------------------------------------------------- crash reports
// vc44 opt-in crash reports from the app (Settings toggle default
// OFF). The app sanitizes before sending; the server sanitizes
// again and stores ONLY these minimal fields — extra fields are
// ignored, URLs/emails/paths/tokens are stripped from the message.
function sanitizeCrashText(raw, cap) {
  let s = typeof raw === 'string' ? raw : ''
  s = s.replace(/https?:\/\/\S+/g, '[url]')
  s = s.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
  s = s.replace(/(\/[^\s:]+)+/g, '[path]')
  s = s.replace(/[A-Za-z0-9_\-]{24,}/g, '[token]')
  s = s.replace(/\s+/g, ' ').trim()
  return s.slice(0, cap)
}

function validateCrashReport(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const versionCode = body.versionCode
  const androidSdk = body.androidSdk
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 100000) return null
  if (!Number.isInteger(androidSdk) || androidSdk < 21 || androidSdk > 100) return null
  const exceptionClass = sanitizeCrashText(body.exceptionClass, 128)
  if (!/^[\w.$]+$/.test(exceptionClass)) return null
  const framesIn = Array.isArray(body.frames) ? body.frames : []
  const frames = framesIn.slice(0, 8)
    .map((f) => sanitizeCrashText(f, 200))
    .filter((f) => /^[\w.$:]+$/.test(f))
  const clientTs = Number.isInteger(body.timestampMs) &&
    body.timestampMs > 0 ? body.timestampMs : null
  return {
    versionCode,
    androidSdk,
    deviceModel: sanitizeCrashText(body.deviceModel, 64),
    exceptionClass,
    message: sanitizeCrashText(body.message, 200),
    frames,
    clientTs,
  }
}

async function storeCrashReport(db, report) {
  await ensureSchema(db)
  await db.prepare(
    'INSERT INTO crash_reports (received_at, version_code, android_sdk, ' +
    'device_model, exception_class, message, frames, client_ts) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(Date.now(), report.versionCode, report.androidSdk,
      report.deviceModel, report.exceptionClass, report.message,
      JSON.stringify(report.frames), report.clientTs).run()
  // Retention: 180 days and at most the newest 200 reports.
  await db.prepare('DELETE FROM crash_reports WHERE received_at < ?')
    .bind(Date.now() - 180 * 86400000).run()
  await db.prepare(
    'DELETE FROM crash_reports WHERE id NOT IN ' +
    '(SELECT id FROM crash_reports ORDER BY id DESC LIMIT 200)').run()
}

async function readCrashReports(db) {
  await ensureSchema(db)
  const { results } = await db.prepare(
    'SELECT id, received_at, version_code, android_sdk, device_model, ' +
    'exception_class, message, frames FROM crash_reports ' +
    'ORDER BY id DESC LIMIT 50').all()
  const reports = (results || []).map((r) => ({
    id: r.id,
    receivedAt: r.received_at,
    versionCode: r.version_code,
    androidSdk: r.android_sdk,
    deviceModel: r.device_model,
    exceptionClass: r.exception_class,
    message: r.message,
    frames: (() => { try { return JSON.parse(r.frames) } catch { return [] } })(),
  }))
  const byException = {}
  for (const r of reports) {
    byException[r.exceptionClass] = (byException[r.exceptionClass] || 0) + 1
  }
  return { reports, total: reports.length, byException }
}

async function readJsonBody(request, cap) {
  const raw = await readCappedText(request, cap)
  try { return JSON.parse(raw) } catch { throw err(400, 'بيانات الطلب مش سليمة.') }
}

async function getAuth(db) {
  const raw = await storeGet(db, 'auth')
  if (!raw) return null
  try { return JSON.parse(raw) } catch { return null }
}

/** Returns {sid, auth} for a valid session cookie, else null. */
async function requireSession(request, db) {
  const auth = await getAuth(db)
  if (!auth) return null
  const cookies = parseCookies(request)
  // Current __Host- name first, legacy name as read-only fallback so
  // a session issued before the rename keeps working until expiry.
  const raw = cookies[ADMIN_COOKIE] || cookies[LEGACY_ADMIN_COOKIE] || ''
  const dot = raw.lastIndexOf('.')
  if (dot < 1) return null
  const sid = raw.slice(0, dot)
  const sig = raw.slice(dot + 1)
  if (!/^[0-9a-f]{32,64}$/.test(sid)) return null
  const expected = await hmacHex(auth.sessionSecret, 'session:' + sid)
  if (!timingSafeEqual(sig, expected)) return null
  const sessionRaw = await storeGet(db, 'session:' + sid)
  if (!sessionRaw) return null
  let session
  try {
    session = JSON.parse(sessionRaw)
    if (!session.expiresAt || session.expiresAt < Date.now()) return null
  } catch { return null }
  const now = Date.now()
  // Idle timeout: an unused session is revoked server-side (row
  // deleted), not merely ignored. Legacy sessions without an idle
  // deadline get a fresh window now (grace) instead of being cut.
  if (session.idleExpiresAt && session.idleExpiresAt < now) {
    try { await storeDelete(db, 'session:' + sid) } catch { /* already gone */ }
    return null
  }
  // Last-seen for the «أمان الحساب» sessions list, refreshed at most
  // every 5 minutes so normal requests stay read-only. The idle
  // deadline slides with the same write. Times only — no IP or
  // device data is stored for sessions.
  if (!session.idleExpiresAt || !session.lastSeenAt ||
      now - session.lastSeenAt > 5 * 60 * 1000) {
    session.lastSeenAt = now
    session.idleExpiresAt = Math.min(session.expiresAt, now + SESSION_IDLE_MS)
    try {
      await storePut(db, 'session:' + sid, JSON.stringify(session),
        Math.max(60, Math.floor((session.expiresAt - now) / 1000)))
    } catch { /* last-seen is informational; never block the request */ }
  }
  return { sid, auth, session }
}

async function createSession(db, auth) {
  const sid = randomHex(24)
  const now = Date.now()
  const expiresAt = now + SESSION_TTL_S * 1000
  await storePut(db, 'session:' + sid,
    JSON.stringify({
      createdAt: now, lastSeenAt: now, expiresAt,
      idleExpiresAt: Math.min(expiresAt, now + SESSION_IDLE_MS),
    }),
    SESSION_TTL_S)
  const sig = await hmacHex(auth.sessionSecret, 'session:' + sid)
  return { sid, cookie: sessionCookie(`${sid}.${sig}`, SESSION_TTL_S) }
}

/** Enforce MAX_ADMIN_SESSIONS after a login/setup: revoke the oldest
 *  sessions beyond the cap, never the just-created one. Best-effort:
 *  a pruning failure must not block a valid login. */
async function pruneSessions(db, keepSid) {
  try {
    const keys = await storeKeys(db, 'session:')
    const rows = []
    for (const key of keys) {
      const sid = key.slice('session:'.length)
      let rec = null
      try { rec = JSON.parse((await storeGet(db, key)) || 'null') } catch { rec = null }
      if (!rec || !rec.expiresAt || rec.expiresAt < Date.now()) {
        if (sid !== keepSid) await storeDelete(db, key)
        continue
      }
      rows.push({ sid, createdAt: rec.createdAt || 0 })
    }
    rows.sort((a, b) => b.createdAt - a.createdAt) // newest first
    let revoked = 0
    for (const row of rows.slice(MAX_ADMIN_SESSIONS)) {
      if (row.sid === keepSid) continue
      await storeDelete(db, 'session:' + row.sid)
      revoked++
    }
    return revoked
  } catch { return 0 }
}

/** New-password policy (setup/change only; login is never checked,
 *  so an existing shorter password keeps working). Returns an Arabic
 *  error message, or null when acceptable. */
function passwordPolicyError(password) {
  if (typeof password !== 'string' ||
      password.length < PASSWORD_MIN_LENGTH ||
      password.length > PASSWORD_MAX_LENGTH) {
    return `كلمة السر لازم تكون ${PASSWORD_MIN_LENGTH} حرف على الأقل.`
  }
  if (/^(.)\1+$/.test(password)) {
    return 'كلمة السر ضعيفة: ما ينفعش تكون حرف واحد مكرر.'
  }
  const lower = password.toLowerCase()
  if (lower.includes('vidoza') || lower.includes('password') ||
      lower.includes('123456')) {
    return 'كلمة السر ضعيفة: تجنّب كلمات متوقعة زي اسم الموقع أو تسلسل أرقام.'
  }
  return null
}

async function csrfToken(auth, sid) {
  return hmacHex(auth.sessionSecret, 'csrf:' + sid)
}

async function requireAdmin(request, db) {
  const session = await requireSession(request, db)
  if (!session) throw err(401, 'لازم تسجل دخول الأول.')
  const expected = await csrfToken(session.auth, session.sid)
  if (!timingSafeEqual(request.headers.get('x-csrf-token') || '', expected)) {
    throw err(403, 'رمز الحماية مش صالح. حدّث الصفحة وجرّب تاني.')
  }
  return session
}

// Temporary caches only: last diagnostics report + cached latest-app
// URL. Clearing them never touches content, sessions, settings or stats;
// both rebuild themselves on next use.
const TEMP_CACHE_KEYS = ['diagnostics:last', 'latestApp']
async function clearTempCache(db) {
  const cleared = []
  for (const key of TEMP_CACHE_KEYS) {
    if (await storeGet(db, key)) cleared.push(key)
    await storeDelete(db, key)
  }
  latestAppCache = { url: null, at: 0, ttl: 0 }
  return cleared
}

// ------------------------------------------------- ad slots
// «المساحات الإعلانية»: owner-controlled. Two slots (below the tool,
// between sections), both far from the download buttons. Sources: a
// built-in test creative («إعلان تجريبي», the default until the owner
// saves his own settings — no external network, tracking or clicks),
// Google AdSense (publisher+slot ids only), an image+link, or custom
// code which the site renders inside a sandboxed iframe — never
// inline in the page.
const ADS_KEY = 'ads'
const AD_SLOT_IDS = ['below-tool', 'between-sections']
const emptyAdSlot = () => ({ enabled: false, source: 'adsense',
  publisherId: '', slotId: '', code: '', imageUrl: '', linkUrl: '', alt: '' })
function validateAds(input) {
  const out = {}
  for (const id of AD_SLOT_IDS) {
    const v = input?.[id] && typeof input[id] === 'object' ? input[id] : {}
    const source = ['test', 'adsense', 'custom', 'image'].includes(v.source) ? v.source : 'adsense'
    const slot = {
      enabled: v.enabled === true, source,
      publisherId: cleanStr(v.publisherId ?? '', 40, 'معرف الناشر'),
      slotId: cleanStr(v.slotId ?? '', 40, 'معرف الوحدة'),
      code: typeof v.code === 'string' ? v.code.slice(0, 8000) : '',
      imageUrl: cleanUrl(v.imageUrl, 'رابط صورة الإعلان'),
      linkUrl: cleanUrl(v.linkUrl, 'رابط الإعلان'),
      alt: cleanStr(v.alt ?? '', 200, 'نص الإعلان البديل'),
    }
    if (slot.publisherId && !/^ca-pub-\d{10,20}$/.test(slot.publisherId)) {
      throw err(400, 'معرف ناشر AdSense لازم يكون بصيغة ca-pub- وبعده أرقام.')
    }
    if (slot.slotId && !/^\d{5,20}$/.test(slot.slotId)) {
      throw err(400, 'معرف وحدة AdSense لازم يكون أرقام بس.')
    }
    out[id] = slot
  }
  return out
}
const defaultAds = () => Object.fromEntries(AD_SLOT_IDS.map((id) => [id,
  { ...emptyAdSlot(), enabled: true, source: 'test' }]))
async function readAds(db) {
  // No saved settings yet: both slots show the built-in test creative.
  // Once the owner saves from the dashboard (disable, or a real ad),
  // the stored settings win exactly as saved.
  if (!db) return defaultAds()
  try {
    const raw = await storeGet(db, ADS_KEY)
    return raw ? validateAds(JSON.parse(raw)) : defaultAds()
  } catch { return defaultAds() }
}
const adSlotReady = (slot) => Boolean(slot.enabled && (
  slot.source === 'test' ||
  (slot.source === 'adsense' && slot.publisherId && slot.slotId) ||
  (slot.source === 'custom' && slot.code.trim()) ||
  (slot.source === 'image' && slot.imageUrl && slot.linkUrl)))

// ------------------------------------------------- account security
// «أمان الحساب»: change password, open sessions, failed-login log.
// Privacy: only timestamps are stored/shown — no IPs or device data.
// Session rows are identified to the dashboard by an opaque ref (a
// truncated SHA-256 of the sid); the raw sid never leaves the server.

const LOGIN_FAIL_LOG_KEY = 'loginfail-log'
const LOGIN_LOCK_THRESHOLD = 5
const LOGIN_LOCK_SECONDS = 900

/** Lockout counter key: truncated SHA-256 of the IP, like the rate
 *  limiter buckets — a raw IP is never stored in D1. */
async function loginFailKey(ip) {
  return 'loginfail:' + (await ipBucketKey(ip))
}

/** Current consecutive-fail count for this IP. Reads the legacy
 *  raw-IP key too so an in-progress lockout survives the upgrade;
 *  writes always go to the hashed key and drop the legacy row. */
async function readLoginFails(db, ip) {
  const hashed = Number((await storeGet(db, await loginFailKey(ip))) || 0)
  const legacy = Number((await storeGet(db, 'loginfail:' + ip)) || 0)
  return Math.max(hashed, legacy)
}
async function writeLoginFails(db, ip, count) {
  await storePut(db, await loginFailKey(ip), String(count), LOGIN_LOCK_SECONDS)
  try { await storeDelete(db, 'loginfail:' + ip) } catch { /* legacy cleanup */ }
}
async function clearLoginFails(db, ip) {
  await storeDelete(db, await loginFailKey(ip))
  try { await storeDelete(db, 'loginfail:' + ip) } catch { /* legacy cleanup */ }
}

async function sessionRef(sid) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('session-ref:' + sid))
  return bytesToHex(new Uint8Array(digest)).slice(0, 16)
}

async function listSessions(db, currentSid) {
  const keys = await storeKeys(db, 'session:')
  const out = []
  for (const key of keys) {
    const sid = key.slice('session:'.length)
    const raw = await storeGet(db, key)
    if (!raw) continue
    let rec
    try { rec = JSON.parse(raw) } catch { continue }
    if (!rec.expiresAt || rec.expiresAt < Date.now()) continue
    out.push({
      ref: await sessionRef(sid),
      createdAt: rec.createdAt || null,
      lastSeenAt: rec.lastSeenAt || rec.createdAt || null,
      expiresAt: rec.expiresAt,
      current: sid === currentSid,
    })
  }
  out.sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0))
  return out
}

async function revokeOtherSessions(db, keepSid) {
  const keys = await storeKeys(db, 'session:')
  let revoked = 0
  for (const key of keys) {
    if (key === 'session:' + keepSid) continue
    await storeDelete(db, key)
    revoked++
  }
  return revoked
}

async function recordFailedLogin(db) {
  try {
    const raw = await storeGet(db, LOGIN_FAIL_LOG_KEY)
    const log = raw ? JSON.parse(raw) : []
    const list = Array.isArray(log) ? log.filter((t) => typeof t === 'number') : []
    list.push(Date.now())
    await storePut(db, LOGIN_FAIL_LOG_KEY,
      JSON.stringify(list.slice(-50)), 30 * 24 * 3600)
  } catch { /* the log must never break the login response */ }
}

async function readFailedLogins(db) {
  try {
    const raw = await storeGet(db, LOGIN_FAIL_LOG_KEY)
    const log = raw ? JSON.parse(raw) : []
    return Array.isArray(log)
      ? log.filter((t) => typeof t === 'number').sort((a, b) => b - a)
      : []
  } catch { return [] }
}

// ------------------------------------------------- content validation

const PAGE_IDS = ['instagram', 'facebook', 'x', 'pinterest', 'threads',
  'tiktok', 'youtube', 'snapchat', 'privacy', 'terms']

function cleanStr(v, max, label) {
  if (typeof v !== 'string') throw err(400, `قيمة «${label}» مش نص.`)
  const s = v.replace(/\r\n/g, '\n').trim()
  if (s.length > max) throw err(400, `«${label}» أطول من الحد المسموح (${max} حرف).`)
  return s
}
function cleanUrl(v, label) {
  const s = cleanStr(v ?? '', 500, label)
  if (s && !s.startsWith('https://')) throw err(400, `رابط «${label}» لازم يبدأ بـ https://`)
  return s
}
function cleanCards(v, maxItems, label) {
  if (!Array.isArray(v) || v.length > maxItems) {
    throw err(400, `قائمة «${label}» مش صالحة.`)
  }
  return v.map((c) => ({
    title: cleanStr(c?.title ?? '', 160, label),
    body: cleanStr(c?.body ?? '', 1200, label),
  })).filter((c) => c.title || c.body)
}

function cleanScheduleTime(v, label) {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  // Sanity window: 2020-01-01 .. 2100-01-01 epoch ms.
  if (!Number.isFinite(n) || n < 1577836800000 || n > 4102444800000) {
    throw err(400, `وقت «${label}» مش صالح.`)
  }
  return Math.round(n)
}

/** Effective announcement state at `now`: the manual toggle gates the
 *  bar, and a schedule window (when set) shows it only inside the
 *  window. Evaluated server-side in /api/content. */
function announcementEffective(a, now = Date.now()) {
  if (!a || a.enabled !== true) return false
  if (typeof a.startAt === 'number' && now < a.startAt) return false
  if (typeof a.endAt === 'number' && now >= a.endAt) return false
  return true
}

/** Whitelist-validate an edited content document. Unknown keys are dropped,
 *  every text is plain text with a length cap, links are https-only. */
function validateContent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw err(400, 'بيانات المحتوى مش سليمة.')
  }
  const a = input.announcement || {}
  const h = input.home || {}
  const l = input.links || {}
  const faqIn = Array.isArray(h.faq) ? h.faq : null
  if (!faqIn || faqIn.length > 30) throw err(400, 'قائمة الأسئلة مش صالحة.')
  const content = {
    announcement: {
      enabled: a.enabled === true,
      text: cleanStr(a.text ?? '', 300, 'نص الإعلان'),
      url: cleanUrl(a.url, 'رابط الإعلان'),
      // Optional schedule window (epoch ms). The dashboard enters these
      // as Africa/Cairo wall time; null = no bound on that side. The
      // manual enabled toggle still gates the bar inside the window.
      startAt: cleanScheduleTime(a.startAt, 'بداية جدولة الإعلان'),
      endAt: cleanScheduleTime(a.endAt, 'نهاية جدولة الإعلان'),
    },
    home: {
      heroTitle: cleanStr(h.heroTitle ?? '', 300, 'العنوان الرئيسي'),
      heroDesc: cleanStr(h.heroDesc ?? '', 1000, 'الوصف الرئيسي'),
      platformsTitle: cleanStr(h.platformsTitle ?? '', 300, 'عنوان المنصات'),
      platformsDesc: cleanStr(h.platformsDesc ?? '', 1000, 'وصف المنصات'),
      featuresTitle: cleanStr(h.featuresTitle ?? '', 300, 'عنوان المميزات'),
      features: cleanCards(h.features, 12, 'المميزات'),
      howTitle: cleanStr(h.howTitle ?? '', 300, 'عنوان بيشتغل إزاي'),
      steps: cleanCards(h.steps, 8, 'الخطوات'),
      appTitle: cleanStr(h.appTitle ?? '', 300, 'عنوان التطبيق'),
      appDesc: cleanStr(h.appDesc ?? '', 1500, 'وصف التطبيق'),
      faqTitle: cleanStr(h.faqTitle ?? '', 300, 'عنوان الأسئلة'),
      faq: faqIn.map((f) => ({
        q: cleanStr(f?.q ?? '', 300, 'السؤال'),
        a: cleanStr(f?.a ?? '', 2000, 'الإجابة'),
      })).filter((f) => f.q && f.a),
      footerTagline: cleanStr(h.footerTagline ?? '', 300, 'نص الفوتر'),
    },
    // Footer icon visibility per platform (eye toggle in «الروابط»).
    // Absent key = visible, so content saved before this feature (and
    // old backups) keeps every configured icon shown. The stored URL
    // is untouched when an icon is hidden.
    linksVisibility: Object.fromEntries(
      ['facebook', 'instagram', 'x', 'youtube', 'tiktok', 'telegram', 'whatsapp']
        .map((k) => [k, !(input.linksVisibility && input.linksVisibility[k] === false)])),
    links: {
      facebook: cleanUrl(l.facebook, 'فيسبوك'),
      instagram: cleanUrl(l.instagram, 'إنستجرام'),
      x: cleanUrl(l.x, 'إكس'),
      youtube: cleanUrl(l.youtube, 'يوتيوب'),
      tiktok: cleanUrl(l.tiktok, 'تيك توك'),
      telegram: cleanUrl(l.telegram, 'تيليجرام'),
      whatsapp: cleanUrl(l.whatsapp, 'واتساب'),
    },
    pages: {},
  }
  if (content.announcement.startAt != null && content.announcement.endAt != null &&
      content.announcement.endAt <= content.announcement.startAt) {
    throw err(400, 'نهاية جدولة الإعلان لازم تكون بعد بدايتها.')
  }
  if (input.pages && typeof input.pages === 'object' && !Array.isArray(input.pages)) {
    for (const id of PAGE_IDS) {
      const page = input.pages[id]
      if (!page || typeof page !== 'object' || Array.isArray(page)) continue
      const clean = {}
      for (const [key, value] of Object.entries(page)) {
        if (!/^[a-zA-Z0-9_-]{1,40}$/.test(key)) continue
        if (typeof value === 'string') {
          clean[key] = cleanStr(value, 6000, id)
        } else if (Array.isArray(value) && value.length <= 20) {
          clean[key] = value.map((item) => {
            if (typeof item === 'string') return cleanStr(item, 2000, id)
            if (item && typeof item === 'object' && !Array.isArray(item)) {
              const o = {}
              for (const [k2, v2] of Object.entries(item)) {
                if (/^[a-zA-Z0-9_-]{1,40}$/.test(k2) && typeof v2 === 'string') {
                  o[k2] = cleanStr(v2, 4000, id)
                }
              }
              return o
            }
            return null
          }).filter((x) => x !== null)
        }
      }
      if (Object.keys(clean).length) content.pages[id] = clean
    }
  }
  if (JSON.stringify(content).length > 200_000) {
    throw err(400, 'المحتوى أكبر من الحد المسموح.')
  }
  return content
}

// ------------------------------------------------- app announcement
// Sent from the dashboard («إشعار التطبيق»): instant FCM push, with
// the Android app polling on open/foreground as fallback.
// GET /api/app-announcement when it opens and shows the notice once per
// id (dismissing stores the id on-device). Stored under its own D1 key,
// separate from the public content document. No visitor data is stored.
// Public contract: {"enabled":false} when none/disabled, otherwise
// {"enabled":true,"id","title","text","url","updatedAt":epochMs}.

const APP_ANN_KEY = 'appAnnouncement'

function validateAppAnnouncement(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw err(400, 'بيانات الإشعار مش سليمة.')
  }
  const ann = {
    title: cleanStr(input.title ?? '', 120, 'عنوان الإشعار'),
    text: cleanStr(input.text ?? '', 500, 'نص الإشعار'),
    url: cleanUrl(input.url, 'رابط الإشعار'),
  }
  if (!ann.title && !ann.text) {
    throw err(400, 'اكتب عنوان أو نص للإشعار الأول.')
  }
  return ann
}

async function readAppAnnouncement(db) {
  if (!db) return null
  try {
    const raw = await storeGet(db, APP_ANN_KEY)
    if (!raw) return null
    const ann = JSON.parse(raw)
    return ann && typeof ann === 'object' && !Array.isArray(ann) ? ann : null
  } catch { return null }
}

function publicAppAnnouncement(ann) {
  if (!ann || ann.enabled !== true) return { enabled: false }
  return {
    enabled: true,
    id: String(ann.id || ''),
    title: String(ann.title || ''),
    text: String(ann.text || ''),
    url: String(ann.url || ''),
    updatedAt: Number(ann.updatedAt) || 0,
  }
}


// ------------------------------------------------- FCM instant push
// Dashboard «إرسال الإشعار» also pushes instantly via FCM HTTP v1 to
// topic vidoza_announcements (high-priority DATA message, so the app
// shows it in foreground/background/closed states — no reopen needed).
// The service-account JSON lives ONLY in the encrypted Cloudflare
// secret env.FCM_SERVICE_ACCOUNT_JSON — never in source/GitHub/app.
// Without the secret the announcement is still saved and the vc43
// foreground poll remains the fallback; push.configured=false says so.
const FCM_TOPIC = 'vidoza_announcements'
let fcmTokenCache = { token: '', exp: 0 }

function parseServiceAccount(raw) {
  if (!raw || typeof raw !== 'string') return null
  try {
    const sa = JSON.parse(raw)
    if (!sa || typeof sa !== 'object') return null
    const projectId = String(sa.project_id || '').trim()
    const clientEmail = String(sa.client_email || '').trim()
    const privateKey = String(sa.private_key || '')
    if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(projectId)) return null
    if (!/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(clientEmail)) return null
    if (!privateKey.includes('BEGIN PRIVATE KEY')) return null
    return { projectId, clientEmail, privateKey }
  } catch { return null }
}

function b64url(bytes) {
  let bin = ''
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  for (let i = 0; i < arr.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000))
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function serviceAccountJwt(sa, nowSec = Math.floor(Date.now() / 1000)) {
  const header = b64url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })))
  const claims = b64url(new TextEncoder().encode(JSON.stringify({
    iss: sa.clientEmail,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec, exp: nowSec + 3600,
  })))
  const unsigned = header + '.' + claims
  const pem = sa.privateKey.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey(
    'pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  return unsigned + '.' + b64url(sig)
}

function buildFcmMessage(ann) {
  return {
    message: {
      topic: FCM_TOPIC,
      // Data-only + HIGH priority: app displays immediately in every
      // state; same id as the dashboard announcement for dedupe.
      data: {
        id: String(ann.id || ''),
        title: String(ann.title || ''),
        text: String(ann.text || ''),
        url: String(ann.url || ''),
        updatedAt: String(Number(ann.updatedAt) || Date.now()),
      },
      android: { priority: 'HIGH', ttl: '86400s' },
    },
  }
}

async function sendFcmAnnouncement(ann, env, fetchImpl = fetch) {
  const sa = parseServiceAccount(env?.FCM_SERVICE_ACCOUNT_JSON)
  if (!sa) return { configured: false, ok: false }
  try {
    let token = fcmTokenCache.token
    if (!token || Date.now() > fcmTokenCache.exp - 60_000) {
      const jwt = await serviceAccountJwt(sa)
      const tokRes = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') +
          '&assertion=' + encodeURIComponent(jwt),
      })
      if (!tokRes.ok) return { configured: true, ok: false, error: 'oauth_' + tokRes.status }
      const tok = await tokRes.json()
      token = String(tok.access_token || '')
      if (!token) return { configured: true, ok: false, error: 'oauth_empty' }
      fcmTokenCache = { token, exp: Date.now() + (Number(tok.expires_in) || 3600) * 1000 }
    }
    const res = await fetchImpl(
      'https://fcm.googleapis.com/v1/projects/' + sa.projectId + '/messages:send', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + token,
          'content-type': 'application/json',
        },
        body: JSON.stringify(buildFcmMessage(ann)),
      })
    if (!res.ok) return { configured: true, ok: false, error: 'fcm_' + res.status }
    const out = await res.json().catch(() => ({}))
    return { configured: true, ok: true, messageId: String(out.name || '') }
  } catch {
    return { configured: true, ok: false, error: 'fcm_exception' }
  }
}


// ------------------------------------------------- aggregate statistics
// Dashboard «الإحصائيات» + «حالة المنصات». Counters only: analyses and
// download starts per platform per Cairo day, success/failure split, and
// each platform's last success/failure (+ failure category). AGGREGATE
// ONLY — no IPs, user agents, URLs/links, filenames or cookies are stored,
// so nothing here can identify a visitor or what they downloaded.
// Recording is fire-and-forget via ctx.waitUntil and never blocks or
// breaks the analyse/download response. Preview streams (inline=1) and
// range continuations are not counted as downloads; a counted download
// is a download that started successfully (headers OK), which is stated
// in the dashboard. Daily rows older than 180 days are pruned.

const STATS_PLATFORMS = Object.keys(PLATFORM_HOSTS)

// ------------------------------------------- Phase 5A Reliability Engine
// Platform Health Monitor + Smart Download Diagnostics, fed ONLY by
// real analyse/download outcomes (no synthetic probing of external
// services, no extra load on platforms). Each platform+source is
// tracked independently: one platform failing never affects another,
// and recording is fire-and-forget so it never breaks a user response.
//
// Health states: operational | degraded | unavailable |
// authentication_required | unsupported_content | unknown.
// Thresholds are deliberately forgiving — a single bad link must not
// mark an engine down:
//   * content-specific failures (invalid link, private/deleted
//     content, unsupported content, quality unavailable, oversized
//     file) are recorded and diagnosed, but they are NOT platform
//     faults: they never raise the fault streak and never degrade
//     health on their own;
//   * 1-2 consecutive platform faults  -> degraded (not unavailable);
//   * >=3 consecutive platform faults  -> unavailable, unless the
//     dominant cause is an auth/login wall -> authentication_required;
//   * repeated unsupported-content outcomes (>=3 in a row with no
//     success in between) -> unsupported_content;
//   * a success resets the streaks and returns to operational,
//     unless the recent success rate / average latency is poor
//     enough (>=10 samples) to stay degraded;
//   * no recorded events yet -> unknown.

const HEALTH_STATES = ['operational', 'degraded', 'unavailable',
  'authentication_required', 'unsupported_content', 'unknown']
const HEALTH_LABELS_AR = {
  operational: 'شغالة',
  degraded: 'أداء متدهور',
  unavailable: 'غير متاحة حاليًا',
  authentication_required: 'محتاجة تسجيل دخول / المنصة حاجبة',
  unsupported_content: 'محتوى غير مدعوم',
  unknown: 'لسه مفيش بيانات',
}
const HEALTH_UNAVAILABLE_STREAK = 3
const HEALTH_UNSUPPORTED_STREAK = 3
const HEALTH_DEGRADED_MIN_SAMPLES = 10
const HEALTH_DEGRADED_RATE = 70 // % success below this (with samples) = degraded
const HEALTH_DEGRADED_LATENCY_MS = 8000

// Smart Download Diagnostics taxonomy. `fault: true` means the failure
// counts against platform health; content-specific causes do not.
// Every code carries a clear Arabic label + a suggested next step for
// the user. Technical detail goes to diagnostic_logs (fixed fields
// only, no URLs or visitor data).
const DIAGNOSTICS = {
  invalid_link: {
    labelAr: 'رابط غير صالح', fault: false, retryable: false,
    suggestionAr: 'تأكد إنك نسخت الرابط كامل من المنصة نفسها، والصقه زي ما هو من غير تعديل.',
  },
  content_deleted: {
    labelAr: 'المحتوى محذوف أو منتهي', fault: false, retryable: false,
    suggestionAr: 'المحتوى ده غالبًا اتحذف أو انتهى. جرّب رابط محتوى تاني لسه موجود.',
  },
  content_private: {
    labelAr: 'المحتوى خاص', fault: false, retryable: false,
    suggestionAr: 'المحتوى ده خاص أو مقيّد. جرّب رابط منشور أو فيديو عام.',
  },
  region_restricted: {
    labelAr: 'المحتوى مقيّد جغرافيًا', fault: false, retryable: false,
    suggestionAr: 'المنصة مش بتسمح بعرض المحتوى ده في منطقة خادم الموقع. جرّب تنزيله من تطبيق Vidoza على موبايلك، لأنه بيشتغل من منطقتك.',
  },
  // Auth/blocked is its own category (like Android's AUTH streak):
  // the platform is walling off the site server, which is not an
  // engine fault, so it never raises the fault streak or degrades
  // health to degraded/unavailable. Repeated auth outcomes surface
  // as the authentication_required health state instead.
  authentication_required: {
    labelAr: 'المنصة طالبة تسجيل دخول / حاجبة الخادم', fault: false, auth: true, retryable: true,
    suggestionAr: 'المنصة حاجبة خادم الموقع مؤقتًا رغم إن المحتوى ممكن يكون عام. جرّب مرة تانية بعد شوية، أو استخدم تطبيق Vidoza.',
  },
  platform_refused: {
    labelAr: 'المنصة رفضت الطلب', fault: false, auth: true, retryable: true,
    suggestionAr: 'المنصة رفضت الطلب المرة دي. حلّل الرابط من جديد وجرّب فورًا، أو استخدم التطبيق.',
  },
  extraction_failed: {
    labelAr: 'فشل استخراج الوسائط', fault: true, retryable: true,
    suggestionAr: 'تأكد إن الرابط عام وفيه فيديو أو صورة، وجرّب مرة تانية. لو اتكررت، جرّب رابط تاني من نفس المنصة.',
  },
  timeout: {
    labelAr: 'مهلة الاتصال انتهت', fault: true, retryable: true,
    suggestionAr: 'المنصة اتأخرت في الرد. استنى شوية وجرّب تاني، وتأكد من اتصالك بالإنترنت.',
  },
  connection: {
    labelAr: 'مشكلة اتصال بالمنصة', fault: true, retryable: true,
    suggestionAr: 'مقدرناش نوصل للمنصة أصلًا (مشكلة شبكة). استنى شوية وجرّب تاني، وتأكد من اتصالك بالإنترنت.',
  },
  transfer_failed: {
    labelAr: 'فشل نقل الملف', fault: true, retryable: true,
    suggestionAr: 'نقل الملف وقف قبل ما يخلص. حلّل الرابط من جديد وجرّب التحميل فورًا، ويفضل على اتصال ثابت.',
  },
  quality_unavailable: {
    labelAr: 'الجودة المطلوبة غير متاحة', fault: false, retryable: true,
    suggestionAr: 'الجودة دي مش متاحة للمحتوى ده من المصدر. اختر جودة تانية من الجودات المعروضة.',
  },
  storage: {
    labelAr: 'حجم/تخزين', fault: false, retryable: false,
    suggestionAr: 'الملف أكبر من حد التحميل من الموقع (500MB) أو مفيش مساحة كفاية. استخدم تطبيق Vidoza للملفات الكبيرة وحرّر مساحة على جهازك.',
  },
  unsupported_content: {
    labelAr: 'نوع محتوى غير مدعوم', fault: false, retryable: false,
    suggestionAr: 'نوع المحتوى ده مش مدعوم للتنزيل. جرّب رابط منشور أو فيديو أو صورة عامة.',
  },
  try_another_link: {
    labelAr: 'جرّب رابط آخر', fault: false, retryable: true,
    suggestionAr: 'ملقيناش وسائط قابلة للتحميل في الرابط ده. جرّب رابط تاني فيه فيديو أو صورة.',
  },
  rate_limit: {
    labelAr: 'حد الطلبات المؤقت', fault: false, retryable: true,
    suggestionAr: 'طلبات كتير في وقت قصير. استنى دقيقة وجرّب تاني.',
  },
  not_found: {
    labelAr: 'المسار غير موجود', fault: false, retryable: false,
    suggestionAr: 'المسار ده مش موجود في Vidoza. تأكد من الرابط أو ارجع للصفحة الرئيسية.',
  },
  method_not_allowed: {
    labelAr: 'طريقة طلب غير مسموحة', fault: false, retryable: false,
    suggestionAr: 'الطلب اتبعت بطريقة مش مسموحة للمسار ده. حدّث الصفحة وجرّب من الواجهة.',
  },
  configuration_error: {
    labelAr: 'إعدادات الخادم غير مكتملة', fault: false, retryable: false,
    suggestionAr: 'خدمة الموقع مش مهيأة دلوقتي من جهة الخادم. جرّب تطبيق Vidoza، والموقع هيرجع أول ما الإعداد يكتمل.',
  },
  other: {
    labelAr: 'سبب آخر', fault: true, retryable: true,
    suggestionAr: 'جرّب مرة تانية بعد شوية، ولو اتكررت جرّب رابط تاني أو استخدم التطبيق.',
  },
}

// Legacy failure categories (rows recorded before Phase 5A) mapped to
// the new taxonomy so old platform_status/alerts rows still render.
const LEGACY_FAILURE_CODES = {
  blocked_login: 'authentication_required',
  unavailable: 'content_private',
  no_media: 'try_another_link',
  too_large: 'storage',
  network: 'connection',
}
const FAILURE_LABELS = {
  ...Object.fromEntries(Object.entries(DIAGNOSTICS).map(([k, v]) => [k, v.labelAr])),
  blocked_login: 'المنصة حاجبة الخادم أو طالبة تسجيل دخول',
  unavailable: 'المحتوى خاص أو محذوف أو منتهي',
  no_media: 'مفيش وسائط قابلة للتحميل في الرابط',
  too_large: 'الملف أكبر من حد الموقع (500MB)',
  network: 'مشكلة شبكة أو مهلة عند المنصة',
}

function normaliseDiagCode(code) {
  if (DIAGNOSTICS[code]) return code
  if (LEGACY_FAILURE_CODES[code]) return LEGACY_FAILURE_CODES[code]
  return 'other'
}

/** Classify an analyse/download error into the diagnostics taxonomy.
 *  Explicit diagCode (set at the throw site) wins; otherwise the HTTP
 *  status + Arabic message are matched. Pure; never sees the URL. */
function diagnoseError(e, kind) {
  let code = e && DIAGNOSTICS[e.diagCode] ? e.diagCode : null
  const msg = (e && e.errorAr) || ''
  const status = e && e.status
  if (!code) {
    if (status === 429) code = 'rate_limit'
    else if (status === 404) code = 'not_found'
    else if (status === 405 || /طريقة الطلب/.test(msg)) code = 'method_not_allowed'
    else if (/مش مهيأة|مش مربوط|إعدادات البيئة متعارضة/.test(msg)) code = 'configuration_error'
    else if (status === 413 || /500MB|أكبر من الحد/.test(msg)) code = 'storage'
    // Malformed request is a client link problem, never a platform
    // fault (400 used to fall through to other).
    else if (status === 400 ||
        /مش رابط.*صالح|مش صالح أو مش من منصة|المنصة مش معروفة|مش من شبكة وسائط|بيانات الطلب/.test(msg)) code = 'invalid_link'
    else if (/جغرافي|مقيّد.*(منطق|بلد)|غير متاح في (بلد|منطق)|region|geo|cross_border/i.test(msg)) code = 'region_restricted'
    else if (/غير مدعوم|مش مدعوم|نوع محتوى.*مدعوم|unsupported/i.test(msg)) code = 'unsupported_content'
    else if (/انتهت صلاحي|expired/i.test(msg)) code = 'content_deleted'
    else if (/مش مصرح/.test(msg)) code = 'platform_refused'
    else if (/تسجيل دخول|حاجب|حجب|محظور|login|blocked|auth/i.test(msg)) code = 'authentication_required'
    else if (/ملقيتش وسائط|مفيش وسائط|وسائط قابلة/.test(msg)) code = 'try_another_link'
    else if (/اتحذف|محذوف|انتهى|منتهي/.test(msg) && !/خاص/.test(msg)) code = 'content_deleted'
    else if (/خاص|غير متاح علنًا|مش متاح علنًا|جروب مغلق/.test(msg)) code = 'content_private'
    else if (/تعذر استخراج/.test(msg)) code = 'extraction_failed'
    else if (/مهلة|timeout|اتأخر/i.test(msg)) code = 'timeout'
    else if (/تعذر الاتصال|مشكلة اتصال|شبكة|connection|network|dns/i.test(msg)) code = 'connection'
    else if (/تعذر تحميل الملف|نقل|مش ملف وسائط/.test(msg)) code = 'transfer_failed'
    else if (kind === 'download') code = 'transfer_failed'
    else code = 'other'
  }
  const d = DIAGNOSTICS[code]
  return {
    code, labelAr: d.labelAr, suggestionAr: d.suggestionAr,
    retryable: d.retryable, platformFault: d.fault,
  }
}

function failureCategory(e, kind) {
  return diagnoseError(e, kind).code
}

/** Derive the health state from aggregate counters. Pure function so
 *  thresholds are unit-testable without a database. */
function deriveHealthState(h) {
  const total = (h.successCount || 0) + (h.failureCount || 0)
  if (!total && !h.lastEventAt) return 'unknown'
  const streak = h.faultStreak || 0
  if (streak >= HEALTH_UNAVAILABLE_STREAK) return 'unavailable'
  // Repeated auth/blocked outcomes: their own state, never degraded
  // or unavailable (auth is not an engine fault). Legacy rows that
  // counted auth in the fault streak keep surfacing the same state.
  if ((h.authStreak || 0) >= 2 ||
      (streak >= 2 && DIAGNOSTICS[h.lastErrorCode]?.auth)) {
    return 'authentication_required'
  }
  // unsupportedStreak resets on success/other outcomes by construction.
  if ((h.unsupportedStreak || 0) >= HEALTH_UNSUPPORTED_STREAK) {
    return 'unsupported_content'
  }
  if (streak >= 1) {
    // One or two platform faults in a row: degraded, never unavailable.
    return 'degraded'
  }
  // Recent success wins over lifetime counters: old failures
  // (e.g. a region-restricted video counted before that cause was
  // classified) must not keep a working platform degraded. A
  // content-specific last failure is not a platform fault either.
  const lastWasSuccess = (h.lastSuccessAt || 0) > (h.lastFailureAt || 0)
  const lastWasContent = h.lastErrorCode &&
    DIAGNOSTICS[h.lastErrorCode] && !DIAGNOSTICS[h.lastErrorCode].fault
  if (!lastWasSuccess && !lastWasContent &&
      total >= HEALTH_DEGRADED_MIN_SAMPLES) {
    const rate = ((h.successCount || 0) / total) * 100
    if (rate < HEALTH_DEGRADED_RATE) return 'degraded'
    if (h.avgLatencyMs != null && h.avgLatencyMs > HEALTH_DEGRADED_LATENCY_MS) {
      return 'degraded'
    }
  }
  return 'operational'
}

// ------------------------------------------- Phase 05 Early Warning
// Extraction-engine early warning: a PURE evaluation over aggregate
// counters only (platform/source, streaks, recent sample/failure
// counts, diagnostic-code counts, last success/failure times). It
// never sees or returns a URL or any visitor/personal data, creates
// no new alert rows and no duplicate system: readAlertCenter exposes
// its non-empty results additively as `earlyWarnings` in the existing
// admin alerts payload. Existing health states (deriveHealthState)
// and the consecutive-failure alerts keep their exact behaviour.
//
// Thresholds (earlier than the default 5-failure alert):
//   * sustained fault streak: 2 in a row -> watch, >=3 -> warning;
//   * recent failure rate: >=10 recent samples AND >=3 recent
//     platform-fault failures AND rate >=50% -> warning
//     (rate >=35% -> watch);
//   * timeout/connection repetition in the recent window:
//     >=3 -> watch, >=5 -> warning (catches flapping engines whose
//     streak keeps resetting on interleaved successes).
// False-positive guards: content-specific failures never count (the
// caller counts only DIAGNOSTICS fault codes as fault failures), a
// single failure is never a warning, small samples never trigger the
// rate signal, stale failures (older than the window) are ignored,
// and a recovery (last success after last failure, streak reset)
// suppresses streak/rate signals — only heavy timeout/connection
// repetition (>=5) still surfaces, downgraded to watch.
const EARLY_WARNING_THRESHOLDS = {
  windowMs: 24 * 3600000,
  streakWatch: 2,
  streakWarning: 3,
  rateMinSamples: 10,
  rateMinFaultFailures: 3,
  rateWatchPercent: 35,
  rateWarningPercent: 50,
  timeoutConnectionWatch: 3,
  timeoutConnectionWarning: 5,
}

function evaluateEarlyWarning(input, now = Date.now()) {
  const h = input || {}
  const t = EARLY_WARNING_THRESHOLDS
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0
    ? Number(v) : 0)
  const faultStreak = num(h.faultStreak)
  const recentSamples = num(h.recentSamples)
  const recentFailures = num(h.recentFailures)
  const recentFaultFailures = num(h.recentFaultFailures)
  const recentTimeoutConnection = num(h.recentTimeoutConnectionFailures)
  const lastSuccessAt = num(h.lastSuccessAt) || null
  const lastFailureAt = num(h.lastFailureAt) || null
  const failureRatePercent = recentSamples > 0
    ? Math.round((recentFailures / recentSamples) * 100) : null
  const recovered = Boolean(lastSuccessAt && lastFailureAt &&
    lastSuccessAt > lastFailureAt && faultStreak === 0)
  const metrics = {
    faultStreak, recentSamples, recentFailures, recentFaultFailures,
    recentTimeoutConnectionFailures: recentTimeoutConnection,
    failureRatePercent, lastSuccessAt, lastFailureAt,
  }
  const none = { level: 'none', signals: [], reasonsAr: [], recovered, metrics }
  // Stale or absent failure data is not an early warning.
  if (!lastFailureAt || now - lastFailureAt > t.windowMs) return none
  // Nothing fault-shaped at all (e.g. only private/deleted links).
  if (faultStreak === 0 && recentFaultFailures === 0 &&
      recentTimeoutConnection === 0) return none

  const signals = []
  const reasonsAr = []
  let level = 'none'
  const raise = (next, signal, reasonAr) => {
    signals.push(signal)
    reasonsAr.push(reasonAr)
    if (next === 'warning' || level === 'none') level = next
  }

  if (!recovered && faultStreak >= t.streakWatch) {
    raise(faultStreak >= t.streakWarning ? 'warning' : 'watch',
      'sustained_fault_streak',
      `فشل محرك متتالي ${faultStreak} مرة من غير نجاح بينهم.`)
  }
  if (!recovered && recentSamples >= t.rateMinSamples &&
      recentFaultFailures >= t.rateMinFaultFailures &&
      failureRatePercent != null &&
      failureRatePercent >= t.rateWatchPercent) {
    raise(failureRatePercent >= t.rateWarningPercent ? 'warning' : 'watch',
      'high_recent_failure_rate',
      `نسبة فشل حديثة ${failureRatePercent}٪ من ${recentSamples} محاولة، منها ${recentFaultFailures} فشل محرك.`)
  }
  if (recentTimeoutConnection >= t.timeoutConnectionWatch) {
    // After a recovery only heavy repetition still surfaces, as watch.
    if (!recovered || recentTimeoutConnection >= t.timeoutConnectionWarning) {
      raise(!recovered &&
          recentTimeoutConnection >= t.timeoutConnectionWarning
          ? 'warning' : 'watch',
        'timeout_connection_repetition',
        `مهلة/اتصال اتكررت ${recentTimeoutConnection} مرة في آخر 24 ساعة.`)
    }
  }
  return { level, signals, reasonsAr, recovered, metrics }
}

/** Aggregate early warnings per platform+source from existing tables
 *  only: platform_status streaks/times, diagnostic_logs fault-code
 *  counts (last 24h) and stats_daily sample/failure counts (today +
 *  yesterday, Cairo days). Read-only; no URLs or visitor data exist
 *  in these tables. Returns only watch/warning entries. */
async function readEarlyWarnings(db, now = Date.now()) {
  const since = now - EARLY_WARNING_THRESHOLDS.windowMs
  const { results: statusRows } = await db.prepare(
    'SELECT platform, source, last_success_at, last_failure_at,' +
    ' fault_streak, last_error_code FROM platform_status').all()
  const { results: diagRows } = await db.prepare(
    'SELECT platform, source, code, COUNT(*) AS n FROM diagnostic_logs' +
    ' WHERE at >= ? GROUP BY platform, source, code').bind(since).all()
  const { results: dailyRows } = await db.prepare(
    'SELECT platform, source, SUM(analyses + downloads) AS samples,' +
    ' SUM(analyse_fail + download_fail) AS failures FROM stats_daily' +
    ' WHERE day >= ? GROUP BY platform, source')
    .bind(cairoDay(since)).all()

  const key = (platform, source) =>
    platform + '|' + (source === 'app' ? 'app' : 'web')
  const diag = new Map()
  for (const r of diagRows || []) {
    const k = key(r.platform, r.source)
    const entry = diag.get(k) || { fault: 0, timeoutConnection: 0 }
    const code = normaliseDiagCode(r.code)
    if (DIAGNOSTICS[code]?.fault) entry.fault += Number(r.n) || 0
    if (code === 'timeout' || code === 'connection') {
      entry.timeoutConnection += Number(r.n) || 0
    }
    diag.set(k, entry)
  }
  const daily = new Map()
  for (const r of dailyRows || []) {
    daily.set(key(r.platform, r.source), {
      samples: Number(r.samples) || 0,
      failures: Number(r.failures) || 0,
    })
  }

  const warnings = []
  for (const r of statusRows || []) {
    if (!STATS_PLATFORMS.includes(r.platform)) continue
    const source = r.source === 'app' ? 'app' : 'web'
    const d = diag.get(key(r.platform, source)) ||
      { fault: 0, timeoutConnection: 0 }
    const day = daily.get(key(r.platform, source)) ||
      { samples: 0, failures: 0 }
    const result = evaluateEarlyWarning({
      faultStreak: r.fault_streak || 0,
      lastErrorCode: r.last_error_code || null,
      lastSuccessAt: r.last_success_at || null,
      lastFailureAt: r.last_failure_at || null,
      recentSamples: day.samples,
      recentFailures: day.failures,
      recentFaultFailures: d.fault,
      recentTimeoutConnectionFailures: d.timeoutConnection,
    }, now)
    if (result.level === 'none') continue
    warnings.push({
      platform: r.platform,
      platformAr: PLATFORM_LABELS_AR[r.platform] || r.platform,
      source,
      sourceAr: source === 'app' ? 'التطبيق' : 'الموقع',
      ...result,
    })
  }
  warnings.sort((a, b) =>
    (a.level === b.level ? 0 : a.level === 'warning' ? -1 : 1))
  return warnings
}

function cairoDay(ts) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(ts))
}

const STATS_SOURCES = ['web', 'app']
const DIAGNOSTIC_LOG_MAX = 500
const DIAGNOSTIC_LOG_RETENTION_MS = 30 * 86400000
const HEALTH_HISTORY_RETENTION_MS = 180 * 86400000

/** Record one real analyse/download outcome: daily counters, platform
 *  status + health (latency, success/failure counts, fault streak,
 *  state + state-change history) and, on failure, a sanitized
 *  diagnostic log row. Fire-and-forget; returns the promise for tests.
 *  opts: { latencyMs, httpStatus, countDaily (default true) }.
 *  A failure here never breaks the user response or other platforms. */
function recordStat(env, ctx, platform, kind, ok, category, source = 'web', opts = {}) {
  const db = dbOf(env)
  if (!db || !STATS_PLATFORMS.includes(platform)) return Promise.resolve()
  if (!STATS_SOURCES.includes(source)) source = 'web'
  const now = Date.now()
  const code = ok ? null : normaliseDiagCode(category)
  const latencyMs = Number.isFinite(opts.latencyMs)
    ? Math.min(600000, Math.max(0, Math.round(opts.latencyMs))) : null
  const p = (async () => {
    try {
      // Preview/Production isolation: unattested/misbound database
      // gets no stats/health writes (public response unaffected).
      if (!(await d1WritesAllowed(env))) return
      await ensureSchema(db)
      if (opts.countDaily !== false) {
        const v = {
          analyses: kind === 'analyse' ? 1 : 0,
          analyse_ok: kind === 'analyse' && ok ? 1 : 0,
          analyse_fail: kind === 'analyse' && !ok ? 1 : 0,
          downloads: kind === 'download' ? 1 : 0,
          download_ok: kind === 'download' && ok ? 1 : 0,
          download_fail: kind === 'download' && !ok ? 1 : 0,
        }
        await db.prepare(
          'INSERT INTO stats_daily (day, platform, source, analyses, analyse_ok,' +
          ' analyse_fail, downloads, download_ok, download_fail)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
          'ON CONFLICT(day, platform, source) DO UPDATE SET ' +
          'analyses = analyses + excluded.analyses, ' +
          'analyse_ok = analyse_ok + excluded.analyse_ok, ' +
          'analyse_fail = analyse_fail + excluded.analyse_fail, ' +
          'downloads = downloads + excluded.downloads, ' +
          'download_ok = download_ok + excluded.download_ok, ' +
          'download_fail = download_fail + excluded.download_fail')
          .bind(cairoDay(now), platform, source, v.analyses, v.analyse_ok,
            v.analyse_fail, v.downloads, v.download_ok, v.download_fail).run()
      }

      // Health update: read-modify-write of this platform+source row
      // only (isolated per platform). Content-specific failures do not
      // raise the fault streak; a success resets both streaks.
      const prev = await db.prepare(
        'SELECT last_success_at, last_failure_at, consecutive_failures,' +
        ' health_state, health_since, latency_sum_ms, latency_count,' +
        ' success_count, failure_count, fault_streak, unsupported_streak,' +
        ' auth_streak, last_error_code' +
        ' FROM platform_status WHERE platform = ? AND source = ?')
        .bind(platform, source).first()
      const isFault = !ok && DIAGNOSTICS[code].fault
      const isAuth = !ok && !!DIAGNOSTICS[code].auth
      const isUnsupported = !ok &&
        (code === 'unsupported_content' || code === 'try_another_link')
      const next = {
        lastSuccessAt: ok ? now : (prev?.last_success_at || null),
        lastFailureAt: ok ? (prev?.last_failure_at || null) : now,
        // consecutive_failures keeps its legacy meaning for alerts,
        // but only platform faults raise it now: private/deleted/
        // invalid links must not open a platform alert.
        consecutiveFailures: ok ? 0
          : isFault ? (prev?.consecutive_failures || 0) + 1
          : (prev?.consecutive_failures || 0),
        latencySum: (prev?.latency_sum_ms || 0) + (latencyMs || 0),
        latencyCount: (prev?.latency_count || 0) + (latencyMs != null ? 1 : 0),
        successCount: (prev?.success_count || 0) + (ok ? 1 : 0),
        failureCount: (prev?.failure_count || 0) + (ok ? 0 : 1),
        faultStreak: ok ? 0 : isFault ? (prev?.fault_streak || 0) + 1 : (prev?.fault_streak || 0),
        lastErrorCode: ok ? (prev?.last_error_code || null) : code,
      }
      // Unsupported-content streak: grows only on unsupported
      // outcomes, resets on success or any other outcome.
      const unsupportedStreak = ok ? 0
        : isUnsupported
          ? ((prev?.last_error_code === 'unsupported_content' ||
              prev?.last_error_code === 'try_another_link') &&
             (prev?.last_failure_at || 0) > (prev?.last_success_at || 0)
              ? (prev?.unsupported_streak || 0) + 1 : 1)
          : 0
      next.unsupportedStreak = unsupportedStreak
      // Auth streak: grows only on auth/blocked outcomes, resets on
      // success or any other outcome (mirrors unsupportedStreak).
      const authStreak = ok ? 0
        : isAuth
          ? (DIAGNOSTICS[prev?.last_error_code]?.auth &&
             (prev?.last_failure_at || 0) > (prev?.last_success_at || 0)
              ? (prev?.auth_streak || 0) + 1 : 1)
          : 0
      next.authStreak = authStreak
      const avgLatencyMs = next.latencyCount
        ? Math.round(next.latencySum / next.latencyCount) : null
      const state = deriveHealthState({
        successCount: next.successCount, failureCount: next.failureCount,
        faultStreak: next.faultStreak, unsupportedStreak, authStreak,
        lastErrorCode: next.lastErrorCode, avgLatencyMs,
        lastSuccessAt: next.lastSuccessAt, lastFailureAt: next.lastFailureAt,
        lastEventAt: now,
      })
      const prevState = prev?.health_state || null
      const stateSince = state !== prevState ? now : (prev?.health_since || now)
      await db.prepare(
        'INSERT INTO platform_status (platform, source, last_success_at,' +
        ' last_failure_at, last_failure_reason, last_event_at,' +
        ' consecutive_failures, health_state, health_since, last_latency_ms,' +
        ' latency_sum_ms, latency_count, success_count, failure_count,' +
        ' fault_streak, unsupported_streak, auth_streak, last_error_code)' +
        ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(platform, source) DO UPDATE SET' +
        ' last_success_at = excluded.last_success_at,' +
        ' last_failure_at = excluded.last_failure_at,' +
        ' last_failure_reason = COALESCE(excluded.last_failure_reason, last_failure_reason),' +
        ' last_event_at = excluded.last_event_at,' +
        ' consecutive_failures = excluded.consecutive_failures,' +
        ' health_state = excluded.health_state,' +
        ' health_since = excluded.health_since,' +
        ' last_latency_ms = COALESCE(excluded.last_latency_ms, last_latency_ms),' +
        ' latency_sum_ms = excluded.latency_sum_ms,' +
        ' latency_count = excluded.latency_count,' +
        ' success_count = excluded.success_count,' +
        ' failure_count = excluded.failure_count,' +
        ' fault_streak = excluded.fault_streak,' +
        ' unsupported_streak = excluded.unsupported_streak,' +
        ' auth_streak = excluded.auth_streak,' +
        ' last_error_code = excluded.last_error_code')
        .bind(platform, source, next.lastSuccessAt, next.lastFailureAt,
          ok ? null : code, now, next.consecutiveFailures, state, stateSince,
          latencyMs, next.latencySum, next.latencyCount, next.successCount,
          next.failureCount, next.faultStreak, unsupportedStreak, authStreak,
          next.lastErrorCode).run()
      if (state !== prevState) {
        await db.prepare(
          'INSERT INTO platform_health_history (platform, source,' +
          ' from_state, to_state, at, error_code) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(platform, source, prevState, state, now, code).run()
      }
      if (!ok) {
        await db.prepare(
          'INSERT INTO diagnostic_logs (at, platform, source, kind, code,' +
          ' http_status, latency_ms) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(now, platform, source,
            kind === 'download' ? 'download' : 'analyse', code,
            Number.isInteger(opts.httpStatus) ? opts.httpStatus : null,
            latencyMs).run()
      }
      await evaluatePlatformAlert(db, platform, source)
      if (Math.random() < 0.02) {
        await db.prepare('DELETE FROM stats_daily WHERE day < ?')
          .bind(cairoDay(now - 180 * 86400000)).run()
        await db.prepare('DELETE FROM platform_health_history WHERE at < ?')
          .bind(now - HEALTH_HISTORY_RETENTION_MS).run()
        await db.prepare('DELETE FROM diagnostic_logs WHERE at < ?')
          .bind(now - DIAGNOSTIC_LOG_RETENTION_MS).run()
        await db.prepare(
          'DELETE FROM diagnostic_logs WHERE id NOT IN' +
          ' (SELECT id FROM diagnostic_logs ORDER BY id DESC LIMIT ?)')
          .bind(DIAGNOSTIC_LOG_MAX).run()
      }
    } catch { /* stats/health must never break the user response */ }
  })()
  if (ctx && typeof ctx.waitUntil === 'function') {
    try { ctx.waitUntil(p) } catch { /* ignore */ }
  }
  return p
}

async function readStats(db, days) {
  await ensureSchema(db)
  const now = Date.now()
  const dayList = []
  for (let i = days - 1; i >= 0; i--) {
    const d = cairoDay(now - i * 86400000)
    if (!dayList.includes(d)) dayList.push(d)
  }
  await db.prepare('DELETE FROM stats_daily WHERE day < ?')
    .bind(cairoDay(now - 180 * 86400000)).run()
  const { results: rows } = await db.prepare(
    'SELECT day, platform, source, analyses, analyse_ok, analyse_fail, downloads,' +
    ' download_ok, download_fail FROM stats_daily WHERE day >= ? ORDER BY day')
    .bind(dayList[0]).all()
  const { results: statusRows } = await db.prepare(
    'SELECT platform, source, last_success_at, last_failure_at, last_failure_reason,' +
    ' last_event_at, consecutive_failures, health_state, health_since,' +
    ' last_latency_ms, latency_sum_ms, latency_count, success_count,' +
    ' failure_count, fault_streak, unsupported_streak, auth_streak,' +
    ' last_error_code FROM platform_status').all()
  // Phase 5A admin-only detail: recent state changes + diagnostic log
  // (fixed technical fields only, no visitor data).
  const { results: historyRows } = await db.prepare(
    'SELECT platform, source, from_state, to_state, at, error_code' +
    ' FROM platform_health_history ORDER BY at DESC, id DESC LIMIT 50').all()
  const { results: diagRows } = await db.prepare(
    'SELECT at, platform, source, kind, code, http_status, latency_ms' +
    ' FROM diagnostic_logs ORDER BY at DESC, id DESC LIMIT 50').all()

  const blank = () => ({ analyses: 0, analyseOk: 0, analyseFail: 0,
    downloads: 0, downloadOk: 0, downloadFail: 0 })
  const rate = (ok, fail) => (ok + fail > 0 ? Math.round((ok / (ok + fail)) * 100) : null)

  // One classified view ('web' | 'app') or the combined 'all' view.
  // Rows with an unknown source value count as 'web' (pre-split rows).
  const buildView = (want) => {
    const perPlatform = Object.fromEntries(STATS_PLATFORMS.map((id) => [id, blank()]))
    const perDay = Object.fromEntries(dayList.map((d) => [d, { day: d, analyses: 0, downloads: 0 }]))
    for (const r of rows || []) {
      const src = r.source === 'app' ? 'app' : 'web'
      if (want !== 'all' && src !== want) continue
      const p = perPlatform[r.platform]
      if (p) {
        p.analyses += r.analyses; p.analyseOk += r.analyse_ok; p.analyseFail += r.analyse_fail
        p.downloads += r.downloads; p.downloadOk += r.download_ok; p.downloadFail += r.download_fail
      }
      if (perDay[r.day]) {
        perDay[r.day].analyses += r.analyses
        perDay[r.day].downloads += r.downloads
      }
    }
    const totals = blank()
    for (const p of Object.values(perPlatform)) {
      for (const k of Object.keys(totals)) totals[k] += p[k]
    }
    const platforms = STATS_PLATFORMS.map((id) => ({
      id, ...perPlatform[id],
      analyseSuccessRate: rate(perPlatform[id].analyseOk, perPlatform[id].analyseFail),
      downloadSuccessRate: rate(perPlatform[id].downloadOk, perPlatform[id].downloadFail),
    }))
    // Platform health classified the same way. 'all' merges web+app
    // counters; streaks sum only across sources currently failing.
    const status = STATS_PLATFORMS.map((id) => {
      const mine = (statusRows || []).filter((r) => r.platform === id &&
        (want === 'all' || (r.source === 'app' ? 'app' : 'web') === want))
      return healthStatusView(id, mine)
    })
    return {
      totals: { ...totals,
        analyseSuccessRate: rate(totals.analyseOk, totals.analyseFail),
        downloadSuccessRate: rate(totals.downloadOk, totals.downloadFail) },
      platforms, daily: dayList.map((d) => perDay[d]), status,
    }
  }

  const sources = { all: buildView('all'), web: buildView('web'), app: buildView('app') }
  return {
    days, generatedAt: now, timezone: 'Africa/Cairo',
    // Top level stays the combined view for older dashboard builds.
    ...sources.all,
    sources,
    healthHistory: (historyRows || []).map((r) => ({
      platform: r.platform, source: r.source === 'app' ? 'app' : 'web',
      fromState: r.from_state || null, toState: r.to_state,
      toStateAr: HEALTH_LABELS_AR[r.to_state] || r.to_state,
      at: r.at, errorCode: r.error_code || null,
    })),
    diagnosticLogs: (diagRows || []).map((r) => ({
      at: r.at, platform: r.platform,
      source: r.source === 'app' ? 'app' : 'web', kind: r.kind,
      code: r.code, labelAr: FAILURE_LABELS[r.code] || r.code,
      httpStatus: r.http_status ?? null, latencyMs: r.latency_ms ?? null,
    })),
  }
}

// Legacy coarse state kept for older dashboard/status-page builds.
const LEGACY_STATE = {
  operational: 'ok', degraded: 'warning', unavailable: 'down',
  authentication_required: 'warning', unsupported_content: 'warning',
  unknown: 'unknown',
}

/** Merge platform_status rows (one source, or web+app) into the health
 *  view the dashboard/public page render. Pre-Phase-5A rows (counters
 *  still zero) fall back to the old last-success/failure logic. */
function healthStatusView(id, mine) {
  const lastSuccessAt = Math.max(0, ...mine.map((r) => r.last_success_at || 0)) || null
  const lastFailureAt = Math.max(0, ...mine.map((r) => r.last_failure_at || 0)) || null
  const lastEventAt = Math.max(0, ...mine.map((r) => r.last_event_at || 0)) || null
  const blankHealth = {
    id, state: 'unknown', healthState: 'unknown',
    healthLabelAr: HEALTH_LABELS_AR.unknown, healthSince: null,
    lastSuccessAt: null, lastFailureAt: null, lastFailureReason: null,
    lastFailureReasonAr: null, lastErrorCode: null, lastEventAt: null,
    consecutiveFailures: 0, faultStreak: 0, authStreak: 0, successCount: 0,
    failureCount: 0, successRate: null, lastLatencyMs: null,
    avgLatencyMs: null,
  }
  if (!lastEventAt) return blankHealth
  const failRow = mine.find((r) => (r.last_failure_at || 0) === lastFailureAt)
  const eventRow = mine.find((r) => (r.last_event_at || 0) === lastEventAt)
  const successCount = mine.reduce((n, r) => n + (r.success_count || 0), 0)
  const failureCount = mine.reduce((n, r) => n + (r.failure_count || 0), 0)
  const latencySum = mine.reduce((n, r) => n + (r.latency_sum_ms || 0), 0)
  const latencyCount = mine.reduce((n, r) => n + (r.latency_count || 0), 0)
  const avgLatencyMs = latencyCount ? Math.round(latencySum / latencyCount) : null
  // Stored streaks reset on success per source, so they are current
  // by construction — summing them avoids timestamp ties (events in
  // the same millisecond) flipping the derived state.
  const consecutiveFailures = mine.reduce(
    (n, r) => n + (r.consecutive_failures || 0), 0)
  const faultStreak = mine.reduce((n, r) => n + (r.fault_streak || 0), 0)
  const unsupportedStreak = mine.reduce(
    (n, r) => n + (r.unsupported_streak || 0), 0)
  const authStreak = mine.reduce((n, r) => n + (r.auth_streak || 0), 0)
  const lastErrorCode = failRow
    ? normaliseDiagCode(failRow.last_error_code || failRow.last_failure_reason)
    : null
  let healthState
  if (successCount + failureCount > 0) {
    healthState = deriveHealthState({
      successCount, failureCount, faultStreak, unsupportedStreak, authStreak,
      lastErrorCode, avgLatencyMs, lastSuccessAt, lastFailureAt, lastEventAt,
    })
  } else {
    // Row predates Phase 5A counters: map the old logic, forgivingly.
    healthState = (lastSuccessAt || 0) >= (lastFailureAt || 0) ? 'operational'
      : consecutiveFailures >= HEALTH_UNAVAILABLE_STREAK ? 'unavailable'
      : 'degraded'
  }
  return {
    id,
    state: LEGACY_STATE[healthState] || 'unknown',
    healthState,
    healthLabelAr: HEALTH_LABELS_AR[healthState] || healthState,
    healthSince: eventRow?.health_since || null,
    lastSuccessAt, lastFailureAt,
    lastFailureReason: failRow?.last_failure_reason || null,
    lastFailureReasonAr: failRow
      ? (FAILURE_LABELS[failRow.last_failure_reason] || null) : null,
    lastErrorCode,
    lastEventAt, consecutiveFailures, faultStreak, authStreak,
    successCount, failureCount,
    successRate: successCount + failureCount > 0
      ? Math.round((successCount / (successCount + failureCount)) * 100) : null,
    lastLatencyMs: eventRow?.last_latency_ms ?? null,
    avgLatencyMs,
  }
}

// Public platform status for visitors («حالة المنصات»): aggregate state
// per platform from platform_status only — health state, last
// success/failure times, failure category label, success rate. No
// identifiers, no counts of people, nothing about any visitor.
// Website source is the headline (that is what visitors use); app
// source included labelled.
async function readPublicPlatformStatus(db) {
  const blank = STATS_PLATFORMS.map((id) => healthStatusView(id, []))
    .map(({ id, state, healthState, healthLabelAr, lastSuccessAt,
      lastFailureAt, lastFailureReasonAr, consecutiveFailures, successRate }) => ({
      id, state, healthState, healthLabelAr, lastSuccessAt, lastFailureAt,
      lastFailureReasonAr, consecutiveFailures, successRate,
    }))
  if (!db) return { generatedAt: Date.now(), web: blank, app: blank }
  await ensureSchema(db)
  const { results } = await db.prepare(
    'SELECT platform, source, last_success_at, last_failure_at,' +
    ' last_failure_reason, last_event_at, consecutive_failures,' +
    ' health_state, health_since, last_latency_ms, latency_sum_ms,' +
    ' latency_count, success_count, failure_count, fault_streak,' +
    ' unsupported_streak, auth_streak, last_error_code FROM platform_status').all()
  const view = (want) => STATS_PLATFORMS.map((id) => {
    const mine = (results || []).filter((x) => x.platform === id &&
      (x.source === 'app' ? 'app' : 'web') === want)
    const h = healthStatusView(id, mine)
    const ok = h.healthState === 'operational'
    return {
      id, state: h.state, healthState: h.healthState,
      healthLabelAr: h.healthLabelAr,
      lastSuccessAt: h.lastSuccessAt, lastFailureAt: h.lastFailureAt,
      lastFailureReasonAr: ok ? null : h.lastFailureReasonAr,
      consecutiveFailures: h.consecutiveFailures,
      successRate: h.successRate,
    }
  })
  return { generatedAt: Date.now(), web: view('web'), app: view('app') }
}

async function backupCurrentContent(db, fallbackToDefaults = false) {
  const current = await storeGet(db, 'content')
  if (!current && !fallbackToDefaults) return
  const id = new Date().toISOString()
  await storePut(db, 'backup:' + id, JSON.stringify({
    savedAt: id,
    content: current ? JSON.parse(current) : validateContent(CONTENT_DEFAULTS),
  }))
  const keys = (await storeKeys(db, 'backup:')).sort()
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_BACKUPS))) {
    await storeDelete(db, key)
  }
}

async function listBackups(db) {
  const keys = await storeKeys(db, 'backup:')
  return keys.map((k) => k.slice('backup:'.length)).sort().reverse()
}


// ------------------------------------------------- SEO editing
// «تعديل SEO»: per-page <title> + meta description overrides, stored
// under their own D1 key ('seo') as {pageId: {title, description}} with
// only non-default fields kept. handlePage applies an override
// server-side to the served HTML (title, description, og:/twitter:
// title+description where present, plain text escaped). A page with no
// override is served byte-identical to the static asset, and resetting
// a page in the dashboard removes its override entirely.

const SEO_PAGE_IDS = ['home', 'instagram', 'facebook', 'x', 'pinterest',
  'threads', 'tiktok', 'youtube', 'snapchat', 'privacy', 'terms']
const SEO_KEY = 'seo'
// The exact title/description each page ships with (dashboard prefill +
// reset target). Keep in sync with index.html / public/*.html heads.
const SEO_DEFAULTS = {
  "home": {
    "title": "Vidoza | تنزيل فيديو وصوت من 8 منصات — Online Video Downloader",
    "description": "نزّل فيديو وصور وصوت MP3 من إنستجرام وفيسبوك وإكس وتيك توك ويوتيوب وسناب شات وبينترست وثريدز بجودات حقيقية، مجانًا ومن غير تسجيل دخول. Vidoza: free online video & MP3 downloader for 8 platforms, no sign-in."
  },
  "instagram": {
    "title": "تنزيل فيديو وريلز إنستجرام مجانًا - Vidoza | Instagram Downloader",
    "description": "نزّل ريلز ومنشورات وصور وكاروسيل إنستجرام العامة بجوداتها الحقيقية مع Vidoza — فيديو أو صوت MP3 أو الاثنين، مجانًا ومن غير تسجيل دخول. Download public Instagram reels, posts and photos in real quality."
  },
  "facebook": {
    "title": "تنزيل فيديو وريلز فيسبوك مجانًا - Vidoza | Facebook Downloader",
    "description": "نزّل فيديو وريلز فيسبوك العامة وروابط المشاركة بجودات حقيقية وصوت كامل مع Vidoza، مجانًا ومن غير تسجيل دخول. Download public Facebook videos and reels, including share links."
  },
  "x": {
    "title": "تنزيل فيديو وصور إكس (تويتر) - Vidoza | X Video Downloader",
    "description": "نزّل فيديو وصور إكس (تويتر) العامة بكل الجودات المتاحة مع Vidoza — فيديو بصوته أو صوت فقط أو صور أصلية، من غير تسجيل دخول. Download public X (Twitter) videos and photos."
  },
  "pinterest": {
    "title": "تنزيل صور وفيديو بينترست - Vidoza | Pinterest Downloader",
    "description": "نزّل صور بينترست الأصلية وفيديوهات البنز العامة بأعلى جودة متاحة مع Vidoza، من غير تسجيل دخول. Download public Pinterest pins, original images and videos."
  },
  "threads": {
    "title": "تنزيل فيديو وصور ثريدز - Vidoza | Threads Downloader",
    "description": "نزّل فيديو وصور منشورات ثريدز العامة وروابط المشاركة بترتيبها الأصلي مع Vidoza، من غير تسجيل دخول. Download public Threads videos and photos, including share links."
  },
  "tiktok": {
    "title": "تنزيل فيديو تيك توك مجانًا - Vidoza | TikTok Downloader",
    "description": "نزّل فيديو تيك توك العام بصوته ومنشورات الصور (سلايدشو) بترتيبها مع Vidoza، مجانًا ومن غير تسجيل دخول. Download public TikTok videos and photo slideshows with sound."
  },
  "youtube": {
    "title": "تنزيل فيديو وShorts يوتيوب - Vidoza | YouTube Downloader",
    "description": "نزّل فيديو وShorts يوتيوب العام بجوداته الحقيقية مع Vidoza — فيديو أو صوت MP3 أو الاثنين، من غير تسجيل دخول. Download public YouTube videos and Shorts in real quality."
  },
  "snapchat": {
    "title": "تنزيل فيديو سناب شات وSpotlight - Vidoza | Snapchat Downloader",
    "description": "نزّل فيديوهات Spotlight والبروفايلات العامة في سناب شات بجودتها المتاحة مع Vidoza، من غير تسجيل دخول. Download public Snapchat Spotlight and profile videos."
  },
  "privacy": {
    "title": "سياسة الخصوصية - Vidoza | Privacy Policy",
    "description": "سياسة خصوصية Vidoza: السجل مؤقت ويتم حذفه تلقائيًا، ولا يوجد تخزين دائم لروابطك أو ملفاتك. Vidoza privacy: temporary history, no permanent storage of your links or files."
  },
  "terms": {
    "title": "شروط الاستخدام - Vidoza | Terms of Use",
    "description": "شروط استخدام Vidoza: نزّل المحتوى العام الذي لك حق تنزيله، واحترم حقوق أصحابه. Vidoza terms: public content only, respect the owners’ rights."
  }
}

function validateSeo(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw err(400, 'بيانات SEO مش سليمة.')
  }
  const seo = {}
  for (const id of SEO_PAGE_IDS) {
    const page = input[id]
    if (!page || typeof page !== 'object' || Array.isArray(page)) continue
    const clean = {}
    const title = cleanStr(page.title ?? '', 200, 'عنوان SEO')
      .replace(/\s+/g, ' ')
    const description = cleanStr(page.description ?? '', 500, 'وصف SEO')
      .replace(/\s+/g, ' ')
    // Only real overrides are stored: empty or default-equal fields are
    // dropped, so an unedited/reset page has no entry at all.
    if (title && title !== SEO_DEFAULTS[id].title) clean.title = title
    if (description && description !== SEO_DEFAULTS[id].description) {
      clean.description = description
    }
    if (Object.keys(clean).length) seo[id] = clean
  }
  return seo
}

async function readSeo(db) {
  if (!db) return {}
  try {
    const raw = await storeGet(db, SEO_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed : {}
  } catch { return {} }
}

function escapeHtmlText(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Rewrite title/description metas in served HTML. Only tags that exist
 *  are touched; values are plain text, always escaped. */
function applySeoToHtml(html, override) {
  let out = html
  const setMeta = (attr, name, value) => {
    const re = new RegExp(
      '(<meta\\s+' + attr + '="' + name + '"\\s+content=")[^"]*(")', 'i')
    out = out.replace(re, (m, pre, post) => pre + escapeHtmlText(value) + post)
  }
  if (override.title) {
    out = out.replace(/<title>[^<]*<\/title>/i,
      () => '<title>' + escapeHtmlText(override.title) + '</title>')
    setMeta('property', 'og:title', override.title)
    setMeta('name', 'twitter:title', override.title)
  }
  if (override.description) {
    setMeta('name', 'description', override.description)
    setMeta('property', 'og:description', override.description)
    setMeta('name', 'twitter:description', override.description)
  }
  return out
}

const SEO_PATHS = {
  '/': 'home', '/index.html': 'home',
  '/instagram': 'instagram', '/instagram.html': 'instagram',
  '/facebook': 'facebook', '/facebook.html': 'facebook',
  '/x': 'x', '/x.html': 'x',
  '/pinterest': 'pinterest', '/pinterest.html': 'pinterest',
  '/threads': 'threads', '/threads.html': 'threads',
  '/tiktok': 'tiktok', '/tiktok.html': 'tiktok',
  '/youtube': 'youtube', '/youtube.html': 'youtube',
  '/snapchat': 'snapchat', '/snapchat.html': 'snapchat',
  '/privacy': 'privacy', '/privacy.html': 'privacy',
  '/terms': 'terms', '/terms.html': 'terms',
}

// ------------------------------------------------- maintenance mode
// «وضع الصيانة»: dashboard toggle + custom message, OFF by default and
// never enabled by anything except the owner in /admin. When ON:
// public pages serve a 503 maintenance page (Retry-After), and
// /api/analyse + /api/download pause with an honest Arabic error.
// /admin and the admin APIs stay reachable (so it can be turned off),
// and /api/content, /api/app-announcement and /api/latest-app keep
// working — app users still receive notices and update downloads.

const MAINTENANCE_KEY = 'maintenance'
const MAINTENANCE_DEFAULT_MESSAGE =
  'الموقع في صيانة مؤقتة دلوقتي. هنرجع قريب، شكرًا لصبرك.'
const MAINTENANCE_PATHS = new Set([
  ...Object.keys(SEO_PATHS), '/install', '/install.html',
  '/status', '/status.html',
])

async function readMaintenance(db) {
  const off = { enabled: false, message: MAINTENANCE_DEFAULT_MESSAGE, updatedAt: null }
  if (!db) return off
  try {
    const raw = await storeGet(db, MAINTENANCE_KEY)
    if (!raw) return off
    const m = JSON.parse(raw)
    if (!m || typeof m !== 'object' || Array.isArray(m)) return off
    return {
      enabled: m.enabled === true,
      message: typeof m.message === 'string' && m.message.trim()
        ? m.message : MAINTENANCE_DEFAULT_MESSAGE,
      updatedAt: Number(m.updatedAt) || null,
    }
  } catch { return off }
}

function validateMaintenance(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw err(400, 'بيانات وضع الصيانة مش سليمة.')
  }
  const message = cleanStr(input.message ?? '', 500, 'رسالة الصيانة')
  return {
    enabled: input.enabled === true,
    message: message || MAINTENANCE_DEFAULT_MESSAGE,
  }
}

function maintenanceResponse(request, maint) {
  const message = escapeHtmlText(maint.message)
  const html = '<!doctype html>\n<html lang="ar" dir="rtl">\n<head>\n' +
    '<meta charset="UTF-8" />\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n' +
    '<meta name="robots" content="noindex, nofollow" />\n' +
    '<meta name="theme-color" content="#191B1F" />\n' +
    '<link rel="icon" type="image/png" href="/icon.png" />\n' +
    '<link href="/fonts.css" rel="stylesheet" />\n' +
    '<title>Vidoza — صيانة مؤقتة</title>\n</head>\n' +
    '<body style="margin:0;min-height:100vh;background:#191B1F;color:#fff;' +
    'font-family:Tajawal,system-ui,sans-serif;display:flex;align-items:center;' +
    'justify-content:center;padding:1.5rem;box-sizing:border-box">\n' +
    '<main style="max-width:32rem;width:100%;text-align:center;' +
    'border:1px solid rgba(55,57,64,.7);border-radius:28px;' +
    'background:rgba(32,33,38,.92);padding:2.5rem 2rem;' +
    'box-shadow:8px 8px 20px rgba(0,0,0,.45)">\n' +
    '<img src="/icon-88.webp" alt="أيقونة Vidoza" width="72" height="72" ' +
    'style="border-radius:20px;box-shadow:8px 8px 20px rgba(0,0,0,.45)" />\n' +
    '<p dir="ltr" style="margin:1rem 0 0;font-size:1.6rem;font-weight:900">' +
    'Vido<span style="color:#E52A30">za</span></p>\n' +
    '<h1 style="margin:1.25rem 0 0;font-size:1.7rem;font-weight:900">صيانة مؤقتة</h1>\n' +
    '<p style="margin:1rem 0 0;color:#C9C9CE;line-height:2;font-size:1.05rem">' +
    message + '</p>\n' +
    '<p style="margin:1.5rem 0 0;color:#92959D;line-height:1.9;font-size:.92rem">' +
    'التحليل والتنزيل من الموقع واقفين مؤقتًا، وتطبيق أندرويد شغال زي ما هو.</p>\n' +
    '</main>\n</body>\n</html>\n'
  return new Response(request.method === 'HEAD' ? null : html, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Retry-After': '3600',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}

// ------------------------------------------------- winter effects
// «التأثيرات الشتوية»: one dashboard switch for ALL winter decoration
// together (falling snow, Santa hat on the logo, Christmas header
// lights, snow accumulated on cards). ON by default (owner order
// 2026-12-21); the owner can turn everything off/on anytime from
// /admin. Decoration only — no function depends on this setting.
const WINTER_KEY = 'winter'

async function readWinter(db) {
  const on = { enabled: true, updatedAt: null }
  if (!db) return on
  try {
    const raw = await storeGet(db, WINTER_KEY)
    if (!raw) return on
    const w = JSON.parse(raw)
    if (!w || typeof w !== 'object' || Array.isArray(w)) return on
    return { enabled: w.enabled !== false, updatedAt: Number(w.updatedAt) || null }
  } catch { return on }
}

function validateWinter(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw err(400, 'بيانات التأثيرات الشتوية مش سليمة.')
  }
  return { enabled: input.enabled === true }
}

// ------------------------------------------------- failure alerts
// «التنبيهات»: in-dashboard alert center fed by platform_status, per
// source ('web' website / 'app' Android app, labelled in the UI). When
// a platform fails N times consecutively on one source (threshold
// configurable in the
// dashboard, default 5) an alert opens; it auto-resolves on the next
// success. Aggregate platform state only — no visitor data. External
// notification (email/Telegram) is NOT wired: no channel has been
// chosen yet, and the dashboard says so honestly.

const ALERTS_CONFIG_KEY = 'alertsConfig'
const ALERTS_DEFAULT_THRESHOLD = 5

async function readAlertsThreshold(db) {
  try {
    const raw = await storeGet(db, ALERTS_CONFIG_KEY)
    const cfg = raw ? JSON.parse(raw) : null
    const n = Number(cfg?.threshold)
    if (Number.isInteger(n) && n >= 2 && n <= 50) return n
  } catch { /* fall through to default */ }
  return ALERTS_DEFAULT_THRESHOLD
}

function validateAlertsThreshold(input) {
  const n = Number(input?.threshold)
  if (!Number.isInteger(n) || n < 2 || n > 50) {
    throw err(400, 'حد التنبيه لازم يكون رقم صحيح من 2 لـ 50.')
  }
  return n
}

/** Open/update/resolve the alert for one platform from its current
 *  platform_status row. Idempotent; safe to call on every event/read. */
async function evaluatePlatformAlert(db, platform, source = 'web') {
  if (!STATS_PLATFORMS.includes(platform)) return
  if (!STATS_SOURCES.includes(source)) source = 'web'
  await ensureSchema(db)
  const threshold = await readAlertsThreshold(db)
  const status = await db.prepare(
    'SELECT last_success_at, last_failure_at, last_failure_reason,' +
    ' consecutive_failures FROM platform_status WHERE platform = ? AND source = ?')
    .bind(platform, source).first()
  const active = await db.prepare(
    'SELECT id, peak_failures FROM alerts' +
    ' WHERE platform = ? AND source = ? AND resolved_at IS NULL' +
    ' ORDER BY id DESC LIMIT 1')
    .bind(platform, source).first()
  const consecutive = status?.consecutive_failures || 0
  if (active && consecutive === 0) {
    // Auto-resolve on the next success (consecutive resets to 0).
    await db.prepare('UPDATE alerts SET resolved_at = ? WHERE id = ?')
      .bind(status?.last_success_at || Date.now(), active.id).run()
    return
  }
  if (consecutive >= threshold) {
    const reason = FAILURE_LABELS[status?.last_failure_reason]
      ? status.last_failure_reason : 'other'
    if (active) {
      await db.prepare(
        'UPDATE alerts SET peak_failures = ?, reason = ? WHERE id = ?')
        .bind(Math.max(active.peak_failures || 0, consecutive), reason, active.id).run()
    } else {
      await db.prepare(
        'INSERT INTO alerts (platform, source, started_at, resolved_at, reason,' +
        ' peak_failures, threshold) VALUES (?, ?, ?, NULL, ?, ?, ?)')
        .bind(platform, source, status?.last_failure_at || Date.now(), reason,
          consecutive, threshold).run()
    }
  }
}

async function syncAlerts(db) {
  for (const platform of STATS_PLATFORMS) {
    for (const source of STATS_SOURCES) {
      await evaluatePlatformAlert(db, platform, source)
    }
  }
}

async function readAlerts(db) {
  await ensureSchema(db)
  await syncAlerts(db)
  const { results } = await db.prepare(
    'SELECT id, platform, source, started_at, resolved_at, reason, peak_failures,' +
    ' threshold, read_at FROM alerts WHERE dismissed_at IS NULL' +
    ' ORDER BY started_at DESC, id DESC LIMIT 100').all()
  const alerts = (results || []).map((r) => ({
    id: r.id,
    platform: r.platform,
    source: r.source === 'app' ? 'app' : 'web',
    startedAt: r.started_at,
    resolvedAt: r.resolved_at || null,
    active: !r.resolved_at,
    reason: r.reason || 'other',
    reasonAr: FAILURE_LABELS[r.reason] || FAILURE_LABELS.other,
    peakFailures: r.peak_failures || 0,
    threshold: r.threshold || ALERTS_DEFAULT_THRESHOLD,
    read: Boolean(r.read_at),
  }))
  return {
    threshold: await readAlertsThreshold(db),
    activeCount: alerts.filter((a) => a.active).length,
    alerts,
  }
}

// ------------------------------------------------- alerts center
// «مركز التنبيهات»: one unified, classified list for the dashboard —
// platform failure alerts (موقع/تطبيق), app crash reports (خطأ),
// the sent app announcement (إعلان) and system notices (نظام:
// maintenance on, external-alert channel not chosen yet). Every item
// carries categories + severity + time + details and a read state.
// Clearing is a SOFT dismiss (dismissed_at): rows are never
// hard-deleted from the center, an active platform alert that was
// cleared stays cleared while that failure streak lasts (it does not
// reopen on the next sync), and clearing the announcement item never
// disables or deletes the announcement itself. Auth/CSRF are the
// existing dashboard ones — nothing here changes password/sessions.

const ALERT_SEVERITIES = ['critical', 'high', 'medium', 'low']

/** Severity of a platform failure alert. Pure; unit-tested. */
function platformAlertSeverity(a) {
  if (!a.active) return 'low'
  const peak = a.peakFailures || 0
  const threshold = a.threshold || ALERTS_DEFAULT_THRESHOLD
  return peak >= Math.max(10, threshold * 2) ? 'critical' : 'high'
}

/** Severity of an app crash report (repeats escalate). Pure. */
function crashAlertSeverity(sameExceptionCount) {
  return sameExceptionCount >= 5 ? 'high' : 'medium'
}

async function readAlertState(db) {
  const { results } = await db.prepare(
    'SELECT item_key, read_at, dismissed_at FROM alert_state').all()
  const map = new Map()
  for (const r of results || []) {
    map.set(r.item_key, { read: Boolean(r.read_at), dismissed: Boolean(r.dismissed_at) })
  }
  return map
}

async function readAlertCenter(db) {
  await ensureSchema(db)
  const base = await readAlerts(db)
  const state = await readAlertState(db)
  const items = []

  for (const a of base.alerts) {
    const sourceLabel = a.source === 'app' ? 'التطبيق' : 'الموقع'
    const platformLabel = PLATFORM_LABELS_AR[a.platform] || a.platform
    items.push({
      id: 'alert:' + a.id,
      kind: 'platform',
      categories: [a.source === 'app' ? 'app' : 'web', 'error'],
      severity: platformAlertSeverity(a),
      title: `تنبيه فشل ${platformLabel} — ${sourceLabel}`,
      body: a.active
        ? `المنصة فشلت ${a.peakFailures} مرة ورا بعض على ${sourceLabel} (حد التنبيه ${a.threshold}) والتنبيه لسه شغال.`
        : `التنبيه اتقفل تلقائيًا مع أول نجاح بعد ${a.peakFailures} فشل متتالي على ${sourceLabel}.`,
      details: [
        `المنصة: ${platformLabel}`,
        `المصدر: ${sourceLabel}`,
        `الحالة: ${a.active ? 'شغال دلوقتي' : 'اتقفل'}`,
        `السبب: ${a.reasonAr}`,
        `أعلى فشل متتالي: ${a.peakFailures} (الحد ${a.threshold})`,
      ],
      at: a.startedAt,
      resolvedAt: a.resolvedAt,
      active: a.active,
      read: a.read,
    })
  }

  const { results: crashRows } = await db.prepare(
    'SELECT id, received_at, version_code, android_sdk, device_model,' +
    ' exception_class, message, frames, read_at FROM crash_reports' +
    ' WHERE dismissed_at IS NULL ORDER BY id DESC LIMIT 100').all()
  const crashes = crashRows || []
  const byException = {}
  for (const r of crashes) {
    byException[r.exception_class] = (byException[r.exception_class] || 0) + 1
  }
  for (const r of crashes) {
    const shortName = String(r.exception_class).split('.').pop()
    let frames = []
    try { frames = JSON.parse(r.frames) || [] } catch { frames = [] }
    items.push({
      id: 'crash:' + r.id,
      kind: 'crash',
      categories: ['app', 'error'],
      severity: crashAlertSeverity(byException[r.exception_class] || 1),
      title: `تقرير عطل في التطبيق — ${shortName}`,
      body: r.message || 'تقرير عطل اختياري وصل من التطبيق من غير رسالة.',
      details: [
        `نوع الخطأ: ${r.exception_class}`,
        `إصدار التطبيق: ${r.version_code}`,
        `أندرويد SDK: ${r.android_sdk}`,
        `الجهاز: ${r.device_model || 'جهاز غير معروف'}`,
        ...(byException[r.exception_class] > 1
          ? [`اتكرر نفس الخطأ ${byException[r.exception_class]} مرة في التقارير الظاهرة.`] : []),
        ...(frames.length ? [`أول إطار: ${frames[0]}`] : []),
      ],
      at: r.received_at,
      resolvedAt: null,
      active: false,
      read: Boolean(r.read_at),
    })
  }

  const ann = await readAppAnnouncement(db)
  if (ann && ann.id && (String(ann.title || '').trim() || String(ann.text || '').trim())) {
    const key = 'announcement:' + String(ann.id)
    const st = state.get(key)
    if (!st?.dismissed) {
      items.push({
        id: key,
        kind: 'announcement',
        categories: ['announcement', 'app'],
        severity: 'low',
        title: `إشعار تطبيق مرسل${ann.enabled ? '' : ' (موقوف حاليًا)'}: ${String(ann.title || 'من غير عنوان')}`,
        body: String(ann.text || ''),
        details: [
          `الحالة: ${ann.enabled ? 'مفعّل وبيظهر عند فتح التطبيق' : 'موقوف — مش بيظهر في التطبيق'}`,
          ...(ann.url ? [`الرابط: ${String(ann.url)}`] : []),
          'مسح التنبيه ده من المركز مش بيوقف الإشعار ولا بيمسحه؛ التحكم فيه من تبويب «إشعار التطبيق».',
        ],
        at: Number(ann.updatedAt) || null,
        resolvedAt: null,
        active: ann.enabled === true,
        read: Boolean(st?.read),
      })
    }
  }

  const maint = await readMaintenance(db)
  if (maint.enabled) {
    const key = 'system:maintenance:' + (maint.updatedAt || 0)
    const st = state.get(key)
    if (!st?.dismissed) {
      items.push({
        id: key,
        kind: 'system',
        categories: ['system', 'web'],
        severity: 'high',
        title: 'تنبيه نظام: وضع الصيانة مفعّل',
        body: maint.message,
        details: [
          'الزوار شايفين صفحة الصيانة، والتحليل والتنزيل من الموقع واقفين.',
          'الداشبورد وإشعار التطبيق وتنزيل أحدث إصدار شغالين عادي.',
          'مسح التنبيه ده من المركز مش بيوقف وضع الصيانة؛ التحكم فيه من تبويب «وضع الصيانة».',
        ],
        at: maint.updatedAt,
        resolvedAt: null,
        active: true,
        read: Boolean(st?.read),
      })
    }
  }

  {
    // Failed admin logins: visible in the center from 2 in 24h so a
    // guessing attempt is noticed, times only — no IPs are stored.
    // Keyed by the newest failure, so dismissing hides this batch and
    // a newer failure surfaces a fresh item.
    const failLog = await readFailedLogins(db)
    const recent = failLog.filter((t) => Date.now() - t < 86400000)
    if (recent.length >= 2) {
      const key = 'system:login-fails:' + recent[0]
      const st = state.get(key)
      if (!st?.dismissed) {
        items.push({
          id: key,
          kind: 'system',
          categories: ['system', 'error'],
          severity: recent.length >= LOGIN_LOCK_THRESHOLD ? 'high' : 'medium',
          title: `تنبيه أمان: ${recent.length} محاولة دخول فاشلة للداشبورد آخر 24 ساعة`,
          body: 'لو المحاولات دي مش منك، راجع الجلسات المفتوحة في تبويب «أمان الحساب» واقفل أي جلسة مش بتاعتك، وفكّر في تغيير كلمة السر.',
          details: [
            ...recent.slice(0, 10).map((t) =>
              'محاولة فاشلة: ' + new Date(t).toLocaleString('ar-EG',
                { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }) +
              ' (بتوقيت القاهرة)'),
            `الحماية الشغالة: قفل مؤقت ربع ساعة بعد ${LOGIN_LOCK_THRESHOLD} محاولات غلط من نفس الشبكة، وتقييد معدل على محاولات الدخول.`,
            'مش بنخزن عناوين IP ولا بيانات جهاز في سجل المحاولات — أوقات بس.',
          ],
          at: recent[0],
          resolvedAt: null,
          active: false,
          read: Boolean(st?.read),
        })
      }
    }
  }

  {
    const key = 'system:external-alerts'
    const st = state.get(key)
    if (!st?.dismissed) {
      items.push({
        id: key,
        kind: 'system',
        categories: ['system'],
        severity: 'low',
        title: 'تنبيه نظام: التنبيه الخارجي لسه مش مفعّل',
        body: 'التنبيهات جوه الداشبورد بس دلوقتي — التنبيه الخارجي (إيميل أو تيليجرام) لسه محتاج تختار القناة ونظبطها، فمش هيوصلك إشعار بره الداشبورد لحد ما نعمل كده.',
        details: ['مفيش أي بيانات زوار في التنبيهات.'],
        at: null,
        resolvedAt: null,
        active: false,
        read: Boolean(st?.read),
      })
    }
  }

  items.sort((x, y) => (y.at || 0) - (x.at || 0))
  // Phase 05: additive early warnings (aggregate only). A failure
  // here must never break the existing alerts center.
  let earlyWarnings = []
  try { earlyWarnings = await readEarlyWarnings(db) } catch { /* keep [] */ }
  return {
    earlyWarnings,
    threshold: base.threshold,
    activeCount: base.activeCount,
    unreadCount: items.filter((i) => !i.read).length,
    totalCount: items.length,
    readCount: items.filter((i) => i.read).length,
    items,
    alerts: base.alerts,
  }
}

const ALERT_ITEM_ID_RE = /^(alert|crash):\d+$|^(announcement|system):[A-Za-z0-9:_-]{1,80}$/
const ALERT_ACTIONS = ['read', 'unread', 'read-all', 'clear-one', 'clear-read', 'clear-all']

/** Validate an alerts-center action body. Pure; unit-tested. */
function validateAlertAction(input) {
  const action = input?.action
  if (!ALERT_ACTIONS.includes(action)) {
    throw err(400, 'إجراء التنبيهات مش صالح.')
  }
  let ids = []
  if (action === 'read' || action === 'unread' || action === 'clear-one') {
    ids = Array.isArray(input?.ids) ? input.ids : []
    if (!ids.length || ids.length > 200 ||
        ids.some((id) => typeof id !== 'string' || !ALERT_ITEM_ID_RE.test(id))) {
      throw err(400, 'معرّفات التنبيهات مش صالحة.')
    }
  }
  return { action, ids }
}

async function setAlertItemState(db, id, patch, now) {
  if (id.startsWith('alert:')) {
    const rowId = Number(id.slice(6))
    if ('read' in patch) {
      await db.prepare('UPDATE alerts SET read_at = ? WHERE id = ?')
        .bind(patch.read ? now : null, rowId).run()
    }
    if (patch.dismissed) {
      await db.prepare('UPDATE alerts SET dismissed_at = ? WHERE id = ?')
        .bind(now, rowId).run()
    }
    return
  }
  if (id.startsWith('crash:')) {
    const rowId = Number(id.slice(6))
    if ('read' in patch) {
      await db.prepare('UPDATE crash_reports SET read_at = ? WHERE id = ?')
        .bind(patch.read ? now : null, rowId).run()
    }
    if (patch.dismissed) {
      await db.prepare('UPDATE crash_reports SET dismissed_at = ? WHERE id = ?')
        .bind(now, rowId).run()
    }
    return
  }
  // Virtual items (announcement / system): state row keyed by item id.
  const existing = await db.prepare(
    'SELECT read_at, dismissed_at FROM alert_state WHERE item_key = ?')
    .bind(id).first()
  const readAt = 'read' in patch ? (patch.read ? now : null) : (existing?.read_at ?? null)
  const dismissedAt = patch.dismissed ? now : (existing?.dismissed_at ?? null)
  await db.prepare(
    'INSERT INTO alert_state (item_key, read_at, dismissed_at) VALUES (?, ?, ?)' +
    ' ON CONFLICT(item_key) DO UPDATE SET read_at = excluded.read_at,' +
    ' dismissed_at = excluded.dismissed_at')
    .bind(id, readAt, dismissedAt).run()
}

/**
 * Apply a center action and return the fresh center. clear-read /
 * clear-all are computed server-side from the live list (never from
 * stale client ids); the UI confirms with the user before calling.
 */
async function applyAlertAction(db, input) {
  await ensureSchema(db)
  const { action, ids } = validateAlertAction(input)
  const now = Date.now()
  if (action === 'read' || action === 'unread') {
    for (const id of ids) await setAlertItemState(db, id, { read: action === 'read' }, now)
  } else if (action === 'clear-one') {
    for (const id of ids) await setAlertItemState(db, id, { dismissed: true }, now)
  } else {
    const center = await readAlertCenter(db)
    const targets = action === 'read-all'
      ? center.items.filter((i) => !i.read)
      : action === 'clear-read'
        ? center.items.filter((i) => i.read)
        : center.items
    for (const item of targets) {
      await setAlertItemState(
        db, item.id,
        action === 'read-all' ? { read: true } : { dismissed: true },
        now)
    }
  }
  return readAlertCenter(db)
}


// ------------------------------------------------- admin change log
// «سجل التغييرات»: every dashboard change is recorded (time, section,
// action, short Arabic summary) so any change or problem in the site
// settings can be traced. Summaries are built server-side from fixed
// labels only — passwords, secrets, session ids and IPs are NEVER
// written here. Retention: last 500 entries and at most 180 days.
// Recording is best-effort: a log failure never breaks the change.

const CHANGELOG_MAX = 500
const CHANGELOG_RETENTION_MS = 180 * 86400000

async function recordAdminChange(db, section, action, summary) {
  try {
    await ensureSchema(db)
    const now = Date.now()
    await db.prepare(
      'INSERT INTO admin_changelog (at, section, action, summary) VALUES (?, ?, ?, ?)')
      .bind(now, String(section).slice(0, 60), String(action).slice(0, 60),
        String(summary).slice(0, 300)).run()
    await db.prepare('DELETE FROM admin_changelog WHERE at < ?')
      .bind(now - CHANGELOG_RETENTION_MS).run()
    await db.prepare(
      'DELETE FROM admin_changelog WHERE id NOT IN ' +
      '(SELECT id FROM admin_changelog ORDER BY id DESC LIMIT ?)')
      .bind(CHANGELOG_MAX).run()
  } catch { /* the log must never break the admin action */ }
}

async function readChangeLog(db, limit = 100) {
  await ensureSchema(db)
  const { results } = await db.prepare(
    'SELECT id, at, section, action, summary FROM admin_changelog ' +
    'ORDER BY id DESC LIMIT ?').bind(Math.min(200, Math.max(1, limit))).all()
  return (results || []).map((r) => ({
    id: r.id, at: r.at, section: r.section, action: r.action,
    summary: r.summary,
  }))
}

const CONTENT_SECTION_LABELS = {
  announcement: 'شريط الإعلان', home: 'الصفحة الرئيسية والأسئلة الشائعة',
 pages: 'صفحات المنصات والقانونية',
  links: 'روابط التواصل', linksVisibility: 'إظهار/إخفاء أيقونات الروابط',
}

/** Which top-level content sections actually changed (labels only). */
function changedContentSections(prev, next) {
  const out = []
  for (const key of Object.keys(CONTENT_SECTION_LABELS)) {
    const a = prev ? JSON.stringify(prev[key] ?? null) : null
    const b = JSON.stringify(next[key] ?? null)
    if (a !== b) out.push(CONTENT_SECTION_LABELS[key])
  }
  return out
}

// ------------------------------------------------- system diagnostics
// «فحص سلامة النظام»: owner-triggered, read-only checks of the site's
// own components — D1 storage, stored content, announcement, SEO,
// maintenance state, stats/platform-status data, active alerts, auth
// configuration, static assets and the latest-app link. Platform
// states come from real analyse/download outcomes already recorded
// (no probe traffic is sent to the platforms, so nothing gets rate
// limited or blocked by the check itself). Honest scope: this cannot
// guarantee against external platform faults or future blocking.

const DIAGNOSTICS_KEY = 'diagnostics:last'
const PLATFORM_LABELS_AR = {
  instagram: 'إنستجرام', facebook: 'فيسبوك', x: 'إكس',
  pinterest: 'بينترست', threads: 'ثريدز', tiktok: 'تيك توك',
  youtube: 'يوتيوب', snapchat: 'سناب شات',
}

async function runDiagnostics(request, env, db) {
  const checks = []
  const add = async (id, label, fn) => {
    const started = Date.now()
    try {
      const r = await fn()
      checks.push({ id, label, status: r.status, detail: r.detail,
        ms: Date.now() - started })
    } catch (e) {
      checks.push({ id, label, status: 'fail',
        detail: 'الفحص نفسه فشل: ' + String(e?.message || e).slice(0, 160),
        ms: Date.now() - started })
    }
  }

  await add('storage', 'قاعدة التخزين (D1)', async () => {
    await ensureSchema(db)
    const row = await db.prepare('SELECT COUNT(*) AS n FROM db').first()
    const stats = await db.prepare('SELECT COUNT(*) AS n FROM stats_daily').first()
    const log = await db.prepare('SELECT COUNT(*) AS n FROM admin_changelog').first()
    return { status: 'ok',
      detail: `متصلة وشغالة. مفاتيح محفوظة: ${row?.n ?? 0}، صفوف إحصائيات: ${stats?.n ?? 0}، سجل تغييرات: ${log?.n ?? 0}.` }
  })

  await add('content', 'محتوى الموقع المحفوظ', async () => {
    const raw = await storeGet(db, 'content')
    if (!raw) {
      return { status: 'info',
        detail: 'مفيش محتوى معدل محفوظ — الموقع شغال بالنصوص الافتراضية.' }
    }
    const content = validateContent(JSON.parse(raw))
    const backups = await listBackups(db)
    return { status: 'ok',
      detail: `المحتوى سليم وقابل للقراءة. شريط الإعلان ${content.announcement.enabled ? 'مفعّل' : 'موقوف'}، ` +
        `أسئلة شائعة: ${content.home.faq.length}، ` +
        `نسخ احتياطية: ${backups.length}.` }
  })

  await add('app-announcement', 'إشعار التطبيق', async () => {
    const ann = await readAppAnnouncement(db)
    if (!ann) return { status: 'info', detail: 'لسه ما اتبعتش أي إشعار للتطبيق.' }
    return { status: ann.enabled ? 'ok' : 'info',
      detail: ann.enabled
        ? `مفعّل وبيوصل عند فتح التطبيق: «${String(ann.title || '').slice(0, 80)}».`
        : 'موجود بس موقوف — مش هيظهر في التطبيق.' }
  })

  await add('maintenance', 'وضع الصيانة', async () => {
    const maint = await readMaintenance(db)
    return maint.enabled
      ? { status: 'warn', detail: 'وضع الصيانة مفعّل — الزوار شايفين صفحة الصيانة والتحليل والتنزيل واقفين.' }
      : { status: 'ok', detail: 'موقوف — الموقع مفتوح للزوار عادي.' }
  })

  await add('seo', 'تعديلات SEO', async () => {
    const seo = validateSeo(await readSeo(db))
    const n = Object.keys(seo).length
    return { status: 'ok',
      detail: n ? `${n} صفحة ليها عنوان/وصف معدل من الداشبورد.` : 'مفيش تعديلات — كل الصفحات بالعناوين الافتراضية.' }
  })

  await add('platforms', 'حالة المنصات (من الاستخدام الفعلي)', async () => {
    const pub = await readPublicPlatformStatus(db)
    const describe = (rows) => rows.map((r) =>
      `${PLATFORM_LABELS_AR[r.id] || r.id}: ${r.healthLabelAr || 'لسه مفيش بيانات'}`).join('، ')
    const bad = [...pub.web, ...pub.app].filter((r) => r.state === 'down').length
    const warn = [...pub.web, ...pub.app].filter((r) => r.state === 'warning').length
    return { status: bad ? 'warn' : 'ok',
      detail: `الموقع — ${describe(pub.web)}. التطبيق — ${describe(pub.app)}.` +
        (warn || bad ? ' دي آخر نتائج حقيقية، وممكن تكون المنصة حاجبة الخادم مؤقتًا.' : '') }
  })

  await add('alerts', 'تنبيهات الفشل', async () => {
    const data = await readAlerts(db)
    return data.activeCount
      ? { status: 'warn', detail: `${data.activeCount} تنبيه شغال دلوقتي (حد الفشل المتتالي ${data.threshold}). بص على تبويب التنبيهات.` }
      : { status: 'ok', detail: `مفيش تنبيهات شغالة (حد الفشل المتتالي ${data.threshold}).` }
  })

  await add('auth', 'أمان حساب الأدمن', async () => {
    const auth = await getAuth(db)
    if (!auth) return { status: 'fail', detail: 'كلمة سر الأدمن مش متعينة.' }
    const sessions = await listSessions(db, '')
    const fails = await readFailedLogins(db)
    const recentFails = fails.filter((t) => Date.now() - t < 86400000).length
    const kdfInfo = passwordKdfInfo(auth)
    const strong = !kdfInfo.upgradePending
    return { status: kdfInfo.malformed ? 'fail' : 'ok',
      detail: kdfInfo.malformed
        ? 'سجل كلمة سر الأدمن المخزن مش سليم (صيغة التشفير غير صالحة) وتسجيل الدخول هيترفض لحد ما يتصلح.'
        : `كلمة السر محفوظة مشفرة (${kdfInfo.algorithm} v${kdfInfo.version} ×${kdfInfo.iterations})` +
        (strong ? ' — ده المعيار القوي الحالي.' :
          ` — محمية، والترقية للصيغة الحالية (${PBKDF2_KDF_ALGORITHM} v${PBKDF2_KDF_VERSION} ×${PBKDF2_ITERATIONS}) مجدولة تلقائيًا عند تسجيل الخروج والدخول من جديد، من غير ما تغيّر كلمة السر. الجلسة المفتوحة الحالية ما بتفعّلش الترقية، وده طبيعي ومش خطر.`) +
        ` جلسات مفتوحة: ${sessions.length} (راجعها واقفل أي جلسة مش بتاعتك من تبويب «أمان الحساب»)، ` +
        `محاولات دخول فاشلة آخر 24 ساعة: ${recentFails} (القفل المؤقت بيشتغل بعد ${LOGIN_LOCK_THRESHOLD} محاولات غلط من نفس الشبكة).` }
  })

  await add('assets', 'صفحات وملفات الموقع', async () => {
    if (!env.ASSETS) return { status: 'info', detail: 'رابط الملفات الثابتة مش متاح في البيئة دي.' }
    const paths = ['/', '/admin', '/status', '/privacy',
      '/terms', '/sw.js', '/site.webmanifest', '/sitemap.xml']
    const results = []
    for (const path of paths) {
      try {
        const res = await env.ASSETS.fetch(new Request(new URL(path, request.url)))
        results.push(`${path}: ${res.status}`)
        try { await res.body?.cancel() } catch { /* ignore */ }
      } catch { results.push(`${path}: فشل`) }
    }
    const bad = results.filter((r) => !/: (200|301|302|308)$/.test(r))
    return { status: bad.length ? 'warn' : 'ok',
      detail: results.join('، ') + '.' }
  })

  await add('latest-app', 'رابط أحدث إصدار للتطبيق', async () => {
    const url = await latestAppUrl(env)
    const ok = typeof url === 'string' && url.startsWith('https://github.com/')
    return { status: ok ? 'ok' : 'warn',
      detail: ok
        ? `زر «حمّل التطبيق» بيودي على: ${url.split('/').pop()} (آخر إصدار على GitHub).`
        : 'تعذر التأكد من رابط أحدث إصدار — الزر بيستخدم آخر رابط معروف.' }
  })

  const summary = {
    ok: checks.filter((c) => c.status === 'ok').length,
    warn: checks.filter((c) => c.status === 'warn').length,
    fail: checks.filter((c) => c.status === 'fail').length,
    info: checks.filter((c) => c.status === 'info').length,
  }
  const report = { ranAt: Date.now(), summary, checks }
  try { await storePut(db, DIAGNOSTICS_KEY, JSON.stringify(report)) } catch { /* best effort */ }
  return report
}

async function readLastDiagnostics(db) {
  try {
    const raw = await storeGet(db, DIAGNOSTICS_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && Array.isArray(parsed.checks) ? parsed : null
  } catch { return null }
}

// ------------------------------------------------- export / import
// «تصدير واستيراد المحتوى»: one JSON file with everything editable —
// the content document (texts, FAQ, pages, links + visibility,
// announcement + schedule), SEO overrides and the app-announcement
// draft state. Password, sessions and stats are NEVER exported.
// Import validates through the same whitelists as normal saves, shows
// a preview summary first, and takes an automatic backup of the
// current content before applying. An imported app announcement is
// stored DISABLED so importing can never blast users by accident;
// the owner re-enables/sends it from «إشعار التطبيق» when ready.

const EXPORT_KIND = 'vidoza-content-export'

async function buildExport(db) {
  const raw = await storeGet(db, 'content')
  const content = validateContent(raw ? JSON.parse(raw) : CONTENT_DEFAULTS)
  const seo = validateSeo(await readSeo(db))
  const ann = await readAppAnnouncement(db)
  return {
    app: 'vidoza',
    kind: EXPORT_KIND,
    version: 1,
    exportedAt: new Date().toISOString(),
    content,
    seo,
    appAnnouncement: ann
      ? {
          enabled: ann.enabled === true,
          title: String(ann.title || ''),
          text: String(ann.text || ''),
          url: String(ann.url || ''),
        }
      : null,
  }
}

function validateImport(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw err(400, 'الملف مش سليم. اختر ملف تصدير محتوى Vidoza بصيغة JSON.')
  }
  if (input.kind !== EXPORT_KIND || input.version !== 1) {
    throw err(400, 'الملف ده مش ملف تصدير محتوى Vidoza صالح (أو إصداره مش مدعوم).')
  }
  if (!input.content || typeof input.content !== 'object') {
    throw err(400, 'الملف مفيهوش محتوى. ما اتغيرش حاجة.')
  }
  const content = validateContent(input.content)
  const seo = input.seo == null ? {} : validateSeo(input.seo)
  let appAnnouncement = null
  if (input.appAnnouncement != null) {
    const a = input.appAnnouncement
    if (typeof a !== 'object' || Array.isArray(a)) {
      throw err(400, 'بيانات إشعار التطبيق في الملف مش سليمة.')
    }
    if (String(a.title || '').trim() || String(a.text || '').trim()) {
      appAnnouncement = {
        ...validateAppAnnouncement(a),
        wasEnabled: a.enabled === true,
      }
    }
  }
  return { content, seo, appAnnouncement }
}

function importPreview(v) {
  const links = Object.values(v.content.links)
  return {
    faqCount: v.content.home.faq.length,
    pagesCount: Object.keys(v.content.pages).length,
    linksSet: links.filter(Boolean).length,
    linksHidden: Object.values(v.content.linksVisibility)
      .filter((visible) => visible === false).length,
    announcementEnabled: v.content.announcement.enabled === true,
    announcementScheduled: v.content.announcement.startAt != null ||
      v.content.announcement.endAt != null,
    seoOverrides: Object.keys(v.seo).length,
    appAnnouncement: !!v.appAnnouncement,
    appAnnouncementWasEnabled: v.appAnnouncement?.wasEnabled === true,
  }
}


function adminJson(request, status, obj, extraHeaders = {}) {
  const res = jsonResponse(request, status, obj)
  for (const [k, v] of Object.entries(extraHeaders)) res.headers.set(k, v)
  return res
}

async function handleAdmin(request, env, pathname, ctx) {
  const db = dbOf(env)
  const ip = clientIp(request)
  // Preview/Production isolation guard (see
  // verifyEnvironmentAttestation): every admin mutation (any
  // non-GET/HEAD/OPTIONS /api/admin/* request) refuses to run
  // unless the bound database's deployment-time attestation proves
  // it matches the declared role — env claims alone never pass.
  // Logout is exempt — closing a session must always work. Public
  // reads are unaffected; best-effort public writes are gated
  // separately via d1WritesAllowed.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      pathname.startsWith('/api/admin/') &&
      pathname !== '/api/admin/logout') {
    await assertEnvironmentGuard(env)
  }

  if (pathname === '/api/content') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw err(405, 'طريقة الطلب مش صحيحة.')
    }
    let body = '{}'
    if (db) {
      try { body = (await storeGet(db, 'content')) || '{}' } catch { body = '{}' }
    }
    // Announcement scheduling is evaluated here, server-side: the public
    // document carries the effective enabled flag for right now (the
    // stored manual toggle + window stay untouched in D1, and the
    // dashboard reads them raw via /api/admin/content). The 60s cache
    // below means a boundary can lag by up to a minute.
    if (body !== '{}') {
      try {
        const doc = JSON.parse(body)
        if (doc && typeof doc === 'object') {
          if (doc.announcement && typeof doc.announcement === 'object') {
            doc.announcement = {
              ...doc.announcement,
              enabled: announcementEffective(doc.announcement),
            }
          }
          // Homepage scope: only what it renders. The full document
          // (8 guide pages + What's New) was ~32KB on the critical
          // path; scope=home cuts it to the home slice.
          const scope = new URL(request.url).searchParams.get('scope')
          body = scope === 'home'
            ? JSON.stringify({
                announcement: doc.announcement, home: doc.home,
                links: doc.links, linksVisibility: doc.linksVisibility,
              })
            : JSON.stringify(doc)
        }
      } catch { /* corrupt stored doc: serve as-is, client falls back */ }
    }
    const origin = corsOrigin(request)
    // ETag + stale-while-revalidate: repeat visits answer instantly
    // from cache while a fresh copy is fetched behind the scenes.
    let hash = 0
    for (let i = 0; i < body.length; i++) {
      hash = ((hash << 5) - hash + body.charCodeAt(i)) | 0
    }
    const etag = `"c${(hash >>> 0).toString(36)}-${body.length}"`
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control':
        'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
      ETag: etag,
         'X-Request-Id': newRequestId(),
    }
    if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers['Vary'] = 'Origin' }
    if (request.headers.get('If-None-Match') === etag) {
      return new Response(null, { status: 304, headers })
    }
    return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers })
  }

  if (pathname === '/api/app-announcement') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw err(405, 'طريقة الطلب مش صحيحة.')
    }
    rateLimit(ip, 'app-announcement', 60)
    const ann = publicAppAnnouncement(await readAppAnnouncement(db))
    const origin = corsOrigin(request)
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=60, s-maxage=60',
         'X-Request-Id': newRequestId(),
    }
    if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers['Vary'] = 'Origin' }
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(ann),
      { status: 200, headers })
  }

  if (pathname === '/api/platform-status') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw err(405, 'طريقة الطلب مش صحيحة.')
    }
    rateLimit(ip, 'platform-status', 60)
    let body
    try { body = await readPublicPlatformStatus(db) } catch {
      body = { generatedAt: Date.now(), web: [], app: [] }
    }
    const origin = corsOrigin(request)
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=60, s-maxage=60',
         'X-Request-Id': newRequestId(),
    }
    if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers['Vary'] = 'Origin' }
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(body),
      { status: 200, headers })
  }

  if (pathname === '/api/app-stats') {
    // Aggregate counters reported by the Android app (vc41+):
    // {platform, kind: 'analyse'|'download', ok: boolean}. Counted
    // under source='app' so the dashboard classifies app vs website.
    // Nothing identifying is accepted or stored — no IPs, user
    // agents, URLs or device ids; extra fields are ignored.
    if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
    await durableRateLimit(env, ip, 'app-stats')
    const body = await readJsonBody(request, 1024)
    const platform = body?.platform
    const kind = body?.kind
    const ok = body?.ok
    if (!STATS_PLATFORMS.includes(platform) ||
        (kind !== 'analyse' && kind !== 'download') ||
        typeof ok !== 'boolean') {
      throw err(400, 'بيانات الإحصائية مش سليمة.')
    }
    // Phase 5A (optional, backward compatible): the app may also send
    // latencyMs and a diagnostics errorCode; both are whitelisted/
    // clamped here and anything else is ignored as before.
    const appLatency = Number.isFinite(body?.latencyMs)
      ? Math.min(120000, Math.max(0, Math.round(body.latencyMs))) : undefined
    const appCode = !ok && DIAGNOSTICS[body?.errorCode] ? body.errorCode : 'other'
    if (db) recordStat(env, ctx, platform, kind, ok, ok ? undefined : appCode,
      'app', { latencyMs: appLatency })
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Request-Id': newRequestId(),
      },
    })
  }

  if (pathname === '/api/crash-report') {
    // Opt-in crash report from the app (vc44; toggle default OFF).
    if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
    await durableRateLimit(env, ip, 'crash-report')
    const report = validateCrashReport(await readJsonBody(request, 8192))
    if (!report) throw err(400, 'بيانات تقرير العطل مش سليمة.')
    if (!db) throw err(503, 'تخزين المحتوى مش مربوط لسه.', null, 'configuration_error', false)
    // Public write, same isolation rule: no attestation proof, no
    // write into the bound database (fail closed, 503).
    await assertEnvironmentGuard(env)
    await storeCrashReport(db, report)
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Request-Id': newRequestId(),
      },
    })
  }

  if (!db) throw err(503, 'تخزين المحتوى مش مربوط لسه. الموقع شغال بالنصوص الافتراضية.', null, 'configuration_error', false)

  if (pathname === '/api/admin/state') {
    if (request.method !== 'GET') throw err(405, 'طريقة الطلب مش صحيحة.')
    const auth = await getAuth(db)
    if (!auth) return adminJson(request, 200, { setupRequired: true, authed: false })
    const session = await requireSession(request, db)
    if (!session) return adminJson(request, 200, { setupRequired: false, authed: false })
    return adminJson(request, 200, {
      setupRequired: false, authed: true,
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/setup') {
    if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
    await durableRateLimit(env, ip, 'admin-setup')
    if (await getAuth(db)) throw err(409, 'كلمة السر متعينة أصلًا. سجل دخول بيها.')
    const body = await readJsonBody(request, 16 * 1024)
    const password = typeof body?.password === 'string' ? body.password : ''
    const policyError = passwordPolicyError(password)
    if (policyError) throw err(400, policyError)
    const auth = {
      sessionSecret: randomHex(32),
      createdAt: new Date().toISOString(),
    }
    await applyPasswordKdf(auth, password)
    await storePut(db, 'auth', JSON.stringify(auth))
    await recordAdminChange(db, 'أمان الحساب', 'setup',
      'اتعينت كلمة سر الأدمن لأول مرة.')
    const { sid, cookie } = await createSession(db, auth)
    await pruneSessions(db, sid)
    return adminJson(request, 200,
      { ok: true, csrf: await csrfToken(auth, sid) }, { 'Set-Cookie': cookie })
  }

  if (pathname === '/api/admin/login') {
    if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
    await durableRateLimit(env, ip, 'admin-login')
    const fails = await readLoginFails(db, ip)
    if (fails >= LOGIN_LOCK_THRESHOLD) {
      // Locked attempts are refused before any password check and are
      // NOT added to the failed-login log, so hammering during the
      // lock cannot inflate the owner's security history.
      throw err(429, 'محاولات دخول كتير غلط. استنى ربع ساعة وجرّب تاني.',
        { 'Retry-After': String(LOGIN_LOCK_SECONDS) })
    }
    const auth = await getAuth(db)
    if (!auth) throw err(409, 'لسه ما اتعينتش كلمة سر. اعمل الإعداد الأول.')
    const body = await readJsonBody(request, 16 * 1024)
    const password = typeof body?.password === 'string' ? body.password : ''
    const verdict = await verifyPassword(password, auth)
    if (verdict.malformed) throw malformedAuthError()
    if (!verdict.ok) {
      await writeLoginFails(db, ip, fails + 1)
      await recordFailedLogin(db)
      throw err(401, 'كلمة السر غلط.')
    }
    await clearLoginFails(db, ip)
    // Transparent upgrade to the v2 record (legacy format or below
    // the current total) now that the password is proven, persisted
    // atomically with lastLoginAt in ONE auth storePut. Sessions and
    // sessionSecret are untouched, so other open sessions stay valid.
    // Best-effort — a failure here must never block a valid login;
    // applyPasswordKdf leaves the old record intact if deriving fails.
    try {
      if (verdict.needsUpgrade) {
        await applyPasswordKdf(auth, password)
        auth.hashUpgradedAt = Date.now()
      }
      auth.lastLoginAt = Date.now()
      await storePut(db, 'auth', JSON.stringify(auth))
    } catch (e) {
      // Retry on next login. Log the error name only (never the
      // password/hash) so a silent repeat is diagnosable — the
      // Workers 100k cap hid here until 2026-12-18.
      console.error('pbkdf2 upgrade failed:', e && e.name)
    }
    const { sid, cookie } = await createSession(db, auth)
    await pruneSessions(db, sid)
    return adminJson(request, 200,
      { ok: true, csrf: await csrfToken(auth, sid) }, { 'Set-Cookie': cookie })
  }

  if (pathname === '/api/admin/logout') {
    if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
    const session = await requireSession(request, db)
    if (session) {
      const expected = await csrfToken(session.auth, session.sid)
      if (!timingSafeEqual(request.headers.get('x-csrf-token') || '', expected)) {
        throw err(403, 'رمز الحماية مش صالح. حدّث الصفحة وجرّب تاني.')
      }
      await storeDelete(db, 'session:' + session.sid)
    }
    const res = adminJson(request, 200, { ok: true },
      { 'Set-Cookie': sessionCookie('', 0) })
    // Also clear the legacy cookie name so no stale credential lingers.
    res.headers.append('Set-Cookie',
      `${LEGACY_ADMIN_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`)
    return res
  }

  if (pathname === '/api/admin/content' && request.method === 'GET') {
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    const raw = await storeGet(db, 'content')
    return adminJson(request, 200, {
      content: raw ? JSON.parse(raw) : null,
      defaults: CONTENT_DEFAULTS,
      backups: await listBackups(db),
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/content' && request.method === 'POST') {
    await requireAdmin(request, db)
    const body = await readJsonBody(request, 256 * 1024)
    const content = validateContent(body?.content)
    const prevRaw = await storeGet(db, 'content')
    let prev = null
    try { prev = validateContent(prevRaw ? JSON.parse(prevRaw) : CONTENT_DEFAULTS) } catch { prev = null }
    await backupCurrentContent(db)
    await storePut(db, 'content', JSON.stringify(content))
    const changed = changedContentSections(prev, content)
    await recordAdminChange(db, 'محتوى الموقع', 'save',
      changed.length
        ? 'اتحفظ واتنشر تعديل في: ' + changed.join('، ') + '.'
        : 'اتحفظ المحتوى من غير تغيير فعلي في الأقسام.')
    return adminJson(request, 200, { ok: true, backups: await listBackups(db) })
  }

  if (pathname === '/api/admin/restore') {
    if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
    await requireAdmin(request, db)
    const body = await readJsonBody(request, 16 * 1024)
    const id = typeof body?.backupId === 'string' ? body.backupId : ''
    if (!/^[0-9T:.-]+Z$/.test(id)) throw err(400, 'النسخة الاحتياطية مش صالحة.')
    const raw = await storeGet(db, 'backup:' + id)
    if (!raw) throw err(404, 'النسخة الاحتياطية دي مش موجودة.')
    const backup = JSON.parse(raw)
    const content = validateContent(backup.content)
    await backupCurrentContent(db)
    await storePut(db, 'content', JSON.stringify(content))
    await recordAdminChange(db, 'النسخ الاحتياطية', 'restore',
      'اتسترجع محتوى الموقع من نسخة احتياطية بتاريخ ' + id + '.')
    return adminJson(request, 200, { ok: true, content, backups: await listBackups(db) })
  }

  if (pathname === '/api/admin/app-announcement' && request.method === 'GET') {
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    return adminJson(request, 200, {
      announcement: await readAppAnnouncement(db),
      pushConfigured: parseServiceAccount(env?.FCM_SERVICE_ACCOUNT_JSON) !== null,
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/app-announcement' && request.method === 'POST') {
    await requireAdmin(request, db)
    const body = await readJsonBody(request, 16 * 1024)
    const send = body?.send === true
    const enabled = send ? true : body?.enabled === true
    const prev = await readAppAnnouncement(db)
    let fields
    try {
      fields = validateAppAnnouncement(body?.announcement ?? body)
    } catch (e) {
      // Disabling must always work, even if the form fields are empty:
      // fall back to the previously stored fields.
      if (!enabled && prev) {
        fields = {
          title: String(prev.title || ''),
          text: String(prev.text || ''),
          url: String(prev.url || ''),
        }
      } else throw e
    }
    const ann = {
      enabled,
      // «إرسال الإشعار» mints a new id so the app shows it again even to
      // users who dismissed the previous one; a plain enable/disable
      // toggle keeps the id (and the original send time).
      id: send || !prev?.id ? randomHex(8) : String(prev.id),
      title: fields.title,
      text: fields.text,
      url: fields.url,
      updatedAt: send || !prev?.updatedAt ? Date.now() : Number(prev.updatedAt),
    }
    await storePut(db, APP_ANN_KEY, JSON.stringify(ann))
    // Instant push (FCM topic) when the owner secret is configured;
    // a push failure never undoes the saved announcement.
    const push = send && ann.enabled
      ? await sendFcmAnnouncement(ann, env)
      : { configured: parseServiceAccount(env?.FCM_SERVICE_ACCOUNT_JSON) !== null, ok: false }
    await recordAdminChange(db, 'إشعار التطبيق', send ? 'send' : 'toggle',
      send
        ? 'اتبعت إشعار جديد للتطبيق: «' + ann.title.slice(0, 80) + '».'
        : (ann.enabled
          ? 'اتفعّل إشعار التطبيق: «' + ann.title.slice(0, 80) + '».'
          : 'اتوقف إشعار التطبيق.'))
    return adminJson(request, 200, { ok: true, announcement: ann, push })
  }

  if (pathname === '/api/admin/stats') {
    if (request.method !== 'GET') throw err(405, 'طريقة الطلب مش صحيحة.')
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    const daysParam = new URL(request.url).searchParams.get('days')
    const days = daysParam === '30' ? 30 : 7
    return adminJson(request, 200, {
      ...(await readStats(db, days)),
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/security') {
    if (request.method !== 'GET') throw err(405, 'طريقة الطلب مش صحيحة.')
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    const fails = await readLoginFails(db, ip)
    return adminJson(request, 200, {
      sessions: await listSessions(db, session.sid),
      failedLogins: await readFailedLogins(db),
      lockout: {
        fails,
        threshold: LOGIN_LOCK_THRESHOLD,
        locked: fails >= LOGIN_LOCK_THRESHOLD,
        lockSeconds: LOGIN_LOCK_SECONDS,
      },
      // Honest algorithm/version (chained v2 is not standard 600k
      // PBKDF2); salt/hash are never reported.
      passwordHash: passwordKdfInfo(session.auth),
      passwordChangedAt: session.auth.passwordChangedAt || null,
      lastLoginAt: session.auth.lastLoginAt || null,
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/security/change-password') {
    if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
    await durableRateLimit(env, ip, 'admin-change-password')
    const session = await requireAdmin(request, db)
    const body = await readJsonBody(request, 16 * 1024)
    const current = typeof body?.currentPassword === 'string' ? body.currentPassword : ''
    const next = typeof body?.newPassword === 'string' ? body.newPassword : ''
    const policyError = passwordPolicyError(next)
    if (policyError) throw err(400, policyError)
    if (next === current) {
      throw err(400, 'كلمة السر الجديدة هي نفس الحالية. اختر واحدة مختلفة.')
    }
    const auth = session.auth
    const verdict = await verifyPassword(current, auth)
    if (verdict.malformed) throw malformedAuthError()
    if (!verdict.ok) {
      await writeLoginFails(db, ip, (await readLoginFails(db, ip)) + 1)
      await recordFailedLogin(db)
      throw err(401, 'كلمة السر الحالية غلط. ما اتغيرش حاجة.')
    }
    await applyPasswordKdf(auth, next)
    auth.passwordChangedAt = Date.now()
    // Rotate sessionSecret too: a leaked auth row / old cookie can no
    // longer forge sessions or CSRF tokens after a password change.
    // The current session is re-issued under a fresh sid + secret and
    // returned via Set-Cookie + csrf, so the owner stays logged in;
    // every other session is revoked. (admin.js adopts data.csrf.)
    auth.sessionSecret = randomHex(32)
    auth.sessionSecretRotatedAt = Date.now()
    await storePut(db, 'auth', JSON.stringify(auth))
    const revoked = await revokeOtherSessions(db, session.sid)
    await storeDelete(db, 'session:' + session.sid)
    const fresh = await createSession(db, auth)
    await recordAdminChange(db, 'أمان الحساب', 'change-password',
      'اتغيرت كلمة سر الأدمن واتقفلت ' + revoked + ' جلسة تانية.')
    return adminJson(request, 200, {
      ok: true, revokedSessions: revoked,
      csrf: await csrfToken(auth, fresh.sid),
    }, { 'Set-Cookie': fresh.cookie })
  }

  if (pathname === '/api/admin/security/sessions/close') {
    if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
    const session = await requireAdmin(request, db)
    const body = await readJsonBody(request, 16 * 1024)
    if (body?.allOthers === true) {
      const revoked = await revokeOtherSessions(db, session.sid)
      await recordAdminChange(db, 'أمان الحساب', 'close-sessions',
        'اتقفلت كل الجلسات التانية (' + revoked + ').')
      return adminJson(request, 200, { ok: true, revokedSessions: revoked })
    }
    const ref = typeof body?.ref === 'string' ? body.ref : ''
    if (!/^[0-9a-f]{16}$/.test(ref)) throw err(400, 'الجلسة مش صالحة.')
    if (ref === await sessionRef(session.sid)) {
      throw err(400, 'دي جلستك الحالية. استخدم «تسجيل خروج» لقفلها.')
    }
    const keys = await storeKeys(db, 'session:')
    for (const key of keys) {
      if (await sessionRef(key.slice('session:'.length)) === ref) {
        await storeDelete(db, key)
        await recordAdminChange(db, 'أمان الحساب', 'close-session',
          'اتقفلت جلسة أدمن مفتوحة.')
        return adminJson(request, 200, { ok: true, revokedSessions: 1 })
      }
    }
    throw err(404, 'الجلسة دي مش موجودة أو اتقفلت أصلًا.')
  }

  if (pathname === '/api/admin/security/clear-cache') {
    if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
    await requireAdmin(request, db)
    const cleared = await clearTempCache(db)
    await recordAdminChange(db, 'أمان الحساب', 'clear-cache',
      'اتمسح الكاش المؤقت (' + cleared.length + ' عنصر).')
    return adminJson(request, 200, { ok: true, cleared: cleared.length })
  }

  if (pathname === '/ads.txt') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw err(405, 'طريقة الطلب مش صحيحة.')
    }
    const txt = db ? await storeGet(db, 'adsTxt') : null
    if (!txt) throw err(404, 'ads.txt مش منشور.')
    return new Response(request.method === 'HEAD' ? null : txt, { headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Request-Id': newRequestId() } })
  }

  if (pathname === '/api/ads') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw err(405, 'طريقة الطلب مش صحيحة.')
    }
    const ads = await readAds(db)
    const pub = Object.fromEntries(Object.entries(ads)
      .filter(([, slot]) => adSlotReady(slot)))
    return adminJson(request, 200, { slots: pub },
      { 'Cache-Control': 'public, max-age=60, s-maxage=60' })
  }

  if (pathname === '/api/admin/ads' && request.method === 'GET') {
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    return adminJson(request, 200, {
      ads: await readAds(db),
      adsTxt: (await storeGet(db, 'adsTxt')) || '',
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/ads' && request.method === 'POST') {
    await requireAdmin(request, db)
    const body = await readJsonBody(request, 64 * 1024)
    const ads = validateAds(body?.ads)
    const adsTxt = typeof body?.adsTxt === 'string'
      ? body.adsTxt.slice(0, 4000) : ''
    if (adsTxt && !/^[\w.,\-\s#]+$/.test(adsTxt)) {
      throw err(400, 'محتوى ads.txt فيه رموز غير مسموحة.')
    }
    await storePut(db, ADS_KEY, JSON.stringify(ads))
    if (adsTxt.trim()) await storePut(db, 'adsTxt', adsTxt.trim() + '\n')
    else await storeDelete(db, 'adsTxt')
    await recordAdminChange(db, 'المساحات الإعلانية', 'ads',
      'اتحدثت إعدادات المساحات الإعلانية.')
    return adminJson(request, 200, { ok: true, ads })
  }

  if (pathname === '/api/admin/seo' && request.method === 'GET') {
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    return adminJson(request, 200, {
      seo: await readSeo(db),
      defaults: SEO_DEFAULTS,
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/seo' && request.method === 'POST') {
    await requireAdmin(request, db)
    const body = await readJsonBody(request, 64 * 1024)
    const seo = validateSeo(body?.seo)
    await storePut(db, SEO_KEY, JSON.stringify(seo))
    await recordAdminChange(db, 'SEO', 'save',
      'اتحفظت تعديلات SEO (' + Object.keys(seo).length + ' صفحة معدلة).')
    return adminJson(request, 200, { ok: true, seo })
  }

if (pathname === '/api/admin/maintenance' && request.method === 'GET') {
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    return adminJson(request, 200, {
      maintenance: await readMaintenance(db),
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/maintenance' && request.method === 'POST') {
    await requireAdmin(request, db)
    const body = await readJsonBody(request, 16 * 1024)
    const maint = { ...validateMaintenance(body), updatedAt: Date.now() }
    await storePut(db, MAINTENANCE_KEY, JSON.stringify(maint))
    await recordAdminChange(db, 'وضع الصيانة', maint.enabled ? 'enable' : 'disable',
      maint.enabled ? 'اتفعّل وضع الصيانة — الموقع مقفول مؤقتًا للزوار.'
        : 'اتوقف وضع الصيانة — الموقع مفتوح للزوار.')
    return adminJson(request, 200, { ok: true, maintenance: maint })
  }

  if (pathname === '/api/admin/winter' && request.method === 'GET') {
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    return adminJson(request, 200, {
      winter: await readWinter(db),
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/winter' && request.method === 'POST') {
    await requireAdmin(request, db)
    const body = await readJsonBody(request, 16 * 1024)
    const winter = { ...validateWinter(body), updatedAt: Date.now() }
    await storePut(db, WINTER_KEY, JSON.stringify(winter))
    await recordAdminChange(db, 'التأثيرات الشتوية', winter.enabled ? 'enable' : 'disable',
      winter.enabled ? 'اتشغّلت التأثيرات الشتوية (تلج وطاقية وأنوار وتلج الكروت).'
        : 'اتوقفت التأثيرات الشتوية كلها.')
    return adminJson(request, 200, { ok: true, winter })
  }

  if (pathname === '/api/admin/alerts' && request.method === 'GET') {
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    return adminJson(request, 200, {
      ...(await readAlertCenter(db)),
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  // Alerts-center actions (mark read / clear). Same session + CSRF as
  // every dashboard write; clearing is a soft dismiss server-side and
  // the UI confirms before clear-read / clear-all / clear-one.
  if (pathname === '/api/admin/alerts/action' && request.method === 'POST') {
    await requireAdmin(request, db)
    const body = await readJsonBody(request, 16 * 1024)
    const center = await applyAlertAction(db, body)
    const action = body?.action
    await recordAdminChange(db, 'التنبيهات', String(action || 'action'),
      action === 'clear-all' ? 'اتمسحت كل التنبيهات من مركز التنبيهات بعد تأكيد.'
        : action === 'clear-read' ? 'اتمسحت التنبيهات المقروءة من مركز التنبيهات بعد تأكيد.'
        : action === 'clear-one' ? 'اتمسح تنبيه من مركز التنبيهات بعد تأكيد.'
        : 'اتحدثت حالة قراءة التنبيهات في مركز التنبيهات.')
    return adminJson(request, 200, { ok: true, ...center })
  }

  if (pathname === '/api/admin/crash-reports' && request.method === 'GET') {
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    return adminJson(request, 200, {
      ...(await readCrashReports(db)),
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/alerts/config' && request.method === 'POST') {
    await requireAdmin(request, db)
    const body = await readJsonBody(request, 16 * 1024)
    const threshold = validateAlertsThreshold(body)
    await storePut(db, ALERTS_CONFIG_KEY, JSON.stringify({ threshold }))
    await recordAdminChange(db, 'التنبيهات', 'config',
      'اتغير حد تنبيه الفشل المتتالي لـ ' + threshold + '.')
    return adminJson(request, 200, { ok: true, ...(await readAlertCenter(db)) })
  }

  if (pathname === '/api/admin/export' && request.method === 'POST') {
    await requireAdmin(request, db)
    const data = await buildExport(db)
    await recordAdminChange(db, 'تصدير واستيراد', 'export',
      'اتصدّر ملف نسخة من محتوى الموقع وإعداداته.')
    return adminJson(request, 200, { ok: true, export: data })
  }

  if (pathname === '/api/admin/import' && request.method === 'POST') {
    await requireAdmin(request, db)
    const body = await readJsonBody(request, 512 * 1024)
    const validated = validateImport(body?.data)
    const preview = importPreview(validated)
    if (body?.dryRun === true) {
      return adminJson(request, 200, { ok: true, dryRun: true, preview })
    }
    // Automatic backup of the current content before anything changes
    // (the defaults, if nothing was ever saved).
    await backupCurrentContent(db, true)
    await storePut(db, 'content', JSON.stringify(validated.content))
    await storePut(db, SEO_KEY, JSON.stringify(validated.seo))
    let appAnnouncementImported = false
    if (validated.appAnnouncement) {
      const prev = await readAppAnnouncement(db)
      await storePut(db, APP_ANN_KEY, JSON.stringify({
        // Imported disabled on purpose: importing must never send a
        // notice to app users by accident.
        enabled: false,
        id: prev?.id ? String(prev.id) : randomHex(8),
        title: validated.appAnnouncement.title,
        text: validated.appAnnouncement.text,
        url: validated.appAnnouncement.url,
        updatedAt: Date.now(),
      }))
      appAnnouncementImported = true
    }
    await recordAdminChange(db, 'تصدير واستيراد', 'import',
      'اتستورد محتوى من ملف تصدير (أسئلة شائعة: ' + preview.faqCount +
      '، صفحات SEO معدلة: ' + preview.seoOverrides +
      (appAnnouncementImported ? '، وإشعار التطبيق اتحفظ موقوف' : '') + ').')
    return adminJson(request, 200, {
      ok: true, preview, appAnnouncementImported,
      backups: await listBackups(db),
    })
  }

  if (pathname === '/api/admin/changelog') {
    if (request.method !== 'GET') throw err(405, 'طريقة الطلب مش صحيحة.')
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    return adminJson(request, 200, {
      entries: await readChangeLog(db, 100),
      retention: { maxEntries: CHANGELOG_MAX, days: 180 },
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/diagnostics' && request.method === 'GET') {
    const session = await requireSession(request, db)
    if (!session) throw err(401, 'لازم تسجل دخول الأول.')
    return adminJson(request, 200, {
      report: await readLastDiagnostics(db),
      csrf: await csrfToken(session.auth, session.sid),
    })
  }

  if (pathname === '/api/admin/diagnostics' && request.method === 'POST') {
    await requireAdmin(request, db)
    rateLimit(ip, 'admin-diagnostics', 10)
    const report = await runDiagnostics(request, env, db)
    await recordAdminChange(db, 'فحص سلامة النظام', 'run',
      'اتشغّل فحص سلامة النظام: سليم ' + report.summary.ok +
      '، تحذير ' + report.summary.warn + '، فشل ' + report.summary.fail + '.')
    return adminJson(request, 200, { ok: true, report })
  }

  // A known path reached here only with a wrong method (the paired
  // GET/POST and single-method branches above match on method):
  // that is 405 method_not_allowed, not 404. Truly unknown paths
  // stay 404 not_found. Both are retryable=false via the contract.
  if (API_ALLOWED_METHODS[pathname]) {
    throw err(405, 'طريقة الطلب مش صحيحة.')
  }
  throw err(404, 'المسار ده مش موجود.')
}

/** Non-API page handling: /admin serves the dashboard shell. Editable
 *  static pages are handled here too (see phase 2 section below). */
export async function handlePage(request, env) {
  const { pathname } = new URL(request.url)
  // Deleted page guard: «ما الجديد» was removed at the owner's order,
  // but stale edge caches kept serving the old indexable page
  // (200/404 flapping). Answering 404 from the Worker — before the
  // asset server is consulted, with no-store — makes the deletion
  // stable on every edge regardless of cached assets.
  if (pathname === '/whats-new' || pathname === '/whats-new/' ||
      pathname === '/whats-new.html') {
    const headers = {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, follow',
    }
    let body = null
    if (request.method !== 'HEAD') {
      try {
        const res = env && env.ASSETS
          ? await env.ASSETS.fetch(new Request(
              new URL('/404.html', request.url).toString()))
          : null
        if (res && res.ok) body = await res.text()
      } catch { /* inline fallback below */ }
      if (!body) {
        body = '<!doctype html><html lang="ar" dir="rtl"><head>' +
          '<meta charset="UTF-8" /><meta name="robots" content="noindex, follow" />' +
          '<title>الصفحة غير موجودة - Vidoza</title></head><body>' +
          '<h1>404 — الصفحة غير موجودة</h1>' +
          '<p>الرابط ده مش موجود في Vidoza.</p>' +
          '<p><a href="/">العودة إلى الصفحة الرئيسية</a></p>' +
          '</body></html>'
      }
    }
    return new Response(body, { status: 404, headers })
  }
  // Maintenance mode: public pages pause with a 503 page. /admin is
  // deliberately not in MAINTENANCE_PATHS, so the dashboard (and the
  // way to turn this off) always stays reachable.
  if ((request.method === 'GET' || request.method === 'HEAD') &&
      MAINTENANCE_PATHS.has(pathname)) {
    const maint = await readMaintenance(dbOf(env))
    if (maint.enabled) return maintenanceResponse(request, maint)
  }
  // Homepage ad state is injected into the HTML so React knows on
  // first render whether each slot is on. Without this, an off slot
  // reserved 280px while /api/ads loaded and then collapsed,
  // shifting #platforms (desktop CLS 0.082). Only ready public
  // slots are exposed, exactly as /api/ads returns them.
  if ((pathname === '/' || pathname === '/index.html') &&
      request.method === 'GET' && env && env.ASSETS) {
    const res = await env.ASSETS.fetch(request)
    if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
      const ads = await readAds(dbOf(env))
      const pub = Object.fromEntries(Object.entries(ads)
        .filter(([, slot]) => adSlotReady(slot)))
      const json = JSON.stringify(pub).replace(/</g, '\\u003c')
      const winter = await readWinter(dbOf(env))
      const html = (await res.text()).replace('</head>',
        '<script type="application/json" id="vidoza-ads">' + json +
        '</script><script type="application/json" id="vidoza-winter">' +
        JSON.stringify({ enabled: winter.enabled }) +
        '</script></head>')
      const headers = new Headers(res.headers)
      headers.delete('content-length')
      headers.delete('etag')
      headers.set('Cache-Control', 'public, max-age=0, must-revalidate')
      return new Response(html, { status: res.status, headers })
    }
    return res
  }
  // Static public pages (guides/privacy/terms/status/install): the
  // winter-effects state is stamped on <html data-winter> so legal.css
  // shows/hides snow+hat+lights+card-snow together with the dashboard
  // switch, and any stored SEO override is applied in the same pass.
  const seoPageId = SEO_PATHS[pathname]
  const winterPage = seoPageId || pathname === '/install' ||
    pathname === '/install.html' || pathname === '/status' ||
    pathname === '/status.html'
  if (winterPage && request.method === 'GET' && env && env.ASSETS) {
    const db = dbOf(env)
    const override = seoPageId && db ? (await readSeo(db))[seoPageId] : null
    const res = await env.ASSETS.fetch(request)
    if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
      let html = await res.text()
      if (override && (override.title || override.description)) {
        html = applySeoToHtml(html, override)
      }
      const winter = await readWinter(db)
      html = html.replace(/<html(?=[\s>])/,
        '<html data-winter="' + (winter.enabled ? 'on' : 'off') + '"')
      // JS canvas snow on every static page too (guides/privacy/terms/
      // status/install), only while the dashboard switch is on.
      if (winter.enabled && !html.includes('/winter.js')) {
        html = html.replace('</body>',
          '<script src="/winter.js?v=20261222calm" defer></script></body>')
      }
      const headers = new Headers(res.headers)
      headers.delete('content-length')
      headers.delete('etag')
      // Short cache so a dashboard toggle (or SEO edit) shows up quickly.
      headers.set('Cache-Control', 'public, max-age=60, s-maxage=60')
      return new Response(html, { status: res.status, headers })
    }
    return res
  }
  if (pathname === '/admin' || pathname === '/admin/') {
    // Fetch /admin as-is: the asset server resolves it to admin.html.
    // (Fetching /admin.html instead 308-redirects back to /admin = loop.)
    const url = new URL(request.url)
    url.pathname = '/admin'
    const res = await env.ASSETS.fetch(new Request(url.toString(), request))
    const headers = new Headers(res.headers)
    headers.set('X-Robots-Tag', 'noindex, nofollow')
    headers.set('Cache-Control', 'no-store')
    return new Response(res.body, { status: res.status, headers })
  }
  return null
}

// Concurrent analyse coalescing: identical in-flight analyses (same
// platform + exact URL) share one upstream extraction instead of
// hammering the platform once per tab/device/retry. Per-isolate and
// in-memory only; the entry is dropped the moment it settles, so
// this is never a result cache. Each waiter keeps its own client
// abort: the shared work is aborted only when its last waiter
// leaves or the overall deadline hits.
const analyseInflight = new Map()
function runAnalyseCoalesced(platform, urlString, deadlineMs, clientSignal) {
  const key = platform + '\n' + urlString
  let entry = analyseInflight.get(key)
  if (!entry) {
    const controller = new AbortController()
    const ctx = {
      signal: controller.signal,
      deadlineAt: Date.now() + deadlineMs,
      lastNetworkError: null,
      lastBlockedRedirect: false,
    }
    entry = { controller, ctx, waiters: 0, deadlineHit: false, promise: null }
    const timer = setTimeout(() => {
      entry.deadlineHit = true
      controller.abort()
    }, deadlineMs)
    entry.promise = (async () => {
      try {
        const result = await EXTRACTORS[platform](urlString, ctx)
        if (entry.deadlineHit) {
          throw err(504,
            'التحليل أخد وقت أطول من اللازم ومهلة الخادم انتهت. جرّب مرة تانية بعد شوية.',
            null, 'timeout')
        }
        return result
      } catch (e) {
        if (entry.deadlineHit) {
          throw err(504,
            'التحليل أخد وقت أطول من اللازم ومهلة الخادم انتهت. جرّب مرة تانية بعد شوية.',
            null, 'timeout')
        }
        throw e
      } finally {
        clearTimeout(timer)
        if (analyseInflight.get(key) === entry) analyseInflight.delete(key)
      }
    })()
    // Waiters race this promise; a waiter that already left must not
    // turn the shared rejection into an unhandled rejection.
    entry.promise.catch(() => {})
    analyseInflight.set(key, entry)
  }
  entry.waiters++
  return new Promise((resolve, reject) => {
    let settled = false
    const leave = () => {
      entry.waiters--
      if (entry.waiters <= 0 && analyseInflight.get(key) === entry) {
        analyseInflight.delete(key)
        entry.controller.abort()
      }
    }
    const onAbort = () => {
      if (settled) return
      settled = true
      leave()
      const e = err(499, 'اتلغى الطلب قبل ما التحليل يخلص.', null, 'timeout')
      e.clientAborted = true
      reject(e)
    }
    if (clientSignal) {
      if (clientSignal.aborted) { onAbort(); return }
      clientSignal.addEventListener('abort', onAbort, { once: true })
    }
    entry.promise.then(
      (result) => {
        if (settled) return
        settled = true
        if (clientSignal) clientSignal.removeEventListener('abort', onAbort)
        entry.waiters--
        // Deep-clone per waiter: signing mutates the result, and
        // waiters must never share mutable state.
        resolve(JSON.parse(JSON.stringify(result)))
      },
      (e) => {
        if (settled) return
        settled = true
        if (clientSignal) clientSignal.removeEventListener('abort', onAbort)
        entry.waiters--
        reject(e)
      })
  })
}

export async function handleApi(request, env, ctx) {
  const { pathname } = new URL(request.url)
  if (pathname !== '/api/analyse' && pathname !== '/api/download' &&
      pathname !== '/api/latest-app' && pathname !== '/api/content' &&
      pathname !== '/api/app-announcement' && pathname !== '/api/app-stats' &&
      pathname !== '/api/crash-report' &&
      pathname !== '/api/platform-status' && pathname !== '/api/ads' &&
      pathname !== '/ads.txt' &&
      !pathname.startsWith('/api/admin/')) {
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const d = diagnoseError(
        { status: 404, errorAr: 'المسار ده مش موجود.', diagCode: 'not_found' },
        'analyse')
      return jsonResponse(request, 404, errorContractBody(
        404, 'المسار ده مش موجود.', {
          errorCode: d.code, retryable: false,
          diagnostic: { code: d.code, labelAr: d.labelAr,
            suggestionAr: d.suggestionAr, retryable: d.retryable },
        }))
    }
    return null
  }
  try {
    const origin = corsOrigin(request)
    if (origin === '') throw err(403, 'الطلب ده مش مسموح من الموقع ده.')
    if (request.method === 'OPTIONS') {
      const headers = { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Range, X-CSRF-Token', 'Access-Control-Max-Age': '86400',
        'X-Request-Id': newRequestId() }
      if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers['Vary'] = 'Origin' }
      return new Response(null, { status: 204, headers })
    }
    const ip = clientIp(request)
    // Identity proof (read-only, cached 60s) before any route can
    // touch D1: marks the bound DB attested so schema DDL may write;
    // unattested => zero D1 writes, public reads still serve.
    if (dbOf(env)) await d1WritesAllowed(env)
    if (pathname === '/api/content' || pathname === '/api/app-announcement' ||
        pathname === '/api/app-stats' || pathname === '/api/crash-report' ||
        pathname === '/api/platform-status' || pathname === '/api/ads' || pathname === '/ads.txt' ||
        pathname.startsWith('/api/admin/')) {
      return await handleAdmin(request, env, pathname, ctx)
    }
    if (pathname === '/api/analyse' || pathname === '/api/download') {
      const maint = await readMaintenance(dbOf(env))
      if (maint.enabled) {
        throw err(503, 'الموقع في وضع الصيانة دلوقتي. ' + maint.message,
          { 'Retry-After': '3600' })
      }
    }
    if (pathname === '/api/analyse') {
      if (request.method !== 'POST') throw err(405, 'طريقة الطلب مش صحيحة.')
      await durableRateLimit(env, ip, 'analyse')
      const raw = await readCappedText(request, 16 * 1024)
      let body
      try { body = JSON.parse(raw) } catch { throw err(400, 'بيانات الطلب مش سليمة.') }
      const rawUrl = typeof body?.url === 'string' ? body.url.trim() : ''
      const url = validateFetchUrl(rawUrl, ALL_PLATFORM_HOSTS,
        'الرابط مش صالح أو مش من منصة مدعومة. الصق رابط عام من إحدى المنصات الثمانية.')
      const platform = detectPlatform(url.hostname)
      if (!platform) throw err(400, 'المنصة دي مش مدعومة.')
      const analyseStartedAt = Date.now()
      try {
        const deadlineMs = envInt(env, 'VIDOZA_ANALYSE_DEADLINE_MS',
          ANALYSE_DEADLINE_MS, 50, ANALYSE_DEADLINE_MS)
        const result = await runAnalyseCoalesced(
          platform, url.toString(), deadlineMs, request.signal)
        if (!result.items?.length) {
          throw err(422, 'ملقيتش وسائط قابلة للتحميل في الرابط ده.',
            null, 'try_another_link')
        }
        if (!result.items.some((i) => i.variants?.length)) {
          throw err(422, 'لقينا المحتوى بس مفيش جودة قابلة للتحميل متاحة منه دلوقتي.',
            null, 'quality_unavailable')
        }
        const signed = await signAnalysisResult(env, result)
        recordStat(env, ctx, platform, 'analyse', true, undefined, 'web',
          { latencyMs: Date.now() - analyseStartedAt })
        return jsonResponse(request, 200, signed)
      } catch (e) {
        // A client disconnect is not a platform outcome: never let
        // it touch stats/health.
        if (!(e && e.clientAborted)) {
          recordStat(env, ctx, platform, 'analyse', false,
            failureCategory(e, 'analyse'), 'web',
            { latencyMs: Date.now() - analyseStartedAt,
              httpStatus: e instanceof ApiError ? e.status : 500 })
        }
        throw e
      }
    }
    if (pathname === '/api/latest-app') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        throw err(405, 'طريقة الطلب مش صحيحة.')
      }
      rateLimit(ip, 'latest-app', 30)
      return await handleLatestApp(env)
    }
    // /api/download
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw err(405, 'طريقة الطلب مش صحيحة.')
    }
    await durableRateLimit(env, ip, 'download')
    // Count real download starts only: preview streams (inline=1), HEAD
    // and range continuations are not downloads. Platform is whitelisted
    // inside recordStat; nothing about the visitor or file is stored.
    const dlParams = new URL(request.url).searchParams
    const dlRange = (request.headers.get('range') || '').trim()
    const countDownload = request.method === 'GET' &&
      dlParams.get('inline') !== '1' && (!dlRange || /^bytes=0-/.test(dlRange))
    const dlPlatform = (dlParams.get('platform') || '').toLowerCase()
    const downloadStartedAt = Date.now()
    try {
      const res = await handleDownload(request, env, ctx, countDownload)
      if (countDownload) {
        recordStat(env, ctx, dlPlatform, 'download', true, undefined, 'web',
          { latencyMs: Date.now() - downloadStartedAt })
      }
      return res
    } catch (e) {
      if (countDownload) {
        recordStat(env, ctx, dlPlatform, 'download', false,
          failureCategory(e, 'download'), 'web',
          { latencyMs: Date.now() - downloadStartedAt,
            httpStatus: e instanceof ApiError ? e.status : 500 })
      }
      throw e
    }
  } catch (e) {
    // Smart Download Diagnostics: analyse/download errors carry a
    // structured {code, labelAr, suggestionAr, retryable} alongside
    // the existing errorAr (unchanged, so older clients keep working).
    const isMediaPath = pathname === '/api/analyse' || pathname === '/api/download'
    const kind = pathname === '/api/download' ? 'download' : 'analyse'
    if (e instanceof ApiError) {
      const retryAfter = e.headers && Number(e.headers['Retry-After'])
      let body
      if (isMediaPath) {
        const d = diagnoseError(e, kind)
        body = errorContractBody(e.status, e.errorAr, {
          errorCode: d.code,
          retryable: e.retryable != null ? e.retryable : d.retryable,
          retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : undefined,
          diagnostic: { code: d.code, labelAr: d.labelAr,
            suggestionAr: d.suggestionAr, retryable: d.retryable },
        })
      } else {
        // Preserve an explicit diagnostic code (configuration_error
        // on admin/public paths) instead of flattening it to the
        // HTTP-derived service_unavailable.
        body = errorContractBody(e.status, e.errorAr, {
          errorCode: e.diagCode || undefined,
          retryable: e.retryable,
          retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : undefined,
        })
      }
      const res = jsonResponse(request, e.status, body)
      if (e.headers) for (const [k, v] of Object.entries(e.headers)) res.headers.set(k, v)
      if (e.status === 405 && API_ALLOWED_METHODS[pathname] &&
          !res.headers.has('Allow')) {
        res.headers.set('Allow',
          [...API_ALLOWED_METHODS[pathname], 'OPTIONS'].join(', '))
      }
      return res
    }
    const errorAr = 'حصلت مشكلة غير متوقعة في الخادم. جرّب مرة تانية.'
    if (isMediaPath) {
      const d = diagnoseError(null, kind)
      return jsonResponse(request, 500, errorContractBody(500, errorAr, {
        errorCode: d.code, retryable: d.retryable,
        diagnostic: { code: d.code, labelAr: d.labelAr,
          suggestionAr: d.suggestionAr, retryable: d.retryable },
      }))
    }
    return jsonResponse(request, 500, errorContractBody(500, errorAr))
  }
}

// Local security-test hooks (no secrets, pure functions). Used by
// tests/security-phase21.test.mjs; harmless in production.
export const __securityTest = {
  signDownloadUrl, verifyDownloadSig, cappedDownloadStream,
  durableRateLimit, clientIp, readCappedText, DOWNLOAD_MAX_BYTES,
}

// Local Phase 5A reliability-test hooks (pure functions + recorders
// against a local fake D1; no secrets). Used by
// tests/reliability-phase5a.test.mjs; harmless in production.
// Local alerts-center test hooks (pure helpers + center against a
// local fake D1; no secrets). Used by tests/alerts-center.test.mjs.
export const __alertsTest = {
  ALERT_SEVERITIES, platformAlertSeverity, crashAlertSeverity,
  validateAlertAction, readAlertCenter, applyAlertAction, ensureSchema,
  verifyEnvironmentAttestation,
  resetSchemaCache() { schemaReadyByDb = new WeakMap(); rateSchemaReady = new WeakMap() },
}

// Local admin-security test hooks (fake D1 only; no secrets).
export const __adminSecurityTest = {
  PBKDF2_ITERATIONS, PBKDF2_MAX_PER_CALL, PBKDF2_MAX_ITERATIONS,
  PBKDF2_KDF_ALGORITHM, PBKDF2_STANDARD_ALGORITHM, PBKDF2_KDF_VERSION,
  LOGIN_LOCK_THRESHOLD, LOGIN_LOCK_SECONDS,
  SESSION_IDLE_MS, MAX_ADMIN_SESSIONS, PASSWORD_MIN_LENGTH,
  ADMIN_COOKIE, LEGACY_ADMIN_COOKIE, passwordPolicyError, pruneSessions,
  createSession, requireSession, sessionCookie,
  pbkdf2Hex, parsePasswordKdf, verifyPassword, applyPasswordKdf,
  passwordKdfInfo, environmentGuard, assertEnvironmentGuard,
  verifyEnvironmentAttestation, d1WritesAllowed, D1_ATTESTATION_KEY,
  loginFailKey, readLoginFails, writeLoginFails,
  clearLoginFails, recordFailedLogin, readFailedLogins,
  listSessions, revokeOtherSessions, storeGet, storePut, ensureSchema,
  clearTempCache, TEMP_CACHE_KEYS, validateAds, readAds, adSlotReady,
  readWinter, validateWinter, WINTER_KEY,
  resetSchemaCache() { schemaReadyByDb = new WeakMap(); rateSchemaReady = new WeakMap(); attestationCache = new WeakMap() },
}

export const __reliabilityTest = {
  DIAGNOSTICS, HEALTH_STATES, diagnoseError, deriveHealthState,
  EARLY_WARNING_THRESHOLDS, evaluateEarlyWarning, readEarlyWarnings,
  SCHEMA_VERSION, environmentGuard, verifyEnvironmentAttestation,
  d1WritesAllowed, D1_ATTESTATION_KEY, errorContractBody, httpErrorCode,
  API_ALLOWED_METHODS,
  normaliseDiagCode, recordStat, readStats, readPublicPlatformStatus,
  healthStatusView, ensureSchema, PLATFORM_FETCH_HOSTS,
  ANALYSE_DEADLINE_MS,
  analyseInflightSize: () => analyseInflight.size,
  resetSchemaCache() { schemaReadyByDb = new WeakMap(); rateSchemaReady = new WeakMap(); attestationCache = new WeakMap() },
}

// Local FCM test hooks (fake keys only in tests; no secrets).
export const __fcmTest = {
  FCM_TOPIC, parseServiceAccount, buildFcmMessage,
  serviceAccountJwt, sendFcmAnnouncement,
  resetFcmTokenCache() { fcmTokenCache = { token: '', exp: 0 } },
}

// Adds security headers to every response. The static _headers file is kept
// too, but direct-upload deployments do not always apply it, so this Worker
// is the reliable path. No user URL is fetched here — assets only.
//
// HTML responses get a fresh per-response CSP nonce: every <script> in
// the served markup is stamped with it and script-src uses
// 'strict-dynamic', so Lighthouse's CSP-XSS audit sees a non-bypassable
// policy instead of a host allowlist. Scripts the trusted bundle loads
// itself (lazy chunks, AdSense when the owner enables it) inherit that
// trust; injected inline scripts without the nonce are blocked.
// 'unsafe-inline' + https: stay as the documented fallback for old
// browsers and are ignored by nonce-aware ones.
function cspFor(nonce) {
  return "default-src 'self'; " +
    "script-src 'nonce-" + nonce + "' 'strict-dynamic' 'unsafe-inline' https:; " +
    "style-src 'self' 'unsafe-inline'; font-src 'self'; " +
    "img-src 'self' data: https:; " +
    "connect-src 'self' https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net; " +
    "frame-src 'self' https://googleads.g.doubleclick.net https://tpc.googlesyndication.com; " +
    "worker-src 'self'; object-src 'none'; base-uri 'self'; " +
    "form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests; " +
    "require-trusted-types-for 'script'; trusted-types default"
}
const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'Cross-Origin-Opener-Policy': 'same-origin',
}
// Trusted Types are ENFORCED in cspFor above. React DOM and the owner
// ad srcdoc assign HTML strings internally, so a default policy is
// injected into every HTML page before any other script runs: HTML
// passes through (React/owner content, already nonce-gated), script
// URLs are restricted to same-origin + Google ad hosts, and eval-like
// sinks pass through only for already-trusted bundle code. The old
// report-only header is deleted: its violations were logged as CSP
// issues in DevTools (Lighthouse Best Practices 96) without enforcing.
const TT_POLICY_SCRIPT =
  "window.trustedTypes&&trustedTypes.createPolicy&&!trustedTypes.defaultPolicy&&" +
  "trustedTypes.createPolicy('default',{createHTML:function(s){return s}," +
  "createScript:function(s){return s},createScriptURL:function(s){" +
  "try{var u=new URL(s,location.href);" +
  "if(u.origin===location.origin||/(^|\\.)(googlesyndication|doubleclick|googletagservices|googleadservices)\\.com$/.test(u.hostname))return s" +
  "}catch(e){}return 'about:blank'}})"
function newNonce() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
async function withSecurity(response, request) {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(BASE_HEADERS)) {
    headers.set(name, value)
  }
  headers.delete('Content-Security-Policy-Report-Only')
  const isHtml = (headers.get('content-type') || '').includes('text/html')
  if (!isHtml || request.method === 'HEAD' || !response.body) {
    headers.set('Content-Security-Policy', cspFor(newNonce()))
    return new Response(response.body, {
      status: response.status, statusText: response.statusText, headers,
    })
  }
  const nonce = newNonce()
  let html = (await response.text()).replace(
    /<script(?=[\s>])(?![^>]*\snonce=)/gi,
    '<script nonce="' + nonce + '"')
  // Default Trusted Types policy first in <head>, before any sink.
  if (/<head(\s[^>]*)?>/i.test(html)) {
    html = html.replace(/<head(\s[^>]*)?>/i,
      (m) => m + '<script nonce="' + nonce + '">' + TT_POLICY_SCRIPT + '</' + 'script>')
  }
  headers.set('Content-Security-Policy', cspFor(nonce))
  headers.delete('content-length')
  headers.delete('etag')
  return new Response(html, {
    status: response.status, statusText: response.statusText, headers,
  })
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/google9f88f1c849061b17.html') {
      return withSecurity(new Response(
        'google-site-verification: google9f88f1c849061b17.html',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } }), request)
    }
    const api = await handleApi(request, env, ctx)
    if (api) return withSecurity(api, request)
    const page = await handlePage(request, env)
    if (page) return withSecurity(page, request)
    const response = await env.ASSETS.fetch(request)
    const { pathname } = new URL(request.url)
    const secured = await withSecurity(response, request)
    if (pathname.startsWith('/assets/')) {
      secured.headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    }
    return secured
  },
}
