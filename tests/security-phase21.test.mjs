// Phase 2.1 local security tests: SEC-W01/W02/W03. No network, no
// production: upstream fetch and D1 are local fixtures/mocks.
import { test } from 'node:test'
import { makeAttestation } from './d1-attestation-fixture.mjs'
import assert from 'node:assert/strict'
import { handleApi, __securityTest as T } from '../worker-api.js'

const SECRET = 'local-test-secret-local-test-secret-0123456789'
const env = { DOWNLOAD_SIGNING_SECRET: SECRET,
  // Preview claims; fakeDb() below carries the matching
  // deployment-time attestation row (claims alone never pass).
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
  VIDOZA_PRODUCTION_D1_DATABASE_ID:
    '22222222-2222-4222-8222-222222222222',
  VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1' }
const MEDIA = 'https://video.xx.fbcdn.net/v/test.mp4?oh=abc'

// ---- SEC-W01 signing
test('W01 valid signature verifies; reuse allowed until expiry', async () => {
  const tok = await T.signDownloadUrl(env, 'facebook', MEDIA)
  await T.verifyDownloadSig(env, 'facebook', MEDIA, tok)
  await T.verifyDownloadSig(env, 'facebook', MEDIA, tok) // Range reuse
})
test('W01 tampered url / platform / expiry / missing rejected 403', async () => {
  const tok = await T.signDownloadUrl(env, 'facebook', MEDIA)
  for (const [p, u, t] of [
    ['facebook', MEDIA + 'x', tok],
    ['instagram', MEDIA, tok],
    ['facebook', MEDIA, '9999999999.' + tok.split('.')[1]],
    ['facebook', MEDIA, undefined],
    ['facebook', MEDIA, 'garbage'],
  ]) {
    await assert.rejects(T.verifyDownloadSig(env, p, u, t), (e) => e.status === 403)
  }
})
test('W01 expired token rejected; missing secret fails closed 503', async () => {
  const old = await T.signDownloadUrl(env, 'facebook', MEDIA, Date.now() - 2 * 3600_000)
  await assert.rejects(T.verifyDownloadSig(env, 'facebook', MEDIA, old), (e) => e.status === 403)
  await assert.rejects(T.verifyDownloadSig({}, 'facebook', MEDIA, old), (e) => e.status === 503)
  assert.equal(await T.signDownloadUrl({}, 'facebook', MEDIA), null)
})

// ---- SEC-W02 capped stream fixtures
function streamOf(chunks, delayMs = 0) {
  let i = 0
  return new ReadableStream({
    async pull(c) {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs))
      if (i >= chunks.length) return c.close()
      c.enqueue(new Uint8Array(chunks[i++]))
    },
  })
}
async function drain(stream) {
  const reader = stream.getReader(); let total = 0
  for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.byteLength }
  return total
}
const opts = { maxBytes: 1000, deadlineMs: 5000, inactivityMs: 5000 }
test('W02 chunked body over cap aborted (no declared length)', async () => {
  const s = T.cappedDownloadStream(streamOf([600, 600, 600]), new AbortController(), opts)
  await assert.rejects(drain(s), /size cap/)
})
test('W02 valid small body passes byte-exact', async () => {
  const s = T.cappedDownloadStream(streamOf([100, 200, 300]), new AbortController(), opts)
  assert.equal(await drain(s), 600)
})
test('W02 slow-drip aborted by inactivity limit', async () => {
  const s = T.cappedDownloadStream(streamOf([10, 10], 300), new AbortController(),
    { maxBytes: 1000, deadlineMs: 5000, inactivityMs: 100 })
  await assert.rejects(drain(s), /timeout/)
})
test('W02 overall deadline aborts long stream', async () => {
  const s = T.cappedDownloadStream(streamOf([10, 10, 10, 10], 80), new AbortController(),
    { maxBytes: 1000, deadlineMs: 150, inactivityMs: 5000 })
  await assert.rejects(drain(s), /timeout/)
})
test('W02 downstream cancel aborts upstream controller', async () => {
  const ctrl = new AbortController()
  const s = T.cappedDownloadStream(streamOf([10, 10]), ctrl, opts)
  await s.cancel()
  assert.equal(ctrl.signal.aborted, true)
})
test('W02 readCappedText slow-drip respects deadline, keeps partial', async () => {
  const res = new Response(streamOf([50, 50, 50], 200))
  const started = Date.now()
  const text = await T.readCappedText(res, 4096, 250)
  assert.ok(Date.now() - started < 900)
  assert.ok(text.length <= 100)
})

