// Test ad slots: built-in «إعلان تجريبي» creative, on by default in
// both slots until the owner saves his own settings. No external ad
// network, tracking or clicks. Also guards the /api/ads + /ads.txt
// routing allowlist (missing entries made both 404 live).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { handleApi, __reliabilityTest as R } from '../worker-api.js'
import { makeAttestation } from './d1-attestation-fixture.mjs'

function fakeD1() {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('CREATE TABLE schema_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER)')
  sqlite.prepare("INSERT INTO schema_meta VALUES ('d1_identity_attestation', ?, 0)")
    .run(JSON.stringify(makeAttestation('preview','11111111-1111-4111-8111-111111111111')))
  const wrap = (sql, args) => ({
    async run() { sqlite.prepare(sql).run(...args); return {} },
    async first() { return sqlite.prepare(sql).get(...args) ?? null },
    async all() { return { results: sqlite.prepare(sql).all(...args) } },
  })
  return { sqlite, prepare(sql) {
    return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) } } }
}
function freshEnv() {
  R.resetSchemaCache()
  return { CONTENT_DB: fakeD1(), VIDOZA_ENVIRONMENT: 'preview',
    CF_PAGES_BRANCH: 'feature-x',
    VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
    VIDOZA_PRODUCTION_D1_DATABASE_ID: '22222222-2222-4222-8222-222222222222',
    VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
    DOWNLOAD_SIGNING_SECRET: 'local-test-secret-local-test-secret-0123456789' }
}
const getAds = async (env) => {
  const res = await handleApi(
    new Request('https://vidoza-web.pages.dev/api/ads'), env, {})
  assert.ok(res, '/api/ads must be routed, not fall through to 404')
  assert.equal(res.status, 200)
  return (await res.json()).slots
}

test('test ads: both slots on by default with the built-in creative', async () => {
  const slots = await getAds(freshEnv())
  assert.deepEqual(Object.keys(slots).sort(),
    ['below-tool', 'between-sections'])
  for (const slot of Object.values(slots)) {
    assert.equal(slot.enabled, true)
    assert.equal(slot.source, 'test')
    assert.equal(slot.publisherId, '')
    assert.equal(slot.code, '')
  }
})

test('test ads: saved owner settings win (disable / replace)', async () => {
  const env = freshEnv()
  await getAds(env) // creates schema
  const off = { 'below-tool': { enabled: false, source: 'test' },
    'between-sections': { enabled: true, source: 'image',
      imageUrl: 'https://example.com/ad.png',
      linkUrl: 'https://example.com/', alt: 'x' } }
  env.CONTENT_DB.sqlite.prepare(
    "INSERT OR REPLACE INTO db (k, v, exp) VALUES ('ads', ?, NULL)")
    .run(JSON.stringify(off))
  const slots = await getAds(env)
  assert.equal(slots['below-tool'], undefined)
  assert.equal(slots['between-sections'].source, 'image')
})

test('test ads: creative is internal, labelled, no external script', () => {
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  assert.match(app, /إعلان تجريبي/)
  assert.match(app, /slot\.source === 'test'/)
  const admin = fs.readFileSync(
    new URL('../public/admin.js', import.meta.url), 'utf8')
  assert.match(admin, /\['test', 'إعلان تجريبي \(داخلي\)'\]/)
  const privacy = fs.readFileSync(
    new URL('../public/page-content.js', import.meta.url), 'utf8')
  assert.match(privacy, /s\.source !== 'test'/)
})
