// Audit follow-up fixes (2026-12-18): WS4 CLS, WS5 logout CSRF,
// WS8 error classification / deadline / isolation / coalescing,
// WS9 diagnostic codes + 404 JSON + Pinterest metadata,
// WS10 /whats-new stable 404 + FAQ schema matching visible MP3 text.
// Local only: fake D1 (node:sqlite), mocked upstream fetch.
import { test } from 'node:test'
import { makeAttestation } from './d1-attestation-fixture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { handleApi, handlePage, __reliabilityTest as R } from '../worker-api.js'

// Phase 01: admin mutations need a valid isolated preview identity.
const VALID_PREVIEW_ENV = {
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
  VIDOZA_PRODUCTION_D1_DATABASE_ID: '22222222-2222-4222-8222-222222222222',
  VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
}

const SECRET = 'local-test-secret-local-test-secret-0123456789'
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

function fakeD1() {
  const sqlite = new DatabaseSync(':memory:')
  // Deployment-time attestation seeded inside the fake preview DB,
  // as provisioning does out-of-band; env claims alone never pass.
  sqlite.exec('CREATE TABLE IF NOT EXISTS schema_meta ' +
    '(k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER)')
  sqlite.prepare('INSERT INTO schema_meta (k, v, updated_at) ' +
    "VALUES ('d1_identity_attestation', ?, 0)").run(JSON.stringify(
    makeAttestation('preview', '11111111-1111-4111-8111-111111111111')))
  const wrap = (sql, args) => ({
    async run() { sqlite.prepare(sql).run(...args); return {} },
    async first() { return sqlite.prepare(sql).get(...args) ?? null },
    async all() { return { results: sqlite.prepare(sql).all(...args) } },
  })
  return { sqlite, prepare(sql) {
    return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) } } }
}
function freshEnv(extra = {}) {
  R.resetSchemaCache()
  const db = fakeD1()
  return { db, env: { CONTENT_DB: db, ...VALID_PREVIEW_ENV, DOWNLOAD_SIGNING_SECRET: SECRET, ...extra } }
}
async function withFetch(mock, fn) {
  const orig = globalThis.fetch
  globalThis.fetch = mock
  try { return await fn() } finally { globalThis.fetch = orig }
}
let ipSeq = 0
function analyseReq(url, opts = {}) {
  return new Request('https://vidoza-web.pages.dev/api/analyse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json',
      'cf-connecting-ip': `10.9.0.${++ipSeq}` },
    body: JSON.stringify({ url }),
    signal: opts.signal,
  })
}
const tiktokHtml = (id = '123') => '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">' +
  JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': {
    itemInfo: { itemStruct: {
      id, desc: 't', author: { uniqueId: 'a' },
      video: { duration: 10, width: 576, height: 1024,
        playAddr: 'https://v16.tiktokcdn.com/v.mp4',
        cover: 'https://p16.tiktokcdn.com/c.jpg' },
    } } } } }) + '</script>'

// ------------------------------------------------------------- WS10
test('whats-new: Worker guard returns stable 404 for every form', async () => {
  const env = { ASSETS: { fetch: async () =>
    new Response('<h1>404 — الصفحة غير موجودة</h1>', { status: 200 }) } }
  for (const path of ['/whats-new', '/whats-new/', '/whats-new.html']) {
    const res = await handlePage(
      new Request('https://vidoza-web.pages.dev' + path), env)
    assert.equal(res.status, 404, path)
    assert.equal(res.headers.get('cache-control'), 'no-store', path)
    assert.match(res.headers.get('x-robots-tag'), /noindex/, path)
    assert.match(await res.text(), /404/, path)
  }
  const head = await handlePage(new Request(
    'https://vidoza-web.pages.dev/whats-new', { method: 'HEAD' }), env)
  assert.equal(head.status, 404)
  assert.equal(await head.text(), '')
  // No asset server at all: inline fallback still 404s.
  const bare = await handlePage(
    new Request('https://vidoza-web.pages.dev/whats-new'), {})
  assert.equal(bare.status, 404)
  assert.match(await bare.text(), /noindex/)
})

