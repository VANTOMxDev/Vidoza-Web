// Phase 5A Reliability Engine local tests: Platform Health Monitor +
// Smart Download Diagnostics. No network, no production: D1 is a
// local node:sqlite database behind a D1-shaped adapter, upstream
// fetch is mocked.
import { test } from 'node:test'
import { makeAttestation } from './d1-attestation-fixture.mjs'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { handleApi, __reliabilityTest as R, __securityTest as S } from '../worker-api.js'

const SECRET = 'local-test-secret-local-test-secret-0123456789'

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
  return {
    sqlite,
    prepare(sql) {
      return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) }
    },
  }
}

function freshEnv() {
  R.resetSchemaCache()
  const db = fakeD1()
  return { db, env: { CONTENT_DB: db, DOWNLOAD_SIGNING_SECRET: SECRET,
    // Preview claims matching the attestation seeded in fakeD1().
    VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
    VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
    VIDOZA_PRODUCTION_D1_DATABASE_ID:
      '22222222-2222-4222-8222-222222222222',
  VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1' } }
}

const statusOf = async (db, platform, source = 'web') => {
  const stats = await R.readStats(db, 7)
  return stats.sources[source].status.find((s) => s.id === platform)
}

// ---------------------------------------------------------- diagnostics

test('diagnoseError: explicit codes cover the full taxonomy', () => {
  const codes = ['invalid_link', 'content_deleted', 'content_private',
    'authentication_required', 'platform_refused', 'extraction_failed',
    'timeout', 'transfer_failed', 'quality_unavailable', 'storage',
    'unsupported_content', 'try_another_link']
  for (const code of codes) {
    const d = R.diagnoseError({ status: 422, errorAr: 'x', diagCode: code }, 'analyse')
    assert.equal(d.code, code)
    assert.ok(d.labelAr.length > 2, code)
    assert.ok(d.suggestionAr.length > 10, code)
  }
})

test('diagnoseError: classifies legacy messages without explicit code', () => {
  const cases = [
    [{ status: 400, errorAr: 'الرابط المدخل مش رابط فيديو يوتيوب صالح.' }, 'invalid_link'],
    [{ status: 422, errorAr: 'المحتوى خاص.' }, 'content_private'],
    [{ status: 422, errorAr: 'الفيديو اتحذف.' }, 'content_deleted'],
    [{ status: 422, errorAr: 'يوتيوب حاجب خادم الموقع (تسجيل دخول).' }, 'authentication_required'],
    [{ status: 422, errorAr: 'تعذر استخراج وسائط من المنشور.' }, 'extraction_failed'],
    [{ status: 502, errorAr: 'تعذر الاتصال بالمنصة.' }, 'connection'],
    [{ status: 504, errorAr: 'مهلة الاتصال انتهت.' }, 'timeout'],
    [{ status: 413, errorAr: 'الملف أكبر من الحد (500MB).' }, 'storage'],
    [{ status: 429, errorAr: 'طلبات كتير.' }, 'rate_limit'],
    [{ status: 422, errorAr: 'ملقيتش وسائط قابلة للتحميل في الرابط ده.' }, 'try_another_link'],
    [null, 'other'],
  ]
  for (const [e, code] of cases) {
    assert.equal(R.diagnoseError(e, 'analyse').code, code, JSON.stringify(e))
  }
  assert.equal(R.diagnoseError({ status: 502, errorAr: 'x' }, 'download').code,
    'transfer_failed')
})

test('diagnoseError: content-specific failures are not platform faults', () => {
  for (const code of ['invalid_link', 'content_deleted', 'content_private',
    'quality_unavailable', 'storage', 'unsupported_content', 'try_another_link']) {
    assert.equal(R.DIAGNOSTICS[code].fault, false, code)
  }
  // Auth/blocked is its own category, not an engine fault.
  for (const code of ['authentication_required', 'platform_refused']) {
    assert.equal(R.DIAGNOSTICS[code].fault, false, code)
    assert.equal(R.DIAGNOSTICS[code].auth, true, code)
  }
  for (const code of ['extraction_failed', 'timeout', 'connection',
    'transfer_failed']) {
    assert.equal(R.DIAGNOSTICS[code].fault, true, code)
  }
  assert.equal(R.normaliseDiagCode('blocked_login'), 'authentication_required')
  assert.equal(R.normaliseDiagCode('nonsense'), 'other')
})

// ------------------------------------------------------------- health

test('deriveHealthState: thresholds — one bad link never downs a platform', () => {
  const base = { successCount: 0, failureCount: 0, faultStreak: 0,
    unsupportedStreak: 0, lastErrorCode: null, avgLatencyMs: null,
    lastSuccessAt: null, lastFailureAt: null, lastEventAt: null }
  assert.equal(R.deriveHealthState(base), 'unknown')
  assert.equal(R.deriveHealthState({ ...base, successCount: 1, lastEventAt: 1 }),
    'operational')
  // 1-2 platform faults: degraded, not unavailable.
  assert.equal(R.deriveHealthState({ ...base, failureCount: 1, faultStreak: 1,
    lastErrorCode: 'timeout', lastEventAt: 1 }), 'degraded')
  assert.equal(R.deriveHealthState({ ...base, failureCount: 2, faultStreak: 2,
    lastErrorCode: 'timeout', lastEventAt: 1 }), 'degraded')
  // >=3 platform faults: unavailable; auth wall: authentication_required.
  assert.equal(R.deriveHealthState({ ...base, failureCount: 3, faultStreak: 3,
    lastErrorCode: 'timeout', lastEventAt: 1 }), 'unavailable')
  // Repeated auth outcomes surface as their own state via the auth
  // streak, never as degraded/unavailable.
  assert.equal(R.deriveHealthState({ ...base, failureCount: 2, authStreak: 2,
    lastErrorCode: 'authentication_required', lastEventAt: 1 }),
    'authentication_required')
  assert.equal(R.deriveHealthState({ ...base, failureCount: 5, authStreak: 5,
    lastErrorCode: 'platform_refused', lastEventAt: 1 }),
    'authentication_required')
  assert.equal(R.deriveHealthState({ ...base, failureCount: 1, authStreak: 1,
    lastErrorCode: 'authentication_required', lastEventAt: 1 }),
    'operational')
  // Repeated unsupported content.
  assert.equal(R.deriveHealthState({ ...base, failureCount: 3,
    unsupportedStreak: 3, lastErrorCode: 'unsupported_content',
    lastEventAt: 1 }), 'unsupported_content')
  // Poor success rate / latency with enough samples: degraded.
  assert.equal(R.deriveHealthState({ ...base, successCount: 5, failureCount: 5,
    lastEventAt: 1 }), 'degraded')
  assert.equal(R.deriveHealthState({ ...base, successCount: 20, failureCount: 0,
    avgLatencyMs: 9000, lastEventAt: 1 }), 'degraded')
  assert.equal(R.deriveHealthState({ ...base, successCount: 20, failureCount: 1,
    avgLatencyMs: 800, lastEventAt: 1 }), 'operational')
  // Recent success recovers despite poor lifetime rate/latency
  // (TikTok region-restricted history must not stick as degraded).
  assert.equal(R.deriveHealthState({ ...base, successCount: 3, failureCount: 9,
    avgLatencyMs: 20000, lastSuccessAt: 200, lastFailureAt: 100,
    lastEventAt: 200 }), 'operational')
  // A content-specific last failure never degrades either.
  assert.equal(R.deriveHealthState({ ...base, successCount: 3, failureCount: 9,
    lastErrorCode: 'region_restricted', lastSuccessAt: 100,
    lastFailureAt: 200, lastEventAt: 200 }), 'operational')
})

// ------------------------------------------------------------ recording

test('recordStat: success records latency, rate and operational state', async () => {
  const { db, env } = freshEnv()
  await R.recordStat(env, null, 'instagram', 'analyse', true, undefined, 'web',
    { latencyMs: 400 })
  await R.recordStat(env, null, 'instagram', 'download', true, undefined, 'web',
    { latencyMs: 600 })
  const st = await statusOf(db, 'instagram')
  assert.equal(st.healthState, 'operational')
  assert.equal(st.state, 'ok')
  assert.equal(st.successRate, 100)
  assert.equal(st.avgLatencyMs, 500)
  assert.equal(st.lastLatencyMs, 600)
  assert.ok(st.lastSuccessAt > 0)
  assert.ok(st.healthSince > 0)
})

test('recordStat: private/deleted links never degrade health or alert streak', async () => {
  const { db, env } = freshEnv()
  await R.recordStat(env, null, 'facebook', 'analyse', true, undefined, 'web',
    { latencyMs: 300 })
  for (let i = 0; i < 5; i++) {
    await R.recordStat(env, null, 'facebook', 'analyse', false,
      i % 2 ? 'content_deleted' : 'content_private', 'web', { latencyMs: 200 })
  }
  const st = await statusOf(db, 'facebook')
  assert.equal(st.healthState, 'operational')
  assert.equal(st.faultStreak, 0)
  assert.equal(st.consecutiveFailures, 0)
  assert.equal(st.failureCount, 5)
  assert.ok(st.lastFailureAt > 0)
  await R.verifyEnvironmentAttestation(env)
  const stats = await R.readStats(db, 7)
  assert.equal(stats.diagnosticLogs.length, 5)
  assert.ok(stats.diagnosticLogs.every((l) =>
    ['content_private', 'content_deleted'].includes(l.code)))
})

test('recordStat: fault streak degrades then unavailables, success recovers, history kept', async () => {
  const { db, env } = freshEnv()
  await R.recordStat(env, null, 'youtube', 'analyse', false, 'timeout', 'web',
    { latencyMs: 15000, httpStatus: 502 })
  assert.equal((await statusOf(db, 'youtube')).healthState, 'degraded')
  await R.recordStat(env, null, 'youtube', 'analyse', false, 'timeout', 'web', {})
  assert.equal((await statusOf(db, 'youtube')).healthState, 'degraded')
  await R.recordStat(env, null, 'youtube', 'analyse', false, 'timeout', 'web', {})
  const down = await statusOf(db, 'youtube')
  assert.equal(down.healthState, 'unavailable')
  assert.equal(down.state, 'down')
  assert.equal(down.faultStreak, 3)
  assert.equal(down.successRate, 0)
  // Other platforms are untouched.
  assert.equal((await statusOf(db, 'tiktok')).healthState, 'unknown')
  // Recovery.
  await R.recordStat(env, null, 'youtube', 'analyse', true, undefined, 'web',
    { latencyMs: 500 })
  const back = await statusOf(db, 'youtube')
  assert.equal(back.faultStreak, 0)
  assert.ok(['operational', 'degraded'].includes(back.healthState))
  await R.verifyEnvironmentAttestation(env)
  const stats = await R.readStats(db, 7)
  const transitions = stats.healthHistory
    .filter((h) => h.platform === 'youtube').map((h) => h.toState)
  assert.ok(transitions.includes('degraded'))
  assert.ok(transitions.includes('unavailable'))
  // Diagnostic log is sanitized: fixed fields only, no URL-ish keys.
  const log = stats.diagnosticLogs.find((l) => l.platform === 'youtube' && l.httpStatus === 502)
  assert.deepEqual(Object.keys(log).sort(),
    ['at', 'code', 'httpStatus', 'kind', 'labelAr', 'latencyMs', 'platform', 'source'])
  assert.equal(log.code, 'timeout')
  assert.equal(log.httpStatus, 502)
})

test('recordStat: repeated auth wall becomes authentication_required', async () => {
  const { db, env } = freshEnv()
  for (let i = 0; i < 3; i++) {
    await R.recordStat(env, null, 'pinterest', 'analyse', false,
      'authentication_required', 'web', {})
  }
  assert.equal((await statusOf(db, 'pinterest')).healthState,
    'authentication_required')
})

test('recordStat: repeated unsupported content becomes unsupported_content', async () => {
  const { db, env } = freshEnv()
  for (let i = 0; i < 3; i++) {
    await R.recordStat(env, null, 'snapchat', 'analyse', false,
      'unsupported_content', 'web', {})
  }
  assert.equal((await statusOf(db, 'snapchat')).healthState, 'unsupported_content')
})

test('recordStat: web and app sources tracked independently', async () => {
  const { db, env } = freshEnv()
  for (let i = 0; i < 3; i++) {
    await R.recordStat(env, null, 'x', 'analyse', false, 'platform_refused', 'web', {})
  }
  await R.recordStat(env, null, 'x', 'analyse', true, undefined, 'app',
    { latencyMs: 250 })
  // platform_refused is auth-category: repeated refusals surface as
  // authentication_required, not unavailable.
  assert.equal((await statusOf(db, 'x', 'web')).healthState,
    'authentication_required')
  assert.equal((await statusOf(db, 'x', 'app')).healthState, 'operational')
})

test('readPublicPlatformStatus: aggregate health for all 8 platforms', async () => {
  const { db, env } = freshEnv()
  await R.recordStat(env, null, 'threads', 'analyse', true, undefined, 'web',
    { latencyMs: 100 })
  const pub = await R.readPublicPlatformStatus(db)
  assert.equal(pub.web.length, 8)
  assert.equal(pub.app.length, 8)
  const threads = pub.web.find((r) => r.id === 'threads')
  assert.equal(threads.healthState, 'operational')
  assert.equal(threads.successRate, 100)
  assert.equal(pub.web.find((r) => r.id === 'instagram').healthState, 'unknown')
})

test('migration: pre-5A platform_status rows keep working', async () => {
  const { db, env } = freshEnv()
  // Simulate the old schema (with source, without health columns).
  db.sqlite.exec(`
    CREATE TABLE stats_daily (day TEXT NOT NULL, platform TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'web', analyses INTEGER NOT NULL DEFAULT 0,
      analyse_ok INTEGER NOT NULL DEFAULT 0, analyse_fail INTEGER NOT NULL DEFAULT 0,
      downloads INTEGER NOT NULL DEFAULT 0, download_ok INTEGER NOT NULL DEFAULT 0,
      download_fail INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, platform, source));
    CREATE TABLE platform_status (platform TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'web', last_success_at INTEGER,
      last_failure_at INTEGER, last_failure_reason TEXT,
      last_event_at INTEGER, consecutive_failures INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (platform, source));
    CREATE TABLE alerts (id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'web',
      started_at INTEGER NOT NULL, resolved_at INTEGER, reason TEXT,
      peak_failures INTEGER NOT NULL DEFAULT 0,
      threshold INTEGER NOT NULL DEFAULT 5);
    INSERT INTO platform_status VALUES
      ('instagram', 'web', 1000, 2000, 'blocked_login', 2000, 4);
  `)
  await R.verifyEnvironmentAttestation(env)
  const stats = await R.readStats(db, 7)
  const ig = stats.sources.web.status.find((s) => s.id === 'instagram')
  assert.equal(ig.healthState, 'unavailable') // legacy fallback mapping
  assert.equal(ig.lastFailureReasonAr, 'المنصة حاجبة الخادم أو طالبة تسجيل دخول')
  // New events record fine on the migrated table.
  await R.recordStat(env, null, 'instagram', 'analyse', true, undefined, 'web',
    { latencyMs: 100 })
  assert.equal((await statusOf(db, 'instagram')).successCount, 1)
})

// ------------------------------------------------------------ streaming

test('cappedDownloadStream: mid-stream timeout reported once, cancel is silent', async () => {
  const slow = new ReadableStream({
    async pull(c) {
      await new Promise((r) => setTimeout(r, 200))
      c.enqueue(new Uint8Array(10))
    },
  })
  const reports = []
  const s = S.cappedDownloadStream(slow, new AbortController(), {
    maxBytes: 1000, deadlineMs: 5000, inactivityMs: 50,
    onError: (code, ms) => reports.push([code, ms]),
  })
  await assert.rejects(async () => {
    const reader = s.getReader()
    for (;;) { const { done } = await reader.read(); if (done) break }
  }, /timeout/)
  assert.equal(reports.length, 1)
  assert.equal(reports[0][0], 'timeout')

  const reports2 = []
  const s2 = S.cappedDownloadStream(
    new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(10)) } }),
    new AbortController(),
    { maxBytes: 1000, deadlineMs: 5000, inactivityMs: 5000,
      onError: (code) => reports2.push(code) })
  await s2.cancel()
  assert.equal(reports2.length, 0)
})

