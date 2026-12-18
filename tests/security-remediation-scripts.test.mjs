// Phase 03 + 04 script hardening tests: scripts/d1-restore-isolated.sh
// and deploy.mjs. No network, no production, no real deploy/restore:
// wrangler, gpg and the Cloudflare connector are stubs that log every
// invocation and serve fixture JSON, so tests can prove read-only
// identity resolution happens, writes never happen on refusal/dry-run,
// and deploy binding verification precedes any upload/deployment call.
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
const PROD_DB = 'vidoza-content-store'

const VALID_SQL = [
  'CREATE TABLE IF NOT EXISTS db (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER);',
  'CREATE TABLE IF NOT EXISTS schema_meta (k TEXT PRIMARY KEY, v TEXT);',
  "INSERT INTO db (k, v) VALUES ('probe', 'ok');",
  '',
].join('\n')

const defaultInventory = () => ([
  { uuid: TARGET_ID, name: DB },
  { uuid: PROD_ID, name: PROD_DB },
])

function fixture(sql = VALID_SQL, scenario = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidoza-remediation-test-'))
  const bin = path.join(dir, 'bin')
  fs.mkdirSync(bin)
  const wranglerLog = path.join(dir, 'wrangler.log')
  const scenarioFile = path.join(dir, 'wrangler-scenario.json')
  const sqlFile = path.join(dir, 'fixture.sql')
  fs.writeFileSync(sqlFile, sql)
  const setScenario = (s = {}) => fs.writeFileSync(scenarioFile,
    JSON.stringify({ inventory: defaultInventory(), ...s }))
  setScenario(scenario)
  // Stub wrangler: logs argv; serves d1 list/info --json from the
  // scenario file; d1 execute is logged and succeeds. No network.
  fs.writeFileSync(path.join(bin, 'wrangler'), [
    '#!/usr/bin/env node',
    "const fs = require('fs')",
    `const scenario = JSON.parse(fs.readFileSync(${JSON.stringify(scenarioFile)}, 'utf8'))`,
    `fs.appendFileSync(${JSON.stringify(wranglerLog)}, process.argv.slice(2).join(' ') + '\\n')`,
    'const a = process.argv.slice(2)',
    "if (a[0] === 'd1' && a[1] === 'list') {",
    '  if (scenario.listExit) process.exit(scenario.listExit)',
    "  process.stdout.write(scenario.listRaw !== undefined ? scenario.listRaw : JSON.stringify(scenario.inventory))",
    '  process.exit(0)',
    '}',
    "if (a[0] === 'd1' && a[1] === 'info') {",
    '  const ov = (scenario.info || {})[a[2]]',
    '  if (ov) {',
    '    if (ov.exit) process.exit(ov.exit)',
    "    process.stdout.write(ov.raw !== undefined ? ov.raw : JSON.stringify(ov.value))",
    '    process.exit(0)',
    '  }',
    '  const e = (scenario.inventory || []).find(x => x.name === a[2])',
    "  if (!e) { console.error('database not found'); process.exit(1) }",
    '  process.stdout.write(JSON.stringify(e))',
    '  process.exit(0)',
    '}',
    'process.exit(0)',
    '',
  ].join('\n'), { mode: 0o755 })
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
  return { dir, bin, wranglerLog, backup, sha256, setScenario }
}

function runRestore(fx, overrides = {}, extra = [], envExtra = {}) {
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
    env: {
      ...process.env, PATH: `${fx.bin}:${process.env.PATH}`,
      VIDOZA_WRANGLER_BIN: 'wrangler', ...envExtra,
    },
  })
}
const out = (r) => `${r.stdout}\n${r.stderr}`
const wranglerLines = (fx) => fs.existsSync(fx.wranglerLog)
  ? fs.readFileSync(fx.wranglerLog, 'utf8').split('\n').filter(Boolean) : []
const wranglerWrites = (fx) => wranglerLines(fx)
  .filter(l => l.startsWith('d1 execute') && l.includes('--file'))
