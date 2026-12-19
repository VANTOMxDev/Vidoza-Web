// Preview/Production D1 isolation via deployment-time attestation
// (2026-12-19). Regression for the claim-only guard hole: env UUIDs
// are operator-typed claims, and the runtime D1 binding exposes no
// trustworthy database id (documented D1Database surface is
// prepare/batch/exec/dump/withSession only), so a preview whose
// CONTENT_DB actually pointed at production passed whenever its
// env vars *said* preview. Proof now comes from an attestation row
// seeded out-of-band inside the physical database itself.
// Local fake D1 (node:sqlite) only — no network, no production.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import {
  handleApi, __adminSecurityTest as S, __reliabilityTest as R,
} from '../worker-api.js'
import { makeAttestation } from './d1-attestation-fixture.mjs'

const PREVIEW_ID = '11111111-1111-4111-8111-111111111111'
const PRODUCTION_ID = '22222222-2222-4222-8222-222222222222'
const OTHER_ID = '33333333-3333-4333-8333-333333333333'
const ATTEST_SECRET = 'test-attestation-secret-0123456789abcdef'

const PREVIEW_CLAIMS = {
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: PREVIEW_ID,
  VIDOZA_PRODUCTION_D1_DATABASE_ID: PRODUCTION_ID,
  VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
}
const PRODUCTION_CLAIMS = {
  VIDOZA_ENVIRONMENT: 'production', CF_PAGES_BRANCH: 'main',
  VIDOZA_D1_DATABASE_ID: PRODUCTION_ID,
  VIDOZA_PRODUCTION_D1_DATABASE_ID: PRODUCTION_ID,
  VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
}

function fakeD1() {
  const sqlite = new DatabaseSync(':memory:')
  const wrap = (sql, args) => ({
    async run() { sqlite.prepare(sql).run(...args); return {} },
    async first() { return sqlite.prepare(sql).get(...args) ?? null },
    async all() { return { results: sqlite.prepare(sql).all(...args) } },
  })
  return {
    sqlite,
    prepare(sql) {
      return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) }
    },
  }
}

/** Seed attestation exactly as provisioning would out-of-band.
 *  `value` may be an object or a raw string (invalid-row cases). */
function seedAttestation(db, value) {
  db.sqlite.exec('CREATE TABLE IF NOT EXISTS schema_meta ' +
    '(k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER)')
  db.sqlite.prepare('INSERT INTO schema_meta (k, v, updated_at) ' +
    "VALUES ('d1_identity_attestation', ?, 0) " +
    'ON CONFLICT(k) DO UPDATE SET v = excluded.v')
    .run(typeof value === 'string' ? value : JSON.stringify(value))
}
const att = makeAttestation