test('FAQ schema matches visible MP3 answer (home + IG + YouTube)', () => {
  const home = read('index.html')
  assert.match(home, /ملف MP3 بيتحوّل في متصفحك/)
  assert.doesNotMatch(home, /ملف M4A بجودته الأصلية من غير إعادة ترميز/)
  for (const rel of ['public/instagram.html', 'public/youtube.html']) {
    const html = read(rel)
    assert.equal((html.match(/MP3 بيتحوّل في متصفحك/g) || []).length, 2,
      rel + ': schema + visible both MP3')
    assert.doesNotMatch(html, /M4A بجودته الأصلية|ملف صوت M4A من نفس/)
  }
  const defaults = read('src/lib/content-defaults.json')
  assert.doesNotMatch(defaults, /M4A بجودته الأصلية|ملف صوت M4A من نفس/)
})

// ------------------------------------------------------------- WS9
test('unknown /api/* returns 404 JSON with diagnostic, not HTML', async () => {
  const { env } = freshEnv()
  for (const path of ['/api/nope', '/api', '/api/analyse/extra']) {
    const res = await handleApi(
      new Request('https://vidoza-web.pages.dev' + path), env, null)
    assert.equal(res.status, 404, path)
    assert.match(res.headers.get('content-type'), /application\/json/)
    const body = await res.json()
    assert.ok(body.errorAr)
    assert.equal(body.diagnostic.code, 'not_found')
    assert.equal(body.errorCode, 'not_found')
    assert.equal(body.retryable, false)
  }
})

test('diagnoseError: 400/405 and Arabic fallback patterns', () => {
  const cases = [
    [{ status: 400, errorAr: 'بيانات الطلب مش سليمة.' }, 'invalid_link'],
    [{ status: 405, errorAr: 'طريقة الطلب مش صحيحة.' }, 'method_not_allowed'],
    [{ status: 404, errorAr: 'المسار ده مش موجود.' }, 'not_found'],
    [{ status: 503, errorAr: 'خدمة التحميل مش مهيأة دلوقتي.' }, 'configuration_error'],
    [{ status: 422, errorAr: 'الفيديو مقيّد جغرافيًا.' }, 'region_restricted'],
    [{ status: 422, errorAr: 'نوع المحتوى ده غير مدعوم.' }, 'unsupported_content'],
    [{ status: 422, errorAr: 'المنصة حاجب الطلب.' }, 'authentication_required'],
    [{ status: 422, errorAr: 'الرابط انتهت صلاحيته.' }, 'content_deleted'],
    [{ status: 502, errorAr: 'تعذر الاتصال بالمنصة.' }, 'connection'],
    [{ status: 504, errorAr: 'مهلة الاتصال انتهت.' }, 'timeout'],
  ]
  for (const [e, code] of cases) {
    assert.equal(R.diagnoseError(e, 'analyse').code, code, JSON.stringify(e))
  }
})

test('HTTP analyse: malformed JSON invalid_link, wrong method method_not_allowed', async () => {
  const { env } = freshEnv()
  const bad = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/analyse', {
      method: 'POST', headers: { 'cf-connecting-ip': '10.9.1.1' },
      body: 'not json',
    }), env, null)
  assert.equal(bad.status, 400)
  assert.equal((await bad.json()).diagnostic.code, 'invalid_link')
  const get = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/analyse',
    { headers: { 'cf-connecting-ip': '10.9.1.2' } }), env, null)
  assert.equal(get.status, 405)
  const getBody = await get.json()
  assert.equal(getBody.diagnostic.code, 'method_not_allowed')
  assert.equal(getBody.errorCode, 'method_not_allowed')
  assert.equal(getBody.retryable, false)
})

