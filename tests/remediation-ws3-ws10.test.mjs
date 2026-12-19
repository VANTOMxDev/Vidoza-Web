// Comprehensive remediation WS3–WS10 (2026-12-18), local only:
// schema versioning + Preview/Production guard + encrypted backup/
// restore script guards, admin idle/rotation/cookie/password policy,
// unified error contract, API contract matrix, SEO/sitemap/robots,
// browser-fallback presence. Fake D1 (node:sqlite), no network, no
// production access. Lighthouse-100 surfaces (homepage HTML/CSS/JS)
// are deliberately untouched by this batch.
import { test } from 'node:test'
import { makeAttestation } from './d1-attestation-fixture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { DatabaseSync } from 'node:sqlite'
import crypto from 'node:crypto'
import {
  handleApi, handlePage,
  __adminSecurityTest as S, __reliabilityTest as R,
} from '../worker-api.js'

const execFileP = promisify(execFile)
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')
const root = new URL('..', import.meta.url).pathname

function fakeD1() {
  const sqlite = new DatabaseSync(':memory:')
  let prepares = 0
  const wrap = (sql, args) => ({
    async run() { sqlite.prepare(sql).run(...args); return {} },
    async first() { return sqlite.prepare(sql).get(...args) ?? null },
    async all() { return { results: sqlite.prepare(sql).all(...args) } },
  })
  return {
    sqlite,
    get prepares() { return prepares },
    prepare(sql) {
      prepares++
      return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) }
    },
  }
}
// Admin mutations fail closed without deployment-time attestation
// proof, so the default test env is an isolated preview (fake
// UUIDs; preview D1 != production D1) whose fake database carries
// the matching attestation row seeded by freshEnv(), as
// provisioning would out-of-band. Env claims alone never pass;
// tests for the guard itself override/remove fields explicitly.
const PREVIEW_D1_ID = '11111111-1111-4111-8111-111111111111'
const PRODUCTION_D1_ID = '22222222-2222-4222-8222-222222222222'
const VALID_PREVIEW = {
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: PREVIEW_D1_ID,
  VIDOZA_PRODUCTION_D1_DATABASE_ID: PRODUCTION_D1_ID,
  VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
}
const VALID_PRODUCTION = {
  VIDOZA_ENVIRONMENT: 'production', CF_PAGES_BRANCH: 'main',
  VIDOZA_D1_DATABASE_ID: PRODUCTION_D1_ID,
  VIDOZA_PRODUCTION_D1_DATABASE_ID: PRODUCTION_D1_ID,
  VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
}
function freshEnv(extra = {}) {
  R.resetSchemaCache()
  const db = fakeD1()
  const env = { CONTENT_DB: db, ...VALID_PREVIEW, ...extra }
  // Seed the attestation the effective claims describe (invalid
  // claims fall back to the preview identity; claim-level blocks
  // still fire first). Dedicated misbind cases live in
  // tests/d1-attestation-guard.test.mjs.
  const declared = ['production', 'preview'].includes(
    env.VIDOZA_ENVIRONMENT) ? env.VIDOZA_ENVIRONMENT : 'preview'
  const databaseId = /^[0-9a-f-]{36}$/i.test(
    env.VIDOZA_D1_DATABASE_ID || '')
    ? env.VIDOZA_D1_DATABASE_ID : PREVIEW_D1_ID
  db.sqlite.exec('CREATE TABLE IF NOT EXISTS schema_meta ' +
    '(k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER)')
  db.sqlite.prepare('INSERT INTO schema_meta (k, v, updated_at) ' +
    "VALUES ('d1_identity_attestation', ?, 0)")
    .run(JSON.stringify(makeAttestation(declared, databaseId)))
  return { db, env }
}
let ipSeq = 0
const nextIp = () => `10.7.0.${++ipSeq}`
function req(pathname, { method = 'GET', body, cookie, csrf, ip } = {}) {
  const headers = { 'cf-connecting-ip': ip || nextIp() }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (cookie) headers.cookie = cookie
  if (csrf) headers['x-csrf-token'] = csrf
  return new Request('https://vidoza-web.pages.dev' + pathname, {
    method, headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
}
async function seedAuth(db, password, iterations = 1000, env = null) {
  const salt = 'aabbccddeeff00112233445566778899'
  const auth = {
    salt,
    hash: await S.pbkdf2Hex(password, salt, iterations),
    iterations,
    sessionSecret: 'f'.repeat(64),
    createdAt: new Date().toISOString(),
  }
  const v = await S.verifyEnvironmentAttestation(
    env || { CONTENT_DB: db, ...VALID_PREVIEW })
  if (v.ok) await S.storePut(db, 'auth', JSON.stringify(auth))
  else { // blocked-claim fixture: direct sqlite seed only
    db.sqlite.exec('CREATE TABLE IF NOT EXISTS db (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)')
    db.sqlite.prepare("INSERT OR REPLACE INTO db VALUES ('auth', ?, NULL)")
      .run(JSON.stringify(auth))
  }
  return auth
}
const cookiePair = (res) =>
  (res.headers.get('set-cookie') || '').split(';')[0]

// --------------------------------------------------------------- WS3
test('WS3 schema: version recorded; cold-isolate fast path is 2 reads', async () => {
  const { db } = freshEnv()
  await S.verifyEnvironmentAttestation({ CONTENT_DB: db, ...VALID_PREVIEW }); await S.ensureSchema(db)
  const row = db.sqlite.prepare(
    "SELECT v FROM schema_meta WHERE k='schema_version'").get()
  assert.equal(Number(row.v), R.SCHEMA_VERSION)
  const tables = db.sqlite.prepare(
    "SELECT name FROM sqlite_master WHERE type='table'").all()
    .map((r) => r.name)
  for (const t of ['db', 'stats_daily', 'platform_status', 'alerts',
    'admin_changelog', 'crash_reports', 'schema_meta']) {
    assert.ok(tables.includes(t), t)
  }
  // Second isolate: version check only, no DDL storm.
  R.resetSchemaCache()
  const before = db.prepares
  await S.verifyEnvironmentAttestation({ CONTENT_DB: db, ...VALID_PREVIEW }); await S.ensureSchema(db)
  assert.equal(db.prepares - before, 2) // attestation probe + version read
})

test('WS3 schema: database newer than code fails closed 503', async () => {
  const { db } = freshEnv()
  await S.verifyEnvironmentAttestation({ CONTENT_DB: db, ...VALID_PREVIEW }); await S.ensureSchema(db)
  db.sqlite.prepare(
    "UPDATE schema_meta SET v=? WHERE k='schema_version'")
    .run(String(R.SCHEMA_VERSION + 1))
  R.resetSchemaCache()
  await assert.rejects(() => S.ensureSchema(db),
    (e) => e.status === 503)
})

test('WS3 env guard: claims never prove identity, attestation does', async () => {
  const g = (extra) => R.environmentGuard({ ...VALID_PREVIEW, ...extra })
  // Missing/unknown environment: no legacy unset pass any more.
  assert.equal(R.environmentGuard({}).state, 'unset')
  assert.equal(R.environmentGuard({}).ok, false)
  assert.equal(g({ VIDOZA_ENVIRONMENT: '' }).state, 'unset')
  assert.equal(g({ VIDOZA_ENVIRONMENT: undefined }).state, 'unset')
  assert.equal(g({ VIDOZA_ENVIRONMENT: 'prod' }).state, 'invalid')
  assert.equal(g({ VIDOZA_ENVIRONMENT: 'staging' }).state, 'invalid')
  // Branch is an optional claim (build-time signal, not runtime
  // proof): absent is claim-consistent but still unattested;
  // present-but-wrong still blocks at claim level.
  assert.equal(g({ CF_PAGES_BRANCH: undefined }).state,
    'claims-consistent-unattested')
  assert.equal(g({ CF_PAGES_BRANCH: '' }).state,
    'claims-consistent-unattested')
  assert.equal(g({ CF_PAGES_BRANCH: undefined }).ok, false)
  assert.equal(g({ CF_PAGES_BRANCH: 'bad branch!' }).state, 'invalid-branch')
  assert.equal(g({ CF_PAGES_BRANCH: '../main' }).state, 'invalid-branch')
  // Environment/branch conflict (whitespace cannot hide a value).
  assert.equal(g({ VIDOZA_ENVIRONMENT: 'production' }).state, 'conflict')
  assert.equal(g({ CF_PAGES_BRANCH: 'main' }).state, 'conflict')
  assert.equal(g({ VIDOZA_ENVIRONMENT: ' production ' }).state, 'conflict')
  // Missing/malformed D1 identity (names only, never values).
  const missingBound = g({ VIDOZA_D1_DATABASE_ID: undefined })
  assert.equal(missingBound.state, 'd1-identity-missing')
  assert.deepEqual(missingBound.missing, ['VIDOZA_D1_DATABASE_ID'])
  const missingProd = g({ VIDOZA_PRODUCTION_D1_DATABASE_ID: '' })
  assert.equal(missingProd.state, 'd1-identity-missing')
  assert.deepEqual(missingProd.missing, ['VIDOZA_PRODUCTION_D1_DATABASE_ID'])
  assert.equal(g({ VIDOZA_D1_DATABASE_ID: 'not-a-uuid' }).state,
    'd1-identity-invalid')
  assert.equal(g({ VIDOZA_PRODUCTION_D1_DATABASE_ID: 'xyz' }).state,
    'd1-identity-invalid')
  // Preview bound to production D1; production bound elsewhere.
  assert.equal(g({ VIDOZA_D1_DATABASE_ID: PRODUCTION_D1_ID }).state,
    'preview-bound-to-production-d1')
  assert.equal(R.environmentGuard(
    { ...VALID_PRODUCTION, VIDOZA_D1_DATABASE_ID: PREVIEW_D1_ID }).state,
    'production-d1-mismatch')
  // Consistent claims (UUID case-insensitive) are NOT proof:
  // ok stays false until the bound database attests.
  assert.equal(g({}).state, 'claims-consistent-unattested')
  assert.equal(g({}).claimsOk, true)
  assert.equal(g({}).ok, false)
  assert.equal(g({ VIDOZA_ENVIRONMENT: ' preview ',
    CF_PAGES_BRANCH: ' feature-x ' }).claimsOk, true)
  assert.equal(R.environmentGuard(VALID_PRODUCTION).claimsOk, true)
  assert.equal(R.environmentGuard({ ...VALID_PRODUCTION,
    VIDOZA_D1_DATABASE_ID: PRODUCTION_D1_ID.toUpperCase() }).claimsOk,
    true)
  // With the attestation row seeded in the bound (fake) database,
  // full verification passes for preview and production alike.
  for (const extra of [{}, VALID_PRODUCTION,
    { CF_PAGES_BRANCH: undefined }]) {
    const f = freshEnv(extra)
    const v = await R.verifyEnvironmentAttestation(f.env)
    assert.equal(v.state, 'ok', JSON.stringify(extra))
    assert.equal(v.ok, true)
    assert.equal(v.attested, true)
  }
  // Guard result never carries an ID value.
  for (const extra of [{}, { VIDOZA_D1_DATABASE_ID: PRODUCTION_D1_ID },
    { VIDOZA_D1_DATABASE_ID: 'not-a-uuid' }]) {
    const out = JSON.stringify(g(extra))
    assert.ok(!out.includes(PREVIEW_D1_ID) && !out.includes(PRODUCTION_D1_ID),
      out)
  }

  // Every blocked identity refuses an admin mutation (login) with
  // 503 configuration_error, and the error text leaks no ID value.
  const blockedExtras = [
    { VIDOZA_ENVIRONMENT: undefined },
    { VIDOZA_ENVIRONMENT: '' },
    { VIDOZA_ENVIRONMENT: 'prod', CF_PAGES_BRANCH: 'main' },
    { CF_PAGES_BRANCH: 'bad branch!' },
    { VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'main' },
    { VIDOZA_ENVIRONMENT: 'production', CF_PAGES_BRANCH: 'feature-x' },
    { VIDOZA_D1_DATABASE_ID: undefined },
    { VIDOZA_PRODUCTION_D1_DATABASE_ID: undefined },
    { VIDOZA_D1_DATABASE_ID: 'not-a-uuid' },
    { VIDOZA_PRODUCTION_D1_DATABASE_ID: 'not-a-uuid' },
    { VIDOZA_D1_DATABASE_ID: PRODUCTION_D1_ID }, // preview -> prod D1
    { ...VALID_PRODUCTION, VIDOZA_D1_DATABASE_ID: PREVIEW_D1_ID },
    // Non-POST mutation is guarded too.
    null,
  ]
  for (const extra of blockedExtras) {
    const f = extra === null
      ? freshEnv({ VIDOZA_ENVIRONMENT: undefined })
      : freshEnv(extra)
    await seedAuth(f.db, 'owner-password-1', 1000, f.env)
    const res = await handleApi(req('/api/admin/login', {
      method: extra === null ? 'PUT' : 'POST',
      body: { password: 'owner-password-1' },
    }), f.env, {})
    assert.equal(res.status, 503, JSON.stringify(extra))
    const text = await res.text()
    const body = JSON.parse(text)
    assert.equal(body.errorCode, 'configuration_error')
    assert.equal(body.retryable, false)
    assert.ok(!text.includes(PREVIEW_D1_ID) &&
      !text.includes(PRODUCTION_D1_ID), text)
  }

  // Valid preview/production logins (attestation seeded) pass, and
  // so does a branch-less direct-upload identity with attestation.
  for (const extra of [{}, VALID_PRODUCTION,
    { CF_PAGES_BRANCH: undefined }]) {
    const f = freshEnv(extra)
    await seedAuth(f.db, 'owner-password-1', 1000, f.env)
    const res = await handleApi(req('/api/admin/login', {
      method: 'POST', body: { password: 'owner-password-1' },
    }), f.env, {})
    assert.equal(res.status, 200, JSON.stringify(extra))
  }
})

test('Phase01 env guard: logout exempt and public GET work under bad env', async () => {
  // Establish a real session under a valid identity, then break the
  // identity: logout must still close the session, public GETs and
  // admin GET state must still answer, mutations must refuse.
  const { db, env } = freshEnv()
  await seedAuth(db, 'owner-password-1')
  const login = await handleApi(req('/api/admin/login', {
    method: 'POST', body: { password: 'owner-password-1' },
  }), env, {})
  assert.equal(login.status, 200)
  const pair = cookiePair(login)
  const { csrf } = await login.json()
  const badEnv = { CONTENT_DB: db } // no identity at all
  const pub = await handleApi(req('/api/content'), badEnv, {})
  assert.equal(pub.status, 200)
  const state = await handleApi(
    req('/api/admin/state', { cookie: pair }), badEnv, {})
  assert.equal(state.status, 200)
  assert.equal((await state.json()).authed, true)
  const mutation = await handleApi(req('/api/admin/login', {
    method: 'POST', body: { password: 'owner-password-1' },
  }), badEnv, {})
  assert.equal(mutation.status, 503)
  const out = await handleApi(req('/api/admin/logout',
    { method: 'POST', cookie: pair, csrf }), badEnv, {})
  assert.equal(out.status, 200)
  const after = await handleApi(
    req('/api/admin/state', { cookie: pair }), badEnv, {})
  assert.equal((await after.json()).authed, false)
})

test('WS3 scripts: dry-run by default, production restore refused', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vidoza-scripts-'))
  // Marker = wrangler WRITE (d1 execute). Read-only identity resolution
  // (d1 list/info --json) is served from fixture inventory and allowed.
  const marker = path.join(tmp, 'wrangler-write-called')
  const stub = path.join(tmp, 'wrangler-stub')
  const inventory = JSON.stringify([
    { uuid: PREVIEW_D1_ID, name: 'vidoza-content-restore-test' },
    { uuid: PRODUCTION_D1_ID, name: 'vidoza-content-store' },
  ])
  fs.writeFileSync(stub, [
    '#!/usr/bin/env node',
    "const fs = require('fs')",
    `const inventory = ${inventory}`,
    'const a = process.argv.slice(2)',
    "if (a[0] === 'd1' && a[1] === 'list') { process.stdout.write(JSON.stringify(inventory)); process.exit(0) }",
    "if (a[0] === 'd1' && a[1] === 'info') {",
    '  const e = inventory.find(x => x.name === a[2])',
    '  if (!e) process.exit(1)',
    '  process.stdout.write(JSON.stringify(e)); process.exit(0)',
    '}',
    `fs.writeFileSync(${JSON.stringify(marker)}, a.join(' '))`,
    '',
  ].join('\n'), { mode: 0o755 })
  const env = { ...process.env, VIDOZA_WRANGLER_BIN: stub }
  const run = (script, args) => execFileP(
    'bash', [path.join(root, 'scripts', script), ...args], { env })
    .then((r) => ({ code: 0, out: r.stdout + r.stderr }))
    .catch((e) => ({ code: e.code, out: (e.stdout || '') + (e.stderr || '') }))

  // Backup dry-run: plan only, wrangler never invoked.
  const backup = await run('d1-backup-encrypted.sh', [
    '--database', 'vidoza-content-store',
    '--confirm-database', 'vidoza-content-store',
    '--out', path.join(tmp, 'backup.sql.age'),
  ])
  assert.equal(backup.code, 0, backup.out)
  assert.match(backup.out, /dry-run/)
  assert.equal(fs.existsSync(marker), false)

  // Backup refusals: plaintext output, repo-internal output, mismatch.
  for (const args of [
    ['--database', 'x', '--confirm-database', 'x',
      '--out', path.join(tmp, 'backup.sql')],
    ['--database', 'x', '--confirm-database', 'y',
      '--out', path.join(tmp, 'backup.sql.age')],
    ['--database', 'x', '--confirm-database', 'x',
      '--out', path.join(root, 'backup.sql.age')],
  ]) {
    const r = await run('d1-backup-encrypted.sh', args)
    assert.notEqual(r.code, 0, args.join(' '))
    assert.match(r.out, /refusing/)
  }

  // Restore: production target refused even with --execute; plaintext
  // input refused; isolated dry-run resolves identity read-only
  // (d1 list/info) and never invokes a wrangler write.
  const enc = path.join(tmp, 'backup.sql.age')
  fs.writeFileSync(enc, 'not-a-real-backup')
  for (const args of [
    ['--database', 'vidoza-content-store',
      '--confirm-target', 'vidoza-content-store', '--in', enc, '--execute'],
    ['--database', 'vidoza-production-copy',
      '--confirm-target', 'vidoza-production-copy', '--in', enc],
    ['--database', 'vidoza-content-restore-test',
      '--confirm-target', 'vidoza-content-restore-test',
      '--in', path.join(tmp, 'plain.sql')],
    ['--database', 'some-random-db',
      '--confirm-target', 'some-random-db', '--in', enc],
  ]) {
    const r = await run('d1-restore-isolated.sh', args)
    assert.notEqual(r.code, 0, args.join(' '))
    assert.match(r.out, /refusing/)
  }
  const drill = await run('d1-restore-isolated.sh', [
    '--database', 'vidoza-content-restore-test',
    '--confirm-target', 'vidoza-content-restore-test', '--in', enc,
    '--database-id', PREVIEW_D1_ID,
    '--expected-database-id', PREVIEW_D1_ID,
    '--production-database-id', PRODUCTION_D1_ID,
    '--environment', 'restore',
    '--sha256', crypto.createHash('sha256')
      .update(fs.readFileSync(enc)).digest('hex'),
  ])
  assert.equal(drill.code, 0, drill.out)
  assert.match(drill.out, /dry-run/)
  assert.match(drill.out, /identity resolved from Cloudflare/)
  assert.equal(fs.existsSync(marker), false, 'wrangler write must never run here')
  fs.rmSync(tmp, { recursive: true, force: true })
})

// --------------------------------------------------------------- WS5
test('WS5 cookie: __Host- issued, legacy name still read, both cleared', async () => {
  const { db, env } = freshEnv()
  await seedAuth(db, 'owner-password-1')
  const login = await handleApi(req('/api/admin/login', {
    method: 'POST', body: { password: 'owner-password-1' },
  }), env, {})
  assert.equal(login.status, 200)
  const setCookie = login.headers.get('set-cookie')
  assert.match(setCookie, /^__Host-vidoza_admin=[0-9a-f]+\.[0-9a-f]+;/)
  for (const attr of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict']) {
    assert.ok(setCookie.includes(attr), attr)
  }
  assert.ok(!/;\s*Domain=/.test(setCookie), '__Host- forbids Domain')
  const pair = cookiePair(login)
  const { csrf } = await login.json()

  // Same credential under the legacy name (pre-rename session) works.
  const legacyPair = pair.replace('__Host-vidoza_admin=', 'vidoza_admin=')
  const state = await handleApi(
    req('/api/admin/state', { cookie: legacyPair }), env, {})
  assert.equal((await state.json()).authed, true)

  // Logout requires CSRF and clears both cookie names.
  const noCsrf = await handleApi(req('/api/admin/logout',
    { method: 'POST', cookie: pair }), env, {})
  assert.equal(noCsrf.status, 403)
  const out = await handleApi(req('/api/admin/logout',
    { method: 'POST', cookie: pair, csrf }), env, {})
  assert.equal(out.status, 200)
  const cleared = out.headers.getSetCookie
    ? out.headers.getSetCookie().join('\n')
    : out.headers.get('set-cookie')
  assert.match(cleared, /__Host-vidoza_admin=;/)
  assert.match(cleared, /(^|\n)vidoza_admin=;/)
  const after = await handleApi(
    req('/api/admin/state', { cookie: pair }), env, {})
  assert.equal((await after.json()).authed, false)
})

test('WS5 idle: expired idle revoked; legacy session gets grace window', async () => {
  const { db, env } = freshEnv()
  const auth = await seedAuth(db, 'owner-password-1')
  const now = Date.now()
  const mk = async (sid, rec) => {
    await S.storePut(db, 'session:' + sid, JSON.stringify(rec), 3600)
    // Cookie signature via a real login-shaped HMAC is internal; use
    // createSession for a valid sid, then rewrite its record.
    return sid
  }
  void mk
  const a = await S.createSession(db, auth)
  const b = await S.createSession(db, auth)
  // a: idle deadline passed -> revoked on next request.
  const recA = JSON.parse(await S.storeGet(db, 'session:' + a.sid))
  recA.idleExpiresAt = now - 1000
  await S.storePut(db, 'session:' + a.sid, JSON.stringify(recA), 3600)
  const stateA = await handleApi(
    req('/api/admin/state', { cookie: a.cookie.split(';')[0] }), env, {})
  assert.equal((await stateA.json()).authed, false)
  assert.equal(await S.storeGet(db, 'session:' + a.sid), null, 'row deleted')

  // b: legacy record without idleExpiresAt -> grace, not a logout.
  const recB = JSON.parse(await S.storeGet(db, 'session:' + b.sid))
  delete recB.idleExpiresAt
  recB.lastSeenAt = now - 60_000
  await S.storePut(db, 'session:' + b.sid, JSON.stringify(recB), 3600)
  const stateB = await handleApi(
    req('/api/admin/state', { cookie: b.cookie.split(';')[0] }), env, {})
  assert.equal((await stateB.json()).authed, true)
  const afterB = JSON.parse(await S.storeGet(db, 'session:' + b.sid))
  assert.ok(afterB.idleExpiresAt > now, 'idle window granted')
  assert.ok(afterB.idleExpiresAt <= afterB.expiresAt)
})

test('WS5 password policy: new passwords 12+, existing login unbroken', async () => {
  assert.ok(S.passwordPolicyError('short-pass')) // 10 chars
  assert.ok(S.passwordPolicyError('vidoza-password-1'))
  assert.ok(S.passwordPolicyError('aaaaaaaaaaaa'))
  assert.equal(S.passwordPolicyError('correct-horse-9'), null)

  // Setup refuses a short password.
  const setup = freshEnv()
  const refused = await handleApi(req('/api/admin/setup', {
    method: 'POST', body: { password: 'short-pass' },
  }), setup.env, {})
  assert.equal(refused.status, 400)

  // An existing 8-char password still logs in (policy is new-only).
  const legacy = freshEnv()
  await seedAuth(legacy.db, 'passw0rd')
  const login = await handleApi(req('/api/admin/login', {
    method: 'POST', body: { password: 'passw0rd' },
  }), legacy.env, {})
  assert.equal(login.status, 200)
})

test('WS5 rotation: change-password rotates secret, reissues session', async () => {
  const { db, env } = freshEnv()
  const authBefore = await seedAuth(db, 'owner-password-1')
  const login = await handleApi(req('/api/admin/login', {
    method: 'POST', body: { password: 'owner-password-1' },
  }), env, {})
  const oldPair = cookiePair(login)
  const { csrf: oldCsrf } = await login.json()
  // A second (other) session that must be revoked.
  const other = await S.createSession(db, JSON.parse(
    await S.storeGet(db, 'auth')))

  const change = await handleApi(req('/api/admin/security/change-password', {
    method: 'POST', cookie: oldPair, csrf: oldCsrf,
    body: { currentPassword: 'owner-password-1', newPassword: 'new-owner-pass-2' },
  }), env, {})
  assert.equal(change.status, 200)
  const data = await change.json()
  assert.ok(data.csrf && data.csrf !== oldCsrf, 'CSRF rotated')
  const newPair = cookiePair(change)
  assert.ok(newPair && newPair !== oldPair, 'session reissued')

  const authAfter = JSON.parse(await S.storeGet(db, 'auth'))
  assert.notEqual(authAfter.sessionSecret, authBefore.sessionSecret)
  // Old cookie + other session are dead; new cookie works.
  for (const dead of [oldPair, other.cookie.split(';')[0]]) {
    const st = await handleApi(
      req('/api/admin/state', { cookie: dead }), env, {})
    assert.equal((await st.json()).authed, false)
  }
  const st = await handleApi(
    req('/api/admin/state', { cookie: newPair }), env, {})
  assert.equal((await st.json()).authed, true)
})

test('WS5 session cap: prune keeps newest MAX, never the fresh login', async () => {
  const { db } = freshEnv()
  const auth = await seedAuth(db, 'owner-password-1')
  const sids = []
  for (let i = 0; i < S.MAX_ADMIN_SESSIONS + 2; i++) {
    const s = await S.createSession(db, auth)
    const rec = JSON.parse(await S.storeGet(db, 'session:' + s.sid))
    rec.createdAt = Date.now() + i // deterministic age order
    await S.storePut(db, 'session:' + s.sid, JSON.stringify(rec), 3600)
    sids.push(s.sid)
  }
  const keep = sids[sids.length - 1]
  await S.pruneSessions(db, keep)
  const remaining = await S.listSessions(db, keep)
  assert.equal(remaining.length, S.MAX_ADMIN_SESSIONS)
  assert.ok(await S.storeGet(db, 'session:' + keep))
})

// --------------------------------------------------------------- WS8/9
test('WS8 error contract: errorCode/requestId/retryable on every error', async () => {
  const { env } = freshEnv()
  const cases = [
    ['/api/nope', {}, 404, 'not_found'],
    ['/api/analyse', {}, 405, 'method_not_allowed'],
    ['/api/admin/content', {}, 401, 'unauthorized'],
    ['/api/analyse', {
      method: 'POST', body: { url: 'https://example.com/x' },
    }, 400, 'invalid_link'],
    ['/api/app-stats', {
      method: 'POST', body: { platform: 'nope', kind: 'analyse', ok: true },
    }, 400, 'invalid_request'],
  ]
  for (const [pathname, opts, status, code] of cases) {
    const res = await handleApi(req(pathname, opts), env, {})
    assert.equal(res.status, status, pathname)
    const body = await res.json()
    assert.equal(typeof body.errorAr, 'string', pathname)
    assert.equal(body.errorCode, code, pathname)
    assert.equal(typeof body.requestId, 'string', pathname)
    assert.equal(res.headers.get('x-request-id'), body.requestId, pathname)
    assert.equal(typeof body.retryable, 'boolean', pathname)
  }
  // Media errors keep the diagnostic block unchanged in shape.
  const media = await handleApi(req('/api/analyse', {
    method: 'POST', body: { url: 'not a url' },
  }), env, {})
  const mediaBody = await media.json()
  assert.deepEqual(Object.keys(mediaBody.diagnostic).sort(),
    ['code', 'labelAr', 'retryable', 'suggestionAr'])
  assert.equal(mediaBody.errorCode, mediaBody.diagnostic.code)
})

test('WS8 engine isolation: fetch hosts never cross platforms', () => {
  const hosts = R.PLATFORM_FETCH_HOSTS
  const platformHosts = {
    instagram: 'instagram.com', facebook: 'facebook.com',
    x: 'x.com', pinterest: 'pinterest.com', threads: 'threads.com',
    tiktok: 'tiktok.com', youtube: 'youtube.com',
    snapchat: 'snapchat.com',
  }
  for (const [platform, list] of Object.entries(hosts)) {
    for (const [other, host] of Object.entries(platformHosts)) {
      if (other === platform) continue
      assert.ok(!list.includes(host),
        `${platform} must not fetch ${host}`)
    }
  }
  assert.equal(R.ANALYSE_DEADLINE_MS, 25_000)
})

test('WS9 API contract matrix: public shapes stay stable', async () => {
  const { env } = freshEnv()
  // app-announcement: disabled shape without any stored notice.
  const ann = await handleApi(req('/api/app-announcement'), env, {})
  assert.equal(ann.status, 200)
  assert.deepEqual(await ann.json(), { enabled: false })
  // platform-status: 8 web + 8 app rows with stable keys.
  const status = await handleApi(req('/api/platform-status'), env, {})
  assert.equal(status.status, 200)
  const statusBody = await status.json()
  assert.equal(statusBody.web.length, 8)
  assert.equal(statusBody.app.length, 8)
  for (const row of [...statusBody.web, ...statusBody.app]) {
    for (const key of ['id', 'state', 'healthState', 'healthLabelAr',
      'consecutiveFailures', 'successRate']) {
      assert.ok(key in row, `${row.id} missing ${key}`)
    }
  }
  // content: {} defaults contract + cache headers.
  const content = await handleApi(req('/api/content'), env, {})
  assert.equal(content.status, 200)
  assert.deepEqual(await content.json(), {})
  // app-stats: extra identifying fields are ignored, not stored.
  const stats = await handleApi(req('/api/app-stats', {
    method: 'POST',
    body: {
      platform: 'tiktok', kind: 'analyse', ok: false,
      errorCode: 'region_restricted', latencyMs: 123,
      url: 'https://www.tiktok.com/@x/video/1', device: 'should-ignore',
    },
  }), env, {})
  assert.equal(stats.status, 200)
  assert.deepEqual(await stats.json(), { ok: true })
  // admin state unauthenticated: only setup/authed flags.
  const state = await handleApi(req('/api/admin/state'), env, {})
  assert.deepEqual(await state.json(),
    { setupRequired: true, authed: false })
})

// --------------------------------------------------------------- WS10
test('WS10 SEO: sitemap/robots/canonical/schema consistency', () => {
  const sitemap = read('public/sitemap.xml')
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => m[1])
  assert.equal(locs.length, 12, 'home + 8 guides + privacy/terms/status')
  assert.equal(new Set(locs).size, locs.length, 'no duplicates')
  assert.ok(!sitemap.includes('whats-new'))
  assert.ok(!sitemap.includes('/admin'))
  assert.ok(!sitemap.includes('/install'))
  const lastmods = [...sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)]
  assert.equal(lastmods.length, locs.length, 'every URL has lastmod')

  const robots = read('public/robots.txt')
  assert.match(robots, /Disallow: \/admin/)
  assert.match(robots, /Disallow: \/api\/admin\//)
  assert.match(robots, /Sitemap: https:\/\/vidoza-web\.pages\.dev\/sitemap\.xml/)

  // Every sitemap page exists locally with a self-canonical and
  // indexable robots; admin/install stay noindex and out of sitemap.
  const pageFile = (url) => {
    const p = new URL(url).pathname
    return p === '/' ? 'index.html' : `public${p}.html`
  }
  for (const loc of locs) {
    const html = read(pageFile(loc))
    assert.ok(html.includes(`<link rel="canonical" href="${loc}" />`),
      `${loc} canonical`)
    assert.match(html, /name="robots" content="index, follow"/, loc)
    assert.match(html, /property="og:site_name" content="Vidoza"/, loc)
  }
  for (const rel of ['public/admin.html', 'public/install.html']) {
    assert.match(read(rel), /noindex/, rel)
  }
  // Homepage structured data names the site Vidoza (site-name signal;
  // the displayed name itself remains Google's decision).
  const home = read('index.html')
  assert.match(home, /"@type": "WebSite"[\s\S]*?"name": "Vidoza"/)
  assert.match(home, /name="application-name" content="Vidoza"/)
})

