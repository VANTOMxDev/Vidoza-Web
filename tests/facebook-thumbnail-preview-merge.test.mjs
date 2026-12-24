// share/v/1bzjgrUHLR, 2026-12-23: analyse succeeded but (1) no
// thumbnail (DASH page without og:image), (2) preview picture
// collapsed (width parsed from bandwidth="…"), (3) download silent
// (video-only DASH track). Worker must return the real width, the
// H.264 rendition when both codecs exist, a cover from
// preferred_thumbnail, and audioUrl for the client-side merge.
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

const rep = (id, bw, codecs, mime, extra, url) =>
  `<Representation id="${id}" bandwidth="${bw}" codecs="${codecs}" ` +
  `mimeType="${mime}" ${extra}><BaseURL>${url}</BaseURL></Representation>`
const manifest = '<MPD><Period><AdaptationSet>' +
  rep('1v', 721178, 'vp09.00.21.08', 'video/mp4',
    'width="480" height="360" FBQualityLabel="360p"',
    'https://video.xx.fbcdn.net/o1/v/t2/f2/m366/vp9.mp4') +
  rep('2v', 501868, 'avc1.4d001e', 'video/mp4',
    'width="480" height="360" FBQualityLabel="360p"',
    'https://video.xx.fbcdn.net/o1/v/t2/f2/m366/avc.mp4') +
  rep('3a', 44849, 'mp4a.40.5', 'audio/mp4', '',
    'https://video.xx.fbcdn.net/o1/v/t2/f2/m412/audio.mp4') +
  '</AdaptationSet></Period></MPD>'

test('facebook DASH: real width, H.264 preferred, cover, audioUrl', async () => {
  const page = '<html><head></head><body>' +
    '{"preferred_thumbnail":{"image":{"uri":' +
    '"https:\\/\\/scontent.xx.fbcdn.net\\/v\\/t15.5256-10\\/cover_n.jpg"}}}' +
    JSON.stringify({ dash_manifest_xml_string: manifest }) +
    '</body></html>'
  const real = globalThis.fetch
  globalThis.fetch = async () => new Response(page, { status: 200 })
  try {
    const res = await handleApi(
      new Request('https://vidoza-web.pages.dev/api/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json',
          'cf-connecting-ip': '203.0.113.63' },
        body: JSON.stringify({
          url: 'https://www.facebook.com/share/v/1bzjgrUHLR/' }),
      }), { ...env }, {})
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    const item = body.items[0]
    assert.ok(item.thumbnailUrl?.includes('cover_n.jpg'), item.thumbnailUrl)
    assert.equal(item.variants.length, 1)
    const v = item.variants[0]
    assert.equal(v.width, 480) // not bandwidth 721178
    assert.equal(v.height, 360)
    assert.equal(v.codec, 'H.264')
    assert.ok(v.url.includes('avc.mp4'))
    assert.ok(v.audioUrl?.includes('/m412/'))
  } finally { globalThis.fetch = real }
})
