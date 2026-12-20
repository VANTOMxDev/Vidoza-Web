// Pinterest originals fallback: proven 2026-12-20 on
// pin.it/2cQTvzoc0 — /originals/ returns Akamai 403 while /1200x/
// serves the same image. Download must fall back down the ladder.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleApi, __securityTest as T } from '../worker-api.js'

const env = {
  DOWNLOAD_SIGNING_SECRET: 'local-test-secret-local-test-secret-0123456789',
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
  VIDOZA_PRODUCTION_D1_DATABASE_ID: '22222222-2222-4222-8222-222222222222',
}
const ORIG = 'https://i.pinimg.com/originals/46/92/15/469215ba78d937df15516409e9aa8305.jpg'

test('pinterest download falls back originals -> 1200x on 403', async () => {
  const sig = await T.signDownloadUrl(env, 'pinterest', ORIG)
  const q = new URLSearchParams({ u: ORIG, platform: 'pinterest', name: 'pin.jpg', sig })
  const seen = []
  const real = globalThis.fetch
  globalThis.fetch = async (url) => {
    seen.push(String(url))
    if (String(url).includes('/originals/')) return new Response('x', { status: 403 })
    return new Response(new Uint8Array([255, 216, 255]), {
      headers: { 'content-type': 'image/jpeg', 'content-length': '3' } })
  }
  try {
    const res = await handleApi(
      new Request(`https://vidoza-web.pages.dev/api/download?${q}`,
        { headers: { 'cf-connecting-ip': '203.0.113.60' } }), { ...env }, {})
    assert.equal(res.status, 200)
    assert.equal(seen.length, 2)
    assert.ok(seen[1].includes('/1200x/'))
  } finally { globalThis.fetch = real }
})