// ------------------------------------------------------------ HTTP layer

async function withFetch(mock, fn) {
  const orig = globalThis.fetch
  globalThis.fetch = mock
  try { return await fn() } finally { globalThis.fetch = orig }
}

test('HTTP analyse: invalid link returns structured diagnostic', async () => {
  const { env } = freshEnv()
  const res = await handleApi(new Request('https://vidoza-web.pages.dev/api/analyse', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.com/nope' }),
  }), env, null)
  assert.equal(res.status, 400)
  const body = await res.json()
  assert.ok(body.errorAr)
  assert.equal(body.diagnostic.code, 'invalid_link')
  assert.ok(body.diagnostic.suggestionAr.length > 10)
})

test('HTTP analyse: private content diagnosed + recorded, health not degraded', async () => {
  const { db, env } = freshEnv()
  const waits = []
  const ctx = { waitUntil: (p) => waits.push(p) }
  const res = await withFetch(
    async () => new Response('not found', { status: 404 }),
    () => handleApi(new Request('https://vidoza-web.pages.dev/api/analyse', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.instagram.com/reel/ABC123/' }),
    }), env, ctx))
  assert.equal(res.status, 502)
  const body = await res.json()
  assert.equal(body.diagnostic.code, 'content_private')
  await Promise.all(waits)
  const st = await statusOf(db, 'instagram')
  assert.equal(st.failureCount, 1)
  assert.equal(st.faultStreak, 0)
  assert.notEqual(st.healthState, 'unavailable')
  assert.ok(st.lastLatencyMs != null)
})