function freshEnv(claims, attestation) {
  R.resetSchemaCache()
  const db = fakeD1()
  if (attestation !== undefined) seedAttestation(db, attestation)
  return { db, env: { CONTENT_DB: db, ...claims } }
}
let ipSeq = 0
const req = (pathname, { method = 'GET', body, cookie, csrf } = {}) => {
  const headers = { 'cf-connecting-ip': `10.9.0.${++ipSeq}` }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (cookie) headers.cookie = cookie
  if (csrf) headers['x-csrf-token'] = csrf
  return new Request('https://vidoza-web.pages.dev' + pathname, {
    method, headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
}
const tables = (db) => db.sqlite.prepare(
  "SELECT name FROM sqlite_master WHERE type='table'")
  .all().map((r) => r.name)
const storeKeys = (db) => tables(db).includes('db')
  ? db.sqlite.prepare('SELECT k FROM db ORDER BY k').all().map((r) => r.k)
  : []

test('claims alone never pass: perfect env, no attestation row', async () => {
  // No schema_meta at all, then schema_meta without the row.
  for (const seed of [undefined, null]) {
    const { db, env } = freshEnv(PREVIEW_CLAIMS, seed === null
      ? undefined : seed)
    if (seed === null) {
      db.sqlite.exec('CREATE TABLE schema_meta ' +
        '(k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER)')
    }
    const claims = R.environmentGuard(env)
    assert.equal(claims.claimsOk, true)
    assert.equal(claims.ok, false)
    const v = await R.verifyEnvironmentAttestation(env)
    assert.equal(v.state, 'attestation-missing')
    assert.equal(v.ok, false)
    assert.equal(await R.d1WritesAllowed(env), false)
    // Admin setup (first write a fresh deployment would make) is
    // refused and writes nothing.
    const res = await handleApi(req('/api/admin/setup', {
      method: 'POST', body: { password: 'test-passphrase-123' },
    }), env, {})
    assert.equal(res.status, 503)
    assert.equal((await res.json()).errorCode, 'configuration_error')
    assert.deepEqual(storeKeys(db), [])
  }
})

test('KEY REGRESSION: preview claims bound to production-attested DB', async () => {
  // The exact hole: env says preview + preview UUID, but the bound
  // database is production's (its attestation says so).
  const { db, env } = freshEnv(PREVIEW_CLAIMS,
    att('production', PRODUCTION_ID))
  const v = await R.verifyEnvironmentAttestation(env)
  assert.equal(v.state, 'attestation-environment-mismatch')
  assert.equal(v.ok, false)
  const res = await handleApi(req('/api/admin/setup', {
    method: 'POST', body: { password: 'test-passphrase-123' },
  }), env, {})
  assert.equal(res.status, 503)
  const text = await res.text()
  assert.ok(!text.includes(PREVIEW_ID) && !text.includes(PRODUCTION_ID),
    text)
  assert.deepEqual(storeKeys(db), [], 'nothing written to production DB')

  // Mirror image: production claims, preview-attested database.
  const mirror = freshEnv(PRODUCTION_CLAIMS, att('preview', PREVIEW_ID))
  assert.equal(
    (await R.verifyEnvironmentAttestation(mirror.env)).state,
    'attestation-environment-mismatch')
  // Same role, wrong database id.
  const wrongId = freshEnv(PREVIEW_CLAIMS, att('preview', OTHER_ID))
  assert.equal(
    (await R.verifyEnvironmentAttestation(wrongId.env)).state,
    'attestation-database-mismatch')
})

test('invalid attestation rows fail closed', async () => {
  for (const bad of [
    'not json', '{"v":2,"environment":"preview","databaseId":"' +
      PREVIEW_ID + '"}',
    att('staging', PREVIEW_ID), att('preview', 'not-a-uuid'),
    att('preview', PREVIEW_ID, { sig: 'xyz' }), '[]', '{}',
  ]) {
    const { env } = freshEnv(PREVIEW_CLAIMS, bad)
    const v = await R.verifyEnvironmentAttestation(env)
    assert.equal(v.state, 'attestation-invalid', JSON.stringify(bad))
    assert.equal(v.ok, false)
  }
  // Binding missing entirely.
  assert.equal((await R.verifyEnvironmentAttestation(
    { ...PREVIEW_CLAIMS })).state, 'd1-binding-missing')
})

test('signed attestation: verify, tamper, and no-downgrade rules', async () => {
  const signed = att('preview', PREVIEW_ID)
  const okEnv = freshEnv(
    { ...PREVIEW_CLAIMS, VIDOZA_D1_ATTESTATION_SECRET: ATTEST_SECRET },
    signed)
  const ok = await R.verifyEnvironmentAttestation(okEnv.env)
  assert.equal(ok.state, 'ok')
  assert.equal(ok.signed, true)

  // Tampered signature.
  const tampered = freshEnv(
    { ...PREVIEW_CLAIMS, VIDOZA_D1_ATTESTATION_SECRET: ATTEST_SECRET },
    att('preview', PREVIEW_ID, { sig: '0'.repeat(64) }))
  assert.equal((await R.verifyEnvironmentAttestation(tampered.env)).state,
    'attestation-signature-invalid')
  const unsigned = freshEnv(PREVIEW_CLAIMS,
    { v: 1, environment: 'preview', databaseId: PREVIEW_ID })
  assert.equal((await R.verifyEnvironmentAttestation(unsigned.env)).state,
    'attestation-invalid')
  const noSecret = freshEnv(
    { ...PREVIEW_CLAIMS, VIDOZA_D1_ATTESTATION_SECRET: undefined }, signed)
  assert.equal((await R.verifyEnvironmentAttestation(noSecret.env)).state,
    'attestation-secret-required')
  const expired = freshEnv(PREVIEW_CLAIMS, att('preview', PREVIEW_ID,
    { issuedAt: Date.now()-40*24*3600_000, expiresAt: Date.now()-1000 }))
  assert.equal((await R.verifyEnvironmentAttestation(expired.env)).state,
    'attestation-expired')
  // Short secret is a configuration error, value never leaked.
  const short = freshEnv(
    { ...PREVIEW_CLAIMS, VIDOZA_D1_ATTESTATION_SECRET: 'short' }, signed)
  const sv = await R.verifyEnvironmentAttestation(short.env)
  assert.equal(sv.state, 'attestation-secret-required')
  assert.deepEqual(sv.invalid, ['VIDOZA_D1_ATTESTATION_SECRET'])
  assert.ok(!JSON.stringify(sv).includes('short'))
})

test('branch claim: absent ok with attestation, conflict still blocks', async () => {
  const noBranch = freshEnv(
    { ...PREVIEW_CLAIMS, CF_PAGES_BRANCH: undefined },
    att('preview', PREVIEW_ID))
  assert.equal((await R.verifyEnvironmentAttestation(noBranch.env)).ok,
    true)
  const conflict = freshEnv(
    { ...PREVIEW_CLAIMS, CF_PAGES_BRANCH: 'main' },
    att('preview', PREVIEW_ID))
  assert.equal((await R.verifyEnvironmentAttestation(conflict.env)).state,
    'conflict')
})

test('public reads + logout work; mutations refused under misbind', async () => {
  // Establish a session on a correctly attested preview DB...
  const { db, env } = freshEnv(PREVIEW_CLAIMS,
    att('preview', PREVIEW_ID))
  const setup = await handleApi(req('/api/admin/setup', {
    method: 'POST', body: { password: 'test-passphrase-123' },
  }), env, {})
  assert.equal(setup.status, 200)
  const pair = (setup.headers.get('set-cookie') || '').split(';')[0]
  const { csrf } = await setup.json()
  // ...then the deployment is re-pointed at production (attestation
  // now reads production) while env claims still say preview.
  seedAttestation(db, att('production', PRODUCTION_ID))
  R.resetSchemaCache()
  const pub = await handleApi(req('/api/content'), env, {})
  assert.equal(pub.status, 200)
  const mutation = await handleApi(req('/api/admin/login', {
    method: 'POST', body: { password: 'test-passphrase-123' },
  }), env, {})
  assert.equal(mutation.status, 503)
  const out = await handleApi(req('/api/admin/logout',
    { method: 'POST', cookie: pair, csrf, body: {} }), env, {})
  assert.equal(out.status, 200, 'logout always works')
})

test('best-effort public writes pause when unattested/misbound', async () => {
  const crash = {
    versionCode: 58, androidSdk: 34, deviceModel: 'Pixel',
    exceptionClass: 'java.lang.IllegalStateException',
    message: 'boom', frames: ['com.vantom.vidoza.Main.onCreate'],
    timestampMs: Date.now(),
  }
  for (const attestation of [undefined,
    att('production', PRODUCTION_ID)]) {
    const { db, env } = freshEnv(PREVIEW_CLAIMS, attestation)
    // Stats + durable rate-limit counters: skipped, no tables made.
    await R.recordStat(env, null, 'instagram', 'analyse', true,
      undefined, 'web', { latencyMs: 10 })
    const appStats = await handleApi(req('/api/app-stats', {
      method: 'POST',
      body: { platform: 'instagram', kind: 'analyse', ok: true },
    }), env, {})
    assert.equal(appStats.status, 200, 'public response unaffected')
    assert.ok(!tables(db).includes('stats_daily'))
    assert.ok(!tables(db).includes('rate_limits'))
    // Crash report: public write, fails closed, nothing stored.
    const res = await handleApi(req('/api/crash-report',
      { method: 'POST', body: crash }), env, {})
    assert.equal(res.status, 503)
    assert.ok(!tables(db).includes('crash_reports'))
  }
  // Correctly attested preview: the same writes land.
  const { db, env } = freshEnv(PREVIEW_CLAIMS,
    att('preview', PREVIEW_ID))
  await R.recordStat(env, null, 'instagram', 'analyse', true,
    undefined, 'web', { latencyMs: 10 })
  assert.equal(db.sqlite.prepare(
    'SELECT analyses FROM stats_daily').get().analyses, 1)
  const res = await handleApi(req('/api/crash-report',
    { method: 'POST', body: crash }), env, {})
  assert.equal(res.status, 200)
  assert.equal(db.sqlite.prepare(
    'SELECT COUNT(*) AS n FROM crash_reports').get().n, 1)
})

test('attested production login passes; error text leaks no IDs', async () => {
  const { env } = freshEnv(PRODUCTION_CLAIMS,
    att('production', PRODUCTION_ID))
  const setup = await handleApi(req('/api/admin/setup', {
    method: 'POST', body: { password: 'test-passphrase-123' },
  }), env, {})
  assert.equal(setup.status, 200)
  await assert.rejects(
    () => S.assertEnvironmentGuard(
      { ...PREVIEW_CLAIMS, CONTENT_DB: env.CONTENT_DB }),
    (e) => e.status === 503 &&
      !e.message.includes(PREVIEW_ID) &&
      !e.message.includes(PRODUCTION_ID) &&
      e.message.includes('attestation-environment-mismatch'))
})

test('ZERO-WRITE: recorder proves no mutation before proof', async () => {
  // Instrumented binding recording every SQL statement; rejection
  // paths (admin mutation, crash report, public GET schema DDL)
  // must issue zero INSERT/UPDATE/DELETE/CREATE/ALTER/DROP.
  const writes = []
  const { db, env } = freshEnv(PREVIEW_CLAIMS,
    att('production', PRODUCTION_ID)) // cloned/misbound production
  const orig = db.prepare.bind(db)
  db.prepare = (sql) => {
    if (/^\s*(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|REPLACE)/i.test(sql)) writes.push(sql)
    return orig(sql)
  }
  env.CONTENT_DB = db
  for (const [path, opts] of [
    ['/api/admin/setup', { method: 'POST', body: { password: 'test-passphrase-123' } }],
    ['/api/admin/login', { method: 'POST', body: { password: 'x'.repeat(12) } }],
    ['/api/content', {}],
    ['/api/app-announcement', {}],
    ['/api/platform-status', {}],
  ]) {
    const res = await handleApi(req(path, opts), env, {})
    assert.ok([200, 503].includes(res.status), path + ' ' + res.status)
  }
  assert.deepEqual(writes, [], 'no D1 mutation before identity proof')
})
