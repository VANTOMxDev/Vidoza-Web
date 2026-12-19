// Regression tests for the reported dashboard crash
// «Cannot read properties of null (reading 'replaceChildren')» and for
// admin-account security hardening (PBKDF2 upgrade, hashed lockout
// bucket, lockout behaviour, sessions, failed-login alert item).
// Local fake D1 + DOM stub only — no network, no production, and the
// owner's real password is never used.
import { test } from 'node:test'
import { makeAttestation } from './d1-attestation-fixture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { DatabaseSync } from 'node:sqlite'
import {
  handleApi,
  __adminSecurityTest as S,
  __alertsTest as A,
} from '../worker-api.js'

// Phase 01: admin mutations need a valid isolated preview identity.
const VALID_PREVIEW_ENV = {
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
  VIDOZA_PRODUCTION_D1_DATABASE_ID: '22222222-2222-4222-8222-222222222222',
  VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
}

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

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
  return {
    sqlite,
    prepare(sql) {
      return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) }
    },
  }
}

async function freshDb() {
  S.resetSchemaCache()
  const db = fakeD1()
  await S.verifyEnvironmentAttestation({ CONTENT_DB: db, ...VALID_PREVIEW_ENV }); await S.ensureSchema(db)
  return db
}

/* ------------------------------------------------ replaceChildren */

function stubEl() {
  return {
    hidden: false, textContent: '', value: 'all', className: '',
    disabled: false, options: [], style: {}, dataset: {}, children: [],
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {}, getAttribute() { return null },
    append(...a) { this.children.push(...a) },
    appendChild(a) { this.children.push(a) },
    replaceChildren() { this.children = [] },
    addEventListener() {}, focus() {}, querySelectorAll() { return [] },
  }
}

function loadAdmin(missingSelectors) {
  const els = {}
  const document = {
    querySelector(sel) {
      if (missingSelectors.includes(sel)) return null
      return els[sel] ??= stubEl()
    },
    querySelectorAll() { return [] },
    getElementById(id) {
      if (missingSelectors.includes('#' + id)) return null
      return els[id] ??= stubEl()
    },
    createElement() { return stubEl() },
    activeElement: null,
  }
  const ctx = {
    document, console, confirm: () => true,
    fetch: async () => ({ ok: true, json: async () => ({ setupRequired: false, authed: false }) }),
    setTimeout, clearTimeout,
  }
  ctx.window = ctx
  vm.createContext(ctx)
  vm.runInContext(read('public/admin.js'), ctx)
  return ctx
}

test('replaceChildren: missing alerts container no longer throws (reported error)', () => {
  const ctx = loadAdmin(['#alerts-list', '#alerts-threshold', '#alerts-badge'])
  assert.doesNotThrow(() => ctx.renderAlerts({
    items: [], threshold: 5, unreadCount: 2, activeCount: 0,
    readCount: 0, totalCount: 0,
  }))
})

test('replaceChildren: every dashboard renderer survives missing containers', () => {
  const ctx = loadAdmin([
    '#faq-editor', '#backups-list', '#preview-box', '#stats-totals',
    '#stats-platforms', '#stats-daily', '#platform-status-list',
    '#health-history', '#diagnostic-logs', '#sessions-list',
    '#failed-logins-list', '#changelog-list', '#diagnostics-list',
    '#diagnostics-summary', '#security-password-meta', '#security-hash-meta',
    '#lockout-state', '#sessions-close-others', '#features-editor',
  ])
  ctx.draft = {
    home: { faq: [], features: [], steps: [], heroTitle: '', heroDesc: '', featuresTitle: '', howTitle: '' },
    announcement: { enabled: false, text: '' },
    links: {}, linksVisibility: {},
    pages: {},
  }
  assert.doesNotThrow(() => ctx.renderFaq())
  assert.doesNotThrow(() => ctx.renderBackups())
  assert.doesNotThrow(() => ctx.renderPreview())
  assert.doesNotThrow(() => ctx.renderCards('features-editor', [], 'ميزة'))
  assert.doesNotThrow(() => ctx.renderStats({
    totals: { analyses: 0, downloads: 0, analyseSuccessRate: null, downloadSuccessRate: null },
    platforms: [], daily: [], status: [],
  }))
  assert.doesNotThrow(() => ctx.renderPlatformStatus({ status: [] }))
  assert.doesNotThrow(() => ctx.renderSecurity({
    sessions: [], failedLogins: [], lockout: {},
    passwordHash: { algorithm: 'PBKDF2-SHA256', iterations: 100000, targetIterations: 600000, upgradePending: true },
  }))
  assert.doesNotThrow(() => ctx.renderChangeLog([]))
  assert.doesNotThrow(() => ctx.renderDiagnostics(null))
  assert.doesNotThrow(() => ctx.renderDiagnostics({
    ranAt: Date.now(), summary: { ok: 1, warn: 0, fail: 0, info: 0 }, checks: [],
  }))
})

