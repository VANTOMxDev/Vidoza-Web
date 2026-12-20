// Pinterest Story/Idea pin video: proven 2026-12-20 on
// pin.it/4YqfZNwKX (pin 966022188855082513) — the widget payload has
// videos:null and is_video:false, and the mp4 lives nested under
// story_pin_data.pages[].blocks[].video_data.video_list (each
// rendition nested one level deeper). Analyse returned only the
// cover image; it must return the video.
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
const PIN = '966022188855082513'
const MP4 = 'https://v1.pinimg.com/videos/iht/expMp4/f7/6b/ac/' +
  'f76bac6d21441cee47f0f1faa37c0e59_720w.mp4'
const HLS = 'https://v1.pinimg.com/videos/iht/hls/f7/6b/ac/' +
  'f76bac6d21441cee47f0f1faa37c0e59.m3u8'
const rendition = { width: 1080, height: 1920, duration: 12300,
  url: MP4, thumbnail: 'https://i.pinimg.com/videos/thumbnails/' +
    'originals/f7/6b/ac/f76bac6d21441cee47f0f1faa37c0e59.0000000.jpg' }
const widgetBody = JSON.stringify({ status: 'success', data: [{
  id: PIN, description: '', is_video: false, videos: null,
  images: { '564x': { width: 564, height: 1002,
    url: 'https://i.pinimg.com/564x/dc/10/42/' +
      'dc1042d090b7a915ccf67492d63b05bb.jpg' } },
  story_pin_data: { page_count: 1, pages: [{
    video: { video_list: { V_HLSV3_MOBILE: { ...rendition, url: HLS } } },
    blocks: [{
      type: 'story_pin_video_block',
      video_data: { video_list: {
        V_720P: { V_720P: rendition,
          V_HLSV4: { ...rendition, url: HLS } },
        V_HLSV4: { V_720P: rendition,
          V_HLSV4: { ...rendition, url: HLS } },
      } },
      video: { video_list: { V_720P: rendition,
        V_HLSV4: { ...rendition, url: HLS } } },
    }],
  }] },
}] })

test('pinterest story pin analyse returns the video, not only the cover', async () => {
  const real = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).includes('widgets.pinterest.com')) {
      return new Response(widgetBody,
        { headers: { 'content-type': 'application/json' } })
    }
    return new Response('<html></html>', { status: 200 })
  }
  try {
    const res = await handleApi(
      new Request('https://vidoza-web.pages.dev/api/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json',
          'cf-connecting-ip': '203.0.113.62' },
        body: JSON.stringify({
          url: `https://www.pinterest.com/pin/${PIN}/` }),
      }), { ...env }, {})
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    assert.equal(body.platform, 'pinterest')
    assert.equal(body.items[0].isVideo, true, JSON.stringify(body.items))
    const labels = body.items[0].variants.map((v) => v.label)
    assert.deepEqual(labels, ['720w', '540w', '360w', '240w'])
    assert.ok(JSON.stringify(body.items[0]).includes('f76bac6d'))
    assert.ok(!JSON.stringify(body).includes('.m3u8'))
    // Cover stays available as a separate image item.
    assert.equal(body.items.at(-1).isVideo, false)
    assert.equal(body.durationSeconds, 12)
  } finally { globalThis.fetch = real }
})