test('Pinterest: expMp4 width stored as width, codec honest', async () => {
  const { env } = freshEnv()
  const info = { data: [{ id: '123', description: 'pin',
    images: { '564x': { url: 'https://i.pinimg.com/564x/ab/cd/ef/x.jpg' } },
    videos: { video_list: { V_720P: {
      url: 'https://v1.pinimg.com/videos/iht/expMp4/ab/cd/ef/' +
        'a'.repeat(32) + '_720w.mp4',
      width: 720, duration: 5000 } } } }] }
  const res = await withFetch(
    async () => new Response(JSON.stringify(info), { status: 200 }),
    () => handleApi(analyseReq('https://www.pinterest.com/pin/123/'), env, null))
  assert.equal(res.status, 200)
  const body = await res.json()
  const v = body.items[0].variants[0]
  assert.equal(v.label, '720w')
  assert.equal(v.width, 720)
  assert.equal(v.height, undefined)
  assert.equal(v.codec, 'H.264') // expMp4 is the documented H.264 encode
})

test('Pinterest: unknown-codec mp4 fallback claims no codec', async () => {
  const { env } = freshEnv()
  let calls = 0
  const res = await withFetch(async () => {
    calls++
    if (calls === 1) return new Response('no', { status: 404 }) // pin info
    return new Response(
      '<html><meta property="og:title" content="p">' +
      'https://i.pinimg.com/videos/mc/720p/aa/bb/cc/file.mp4</html>',
      { status: 200 })
  }, () => handleApi(analyseReq('https://www.pinterest.com/pin/456/'), env, null))
  assert.equal(res.status, 200)
  const v = (await res.json()).items[0].variants[0]
  assert.equal(v.codec, undefined)
  assert.equal(v.height, undefined)
})

// ------------------------------------------------------------- WS8
test('network failure is connection on every platform, never private', async () => {
  const urls = [
    'https://www.instagram.com/reel/ABC123/',
    'https://www.facebook.com/reel/123456',
    'https://www.threads.com/@a/post/ABC123',
    'https://www.tiktok.com/@a/video/123456',
    'https://www.pinterest.com/pin/123456/',
    'https://x.com/a/status/123456',
    'https://www.snapchat.com/spotlight/abcdef123456',
    'https://www.youtube.com/watch?v=abcdefghijk',
  ]
  for (const url of urls) {
    const { env } = freshEnv()
    const res = await withFetch(
      async () => { throw new TypeError('fetch failed') },
      () => handleApi(analyseReq(url), env, null))
    const body = await res.json()
    assert.equal(body.diagnostic.code, 'connection',
      `${url} -> ${res.status} ${body.diagnostic.code} ${body.errorAr}`)
    assert.notEqual(body.diagnostic.code, 'content_private')
  }
})

test('extractor fetch allowlists are per-platform', () => {
  const hosts = R.PLATFORM_FETCH_HOSTS
  assert.ok(!hosts.instagram.some((h) => h.includes('facebook')))
  assert.ok(!hosts.facebook.some((h) => h.includes('instagram')))
  assert.ok(!hosts.tiktok.some((h) => h.includes('youtube')))
  assert.ok(hosts.x.includes('twimg.com')) // syndication embed host
  for (const [id, list] of Object.entries(hosts)) {
    assert.ok(list.length >= 1, id)
  }
})

test('cross-platform redirect is refused, never followed', async () => {
  const { env } = freshEnv()
  const seen = []
  const res = await withFetch(async (url) => {
    seen.push(String(url))
    return new Response(null, { status: 302, headers: {
      location: 'https://www.facebook.com/reel/999',
      'set-cookie': 'sessionid=abc; Path=/' } })
  }, () => handleApi(
    analyseReq('https://www.instagram.com/reel/ABC123/'), env, null))
  assert.equal(seen.length, 2) // two UA attempts, both stopped at IG
  assert.ok(seen.every((u) => u.includes('instagram.com')))
  assert.notEqual(res.status, 200)
})