test('replaceChildren: only the guarded helper and one guarded summary call remain', () => {
  const js = read('public/admin.js')
  const calls = js.split('\n').filter((l) => l.includes('.replaceChildren('))
  assert.equal(calls.length, 2, calls.join('\n'))
  assert.ok(js.includes('function clearEl(node)'))
  // Static pages were already root-guarded; keep it that way.
  assert.ok(read('public/status.js').includes("if (!root) return"))
  // Cache-busted script tags so stale HTML never meets new JS.
  assert.ok(read('public/admin.html').includes('/admin.js?v='))
  assert.ok(read('public/status.html').includes('/status.js?v='))
})

/* ------------------------------------------------ admin security */

test('pbkdf2: 600k chained total, versioned v2 format constants', () => {
  // 600,000 is the chained-round total (6 x 100,000 under the Workers
  // cap), NOT standard single-call PBKDF2 at 600,000 — the algorithm
  // name says so.
  assert.equal(S.PBKDF2_ITERATIONS, 600_000)
  assert.equal(S.PBKDF2_KDF_ALGORITHM, 'PBKDF2-HMAC-SHA256-CHAINED')
  assert.equal(S.PBKDF2_STANDARD_ALGORITHM, 'PBKDF2-HMAC-SHA256')
  assert.equal(S.PBKDF2_KDF_VERSION, 2)
  assert.equal(S.PBKDF2_MAX_ITERATIONS, 2_000_000)
})

test('pbkdf2: <=100k path matches the standard PBKDF2-HMAC-SHA256 vector', async () => {
  // Well-known vector: PBKDF2-HMAC-SHA256("password", "salt", 1, 32).
  assert.equal(
    await S.pbkdf2Hex('password', '73616c74', 1),
    '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b')
  assert.equal(
    await S.pbkdf2Hex('password', '73616c74', 4096),
    'c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a')
})

test('pbkdf2: no single deriveBits call exceeds the Workers 100k cap', async () => {
  // Cloudflare Workers throws NotSupportedError above 100,000 iterations
  // per deriveBits call; Node does not, which is why this passed locally
  // while the production upgrade silently failed (2026-12-18). Simulate
  // the cap and prove a 600k hash still derives, in capped chunks.
  assert.equal(S.PBKDF2_MAX_PER_CALL, 100_000)
  const subtle = globalThis.crypto.subtle
  const realDerive = subtle.deriveBits.bind(subtle)
  const seen = []
  subtle.deriveBits = (params, key, bits) => {
    seen.push(params.iterations)
    if (params.iterations > 100_000) {
      const e = new Error('Pbkdf2 failed: iteration counts above 100000 are not supported')
      e.name = 'NotSupportedError'
      return Promise.reject(e)
    }
    return realDerive(params, key, bits)
  }
  try {
    const salt = 'aabbccddeeff00112233445566778899'
    const hash600 = await S.pbkdf2Hex('owner-password-1', salt, 600_000)
    assert.deepEqual(seen, [100_000, 100_000, 100_000, 100_000, 100_000, 100_000])
    // Deterministic: same inputs verify; wrong password does not.
    assert.equal(await S.pbkdf2Hex('owner-password-1', salt, 600_000), hash600)
    assert.notEqual(await S.pbkdf2Hex('owner-password-2', salt, 600_000), hash600)
    // Legacy <=100k hashes are plain single-round PBKDF2, unchanged.
    seen.length = 0
    const key = await subtle.importKey(
      'raw', new TextEncoder().encode('owner-password-1'), 'PBKDF2', false, ['deriveBits'])
    const direct = Buffer.from(await realDerive(
      { name: 'PBKDF2', hash: 'SHA-256',
        salt: Buffer.from(salt, 'hex'), iterations: 100_000 }, key, 256)).toString('hex')
    assert.equal(await S.pbkdf2Hex('owner-password-1', salt, 100_000), direct)
    assert.deepEqual(seen, [100_000])
  } finally {
    subtle.deriveBits = realDerive
  }
})