// ---- SEC-W03 durable limiter with fake D1
function fakeDb() {
  const buckets = new Map()
  return {
    buckets,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() { return {} },
            async first() {
              if (sql.includes('schema_meta')) {
                return { v: JSON.stringify(makeAttestation('preview', '11111111-1111-4111-8111-111111111111')) }
              }
              if (sql.includes('rate_limits') && sql.includes('INSERT')) {
                const [bucket, windowStart] = args
                const cur = buckets.get(bucket)
                if (!cur || cur.window_start < windowStart) {
                  buckets.set(bucket, { window_start: windowStart, count: 1 })
                } else cur.count++
                return buckets.get(bucket)
              }
              return null
            },
            async all() { return { results: sql.includes('schema_meta') ? [{ v: JSON.stringify(makeAttestation('preview', '11111111-1111-4111-8111-111111111111')) }] : [] } },
          }
        },
        async run() { return {} },
      }
    },
  }
}
test('W03 durable limit holds across isolates (shared D1), 429+Retry-After', async () => {
  const db = fakeDb()
  const e = { ...env, CONTENT_DB: db, RATE_LIMIT_ANALYSE: '3' }
  // Different IPs in memory layer would pass; same IP durable counts.
  // Simulate isolate churn by using fresh IPs for memory but same bucket
  // is per-IP, so instead verify count increments in D1 and blocks at 4.
  for (let i = 0; i < 3; i++) await T.durableRateLimit(e, '203.0.113.9', 'analyse')
  await assert.rejects(T.durableRateLimit(e, '203.0.113.9', 'analyse'),
    (err) => err.status === 429 && Number(err.headers['Retry-After']) >= 1)
  const keys = [...db.buckets.keys()]
  assert.equal(keys.length, 1)
  assert.ok(!keys[0].includes('203.0.113.9'), 'raw IP must not be stored')
})
test('W03 clientIp ignores spoofable X-Forwarded-For', () => {
  const req = new Request('https://x/', { headers: { 'x-forwarded-for': '1.2.3.4' } })
  assert.equal(T.clientIp(req), 'local')
  const req2 = new Request('https://x/', {
    headers: { 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '1.2.3.4' } })
  assert.equal(T.clientIp(req2), '198.51.100.7')
})

// ---- Integration: /api/download through handleApi with mocked upstream
async function withUpstream(handler, fn) {
  const real = globalThis.fetch
  globalThis.fetch = handler
  try { return await fn() } finally { globalThis.fetch = real }
}
function downloadReq(sig, extra = '') {
  const q = new URLSearchParams({ u: MEDIA, platform: 'facebook', name: 'v.mp4' })
  if (sig) q.set('sig', sig)
  return new Request(`https://vidoza-web.pages.dev/api/download?${q}${extra}`,
    { headers: { 'cf-connecting-ip': '203.0.113.50' } })
}
test('W01+W02 integration: unsigned download 403, upstream never called', async () => {
  let called = false
  const res = await withUpstream(async () => { called = true; return new Response('x') },
    () => handleApi(downloadReq(null), { ...env }, {}))
  assert.equal(res.status, 403); assert.equal(called, false)
})
test('W01+W02 integration: signed chunked over-cap aborted mid-stream', async () => {
  const sig = await T.signDownloadUrl(env, 'facebook', MEDIA)
  const res = await withUpstream(async () => new Response(streamOf([600, 600, 600]),
    { headers: { 'content-type': 'video/mp4' } }), // no content-length
    () => handleApi(downloadReq(sig), { ...env, VIDOZA_DOWNLOAD_MAX_BYTES: '1000' }, {}))
  assert.equal(res.status, 200)
  await assert.rejects(drain(res.body), /size cap/)
})
test('W01+W02 integration: signed valid + Range passthrough + filename', async () => {
  const sig = await T.signDownloadUrl(env, 'facebook', MEDIA)
  let seenRange = null
  const res = await withUpstream(async (url, init) => {
    seenRange = init.headers.Range
    return new Response(streamOf([100]), { status: 206, headers: {
      'content-type': 'video/mp4', 'content-length': '100',
      'content-range': 'bytes 0-99/5000', 'accept-ranges': 'bytes' } })
  }, () => handleApi(new Request(downloadReq(sig).url, {
    headers: { 'cf-connecting-ip': '203.0.113.51', range: 'bytes=0-99' } }), { ...env }, {}))
  assert.equal(res.status, 206)
  // Phase 5D Stage 1: download success stream carries X-Request-Id.
  assert.ok(res.headers.get('x-request-id'))
  assert.equal(seenRange, 'bytes=0-99')
  assert.match(res.headers.get('content-disposition'), /v\.mp4/)
  assert.equal(await drain(res.body), 100)
})
test('W02 integration: declared length over cap refused 413 before body', async () => {
  const sig = await T.signDownloadUrl(env, 'facebook', MEDIA)
  const res = await withUpstream(async () => new Response(streamOf([10]),
    { headers: { 'content-type': 'video/mp4', 'content-length': '999999' } }),
    () => handleApi(downloadReq(sig), { ...env, VIDOZA_DOWNLOAD_MAX_BYTES: '1000' }, {}))
  assert.equal(res.status, 413)
})
