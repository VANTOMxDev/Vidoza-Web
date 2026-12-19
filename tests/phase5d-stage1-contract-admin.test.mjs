// Phase 5D Stage 1 (local only): Website Contract & Admin Remediation.
// Independent verification + proven-gap fixes on top of the published
// SEO batch: admin minlength 12 unified (HTML + JS + server), API
// error contract (errorCode/requestId/retryable/retryAfterSeconds),
// 405 vs 404 on known paths, Allow header, and X-Request-Id on every
// API success/error response including non-JSON ones.
import { test } from 'node:test'
import { makeAttestation } from './d1-attestation-fixture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { handleApi, __reliabilityTest as R } from '../worker-api.js'

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

// Phase 01: admin mutations need a valid isolated preview identity.
const VALID_PREVIEW_ENV = {
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
  VIDOZA_PRODUCTION_D1_DATABASE_ID: '22222222-2222-4222-8222-222222222222',
  VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
}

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
  return { sqlite, prepare(sql) {
    return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) } } }
}
let ipSeq = 0
const req = (path, method = 'GET', body) => new Request(
  'https://vidoza-web.pages.dev' + path,
  { method, headers: { 'cf-connecting-ip': '10.30.0.' + (++ipSeq) }, body })
async function dbEnv() {
  R.resetSchemaCache()
  const env = { CONTENT_DB: fakeD1(), ...VALID_PREVIEW_ENV }
  const warm = await handleApi(req('/api/ads'), env, {})
  assert.equal(warm.status, 200)
  return env
}
async function assertContract(res, status, errorCode, retryable) {
  assert.equal(res.status, status)
  const body = await res.json()
  assert.equal(typeof body.errorAr, 'string')
  assert.ok(body.errorAr.length > 0)
  assert.equal(body.errorCode, errorCode)
  assert.equal(body.retryable, retryable)
  assert.equal(typeof body.requestId, 'string')
  assert.ok(body.requestId.length >= 8)
  // Header and body carry the same id.
  assert.equal(res.headers.get('x-request-id'), body.requestId)
  return body
}

test('admin minlength 12 unified: 4 new-password fields, JS + server agree', () => {
  const admin = read('public/admin.html')
  const inputs = [...admin.matchAll(/<input type="password" id="([^"]+)"([^>]*)\/>/g)]
    .map((m) => ({ id: m[1], attrs: m[2] }))
  assert.equal(inputs.length, 6)
  for (const { id, attrs } of inputs) {
    if (attrs.includes('autocomplete="new-password"')) {
      assert.match(attrs, /minlength="12"/, `${id} new-password requires 12`)
    } else {
      // login / current-password: no minlength, so an existing
      // shorter password keeps working until it is changed.
      assert.doesNotMatch(attrs, /minlength/, `${id} current-password unrestricted`)
    }
  }
  assert.doesNotMatch(admin, /minlength="8"/)
  const js = read('public/admin.js')
  // Both client flows enforce 12 before submit (setup + change).
  assert.equal((js.match(/\.length < 12/g) || []).length, 2)
  assert.match(read('worker-api.js'), /const PASSWORD_MIN_LENGTH = 12/)
})

test('known admin paths with wrong method -> 405 method_not_allowed + Allow', async () => {
  const env = await dbEnv()
  const cases = [
    ['/api/admin/content', 'PUT', 'GET, POST, OPTIONS'],
    ['/api/admin/app-announcement', 'DELETE', 'GET, POST, OPTIONS'],
    ['/api/admin/ads', 'PUT', 'GET, POST, OPTIONS'],
    ['/api/admin/seo', 'DELETE', 'GET, POST, OPTIONS'],
    ['/api/admin/maintenance', 'PUT', 'GET, POST, OPTIONS'],
    ['/api/admin/diagnostics', 'PUT', 'GET, POST, OPTIONS'],
    ['/api/admin/alerts', 'POST', 'GET, OPTIONS'],
    ['/api/admin/crash-reports', 'POST', 'GET, OPTIONS'],
    ['/api/admin/alerts/action', 'GET', 'POST, OPTIONS'],
    ['/api/admin/alerts/config', 'GET', 'POST, OPTIONS'],
    ['/api/admin/export', 'GET', 'POST, OPTIONS'],
    ['/api/admin/import', 'GET', 'POST, OPTIONS'],
    ['/ads.txt', 'POST', 'GET, HEAD, OPTIONS'],
    ['/api/admin/state', 'POST', 'GET, OPTIONS'],
    ['/api/analyse', 'GET', 'POST, OPTIONS'],
    ['/api/latest-app', 'POST', 'GET, HEAD, OPTIONS'],
    ['/api/content', 'POST', 'GET, HEAD, OPTIONS'],
    ['/api/ads', 'POST', 'GET, HEAD, OPTIONS'],
  ]
  for (const [path, method, allow] of cases) {
    const res = await handleApi(req(path, method), env, {})
    await assertContract(res, 405, 'method_not_allowed', false)
    assert.equal(res.headers.get('allow'), allow, `${method} ${path} Allow`)
  }
})