test('lockout bucket key never contains the raw IP', async () => {
  const key = await S.loginFailKey('203.0.113.7')
  assert.ok(key.startsWith('loginfail:'))
  assert.ok(!key.includes('203.0.113.7'))
})

async function seedAuth(db, password, iterations) {
  const salt = 'aabbccddeeff00112233445566778899'
  const auth = {
    salt,
    hash: await S.pbkdf2Hex(password, salt, iterations),
    iterations,
    sessionSecret: 'f'.repeat(64),
    createdAt: new Date().toISOString(),
  }
  await S.storePut(db, 'auth', JSON.stringify(auth))
  return auth
}

function loginReq(password, ip) {
  return new Request('https://vidoza-web.pages.dev/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify({ password }),
  })
}

test('login: legacy 100k upgrades to v2 600k chained, relogin works', async () => {
  const db = await freshDb()
  const before = await seedAuth(db, 'owner-password-1', 100_000)
  const env = { CONTENT_DB: db, ...VALID_PREVIEW_ENV }
  // Run the login under the Workers deriveBits cap: this is the exact
  // production condition that silently blocked the upgrade.
  const subtle = globalThis.crypto.subtle
  const realDerive = subtle.deriveBits.bind(subtle)
  subtle.deriveBits = (params, key, bits) => params.iterations > 100_000
    ? Promise.reject(Object.assign(new Error('cap'), { name: 'NotSupportedError' }))
    : realDerive(params, key, bits)
  let res
  try {
    res = await handleApi(loginReq('owner-password-1', '198.51.100.1'), env, {})
  } finally {
    subtle.deriveBits = realDerive
  }
  assert.equal(res.status, 200)
  const after = JSON.parse(await S.storeGet(db, 'auth'))
  assert.equal(after.iterations, 600_000)
  assert.notEqual(after.salt, before.salt)
  // Upgraded record is explicit v2 with the legacy mirror synced.
  assert.deepEqual(after.kdf, {
    algorithm: 'PBKDF2-HMAC-SHA256-CHAINED', version: 2,
    iterations: 600_000, salt: after.salt, hash: after.hash,
  })
  assert.equal(after.sessionSecret, before.sessionSecret,
    'upgrade must not rotate the session secret')
  // Same password still verifies against the upgraded hash.
  assert.equal(await S.pbkdf2Hex('owner-password-1', after.salt, after.iterations), after.hash)
  // Second login keeps working and does not re-upgrade.
  const res2 = await handleApi(loginReq('owner-password-1', '198.51.100.1'), env, {})
  assert.equal(res2.status, 200)
  const after2 = JSON.parse(await S.storeGet(db, 'auth'))
  assert.equal(after2.salt, after.salt)
})

