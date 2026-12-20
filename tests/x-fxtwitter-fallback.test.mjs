// X FxTwitter fallback: proven 2026-12-20 on
// x.com/planetoftechs/status/2133780249460523459 — syndication answers
// 403 to server IPs and the public page has no twimg media, while
// api.fxtwitter.com returns the public post's media. Analyse must fall
// back to it, and only twimg.com media URLs may be accepted.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { makeAttestation, ATTEST_SECRET } from './d1-attestation-fixture.mjs'
import { handleApi, __reliabilityTest as R } from '../worker-api.js'

function fakeD1() {
  const sqlite = new DatabaseSync(':memory:')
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
  return { prepare(sql) {
    return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) } } }
}
R.resetSchemaCache()
const env = {
  CONTENT_DB: fakeD1(),
  DOWNLOAD_SIGNING_SECRET: 'local-test-secret-local-test-secret-0123456789',
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
  VIDOZA_PRODUCTION_D1_DATABASE_ID: '22222222-2222-4222-8222-222222222222',
  VIDOZA_D1_ATTESTATION_SECRET: ATTEST_SECRET,
  VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
}
const TID = '2133780249460523459'
const fxBody = (variants) => JSON.stringify({ code: 200, tweet: {
  id: TID, text: 'post text', author: { screen_name: 'planetoftechs' },
  media: { all: [{ id: '2133195332876111872', type: 'video', duration: 21.566,
    width: 1894, height: 1320,
    url: 'https://video.twimg.com/amplify_video/1/vid/avc1/1894x1320/a.mp4?tag=29',
    thumbnail_url: 'https://pbs.twimg.com/amplify_video_thumb/1/img/t.jpg',
    variants }] },
} })
const goodVariants = [
  { url: 'https://video.twimg.com/amplify_video/1/pl/x.m3u8', bitrate: 0, content_type: 'application/x-mpegURL' },
  { url: 'https://video.twimg.com/amplify_video/1/vid/avc1/386x270/b.mp4?tag=29', bitrate: 256000, content_type: 'video/mp4' },
  { url: 'https://video.twimg.com/amplify_video/1/vid/avc1/1894x1320/a.mp4?tag=29', bitrate: 10368000, content_type: 'video/mp4' },
  { url: 'https://evil.example.com/vid/avc1/9999x9999/c.mp4', bitrate: 1, content_type: 'video/mp4' },
]

async function analyseWithFx(variants) {
  const seen = []
  const real = globalThis.fetch
  globalThis.fetch = async (url) => {
    seen.push(String(url))
    if (String(url).includes('cdn.syndication.twimg.com')) {
      return new Response('{"error":"Forbidden."}', { status: 403 })
    }
    if (String(url).includes('api.fxtwitter.com')) {
      return new Response(fxBody(variants),
        { headers: { 'content-type': 'application/json' } })
    }
    return new Response('<html></html>', { status: 200 })
  }
  try {
    const res = await handleApi(
      new Request('https://vidoza-web.pages.dev/api/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json',
          'cf-connecting-ip': '203.0.113.61' },
        body: JSON.stringify({
          url: `https://x.com/planetoftechs/status/${TID}?a=CLvlQQtjMMmJc9vGDQc&s=19` }),
      }), { ...env }, {})
    return { res, seen, body: await res.json() }
  } finally { globalThis.fetch = real }
}

test('x analyse falls back to FxTwitter when syndication 403s', async () => {
  const { res, seen, body } = await analyseWithFx(goodVariants)
  assert.equal(res.status, 200, JSON.stringify(body))
  assert.ok(seen.some((u) => u.includes(`api.fxtwitter.com/status/${TID}`)))
  assert.equal(body.platform, 'x')
  assert.equal(body.account, '@planetoftechs')
  assert.equal(body.items.length, 1)
  const labels = body.items[0].variants.map((v) => v.label)
  assert.deepEqual(labels, ['1320p', '270p']) // mp4 only, sorted, no m3u8
  for (const v of body.items[0].variants) {
    assert.ok(new URL(v.downloadUrl || v.url).hostname.endsWith('twimg.com') ||
      String(v.downloadUrl || '').includes('twimg'), JSON.stringify(v))
    assert.ok(!JSON.stringify(v).includes('evil.example.com'))
  }
})