const wranglerReads = (fx) => wranglerLines(fx)
  .filter(l => l.startsWith('d1 list') || l.startsWith('d1 info'))

// ---- Phase 03: restore script, local validation (no wrangler at all) ----

test('restore: valid dry-run resolves identity read-only, no wrangler write, IDs masked', () => {
  const fx = fixture()
  const r = runRestore(fx)
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /dry-run/)
  assert.match(r.stdout, /identity resolved from Cloudflare/)
  assert.match(r.stdout, /checksum: sha256 verified/)
  assert.deepEqual(wranglerReads(fx), [
    'd1 list --json',
    `d1 info ${DB} --json`,
    `d1 info ${PROD_DB} --json`,
  ])
  assert.deepEqual(wranglerWrites(fx), [])
  assert.ok(!wranglerLines(fx).some(l => l.startsWith('d1 execute')))
  assert.ok(!out(r).includes(TARGET_ID), 'full target ID must not be printed')
  assert.ok(!out(r).includes(PROD_ID), 'full production ID must not be printed')
})

test('restore: production database-id is refused even with isolated name', () => {
  const fx = fixture()
  const r = runRestore(fx, { '--database-id': PROD_ID, '--expected-database-id': PROD_ID })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /production/)
  assert.deepEqual(wranglerLines(fx), [])
})

test('restore: missing IDs are refused', () => {
  const fx = fixture()
  for (const flag of ['--database-id', '--expected-database-id', '--production-database-id']) {
    const r = runRestore(fx, { [flag]: null })
    assert.notEqual(r.status, 0, flag)
    assert.match(out(r), new RegExp(flag.replace(/-/g, '\\-')))
  }
  assert.deepEqual(wranglerLines(fx), [])
})

test('restore: malformed ID is refused', () => {
  const fx = fixture()
  for (const bad of ['not-a-uuid', '11111111-1111-4111-8111', 'zzzzzzzz-1111-4111-8111-111111111111', '']) {
    const r = runRestore(fx, { '--database-id': bad })
    assert.notEqual(r.status, 0, JSON.stringify(bad))
  }
  assert.deepEqual(wranglerLines(fx), [])
})

test('restore: target != expected is refused; expected == production is refused', () => {
  const fx = fixture()
  let r = runRestore(fx, { '--expected-database-id': OTHER_ID })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /does not match expected/)
  r = runRestore(fx, { '--expected-database-id': PROD_ID })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /production/)
  assert.deepEqual(wranglerLines(fx), [])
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
  assert.deepEqual(wranglerLines(fx), [])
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
  assert.deepEqual(wranglerLines(fx), [])
})

test('restore: --execute without exact --confirm-execute is refused', () => {
  const fx = fixture()
  let r = runRestore(fx, {}, ['--execute'])
  assert.notEqual(r.status, 0)
  assert.match(out(r), /--confirm-execute/)
  r = runRestore(fx, { '--confirm-execute': 'vidoza-content-restore-other' }, ['--execute'])
  assert.notEqual(r.status, 0)
  assert.deepEqual(wranglerLines(fx), [])
})

test('restore: name-based production refusal kept as defence-in-depth', () => {
  const fx = fixture()
  const r = runRestore(fx, {
    '--database': PROD_DB, '--confirm-target': PROD_DB,
  })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /production/)
  assert.deepEqual(wranglerLines(fx), [])
  // Argument-injection-shaped names never reach wrangler.
  const r2 = runRestore(fx, {
    '--database': '-restore-test', '--confirm-target': '-restore-test',
  })
  assert.notEqual(r2.status, 0)
  assert.match(out(r2), /invalid database name/)
  assert.deepEqual(wranglerLines(fx), [])
})

// ---- Phase 03: Cloudflare-resolved identity (alias / fake / missing) ----