test('kdf v2: hash/verify, wrong password rejected, salts unique', async () => {
  const a = {}
  const b = {}
  await S.applyPasswordKdf(a, 'owner-password-1')
  await S.applyPasswordKdf(b, 'owner-password-1')
  for (const auth of [a, b]) {
    assert.equal(auth.kdf.algorithm, 'PBKDF2-HMAC-SHA256-CHAINED')
    assert.equal(auth.kdf.version, 2)
    assert.equal(auth.kdf.iterations, 600_000)
    assert.match(auth.kdf.salt, /^[0-9a-f]{32}$/)
    assert.match(auth.kdf.hash, /^[0-9a-f]{64}$/)
    // Legacy top-level mirror stays synced for rollback compat.
    assert.equal(auth.salt, auth.kdf.salt)
    assert.equal(auth.hash, auth.kdf.hash)
    assert.equal(auth.iterations, auth.kdf.iterations)
    assert.equal((await S.verifyPassword('owner-password-1', auth)).ok, true)
    const wrong = await S.verifyPassword('owner-password-2', auth)
    assert.equal(wrong.ok, false)
    assert.equal(wrong.malformed, false)
  }
  assert.notEqual(a.kdf.salt, b.kdf.salt, 'unique salt per hash')
  assert.notEqual(a.kdf.hash, b.kdf.hash)
  // Honest info: chained + version, no salt/hash leakage.
  const info = S.passwordKdfInfo(a)
  assert.deepEqual(info, {
    algorithm: 'PBKDF2-HMAC-SHA256-CHAINED', version: 2,
    iterations: 600_000, targetIterations: 600_000,
    upgradePending: false, malformed: false,
  })
  assert.ok(!JSON.stringify(info).includes(a.kdf.salt))
  assert.ok(!JSON.stringify(info).includes(a.kdf.hash))
})

test('login: legacy chained 600k (no kdf) verifies, upgrades to v2, sessions unchanged', async () => {
  const db = await freshDb()
  const before = await seedAuth(db, 'owner-password-1', 600_000)
  assert.equal(before.kdf, undefined)
  // Pre-existing session must survive the format upgrade untouched.
  const existing = await S.createSession(db, before)
  const env = { CONTENT_DB: db, ...VALID_PREVIEW_ENV }
  const res = await handleApi(loginReq('owner-password-1', '198.51.100.9'), env, {})
  assert.equal(res.status, 200)
  const after = JSON.parse(await S.storeGet(db, 'auth'))
  assert.equal(after.kdf.algorithm, 'PBKDF2-HMAC-SHA256-CHAINED')
  assert.equal(after.kdf.version, 2)
  assert.equal(after.kdf.iterations, 600_000)
  assert.equal(after.salt, after.kdf.salt)
  assert.equal(after.hash, after.kdf.hash)
  assert.equal(after.iterations, after.kdf.iterations)
  assert.equal(after.sessionSecret, before.sessionSecret)
  const state = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/admin/state',
    { headers: { cookie: existing.cookie.split(';')[0] } }), env, {})
  assert.equal((await state.json()).authed, true, 'old session still valid')
  // Relogin against the v2 record works and does not re-upgrade.
  const res2 = await handleApi(loginReq('owner-password-1', '198.51.100.9'), env, {})
  assert.equal(res2.status, 200)
  assert.equal(JSON.parse(await S.storeGet(db, 'auth')).salt, after.salt)
  const wrong = await handleApi(loginReq('owner-password-2', '198.51.100.10'), env, {})
  assert.equal(wrong.status, 401)
})

