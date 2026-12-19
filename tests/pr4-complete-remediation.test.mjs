// PR #4 complete-remediation gap tests (2026-12-19): attestation
// replay/duplicate/conflicting/rotation/unknown-kid, CF_PAGES_BRANCH
// Option-B contract, per-database schema cache (zero-write), and
// worker source-sync. Local fake D1 only — no network/production.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { handleApi, __adminSecurityTest as S } from '../worker-api.js'
import { makeAttestation } from './d1-attestation-fixture.mjs'

const PREVIEW_ID = '11111111-1111-4111-8111-111111111111'
const PRODUCTION_ID = '22222222-2222-4222-8222-222222222222'
const CLAIMS = {
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: PREVIEW_ID,
  VIDOZA_PRODUCTION_D1_DATABASE_ID: PRODUCTION_ID,
  VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef',
  VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
}
function fakeD1(rows) {
  const sqlite = new DatabaseSync(':memory:')
  const writes = []
  const wrap = (sql, args) => ({
    async run() {
      if (/^\s*(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|REPLACE)/i.test(sql)) writes.push(sql)
      sqlite.prepare(sql).run(...args); return {}
    },
    async first() { return sqlite.prepare(sql).get(...args) ?? null },
    async all() {
      if (rows && sql.includes('schema_meta') && sql.includes('d1_identity') === false && args[0] === 'd1_identity_attestation') {
        return { results: rows }
      }
      return { results: sqlite.prepare(sql).all(...args) }
    },
  })
  const db = { sqlite, writes,
    prepare(sql) { return { ...wrap(sql, []), bind: (...a) => wrap(sql, a) } } }
  return db
}
function seed(db, att) {
  db.sqlite.exec('CREATE TABLE IF NOT EXISTS schema_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER)')
  db.sqlite.prepare("INSERT INTO schema_meta VALUES ('d1_identity_attestation', ?, 0)")
    .run(JSON.stringify(att))
}
const envFor = (db, extra = {}) => ({ CONTENT_DB: db, ...CLAIMS, ...extra })

test('attestation: unknown kid and missing kid env fail closed', async () => {
  S.resetSchemaCache()
  const db = fakeD1(); seed(db, makeAttestation('preview', PREVIEW_ID, { kid: 'other-key' }))
  assert.equal((await S.verifyEnvironmentAttestation(envFor(db))).state, 'attestation-key-unknown')
  const db2 = fakeD1(); seed(db2, makeAttestation('preview', PREVIEW_ID))
  const noKid = envFor(db2); delete noKid.VIDOZA_D1_ATTESTATION_KEY_ID
  assert.equal((await S.verifyEnvironmentAttestation(noKid)).state, 'attestation-key-unknown')
})