test('WS10 whats-new: stable 404 incl. query string', async () => {
  const env = { ASSETS: { fetch: async () =>
    new Response('<h1>404</h1>', { status: 200 }) } }
  for (const p of ['/whats-new', '/whats-new/', '/whats-new.html',
    '/whats-new?lang=en']) {
    const res = await handlePage(
      new Request('https://vidoza-web.pages.dev' + p), env)
    assert.equal(res.status, 404, p)
    assert.equal(res.headers.get('cache-control'), 'no-store', p)
  }
})

// --------------------------------------------------------------- WS6
test('WS6 fallbacks present for untested browsers (source-level)', () => {
  const app = read('src/App.tsx')
  const mp3 = read('src/lib/mp3.ts')
  const pwa = read('src/lib/pwa.ts')
  const extraction = read('src/lib/extraction.ts')
  // Safari lacks requestIdleCallback -> setTimeout fallback.
  assert.match(app, /requestIdleCallback/)
  assert.match(app, /setTimeout\(run, 800\)/)
  // navigator.share absent (desktop/Firefox) -> clipboard path exists.
  assert.match(app, /navigator\.share/)
  assert.match(app, /clipboard/)
  // webkitAudioContext for older Safari.
  assert.match(mp3, /webkitAudioContext/)
  // No service worker -> silent skip, site still works.
  assert.match(pwa, /'serviceWorker' in navigator/)
  // Analyse client abort bounds a hung request at 30s.
  assert.match(extraction, /30_000/)
})
