// Facebook share/v links: proven 2026-12-23 on share/v/1bzjgrUHLR —
// www/web redirect server IPs to a login wall (next=story.php, no video
// id, no media), while mbasic.facebook.com resolves the same share link
// straight to the reel page with the media. Analyse must try mbasic.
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
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-fb',
  VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
  VIDOZA_PRODUCTION_D1_DATABASE_ID: '22222222-2222-4222-8222-222222222222',
  VIDOZA_D1_ATTESTATION_SECRET: ATTEST_SECRET,
  VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
}

test('facebook share/v analyse resolves via mbasic when www login-walls', async () => {
  const seen = []
  const real = globalThis.fetch
  globalThis.fetch = async (url) => {
    seen.push(String(url))
    if (String(url).includes('plugins/video.php')) {
      assert.ok(decodeURIComponent(String(url)).includes('story_fbid=2162'))
      return new Response(
        '<html><head><meta property="og:title" content="Reel | Page">' +
        '<meta property="og:image" content="https://scontent.xx.fbcdn.net/t.jpg">' +
        '</head><body>{"hd_src":"https://video.xx.fbcdn.net/v.mp4"}' +
        '</body></html>', { status: 200 })
    }
    if (String(url).includes('/login/')) {
      return new Response('<html><body>Log in to Facebook</body></html>',
        { status: 200 })
    }
    // www/mbasic/web all login-wall server IPs; the redirect's `next`
    // carries the canonical story URL.
    const next = encodeURIComponent(
      'https://www.facebook.com/story.php?story_fbid=2162068867790759&id=100019629999700')
    return new Response('', { status: 302,
      headers: { location: `https://www.facebook.com/login/?next=${next}` } })
  }
  try {
    const res = await handleApi(
      new Request('https://vidoza-web.pages.dev/api/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json',
          'cf-connecting-ip': '203.0.113.62' },
        body: JSON.stringify({
          url: 'https://www.facebook.com/share/v/1bzjgrUHLR/' }),
      }), { ...env }, {})
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    assert.ok(seen.some((u) => u.includes('mbasic.facebook.com/share/v/')))
    assert.equal(body.platform, 'facebook')
    assert.equal(body.items[0].isVideo, true)
    assert.ok(JSON.stringify(body.items[0].variants).includes('fbcdn'))
  } finally { globalThis.fetch = real }
})
