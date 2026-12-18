// Phase 03 + 04 script hardening tests: scripts/d1-restore-isolated.sh
// and deploy.mjs. No network, no production, no real deploy/restore:
// wrangler and gpg are PATH stubs that only log / emit fixture SQL, and
// deploy.mjs is only ever spawned in modes that must refuse or dry-run.
//
// sqlite3 decision: sqlite3 3.45.1 IS available in this environment, so
// the restore script requires it for --execute (refuses without it, since
// integrity then cannot be proven) and the execute-simulation test below
// runs the real local import + integrity_check. If sqlite3 is absent on
// some other machine, that test instead asserts the refusal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RESTORE = path.join(ROOT, 'scripts', 'd1-restore-isolated.sh')
const DEPLOY = path.join(ROOT, 'deploy.mjs')

const TARGET_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_ID = '33333333-3333-4333-8333-333333333333'
const PROD_ID = '22222222-2222-4222-8222-222222222222'
const DB = 'vidoza-content-restore-test'

const VALID_SQL = [
  'CREATE TABLE IF NOT EXISTS db (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER);',
  'CREATE TABLE IF NOT EXISTS schema_meta (k TEXT PRIMARY KEY, v TEXT);',
  "INSERT INTO db (k, v) VALUES ('probe', 'ok');",
  '',
].join('\n')

function fixture(sql = VALID_SQL) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidoza-remediation-test-'))
  const bin = path.join(dir, 'bin')
  fs.mkdirSync(bin)
  const wranglerLog = path.join(dir, 'wrangler.log')
  const sqlFile = path.join(dir, 'fixture.sql')
  fs.writeFileSync(sqlFile, sql)
  // Stub wrangler: logs argv, never touches the network.
  fs.writeFileSync(path.join(bin, 'wrangler'),
    `#!/bin/sh\necho "$@" >> "${wranglerLog}"\nexit 0\n`, { mode: 0o755 })
  // Stub gpg: honours --output <file>, emits the fixture SQL.
  fs.writeFileSync(path.join(bin, 'gpg'), [
    '#!/bin/sh',
    'out=""',
    'while [ $# -gt 0 ]; do case "$1" in --output) out="$2"; shift 2;; *) shift;; esac; done',
    `cp "${sqlFile}" "$out"`,
    '',
  ].join('\n'), { mode: 0o755 })
  const backup = path.join(dir, 'backup.sql.gpg')
  fs.writeFileSync(backup, 'fake-encrypted-bytes-for-tests')
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(backup)).digest('hex')
  return { dir, bin, wranglerLog, backup, sha256 }
}