test('restore: target aliasing production UUID under isolated name is refused (dry-run and execute)', () => {
  // Inventory truth: the isolated-sounding name IS the production DB.
  // Supplied IDs are internally consistent and differ from each other,
  // so only real resolution can catch this.
  for (const extra of [[], ['--execute']]) {
    const fx = fixture(VALID_SQL, {
      inventory: [
        { uuid: PROD_ID, name: DB },
        { uuid: PROD_ID, name: PROD_DB },
      ],
    })
    const overrides = extra.length ? { '--confirm-execute': DB } : {}
    const r = runRestore(fx, overrides, extra)
    assert.notEqual(r.status, 0, out(r))
    assert.match(out(r), /alias|production/)
    assert.deepEqual(wranglerWrites(fx), [])
    assert.ok(!wranglerLines(fx).some(l => l.startsWith('d1 execute')))
  }
})

test('restore: fake target UUID (not the resolved one) is refused', () => {
  const fx = fixture(VALID_SQL, {
    inventory: [
      { uuid: OTHER_ID, name: DB },
      { uuid: PROD_ID, name: PROD_DB },
    ],
  })
  const r = runRestore(fx) // supplies TARGET_ID, inventory says OTHER_ID
  assert.notEqual(r.status, 0)
  assert.match(out(r), /does not match the Cloudflare-resolved UUID/)
  assert.deepEqual(wranglerWrites(fx), [])
})

test('restore: fake production UUID is refused against independently resolved production', () => {
  const fx = fixture()
  const r = runRestore(fx, { '--production-database-id': OTHER_ID })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /independently resolved production UUID/)
  assert.deepEqual(wranglerWrites(fx), [])
})

test('restore: missing Cloudflare data refuses fail-closed (dry-run included)', () => {
  const cases = [
    ['target not in inventory', { inventory: [{ uuid: PROD_ID, name: PROD_DB }] },
      /not in the Cloudflare D1 inventory/],
    ['production not in inventory', { inventory: [{ uuid: TARGET_ID, name: DB }] },
      /production .*not in the Cloudflare D1 inventory/],
    ['empty inventory', { inventory: [] }, /inventory is empty/],
    ['malformed list JSON', { listRaw: 'not json at all' }, /not valid JSON/],
    ['empty list output', { listRaw: '' }, /no Cloudflare data|no data/],
    ['list command fails', { listExit: 1 }, /d1 list --json failed/],
    ['info target fails', { info: { [DB]: { exit: 1 } } }, /d1 info for target/],
    ['info production fails', { info: { [PROD_DB]: { exit: 1 } } }, /d1 info for production/],
    ['info target disagrees', { info: { [DB]: { value: { uuid: OTHER_ID, name: DB } } } },
      /disagrees with the inventory/],
    ['info production disagrees', { info: { [PROD_DB]: { value: { uuid: OTHER_ID, name: PROD_DB } } } },
      /disagrees with the inventory/],
    ['duplicate inventory name', {
      inventory: [...defaultInventory(), { uuid: OTHER_ID, name: DB }],
    }, /duplicate name/],
    ['duplicate inventory UUID (alias entry)', {
      inventory: [...defaultInventory(), { uuid: TARGET_ID, name: 'vidoza-content-restore-alias' }],
    }, /alias\/ambiguous/],
    ['inventory entry without UUID', {
      inventory: [{ name: DB }, { uuid: PROD_ID, name: PROD_DB }],
    }, /no valid UUID/],
  ]
  for (const [label, scenario, pattern] of cases) {
    const fx = fixture(VALID_SQL, scenario)
    const r = runRestore(fx)
    assert.notEqual(r.status, 0, `${label}: ${out(r)}`)
    assert.match(out(r), pattern, label)
    assert.deepEqual(wranglerWrites(fx), [], label)
    assert.ok(!wranglerLines(fx).some(l => l.startsWith('d1 execute')), label)
  }
})

test('restore: wrangler missing refuses even in dry-run (identity unproven)', () => {
  const fx = fixture()
  const r = runRestore(fx, {}, [], { VIDOZA_WRANGLER_BIN: '/nonexistent/wrangler-xyz' })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /wrangler not found/)
  assert.deepEqual(wranglerLines(fx), [])
})