test('cookies stay in their host scope across redirects', async () => {
  const { env } = freshEnv()
  const sent = []
  const res = await withFetch(async (url, init) => {
    const u = String(url)
    sent.push({ u, cookie: init?.headers?.Cookie || '' })
    if (u.includes('t.co')) {
      return new Response(null, { status: 302, headers: {
        location: 'https://x.com/a/status/123456',
        'set-cookie': 'tco=secret; Path=/' } })
    }
    if (u.includes('twimg.com')) return new Response('no', { status: 404 })
    return new Response(
      '<html>https://video.twimg.com/ext_tw_video/1/720x1280/v.mp4</html>',
      { status: 200 })
  }, () => handleApi(analyseReq('https://t.co/abcdef'), env, null))
  assert.equal(res.status, 200)
  const xReq = sent.find((r) => r.u.includes('x.com'))
  assert.ok(xReq)
  assert.doesNotMatch(xReq.cookie, /tco=secret/)
})

test('same-scope cookies are still sent (session continuity)', async () => {
  const { env } = freshEnv()
  const sent = []
  const page = '<html>{"video_versions":[{"url":' +
    '"https://scontent.cdninstagram.com/v.mp4","width":720,"height":1280,"type":101}]}</html>'
  const res = await withFetch(async (url, init) => {
    sent.push({ u: String(url), cookie: init?.headers?.Cookie || '' })
    if (sent.length === 1) {
      return new Response(null, { status: 302, headers: {
        location: 'https://www.instagram.com/reel/ABC123/?x=1',
        'set-cookie': 'ig_did=xyz; Path=/' } })
    }
    return new Response(page, { status: 200 })
  }, () => handleApi(
    analyseReq('https://www.instagram.com/reel/ABC123/'), env, null))
  assert.equal(res.status, 200)
  assert.match(sent[1].cookie, /ig_did=xyz/)
})

test('coalescing: 3 concurrent identical analyses = 1 upstream fetch', async () => {
  const { env } = freshEnv()
  let upstream = 0
  const url = 'https://www.tiktok.com/@a/video/777001'
  const results = await withFetch(async () => {
    upstream++
    await new Promise((r) => setTimeout(r, 150))
    return new Response(tiktokHtml('777001'), { status: 200 })
  }, () => Promise.all([0, 1, 2].map(() =>
    handleApi(analyseReq(url), env, null))))
  assert.equal(upstream, 1)
  for (const res of results) {
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.platform, 'tiktok')
    assert.ok(body.items[0].variants[0].sig)
  }
  assert.equal(R.analyseInflightSize(), 0)
})

test('overall deadline: slow upstream fails as timeout, bounded', async () => {
  const { env } = freshEnv({ VIDOZA_ANALYSE_DEADLINE_MS: '150' })
  const started = Date.now()
  const res = await withFetch(async (url, init) => {
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, 5000)
      init.signal.addEventListener('abort', () => {
        clearTimeout(t); reject(new Error('aborted'))
      }, { once: true })
    })
    return new Response(tiktokHtml(), { status: 200 })
  }, () => handleApi(
    analyseReq('https://www.tiktok.com/@a/video/777002'), env, null))
  assert.equal(res.status, 504)
  assert.equal((await res.json()).diagnostic.code, 'timeout')
  assert.ok(Date.now() - started < 2000, 'deadline bounds the request')
})

test('deadline overrides a late success from a signal-ignoring upstream', async () => {
  const { env } = freshEnv({ VIDOZA_ANALYSE_DEADLINE_MS: '120' })
  const res = await withFetch(async () => {
    await new Promise((r) => setTimeout(r, 400))
    return new Response(tiktokHtml('777003'), { status: 200 })
  }, () => handleApi(
    analyseReq('https://www.tiktok.com/@a/video/777003'), env, null))
  assert.equal(res.status, 504)
  assert.equal((await res.json()).diagnostic.code, 'timeout')
})