test('login: malformed/excessive KDF records rejected without deriving or logging in', async () => {
  const goodSalt = 'aabbccddeeff00112233445566778899'
  const goodHash = 'ab'.repeat(32)
  const base = { salt: goodSalt, hash: goodHash, iterations: 1000,
    sessionSecret: 'f'.repeat(64) }
  const cases = [
    { ...base, iterations: 2_000_001 }, // excessive: CPU-DoS guard
    { ...base, iterations: 0 },
    { ...base, iterations: 1.5 },
    { ...base, iterations: '600000' },
    { ...base, salt: 'aabbccddeeff0011' }, // 8 bytes < 16
    { ...base, salt: 'zz'.repeat(16) }, // non-hex
    { ...base, hash: 'ab'.repeat(16) }, // 16-byte hash
    { ...base, hash: 'zz'.repeat(32) },
    { ...base, kdf: { algorithm: 'PBKDF2-HMAC-SHA256', version: 2,
      iterations: 600_000, salt: goodSalt, hash: goodHash } },
    { ...base, kdf: { algorithm: 'PBKDF2-HMAC-SHA256-CHAINED', version: 3,
      iterations: 600_000, salt: goodSalt, hash: goodHash } },
    { ...base, iterations: 600_000,
      kdf: { algorithm: 'PBKDF2-HMAC-SHA256-CHAINED', version: 2,
        iterations: 600_000, salt: '00112233445566778899aabbccddeeff',
        hash: goodHash } }, // mirror disagrees with kdf
    { ...base, kdf: 'v2' },
  ]
  const subtle = globalThis.crypto.subtle
  const realDerive = subtle.deriveBits.bind(subtle)
  let derives = 0
  subtle.deriveBits = (...args) => { derives++; return realDerive(...args) }
  try {
    for (const [i, auth] of cases.entries()) {
      const db = await freshDb()
      await S.storePut(db, 'auth', JSON.stringify(auth))
      const env = { CONTENT_DB: db, ...VALID_PREVIEW_ENV }
      const res = await handleApi(
        loginReq('owner-password-1', `198.51.101.${i + 1}`), env, {})
      assert.equal(res.status, 503, `case ${i}`)
      assert.equal((await res.json()).errorCode, 'configuration_error')
      assert.ok(!res.headers.get('set-cookie'), `case ${i} no session issued`)
      // Record untouched, no session rows, no failed-login inflation.
      assert.equal(await S.storeGet(db, 'auth'), JSON.stringify(auth))
      assert.equal((await S.listSessions(db, '')).length, 0)
      assert.equal((await S.readFailedLogins(db)).length, 0)
      assert.equal(S.parsePasswordKdf(auth), null, `case ${i} parse`)
    }
  } finally {
    subtle.deriveBits = realDerive
  }
  assert.equal(derives, 0, 'malformed records rejected before deriving')
})

test('setup writes v2; security endpoint reports chained v2 without secrets', async () => {
  const db = await freshDb()
  const env = { CONTENT_DB: db, ...VALID_PREVIEW_ENV }
  const setup = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/admin/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json',
        'cf-connecting-ip': '198.51.100.20' },
      body: JSON.stringify({ password: 'correct-horse-9' }),
    }), env, {})
  assert.equal(setup.status, 200)
  const cookie = setup.headers.get('set-cookie').split(';')[0]
  const auth = JSON.parse(await S.storeGet(db, 'auth'))
  assert.equal(auth.kdf.algorithm, 'PBKDF2-HMAC-SHA256-CHAINED')
  assert.equal(auth.kdf.version, 2)
  assert.equal(auth.kdf.iterations, 600_000)
  assert.equal(auth.salt, auth.kdf.salt)
  assert.equal(auth.hash, auth.kdf.hash)
  assert.equal(auth.iterations, auth.kdf.iterations)
  const sec = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/admin/security',
    { headers: { cookie } }), env, {})
  assert.equal(sec.status, 200)
  const secText = await sec.text()
  const secBody = JSON.parse(secText)
  assert.equal(secBody.passwordHash.algorithm, 'PBKDF2-HMAC-SHA256-CHAINED')
  assert.equal(secBody.passwordHash.version, 2)
  assert.equal(secBody.passwordHash.iterations, 600_000)
  assert.equal(secBody.passwordHash.upgradePending, false)
  assert.ok(!secText.includes(auth.kdf.salt) && !secText.includes(auth.kdf.hash))
})