test('restore: node JSON parser path resolves and refuses identically', () => {
  const fx = fixture()
  let r = runRestore(fx, {}, [], { VIDOZA_IDENTITY_PARSER: 'node' })
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /identity resolved from Cloudflare/)
  assert.deepEqual(wranglerWrites(fx), [])

  const fx2 = fixture(VALID_SQL, {
    inventory: [
      { uuid: PROD_ID, name: DB },
      { uuid: PROD_ID, name: PROD_DB },
    ],
  })
  r = runRestore(fx2, {}, [], { VIDOZA_IDENTITY_PARSER: 'node' })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /alias|production/)
  assert.deepEqual(wranglerWrites(fx2), [])

  const fx3 = fixture()
  r = runRestore(fx3, {}, [], { VIDOZA_IDENTITY_PARSER: 'bogus' })
  assert.notEqual(r.status, 0)
  assert.match(out(r), /VIDOZA_IDENTITY_PARSER/)
  assert.deepEqual(wranglerLines(fx3), [])
})

test('restore: execute simulation with stub wrangler+gpg (valid SQL), re-resolves before write', () => {
  const fx = fixture()
  const hasSqlite = spawnSync('sqlite3', ['--version'], { encoding: 'utf8' }).status === 0
  const r = runRestore(fx, { '--confirm-execute': DB }, ['--execute'])
  if (!hasSqlite) {
    // Documented fallback: without sqlite3, execute must refuse.
    assert.notEqual(r.status, 0)
    assert.match(out(r), /sqlite3 not found/)
    assert.deepEqual(wranglerWrites(fx), [])
    return
  }
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /integrity_check ok/)
  const lines = wranglerLines(fx)
  // Identity resolved twice (start + immediately before the write).
  assert.equal(lines.filter(l => l === 'd1 list --json').length, 2)
  const writeIdx = lines.findIndex(l => l.startsWith('d1 execute') && l.includes('--file'))
  assert.ok(writeIdx > 0)
  assert.equal(lines[writeIdx - 1], `d1 info ${PROD_DB} --json`,
    're-resolution must immediately precede the write')
  assert.match(lines[writeIdx], new RegExp(`^d1 execute ${DB} --remote --env restore --file `))
  assert.match(lines[writeIdx + 1], /--command SELECT name FROM sqlite_master/)
  assert.equal(wranglerWrites(fx).length, 1)
  assert.ok(!out(r).includes(TARGET_ID) && !out(r).includes(PROD_ID))
})

test('restore: invalid SQL is rejected before any wrangler write', () => {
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
    assert.ok(wranglerReads(fx).length > 0, 'identity resolution still ran read-only')
    assert.deepEqual(wranglerWrites(fx), [], JSON.stringify(bad))
    assert.ok(!wranglerLines(fx).some(l => l.startsWith('d1 execute')))
  }
})

// ---- Phase 04: deploy.mjs gate + binding verification ----
// The connector is always stubbed (VIDOZA_CLOUDFLARE_BIN): it logs the
// kind of each execute call and serves fixture config/inventory for the
// binding check. A real deploy can never happen from these tests.

const CANARY = 'canary-plain-value-must-not-print'
function validBindingPayload() {
  const envConfig = (envName, branch, boundId) => ({
    d1_databases: { CONTENT_DB: { id: boundId } },
    env_vars: {
      VIDOZA_ENVIRONMENT: { type: 'plain_text', value: envName },
      CF_PAGES_BRANCH: { type: 'plain_text', value: branch },
      VIDOZA_D1_DATABASE_ID: { type: 'plain_text', value: boundId },
      VIDOZA_PRODUCTION_D1_DATABASE_ID: { type: 'plain_text', value: PROD_ID },
      SOME_PLAIN_VAR: { type: 'plain_text', value: CANARY },
    },
  })
  return {
    project: {
      name: 'vidoza-web',
      production_branch: 'main',
      deployment_configs: {
        production: envConfig('production', 'main', PROD_ID),
        preview: envConfig('preview', 'preview', TARGET_ID),
      },
    },
    databases: [
      { uuid: PROD_ID, name: PROD_DB },
      { uuid: TARGET_ID, name: 'vidoza-content-preview' },
    ],
  }
}