test('unknown paths stay 404 not_found retryable=false', async () => {
  const env = await dbEnv()
  await assertContract(
    await handleApi(req('/api/admin/unknown'), env, {}),
    404, 'not_found', false)
  await assertContract(
    await handleApi(req('/api/nope'), env, {}), 404, 'not_found', false)
  await assertContract(
    await handleApi(req('/api/nope', 'POST', '{}'), env, {}),
    404, 'not_found', false)
  // ads.txt unpublished is a genuine not_found, not a method error.
  await assertContract(
    await handleApi(req('/ads.txt'), env, {}), 404, 'not_found', false)
})

test('configuration_error keeps its code on non-media paths, retryable=false', async () => {
  // No D1 bound: admin/public paths that need storage.
  await assertContract(
    await handleApi(req('/api/admin/state'), {}, {}),
    503, 'configuration_error', false)
  await assertContract(
    await handleApi(req('/api/ads'), {}, {}),
    503, 'configuration_error', false)
  // Preview/Production environment-guard conflict on an admin write.
  R.resetSchemaCache()
  const guardEnv = { CONTENT_DB: fakeD1(), ...VALID_PREVIEW_ENV,
    VIDOZA_ENVIRONMENT: 'production', CF_PAGES_BRANCH: 'preview' }
  await assertContract(
    await handleApi(req('/api/admin/login', 'POST', '{}'), guardEnv, {}),
    503, 'configuration_error', false)
})

test('X-Request-Id on non-JSON API successes: latest-app, OPTIONS, ads.txt', async () => {
  const env = await dbEnv()
  const latest = await handleApi(req('/api/latest-app', 'HEAD'), env, {})
  assert.equal(latest.status, 302)
  assert.ok(latest.headers.get('x-request-id'))
  const options = await handleApi(req('/api/analyse', 'OPTIONS'), env, {})
  assert.equal(options.status, 204)
  assert.ok(options.headers.get('x-request-id'))
  // Published ads.txt serves text with a request id; HEAD has no body.
  env.CONTENT_DB.sqlite.prepare(
    "INSERT OR REPLACE INTO db (k, v, exp) VALUES ('adsTxt', ?, NULL)")
    .run('example.com, pub-1, DIRECT\n')
  const adsTxt = await handleApi(req('/ads.txt'), env, {})
  assert.equal(adsTxt.status, 200)
  assert.ok(adsTxt.headers.get('x-request-id'))
  assert.match(await adsTxt.text(), /pub-1/)
  const adsHead = await handleApi(req('/ads.txt', 'HEAD'), env, {})
  assert.equal(adsHead.status, 200)
  assert.ok(adsHead.headers.get('x-request-id'))
  assert.equal(await adsHead.text(), '')
})

test('success JSON still carries X-Request-Id; error ids are unique', async () => {
  const env = await dbEnv()
  for (const [path, method, body] of [
    ['/api/content', 'GET'], ['/api/app-announcement', 'GET'],
    ['/api/platform-status', 'GET'], ['/api/ads', 'GET'],
    ['/api/app-stats', 'POST',
      JSON.stringify({ platform: 'youtube', kind: 'analyse', ok: true })],
  ]) {
    const res = await handleApi(req(path, method, body), env, {})
    assert.equal(res.status, 200, path)
    assert.ok(res.headers.get('x-request-id'), path)
  }
  const a = await (await handleApi(req('/api/nope'), env, {})).json()
  const b = await (await handleApi(req('/api/nope'), env, {})).json()
  assert.notEqual(a.requestId, b.requestId)
})

test('allowed-methods map covers every routed API path exactly', () => {
  const worker = read('worker-api.js')
  const routed = new Set(
    [...worker.matchAll(/pathname === '(\/(?:api|ads\.txt)[^']*)'/g)]
      .map((m) => m[1]))
  for (const path of routed) {
    if (path === '/api') continue // unknown-path prefix check, not a route
    assert.ok(R.API_ALLOWED_METHODS[path], `${path} in allowed-methods map`)
  }
  for (const [path, methods] of Object.entries(R.API_ALLOWED_METHODS)) {
    assert.ok(methods.length >= 1, path)
    for (const m of methods) assert.match(m, /^(GET|HEAD|POST)$/, path)
  }
})