test('HTTP download: upstream 403 diagnosed as platform_refused', async () => {
  const { db, env } = freshEnv()
  const media = 'https://video.xx.fbcdn.net/v/test.mp4?oh=abc'
  const sig = await S.signDownloadUrl(env, 'facebook', media)
  const waits = []
  const ctx = { waitUntil: (p) => waits.push(p) }
  const url = 'https://vidoza-web.pages.dev/api/download?u=' +
    encodeURIComponent(media) + '&platform=facebook&name=x.mp4&sig=' + sig
  const res = await withFetch(
    async () => new Response('forbidden', { status: 403 }),
    () => handleApi(new Request(url), env, ctx))
  assert.equal(res.status, 502)
  const body = await res.json()
  assert.equal(body.diagnostic.code, 'platform_refused')
  await Promise.all(waits)
  const fb = await statusOf(db, 'facebook')
  assert.equal(fb.faultStreak, 0) // auth category, not an engine fault
  assert.equal(fb.authStreak, 1)
})

test('HTTP app-stats: optional latency/errorCode accepted, junk ignored', async () => {
  const { db, env } = freshEnv()
  const waits = []
  const ctx = { waitUntil: (p) => waits.push(p) }
  const post = (payload) => handleApi(
    new Request('https://vidoza-web.pages.dev/api/app-stats', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }), env, ctx)
  assert.equal((await post({ platform: 'tiktok', kind: 'analyse', ok: false,
    latencyMs: 900, errorCode: 'timeout' })).status, 200)
  assert.equal((await post({ platform: 'tiktok', kind: 'analyse', ok: true,
    latencyMs: 'junk', errorCode: 'https://evil.example/x' })).status, 200)
  await Promise.all(waits)
  const st = await statusOf(db, 'tiktok', 'app')
  assert.equal(st.successCount, 1)
  assert.equal(st.failureCount, 1)
  assert.equal(st.avgLatencyMs, 900)
})