function runRestore(fx, overrides = {}, extra = []) {
  const args = {
    '--database': DB,
    '--confirm-target': DB,
    '--database-id': TARGET_ID,
    '--expected-database-id': TARGET_ID,
    '--production-database-id': PROD_ID,
    '--environment': 'restore',
    '--sha256': fx.sha256,
    '--in': fx.backup,
    ...overrides,
  }
  const argv = []
  for (const [k, v] of Object.entries(args)) if (v !== null) argv.push(k, v)
  argv.push(...extra)
  return spawnSync('bash', [RESTORE, ...argv], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${fx.bin}:${process.env.PATH}`, VIDOZA_WRANGLER_BIN: 'wrangler' },
  })
}
const out = (r) => `${r.stdout}\n${r.stderr}`
const wranglerCalled = (fx) => fs.existsSync(fx.wranglerLog)

// ---- Phase 03: restore script ----

test('restore: valid dry-run verifies identity+checksum, wrangler not called, IDs masked', () => {
  const fx = fixture()
  const r = runRestore(fx)
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /dry-run/)
  assert.match(r.stdout, /checksum: sha256 verified/)
  assert.equal(wranglerCalled(fx), false)
  assert.ok(!out(r).includes(TARGET_ID), 'full target ID must not be printed')
  assert.ok(!out(r).includes(PROD_ID), 'full production ID must not be printed')
})

test('restore: production database-id is refused even with isolated name', () => {
  const fx = fixture()
  const r = runRestore(fx, { '--database-id': PROD_ID, '--expected-database-id': PROD_ID })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /production/)
  assert.equal(wranglerCalled(fx), false)
})

test('restore: missing IDs are refused', () => {
  const fx = fixture()
  for (const flag of ['--database-id', '--expected-database-id', '--production-database-id']) {
    const r = runRestore(fx, { [flag]: null })
    assert.notEqual(r.status, 0, flag)
    assert.match(out(r), new RegExp(flag.replace(/-/g, '\\-')))
  }
  assert.equal(wranglerCalled(fx), false)
})

test('restore: malformed ID is refused', () => {
  const fx = fixture()
  for (const bad of ['not-a-uuid', '11111111-1111-4111-8111', 'zzzzzzzz-1111-4111-8111-111111111111', '']) {
    const r = runRestore(fx, { '--database-id': bad })
    assert.notEqual(r.status, 0, JSON.stringify(bad))
  }
  assert.equal(wranglerCalled(fx), false)
})

test('restore: target != expected is refused; expected == production is refused', () => {
  const fx = fixture()
  let r = runRestore(fx, { '--expected-database-id': OTHER_ID })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /does not match expected/)
  r = runRestore(fx, { '--expected-database-id': PROD_ID })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /production/)
  assert.equal(wranglerCalled(fx), false)
})

test('restore: wrong or missing environment is refused', () => {
  const fx = fixture()
  for (const env of ['production', 'main', 'live', 'staging', '']) {
    const r = runRestore(fx, { '--environment': env })
    assert.notEqual(r.status, 0, JSON.stringify(env))
    assert.match(out(r), /environment/)
  }
  const r = runRestore(fx, { '--environment': null })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /--environment is required/)
  assert.equal(wranglerCalled(fx), false)
})

test('restore: checksum mismatch (and missing/malformed sha256) refused before decrypt', () => {
  const fx = fixture()
  let r = runRestore(fx, { '--sha256': '0'.repeat(64) })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /checksum mismatch/)
  r = runRestore(fx, { '--sha256': null })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /--sha256 is required/)
  r = runRestore(fx, { '--sha256': 'abc123' })
  assert.notEqual(r.status, 0)
  assert.equal(wranglerCalled(fx), false)
})

test('restore: --execute without exact --confirm-execute is refused', () => {
  const fx = fixture()
  let r = runRestore(fx, {}, ['--execute'])
  assert.notEqual(r.status, 0)
  assert.match(out(r), /--confirm-execute/)
  r = runRestore(fx, { '--confirm-execute': 'vidoza-content-restore-other' }, ['--execute'])
  assert.notEqual(r.status, 0)
  assert.equal(wranglerCalled(fx), false)
})

test('restore: name-based production refusal kept as defence-in-depth', () => {
  const fx = fixture()
  const r = runRestore(fx, {
    '--database': 'vidoza-content-store', '--confirm-target': 'vidoza-content-store',
  })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /production/)
  assert.equal(wranglerCalled(fx), false)
})

test('restore: execute simulation with stub wrangler+gpg (valid SQL)', () => {
  const fx = fixture()
  const hasSqlite = spawnSync('sqlite3', ['--version'], { encoding: 'utf8' }).status === 0
  const r = runRestore(fx, { '--confirm-execute': DB }, ['--execute'])
  if (!hasSqlite) {
    // Documented fallback: without sqlite3, execute must refuse.
    assert.notEqual(r.status, 0)
    assert.match(out(r), /sqlite3 not found/)
    assert.equal(wranglerCalled(fx), false)
    return
  }
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /integrity_check ok/)
  assert.equal(wranglerCalled(fx), true)
  const log = fs.readFileSync(fx.wranglerLog, 'utf8')
  assert.match(log, new RegExp(`d1 execute ${DB} --remote --env restore --file `))
  assert.match(log, /--command SELECT name FROM sqlite_master/)
  assert.ok(!out(r).includes(TARGET_ID) && !out(r).includes(PROD_ID))
})

test('restore: invalid SQL is rejected before wrangler is called', () => {
  const hasSqlite = spawnSync('sqlite3', ['--version'], { encoding: 'utf8' }).status === 0
  if (!hasSqlite) return // execute refuses earlier; covered above
  for (const bad of [
    'hello, this is not sql at all\n',
    'CREATE TABLE something_else (id INTEGER);\n', // missing core tables
    'CREATE TABLE db (k TEXT);\n', // missing schema_meta
  ]) {
    const fx = fixture(bad)
    const r = runRestore(fx, { '--confirm-execute': DB }, ['--execute'])
    assert.notEqual(r.status, 0, JSON.stringify(bad))
    assert.equal(wranglerCalled(fx), false, JSON.stringify(bad))
  }
})

// ---- Phase 04: deploy.mjs gate (never actually deploys) ----

function runDeploy(args, env = {}) {
  return spawnSync(process.execPath, [DEPLOY, ...args], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env },
  })
}

test('deploy: default is dry-run, exits 0, no production action', () => {
  const r = runDeploy([], { VIDOZA_D1_DATABASE_ID: 'must-not-be-printed-value' })
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /dry-run/)
  assert.match(r.stdout, /project: vidoza-web/)
  assert.match(r.stdout, /production action would occur: NO/)
  assert.ok(!out(r).includes('must-not-be-printed-value'), 'env values must not be printed')
  assert.match(r.stdout, /VIDOZA_D1_DATABASE_ID=set/)
})

test('deploy: explicit --dry-run also exits 0 without deploying', () => {
  const r = runDeploy(['--dry-run', '--branch=feature-x'])
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /branch: feature-x/)
  assert.match(r.stdout, /production action would occur: NO/)
})

test('deploy: unknown flag fails', () => {
  const r = runDeploy(['--bogus'])
  assert.notEqual(r.status, 0)
  assert.match(out(r), /unknown flag/)
})

test('deploy: production without confirmations fails', () => {
  for (const args of [
    ['--production'],
    ['--production', '--branch=main'],
    ['--production', '--branch=main', '--confirm-production=vidoza-web'], // no --owner-authorized
    ['--production', '--branch=main', '--owner-authorized'], // no confirm
    ['--production', '--branch=main', '--confirm-production=wrong', '--owner-authorized'],
  ]) {
    const r = runDeploy(args)
    assert.notEqual(r.status, 0, args.join(' '))
  }
})

test('deploy: preview without branch/confirm fails; preview on main fails', () => {
  for (const args of [
    ['--preview'],
    ['--preview', '--branch=feature-x'],
    ['--preview', '--confirm-preview=vidoza-web'],
    ['--preview', '--branch=main', '--confirm-preview=vidoza-web'],
    ['--preview', '--branch=feature-x', '--confirm-preview=wrong'],
  ]) {
    const r = runDeploy(args)
    assert.notEqual(r.status, 0, args.join(' '))
  }
})

test('deploy: production with wrong branch fails even with confirmations', () => {
  const r = runDeploy(['--production', '--branch=feature-x',
    '--confirm-production=vidoza-web', '--owner-authorized'])
  assert.notEqual(r.status, 0)
  assert.match(out(r), /--branch=main/)
})

test('deploy: conflicting modes and invalid branch fail', () => {
  for (const args of [
    ['--dry-run', '--production', '--branch=main',
      '--confirm-production=vidoza-web', '--owner-authorized'],
    ['--preview', '--production'],
    ['--preview', '--branch=../evil', '--confirm-preview=vidoza-web'],
    ['--preview', '--branch=-rf', '--confirm-preview=vidoza-web'],
    ['--preview', '--branch=a//b', '--confirm-preview=vidoza-web'],
  ]) {
    const r = runDeploy(args)
    assert.notEqual(r.status, 0, args.join(' '))
  }
})