test('client abort: upstream cancelled, no stats/health recorded', async () => {
  const { db, env } = freshEnv()
  const waits = []
  const ctx = { waitUntil: (p) => waits.push(p) }
  const ac = new AbortController()
  let upstreamAborted = false
  const pending = withFetch(async (url, init) => {
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, 5000)
      init.signal.addEventListener('abort', () => {
        upstreamAborted = true
        clearTimeout(t); reject(new Error('aborted'))
      }, { once: true })
    })
    return new Response(tiktokHtml('777004'), { status: 200 })
  }, () => handleApi(
    analyseReq('https://www.tiktok.com/@a/video/777004',
      { signal: ac.signal }), env, ctx))
  setTimeout(() => ac.abort(), 60)
  const res = await pending
  assert.equal(res.status, 499)
  assert.equal(upstreamAborted, true)
  await Promise.all(waits)
  const stats = await R.readStats(db, 7)
  const tt = stats.sources.web.status.find((s) => s.id === 'tiktok')
  assert.equal(tt.failureCount, 0)
  assert.equal(tt.faultStreak, 0)
})

test('coalesced waiter abort does not kill the other waiter', async () => {
  const { env } = freshEnv()
  let upstream = 0
  const ac = new AbortController()
  const url = 'https://www.tiktok.com/@a/video/777005'
  const both = withFetch(async () => {
    upstream++
    await new Promise((r) => setTimeout(r, 250))
    return new Response(tiktokHtml('777005'), { status: 200 })
  }, () => Promise.all([
    handleApi(analyseReq(url, { signal: ac.signal }), env, null),
    handleApi(analyseReq(url), env, null),
  ]))
  setTimeout(() => ac.abort(), 60)
  const [a, b] = await both
  assert.equal(a.status, 499)
  assert.equal(b.status, 200)
  assert.equal(upstream, 1)
})

test('auth outcomes: own streak/state, never fault streak', async () => {
  const { db, env } = freshEnv()
  for (let i = 0; i < 3; i++) {
    await R.recordStat(env, null, 'instagram', 'analyse', false,
      'authentication_required', 'web', {})
  }
  const stats = await R.readStats(db, 7)
  const ig = stats.sources.web.status.find((s) => s.id === 'instagram')
  assert.equal(ig.healthState, 'authentication_required')
  assert.equal(ig.faultStreak, 0)
  assert.equal(ig.consecutiveFailures, 0)
  assert.equal(ig.authStreak, 3)
  await R.recordStat(env, null, 'instagram', 'analyse', true, undefined,
    'web', { latencyMs: 100 })
  const after = (await R.readStats(db, 7)).sources.web.status
    .find((s) => s.id === 'instagram')
  assert.equal(after.healthState, 'operational')
  assert.equal(after.authStreak, 0)
})

// ------------------------------------------------------------- WS5
test('logout requires CSRF for a live session; idempotent without', async () => {
  const { env } = freshEnv()
  const ip = { 'cf-connecting-ip': '10.9.2.1', 'Content-Type': 'application/json' }
  const setup = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/admin/setup', {
      method: 'POST', headers: ip,
      body: JSON.stringify({ password: 'test-passphrase-123' }),
    }), env, null)
  assert.equal(setup.status, 200)
  const cookie = setup.headers.get('set-cookie').split(';')[0]
  const { csrf } = await setup.json()
  assert.ok(csrf)
  // No CSRF: refused, session still alive.
  const noCsrf = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/admin/logout', {
      method: 'POST', headers: { ...ip, Cookie: cookie }, body: '{}',
    }), env, null)
  assert.equal(noCsrf.status, 403)
  const state1 = await (await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/admin/state',
    { headers: { Cookie: cookie } }), env, null)).json()
  assert.equal(state1.authed, true)
  // With CSRF (what dashboard api() sends): logged out.
  const ok = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/admin/logout', {
      method: 'POST',
      headers: { ...ip, Cookie: cookie, 'x-csrf-token': csrf },
      body: '{}',
    }), env, null)
  assert.equal(ok.status, 200)
  const state2 = await (await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/admin/state',
    { headers: { Cookie: cookie } }), env, null)).json()
  assert.equal(state2.authed, false)
  // Again with no live session: still a clean 200.
  const again = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/admin/logout', {
      method: 'POST', headers: { ...ip, Cookie: cookie }, body: '{}',
    }), env, null)
  assert.equal(again.status, 200)
  // Dashboard client sends CSRF on non-GET (logout included).
  assert.match(read('public/admin.js'),
    /options\.method !== 'GET'\) headers\['X-CSRF-Token'\] = csrf/)
})

