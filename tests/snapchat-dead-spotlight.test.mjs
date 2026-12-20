// Snapchat dead Spotlight media: proven 2026-12-20 on
// snapchat.com/t/fHFx3Gvc — profile page lists Spotlight videos whose
// SpotlightSharing rendition answers 404 on cf-st.sc-cdn.net, so
// analysis offered items whose download failed 502, and posterUrl
// thumbnails were shifted by one when a story item came first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleApi } from '../worker-api.js'

const env = {
  DOWNLOAD_SIGNING_SECRET: 'local-test-secret-local-test-secret-0123456789',
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
  VIDOZA_PRODUCTION_D1_DATABASE_ID: '22222222-2222-4222-8222-222222222222',
}
let ipSeq = 0
const analyseReq = (url) => new Request('https://vidoza-web.pages.dev/api/analyse', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': `10.8.0.${++ipSeq}` },
  body: JSON.stringify({ url }),
})
async function withFetch(mock, fn) {
  const real = globalThis.fetch
  globalThis.fetch = mock
  try { return await fn() } finally { globalThis.fetch = real }
}

const DEAD = 'https://cf-st.sc-cdn.net/d/dead.27.IRZXSOY?mo=x'
const ALIVE = 'https://cf-st.sc-cdn.net/j/alive.27.IRZXSOY?mo=y'
const STORY_IMG = 'https://cf-st.sc-cdn.net/d/story.400.IRZXSOY?mo=z'

test('profile: dead spotlight dropped, posters stay with their video', async () => {
  const page = '<html><span data-testid="user-profile-handle">@someone</span>' +
    `{"kind":"image","src":"${STORY_IMG}"}` +
    `{"videoUrl":"${DEAD}","posterUrl":"https://cf-st.sc-cdn.net/d/dead.256.IRZXSOY?mo=p1"}` +
    `{"videoUrl":"${ALIVE}","posterUrl":"https://cf-st.sc-cdn.net/d/alive.256.IRZXSOY?mo=p2"}` +
    '</html>'
  const res = await withFetch(async (url, opts) => {
    if (opts?.method === 'HEAD') {
      return new Response(null, { status: String(url).includes('/dead.') ? 404 : 200 })
    }
    return new Response(page, { status: 200 })
  }, () => handleApi(analyseReq('https://www.snapchat.com/@someone'), { ...env }, {}))
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.items.length, 2)
  assert.equal(body.items[0].isVideo, false)
  assert.equal(body.items[0].thumbnailUrl, STORY_IMG)
  assert.equal(body.items[1].variants[0].url, ALIVE)
  assert.ok(body.items[1].thumbnailUrl.includes('/alive.256.'))
})

test('spotlight: dead media is an honest 422, not a broken item', async () => {
  const page = '<html>{"rawSnapId":"abc123","videoUrl":"' + DEAD +
    '","posterUrl":"https://cf-st.sc-cdn.net/d/dead.256.IRZXSOY?mo=p1",' +
    '"postingUsername":"someone","caption":"$undefined"}</html>'
  const res = await withFetch(async (url, opts) => {
    if (opts?.method === 'HEAD') return new Response(null, { status: 404 })
    return new Response(page, { status: 200 })
  }, () => handleApi(
    analyseReq('https://www.snapchat.com/spotlight/abc123'), { ...env }, {}))
  assert.equal(res.status, 422)
  assert.equal((await res.json()).diagnostic.code, 'content_deleted')
})