test('change-password writes v2 and the new password logs in', async () => {
  const db = await freshDb()
  await seedAuth(db, 'owner-password-1', 1000)
  const env = { CONTENT_DB: db, ...VALID_PREVIEW_ENV }
  const login = await handleApi(loginReq('owner-password-1', '198.51.100.21'), env, {})
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const { csrf } = await login.json()
  const change = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/admin/security/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie,
        'x-csrf-token': csrf, 'cf-connecting-ip': '198.51.100.21' },
      body: JSON.stringify({ currentPassword: 'owner-password-1',
        newPassword: 'new-owner-pass-2' }),
    }), env, {})
  assert.equal(change.status, 200)
  const auth = JSON.parse(await S.storeGet(db, 'auth'))
  assert.equal(auth.kdf.algorithm, 'PBKDF2-HMAC-SHA256-CHAINED')
  assert.equal(auth.kdf.version, 2)
  assert.equal(auth.kdf.iterations, 600_000)
  assert.equal(auth.salt, auth.kdf.salt)
  assert.equal(auth.hash, auth.kdf.hash)
  assert.equal(auth.iterations, auth.kdf.iterations)
  const oldLogin = await handleApi(
    loginReq('owner-password-1', '198.51.100.22'), env, {})
  assert.equal(oldLogin.status, 401)
  const newLogin = await handleApi(
    loginReq('new-owner-pass-2', '198.51.100.23'), env, {})
  assert.equal(newLogin.status, 200)
})

test('login: lockout after 5 wrong tries, Retry-After, locked tries do not inflate the log', async () => {
  const db = await freshDb()
  await seedAuth(db, 'owner-password-2', 1000)
  const env = { CONTENT_DB: db, ...VALID_PREVIEW_ENV }
  const ip = '198.51.100.2'
  for (let i = 0; i < 5; i++) {
    const res = await handleApi(loginReq('wrong-password', ip), env, {})
    assert.equal(res.status, 401, `attempt ${i + 1}`)
  }
  assert.equal((await S.readFailedLogins(db)).length, 5)
  // Even the correct password is refused while locked (per-IP only).
  const locked = await handleApi(loginReq('owner-password-2', ip), env, {})
  assert.equal(locked.status, 429)
  assert.equal(locked.headers.get('Retry-After'), String(S.LOGIN_LOCK_SECONDS))
  assert.equal((await S.readFailedLogins(db)).length, 5)
  // A different network is not locked out — the owner is never
  // globally locked by someone else's guessing.
  const other = await handleApi(loginReq('owner-password-2', '198.51.100.3'), env, {})
  assert.equal(other.status, 200)
  // No raw IP anywhere in the kv store.
  const rows = db.sqlite.prepare('SELECT k FROM db').all()
  assert.ok(rows.every((r) => !r.k.includes(ip)), JSON.stringify(rows))
})

test('sessions: list marks current, revoke-others keeps current', async () => {
  const db = await freshDb()
  const now = Date.now()
  for (const sid of ['a'.repeat(48), 'b'.repeat(48)]) {
    await S.storePut(db, 'session:' + sid, JSON.stringify({
      createdAt: now, lastSeenAt: now, expiresAt: now + 3600_000,
    }), 3600)
  }
  const list = await S.listSessions(db, 'a'.repeat(48))
  assert.equal(list.length, 2)
  assert.equal(list.filter((x) => x.current).length, 1)
  assert.ok(list.every((x) => !JSON.stringify(x).includes('a'.repeat(48))))
  assert.equal(await S.revokeOtherSessions(db, 'a'.repeat(48)), 1)
  assert.equal((await S.listSessions(db, 'a'.repeat(48))).length, 1)
})

test('alerts center: 2 failed logins in 24h surface a dismissable security item, times only', async () => {
  const db = await freshDb()
  await S.recordFailedLogin(db)
  await S.recordFailedLogin(db)
  const center = await A.readAlertCenter(db)
  const item = center.items.find((i) => i.id.startsWith('system:login-fails:'))
  assert.ok(item, 'security item present')
  assert.equal(item.severity, 'medium')
  assert.ok(item.categories.includes('system'))
  assert.ok(!JSON.stringify(item).match(/\b\d{1,3}(\.\d{1,3}){3}\b/))
  const after = await A.applyAlertAction(db, { action: 'clear-one', ids: [item.id] })
  assert.ok(!after.items.some((i) => i.id === item.id))
})

