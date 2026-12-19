// Phase 2.1 deployment-readiness supplementary tests (2026-12-16).
// Local only: fixtures/mocks, no network, no production, no real secrets.
import { test } from 'node:test'
import { makeAttestation } from './d1-attestation-fixture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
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

function streamOf(chunks) {
  let i = 0
  return new ReadableStream({
    pull(c) {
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

test('W02 exactly at cap accepted byte-exact', async () => {
  const s = T.cappedDownloadStream(streamOf([500, 500]), new AbortController(), opts)
  assert.equal(await drain(s), 1000)
})
test('W02 one byte above cap rejected', async () => {
  const s = T.cappedDownloadStream(streamOf([500, 501]), new AbortController(), opts)
  await assert.rejects(drain(s), /size cap/)
})
test('W01 short secret (<32) fails closed like missing secret', async () => {
  const tok = await T.signDownloadUrl(env, 'facebook', MEDIA)
  await assert.rejects(
    T.verifyDownloadSig({ DOWNLOAD_SIGNING_SECRET: 'short' }, 'facebook', MEDIA, tok),
    (e) => e.status === 503)
  assert.equal(await T.signDownloadUrl({ DOWNLOAD_SIGNING_SECRET: 'short' }, 'facebook', MEDIA), null)
})
test('W01 download endpoint without secret -> 503, upstream never called', async () => {
  const real = globalThis.fetch; let called = false
  globalThis.fetch = async () => { called = true; return new Response('x') }
  try {
    const q = new URLSearchParams({ u: MEDIA, platform: 'facebook' })
    const res = await handleApi(
      new Request(`https://vidoza-web.pages.dev/api/download?${q}`,
        { headers: { 'cf-connecting-ip': '203.0.113.60' } }), {}, {})
    assert.equal(res.status, 503); assert.equal(called, false)
  } finally { globalThis.fetch = real }
})

// ---- W03 concurrency / expiry / D1 failure (fake D1, atomic-ish upsert)
function fakeDb(seed) {
  const buckets = new Map(seed || [])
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
test('W03 concurrent requests: exactly limit pass, rest 429', async () => {
  const db = fakeDb()
  const e = { ...env, CONTENT_DB: db, RATE_LIMIT_DOWNLOAD: '5' }
  // Distinct in-memory buckets are per IP+kind; use same IP but the
  // in-memory layer shares the limit, so raise it via separate kinds is
  // not possible — instead verify durable counting under concurrency
  // with limit above in-memory interference by using a fresh kind name
  // through env override on 'download' and counting outcomes.
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, () => T.durableRateLimit(e, '203.0.113.70', 'download')))
  const ok = results.filter((r) => r.status === 'fulfilled').length
  const blocked = results.filter((r) => r.status === 'rejected' && r.reason.status === 429).length
  assert.equal(ok, 5); assert.equal(blocked, 3)
})
test('W03 expired window record resets count', async () => {
  const db = fakeDb()
  const e = { ...env, CONTENT_DB: db, RATE_LIMIT_ANALYSE: '3' }
  await T.durableRateLimit(e, '203.0.113.71', 'analyse')
  await T.durableRateLimit(e, '203.0.113.71', 'analyse')
  // Age the stored window beyond 60s, as time passing would.
  for (const v of db.buckets.values()) { v.window_start -= 120_000; v.count = 99 }
  await T.durableRateLimit(e, '203.0.113.71', 'analyse') // must not 429 from D1
  const row = [...db.buckets.values()][0]
  assert.equal(row.count, 1)
})
test('W03 D1 unavailable: degrades to in-memory, request not failed', async () => {
  const broken = { prepare() { throw new Error('D1 down') } }
  await T.durableRateLimit({ ...env, CONTENT_DB: broken }, '203.0.113.72', 'analyse')
  await T.durableRateLimit({ ...env }, '203.0.113.73', 'analyse') // no DB at all
})

// ---- Public/admin/PWA local regression (no DB, no secret)
test('Public APIs work without DB or signing secret', async () => {
  for (const p of ['/api/content', '/api/app-announcement', '/api/platform-status']) {
    const res = await handleApi(new Request(`https://vidoza-web.pages.dev${p}`,
      { headers: { 'cf-connecting-ip': '203.0.113.80' } }), {}, {})
    assert.equal(res.status, 200, p)
  }
})
test('Admin protected endpoint rejects unauthenticated', async () => {
  const res = await handleApi(new Request('https://vidoza-web.pages.dev/api/admin/stats',
    { headers: { 'cf-connecting-ip': '203.0.113.81' } }), {}, {})
  assert.ok([401, 403, 503].includes(res.status), `status ${res.status}`) // 503 = no DB locally, fail-closed
})
test('PWA assets present; SW never caches /api or /admin', () => {
  for (const f of ['public/site.webmanifest', 'public/sw.js', 'public/offline.html']) {
    assert.ok(fs.existsSync(new URL('../' + f, import.meta.url)), f)
  }
  const sw = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
  assert.match(sw, /startsWith\('\/api\/'\)/)
  assert.match(sw, /startsWith\('\/admin'\)/)
})
test('Worker sync: public/_worker.js contains current W01-W03 code', () => {
  const api = fs.readFileSync(new URL('../worker-api.js', import.meta.url), 'utf8')
  const pub = fs.readFileSync(new URL('../public/_worker.js', import.meta.url), 'utf8')
  for (const marker of ['signDownloadUrl', 'cappedDownloadStream', 'durableRateLimit',
    'DOWNLOAD_SIGNING_SECRET', 'rate_limits']) {
    assert.ok(api.includes(marker) && pub.includes(marker), marker)
  }
  assert.ok(pub.startsWith(api.slice(0, 2000)), 'generated worker starts with source')
})