function deployFixture(scenario = { payload: validBindingPayload() }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidoza-deploy-test-'))
  // Minimal dist/ so a fully-valid simulated deploy can proceed through
  // the upload phases against the stub.
  fs.mkdirSync(path.join(dir, 'dist', 'assets'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<!doctype html><title>t</title>')
  fs.writeFileSync(path.join(dir, 'dist', 'assets', 'index-test.js'), 'console.log(1)')
  fs.writeFileSync(path.join(dir, 'dist', '_worker.js'), 'export default {}')
  fs.writeFileSync(path.join(dir, 'dist', '_headers'), '/*\n  X-Test: 1\n')
  const bin = path.join(dir, 'bin')
  fs.mkdirSync(bin)
  const log = path.join(dir, 'connector.log')
  const scenarioFile = path.join(dir, 'connector-scenario.json')
  const setScenario = (s) => fs.writeFileSync(scenarioFile, JSON.stringify(s))
  setScenario(scenario)
  const stub = path.join(bin, 'cloudflare')
  fs.writeFileSync(stub, [
    '#!/usr/bin/env node',
    "const fs = require('fs')",
    `const scenario = JSON.parse(fs.readFileSync(${JSON.stringify(scenarioFile)}, 'utf8'))`,
    'const argv = process.argv.slice(2)',
    "const code = JSON.parse(argv[argv.indexOf('--arguments-json') + 1]).code",
    "let kind = 'OTHER'",
    "if (code.includes('VIDOZA_BINDING_INVENTORY_CHECK_V1')) kind = 'BINDING_CHECK'",
    "else if (code.includes('/deployments')) kind = 'CREATE_DEPLOYMENT'",
    "else if (code.includes('assets/upload') || code.includes('upload-token')) kind = 'UPLOAD'",
    `fs.appendFileSync(${JSON.stringify(log)}, kind + '\\n')`,
    "if (kind === 'BINDING_CHECK') {",
    '  if (scenario.exit) process.exit(scenario.exit)',
    "  process.stdout.write(scenario.raw !== undefined ? scenario.raw : JSON.stringify({ result: scenario.payload }))",
    '  process.exit(0)',
    '}',
    "process.stdout.write('{}')",
    '',
  ].join('\n'), { mode: 0o755 })
  const kinds = () => fs.existsSync(log)
    ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
  const run = (args, env = {}, cwd = dir) => spawnSync(process.execPath, [DEPLOY, ...args], {
    cwd, encoding: 'utf8',
    env: { ...process.env, VIDOZA_CLOUDFLARE_BIN: stub, ...env },
  })
  return { dir, stub, log, kinds, setScenario, run }
}

function runDeploy(args, env = {}) {
  // Gate/dry-run tests: connector stubbed so even a gate regression
  // cannot reach the real connector.
  const fx = deployFixture()
  return { r: fx.run(args, env, ROOT), fx }
}

test('deploy: default is dry-run, exits 0, no connector call, no production action', () => {
  const { r, fx } = runDeploy([], { VIDOZA_D1_DATABASE_ID: 'must-not-be-printed-value' })
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /dry-run/)
  assert.match(r.stdout, /project: vidoza-web/)
  assert.match(r.stdout, /production action would occur: NO/)
  assert.ok(!out(r).includes('must-not-be-printed-value'), 'env values must not be printed')
  assert.match(r.stdout, /VIDOZA_D1_DATABASE_ID=set/)
  assert.deepEqual(fx.kinds(), [], 'dry-run must not call the connector')
})

test('deploy: explicit --dry-run also exits 0 without deploying or calling connector', () => {
  const { r, fx } = runDeploy(['--dry-run', '--branch=feature-x'])
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /branch: feature-x/)
  assert.match(r.stdout, /production action would occur: NO/)
  assert.deepEqual(fx.kinds(), [])
})