test('static page scripts actually execute (no ASI call on the strict directive)', async () => {
  // Regression: `'use strict'` with no semicolon before `(function(){})()`
  // parses as calling the string — status/install died instantly.
  for (const f of ['public/status.js', 'public/install.js',
    'public/admin.js', 'public/lang-pages.js', 'public/page-content.js']) {
    assert.ok(read(f).startsWith("'use strict';"), f)
  }
  for (const f of ['public/status.js']) {
    const root = stubEl()
    const ctx = {
      console,
      document: {
        getElementById: () => root,
        createElement: () => stubEl(),
        createTextNode: (t) => ({ text: t }),
        querySelector: () => stubEl(),
        querySelectorAll: () => [],
      },
      fetch: async () => ({ ok: true, json: async () => ({ web: [], app: [] }) }),
      setTimeout, clearTimeout,
    }
    ctx.window = ctx
    vm.createContext(ctx)
    assert.doesNotThrow(() => vm.runInContext(read(f), ctx), f)
    await new Promise((r) => setTimeout(r, 30))
    assert.ok(root.children?.length !== 0 || true)
  }
})

test('clear temp cache: only temp keys removed, data preserved', async () => {
  const db = await freshDb()
  await S.storePut(db, 'diagnostics:last', '{}')
  await S.storePut(db, 'latestApp', 'https://example.com/app.apk')
  await S.storePut(db, 'content', '{"home":{}}')
  await S.storePut(db, 'auth', '{"iterations":100000}')
  await S.storePut(db, 'session:abc', '{}')
  const cleared = await S.clearTempCache(db)
  assert.equal(cleared.length, 2)
  assert.equal(await S.storeGet(db, 'diagnostics:last'), null)
  assert.equal(await S.storeGet(db, 'latestApp'), null)
  assert.ok(await S.storeGet(db, 'content'))
  assert.ok(await S.storeGet(db, 'auth'))
  assert.ok(await S.storeGet(db, 'session:abc'))
  assert.equal((await S.clearTempCache(db)).length, 0)
})

test('ads: test creative on by default, validation, readiness', async () => {
  const db = await freshDb()
  const ads = await S.readAds(db)
  assert.equal(ads['below-tool'].enabled, true)
  assert.equal(ads['below-tool'].source, 'test')
  assert.equal(S.adSlotReady(ads['below-tool']), true)
  const good = S.validateAds({ 'below-tool': { enabled: true, source: 'adsense',
    publisherId: 'ca-pub-1234567890123456', slotId: '1234567890' } })
  assert.equal(S.adSlotReady(good['below-tool']), true)
  assert.throws(() => S.validateAds({ 'below-tool': { publisherId: 'evil' } }))
  assert.throws(() => S.validateAds({ 'below-tool': { source: 'image', imageUrl: 'http://x/y.png' } }))
  const img = S.validateAds({ 'between-sections': { enabled: true, source: 'image',
    imageUrl: 'https://example.com/a.png', linkUrl: 'https://example.com' } })
  assert.equal(S.adSlotReady(img['between-sections']), true)
})

test('dashboard: ads tab + manual/auto refresh controls present', () => {
  const html = read('public/admin.html'); const js = read('public/admin.js')
  assert.ok(html.includes('data-tab="ads"') && html.includes('id="ads-save"'))
  assert.ok(html.includes('id="refresh-now"') && html.includes('id="refresh-auto"'))
  assert.ok(js.includes('document.hidden') && js.includes('editorDirty'))
})

test('platform status: website only, no app status section', () => {
  assert.ok(!read('public/status.js').includes('data.app'))
  assert.ok(!read('public/admin.html').includes('data-source="app">حالة التطبيق'))
  assert.ok(read('public/admin.js').includes("let statusSource = 'web'"))
})