// ------------------------------------------------------------- WS4
test('ads: server-injected state, shared fetch fallback, reserved space', () => {
  const app = read('src/App.tsx')
  assert.equal((app.match(/fetch\('\/api\/ads'\)/g) || []).length, 1)
  assert.match(app, /loadAdsOnce/)
  assert.match(app, /initial \? \(initial\[id\] \|\| null\) : undefined/)
  assert.match(app, /min-h-\[280px\]/)
  assert.doesNotMatch(app, /if \(!slot\) return null/)
})

test('guides: critical font preloads + fallback metrics', () => {
  for (const rel of ['public/instagram.html', 'public/facebook.html',
      'public/youtube.html', 'public/pinterest.html', 'public/x.html',
      'public/threads.html', 'public/tiktok.html', 'public/snapchat.html']) {
    const html = read(rel)
    assert.match(html, /rel="preload" href="\/fonts\/tajawal-900-arabic\.woff2"/, rel)
    assert.match(html, /rel="preload" href="\/fonts\/tajawal-400-arabic\.woff2"/, rel)
    assert.match(html, /rel="preload" href="\/fonts\/fort-avenue-v\.woff2"/, rel)
    // Preloads come before the fonts.css stylesheet link.
    assert.ok(html.indexOf('tajawal-900-arabic') <
      html.indexOf('href="/fonts.css"'), rel)
  }
  const legal = read('public/legal.css')
  assert.match(legal, /'Tajawal Fallback'/)
  assert.match(legal, /size-adjust:104%/)
  assert.match(legal, /font-family:Tajawal,'Tajawal Fallback',system-ui/)
})

test('migration: auth_streak added to pre-existing platform_status', async () => {
  const { db, env } = freshEnv()
  db.sqlite.exec(`CREATE TABLE platform_status (
    platform TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'web',
    last_success_at INTEGER, last_failure_at INTEGER,
    last_failure_reason TEXT, last_event_at INTEGER,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    health_state TEXT, health_since INTEGER, last_latency_ms INTEGER,
    latency_sum_ms INTEGER NOT NULL DEFAULT 0,
    latency_count INTEGER NOT NULL DEFAULT 0,
    success_count INTEGER NOT NULL DEFAULT 0,
    failure_count INTEGER NOT NULL DEFAULT 0,
    fault_streak INTEGER NOT NULL DEFAULT 0,
    unsupported_streak INTEGER NOT NULL DEFAULT 0,
    last_error_code TEXT, PRIMARY KEY (platform, source))`)
  await R.verifyEnvironmentAttestation({ CONTENT_DB: db, ...VALID_PREVIEW_ENV }); await R.ensureSchema(db)
  const cols = db.sqlite.prepare('PRAGMA table_info(platform_status)').all()
  assert.ok(cols.some((c) => c.name === 'auth_streak'))
  // Second isolate re-running the migration is a clean no-op.
  R.resetSchemaCache()
  await R.verifyEnvironmentAttestation({ CONTENT_DB: db, ...VALID_PREVIEW_ENV }); await R.ensureSchema(db)
  await R.recordStat(env, null, 'x', 'analyse', false,
    'authentication_required', 'web', {})
})