test('deploy: unknown flag fails before any connector call', () => {
  const { r, fx } = runDeploy(['--bogus'])
  assert.notEqual(r.status, 0)
  assert.match(out(r), /unknown flag/)
  assert.deepEqual(fx.kinds(), [])
})

test('deploy: production without confirmations fails before any connector call', () => {
  for (const args of [
    ['--production'],
    ['--production', '--branch=main'],
    ['--production', '--branch=main', '--confirm-production=vidoza-web'], // no --owner-authorized
    ['--production', '--branch=main', '--owner-authorized'], // no confirm
    ['--production', '--branch=main', '--confirm-production=wrong', '--owner-authorized'],
  ]) {
    const { r, fx } = runDeploy(args)
    assert.notEqual(r.status, 0, args.join(' '))
    assert.deepEqual(fx.kinds(), [], args.join(' '))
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
    const { r, fx } = runDeploy(args)
    assert.notEqual(r.status, 0, args.join(' '))
    assert.deepEqual(fx.kinds(), [], args.join(' '))
  }
})

test('deploy: production with wrong branch fails even with confirmations', () => {
  const { r, fx } = runDeploy(['--production', '--branch=feature-x',
    '--confirm-production=vidoza-web', '--owner-authorized'])
  assert.notEqual(r.status, 0)
  assert.match(out(r), /--branch=main/)
  assert.deepEqual(fx.kinds(), [])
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
    const { r, fx } = runDeploy(args)
    assert.notEqual(r.status, 0, args.join(' '))
    assert.deepEqual(fx.kinds(), [], args.join(' '))
  }
})

// ---- Deployment-time binding verification against inventory ----

const PREVIEW_ARGS = ['--preview', '--branch=feature-x', '--confirm-preview=vidoza-web']
const PRODUCTION_ARGS = ['--production', '--branch=main',
  '--confirm-production=vidoza-web', '--owner-authorized']

test('deploy: preview with valid binding config verifies first, then uploads (stubbed)', () => {
  const fx = deployFixture()
  const r = fx.run(PREVIEW_ARGS)
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /binding verification: OK/)
  const kinds = fx.kinds()
  assert.equal(kinds[0], 'BINDING_CHECK', 'binding check must precede any upload')
  assert.ok(kinds.includes('UPLOAD') && kinds.includes('CREATE_DEPLOYMENT'), kinds.join(','))
  assert.ok(!out(r).includes(PROD_ID) && !out(r).includes(TARGET_ID), 'full IDs must not print')
  assert.ok(!out(r).includes(CANARY), 'config values must not print')
})

test('deploy: production with valid binding config verifies first, then uploads (stubbed)', () => {
  const fx = deployFixture()
  const r = fx.run(PRODUCTION_ARGS)
  assert.equal(r.status, 0, out(r))
  assert.match(r.stdout, /binding verification: OK/)
  assert.equal(fx.kinds()[0], 'BINDING_CHECK')
  assert.ok(fx.kinds().includes('CREATE_DEPLOYMENT'))
  assert.ok(!out(r).includes(CANARY))
})