test('HTTP analyse: TikTok region-restricted page is diagnosed, not a 500', async () => {
  // Proven live 2026-12-17: TikTok serves HTTP 200 with no
  // itemStruct and statusCode 10231 (cross_border_violation) for
  // videos not available in the server region. The extractor used
  // to dereference the null item and crash into a generic 500.
  const { db, env } = freshEnv()
  const waits = []
  const ctx = { waitUntil: (p) => waits.push(p) }
  const page = '<html><head><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" ' +
    'type="application/json">{"__DEFAULT_SCOPE__":{' +
    '"webapp.reflow.video.detail":{"statusCode":10231,"statusMessage":""}}}' +
    '</script></head></html>'
  const res = await withFetch(
    async () => new Response(page, { status: 200 }),
    () => handleApi(new Request('https://vidoza-web.pages.dev/api/analyse', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://www.tiktok.com/@.music.live10/video/7717451089615916294',
      }),
    }), env, ctx))
  assert.equal(res.status, 422)
  const body = await res.json()
  assert.equal(body.diagnostic.code, 'region_restricted')
  assert.match(body.errorAr, /جغرافيًا/)
  assert.match(body.diagnostic.suggestionAr, /تطبيق Vidoza/)
  await Promise.all(waits)
  // Content-specific cause: must not degrade TikTok health.
  assert.equal((await statusOf(db, 'tiktok')).faultStreak, 0)
})