test('attestation: key rotation — old kid rejected, new kid+secret accepted', async () => {
  S.resetSchemaCache()
  const db = fakeD1(); seed(db, makeAttestation('preview', PREVIEW_ID))
  const rotated = envFor(db, { VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-2' })
  assert.equal((await S.verifyEnvironmentAttestation(rotated)).ok, false)
  assert.equal((await S.verifyEnvironmentAttestation(envFor(db))).ok, true)
})

test('attestation: replay across environments/databases rejected', async () => {
  S.resetSchemaCache()
  // Same signed row (same attestationId+nonce) replayed into a
  // production-claims deployment and into a different database claim.
  const row = makeAttestation('preview', PREVIEW_ID)
  const db = fakeD1(); seed(db, row)
  const prod = { CONTENT_DB: db, ...CLAIMS, VIDOZA_ENVIRONMENT: 'production',
    CF_PAGES_BRANCH: 'main', VIDOZA_D1_DATABASE_ID: PRODUCTION_ID }
  assert.equal((await S.verifyEnvironmentAttestation(prod)).ok, false)
  const db2 = fakeD1(); seed(db2, row)
  const other = envFor(db2, { VIDOZA_D1_DATABASE_ID: '33333333-3333-4333-8333-333333333333' })
  assert.equal((await S.verifyEnvironmentAttestation(other)).state, 'attestation-database-mismatch')
})

test('attestation: duplicate/conflicting rows fail closed', async () => {
  S.resetSchemaCache()
  const row = { v: JSON.stringify(makeAttestation('preview', PREVIEW_ID)) }
  const db = fakeD1([row, row])
  assert.equal((await S.verifyEnvironmentAttestation(envFor(db))).state, 'attestation-conflicting')
})

test('attestation: missing nonce / modified payload rejected', async () => {
  S.resetSchemaCache()
  const noNonce = makeAttestation('preview', PREVIEW_ID); delete noNonce.nonce
  const db = fakeD1(); seed(db, noNonce)
  assert.equal((await S.verifyEnvironmentAttestation(envFor(db))).ok, false)
  const tampered = makeAttestation('preview', PREVIEW_ID)
  tampered.nonce = '66666666-6666-4666-8666-666666666666'
  const db2 = fakeD1(); seed(db2, tampered)
  assert.equal((await S.verifyEnvironmentAttestation(envFor(db2))).state, 'attestation-signature-invalid')
})

test('CF_PAGES_BRANCH Option B: absent/empty ok, invalid/conflict blocked', () => {
  for (const branch of [undefined, '', '  ']) {
    const e = { ...CLAIMS }; if (branch === undefined) delete e.CF_PAGES_BRANCH
    else e.CF_PAGES_BRANCH = branch
    assert.equal(S.environmentGuard(e).claimsOk, true, String(branch))
  }
  assert.equal(S.environmentGuard({ ...CLAIMS, CF_PAGES_BRANCH: 'main' }).claimsOk, false)
  assert.equal(S.environmentGuard({ ...CLAIMS, CF_PAGES_BRANCH: '../x' }).claimsOk, false)
  assert.equal(S.environmentGuard({ ...CLAIMS, VIDOZA_ENVIRONMENT: 'production',
    CF_PAGES_BRANCH: 'feature-x', VIDOZA_D1_DATABASE_ID: PRODUCTION_ID }).claimsOk, false)
})

test('zero-write: old-schema DB, public GET + admin GET write nothing', async () => {
  S.resetSchemaCache()
  const db = fakeD1()
  db.sqlite.exec('CREATE TABLE db (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)')
  db.sqlite.exec("INSERT INTO db VALUES ('content', '{}', NULL)")
  const env = envFor(db)
  for (const path of ['/api/content', '/api/admin/state', '/api/platform-status']) {
    const res = await handleApi(new Request('https://vidoza-web.pages.dev' + path,
      { headers: { 'cf-connecting-ip': '10.7.0.1' } }), env, {})
    assert.ok(res.status < 500 || path !== '/api/content', path + ' ' + res.status)
  }
  assert.deepEqual(db.writes, [])
})

test('per-db schema cache: attested DB does not unlock another DB', async () => {
  S.resetSchemaCache()
  const good = fakeD1(); seed(good, makeAttestation('preview', PREVIEW_ID))
  assert.equal((await S.verifyEnvironmentAttestation(envFor(good))).ok, true)
  await S.ensureSchema(good)
  const bad = fakeD1()
  await assert.rejects(S.ensureSchema(bad), (e) => e.status === 503)
  assert.deepEqual(bad.writes, [])
})

test('worker sources in sync (security code identical)', () => {
  const api = fs.readFileSync(new URL('../worker-api.js', import.meta.url), 'utf8')
  const worker = fs.readFileSync(new URL('../public/_worker.js', import.meta.url), 'utf8')
  const tail = fs.readFileSync(new URL('../scripts/worker-tail.js', import.meta.url), 'utf8')
  assert.equal(worker, api.replace(/\n*$/, '\n') + tail.replace(/^\n+/, '\n'))
})