test('deploy: binding/inventory mismatch refuses before any upload (fail-closed)', () => {
  const mutate = (fn) => {
    const p = validBindingPayload()
    fn(p)
    return { payload: p }
  }
  const cases = [
    ['preview binding missing', mutate(p => { delete p.project.deployment_configs.preview.d1_databases })],
    ['production binding missing', mutate(p => { delete p.project.deployment_configs.production.d1_databases })],
    ['preview config missing', mutate(p => { delete p.project.deployment_configs.preview })],
    ['production config missing', mutate(p => { delete p.project.deployment_configs.production })],
    ['preview binding fake UUID not in inventory', mutate(p => {
      p.project.deployment_configs.preview.d1_databases.CONTENT_DB.id = OTHER_ID
      p.project.deployment_configs.preview.env_vars.VIDOZA_D1_DATABASE_ID.value = OTHER_ID
    })],
    ['production binding fake UUID not in inventory', mutate(p => {
      p.project.deployment_configs.production.d1_databases.CONTENT_DB.id = OTHER_ID
    })],
    ['preview binding aliases production', mutate(p => {
      p.project.deployment_configs.preview.d1_databases.CONTENT_DB.id = PROD_ID
      p.project.deployment_configs.preview.env_vars.VIDOZA_D1_DATABASE_ID.value = PROD_ID
    })],
    ['production binding resolves to wrong database name', mutate(p => {
      p.databases[0].name = 'vidoza-content-other'
    })],
    ['declared bound ID mismatch (preview)', mutate(p => {
      p.project.deployment_configs.preview.env_vars.VIDOZA_D1_DATABASE_ID.value = OTHER_ID
    })],
    ['declared production ID mismatch (preview)', mutate(p => {
      p.project.deployment_configs.preview.env_vars.VIDOZA_PRODUCTION_D1_DATABASE_ID.value = OTHER_ID
    })],
    ['declared production ID mismatch (production)', mutate(p => {
      p.project.deployment_configs.production.env_vars.VIDOZA_PRODUCTION_D1_DATABASE_ID.value = OTHER_ID
    })],
    ['declared bound ID missing (preview)', mutate(p => {
      delete p.project.deployment_configs.preview.env_vars.VIDOZA_D1_DATABASE_ID
    })],
    ['environment declaration mismatch', mutate(p => {
      p.project.deployment_configs.preview.env_vars.VIDOZA_ENVIRONMENT.value = 'production'
    })],
    ['preview branch declares main', mutate(p => {
      p.project.deployment_configs.preview.env_vars.CF_PAGES_BRANCH.value = 'main'
    })],
    ['production branch declaration wrong', mutate(p => {
      p.project.deployment_configs.production.env_vars.CF_PAGES_BRANCH.value = 'feature-x'
    })],
    ['empty inventory', mutate(p => { p.databases = [] })],
    ['duplicate inventory UUID (alias entry)', mutate(p => {
      p.databases.push({ uuid: PROD_ID, name: 'vidoza-content-alias' })
    })],
    ['duplicate inventory name', mutate(p => {
      p.databases.push({ uuid: OTHER_ID, name: PROD_DB })
    })],
    ['project name wrong', mutate(p => { p.project.name = 'someone-else' })],
    ['production_branch wrong', mutate(p => { p.project.production_branch = 'develop' })],
    ['production_branch missing', mutate(p => { delete p.project.production_branch })],
    ['connector read fails', { exit: 1 }],
    ['connector output malformed', { raw: 'not json at all' }],
    ['connector output empty', { raw: '' }],
    ['connector payload missing fields', { payload: { error: 'd1-inventory-malformed' } }],
  ]
  for (const [label, scenario] of cases) {
    const fx = deployFixture(scenario)
    const r = fx.run(PREVIEW_ARGS)
    assert.notEqual(r.status, 0, `${label}: ${out(r)}`)
    assert.match(out(r), /binding verification failed/, label)
    assert.deepEqual(fx.kinds(), ['BINDING_CHECK'],
      `${label}: only the read-only check may run, no upload/deployment`)
    assert.ok(!out(r).includes(CANARY), label)
  }
})

test('deploy: preview aliasing production also blocks a production deploy', () => {
  const p = validBindingPayload()
  p.project.deployment_configs.preview.d1_databases.CONTENT_DB.id = PROD_ID
  p.project.deployment_configs.preview.env_vars.VIDOZA_D1_DATABASE_ID.value = PROD_ID
  const fx = deployFixture({ payload: p })
  const r = fx.run(PRODUCTION_ARGS)
  assert.notEqual(r.status, 0, out(r))
  assert.match(out(r), /aliases the production/)
  assert.deepEqual(fx.kinds(), ['BINDING_CHECK'])
})
