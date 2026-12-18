// Comprehensive remediation WS3–WS10 (2026-12-18), local only:
// schema versioning + Preview/Production guard + encrypted backup/
// restore script guards, admin idle/rotation/cookie/password policy,
// unified error contract, API contract matrix, SEO/sitemap/robots,
// browser-fallback presence. Fake D1 (node:sqlite), no network, no
// production access. Lighthouse-100 surfaces (homepage HTML/CSS/JS)
// are deliberately untouched by this batch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { DatabaseSync } from 'node:sqlite'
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
function freshEnv(extra = {}) {
  R.resetSchemaCache()
  const db = fakeD1()
  return { db, env: { CONTENT_DB: db, ...extra } }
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
async function seedAuth(db, password, iterations = 1000) {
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
const cookiePair = (res) =>
  (res.headers.get('set-cookie') || '').split(';')[0]

// --------------------------------------------------------------- WS3
test('WS3 schema: version recorded; cold-isolate fast path is 1 read', async () => {
  const { db } = freshEnv()
  await S.ensureSchema(db)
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
  await S.ensureSchema(db)
  assert.equal(db.prepares - before, 1)
})

test('WS3 schema: database newer than code fails closed 503', async () => {
  const { db } = freshEnv()
  await S.ensureSchema(db)
  db.sqlite.prepare(
    "UPDATE schema_meta SET v=? WHERE k='schema_version'")
    .run(String(R.SCHEMA_VERSION + 1))
  R.resetSchemaCache()
  await assert.rejects(() => S.ensureSchema(db),
    (e) => e.status === 503)
})

test('WS3 env guard: conflict blocks admin writes, unset/ok pass', async () => {
  assert.equal(R.environmentGuard({}).state, 'unset')
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: 'production', CF_PAGES_BRANCH: 'main' }).state, 'ok')
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x' }).state, 'ok')
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: 'production', CF_PAGES_BRANCH: 'feature-x' }).state,
    'conflict')
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'main' }).state, 'conflict')
  // Fail-closed once a value is declared (2026-12-18 final audit):
  // a typo must not read as "unset", surrounding whitespace must not
  // hide a real value, and a declared value with no branch signal to
  // verify against must not pass silently. Empty stays legacy-unset.
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: '', CF_PAGES_BRANCH: 'main' }).state, 'unset')
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: 'prod', CF_PAGES_BRANCH: 'main' }).state, 'invalid')
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: 'staging', CF_PAGES_BRANCH: 'feature-x' }).state,
    'invalid')
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: ' production ', CF_PAGES_BRANCH: 'feature-x' }).state,
    'conflict')
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: ' preview ', CF_PAGES_BRANCH: ' feature-x ' }).state,
    'ok')
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: 'production' }).state, 'declared-no-branch-signal')
  assert.equal(R.environmentGuard(
    { VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: '' }).state,
    'declared-no-branch-signal')

  // Preview declared on the production deployment: login (a write
  // path) refuses before any password check.
  const conflict = freshEnv(
    { VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'main' })
  await seedAuth(conflict.db, 'owner-password-1')
  const blocked = await handleApi(req('/api/admin/login', {
    method: 'POST', body: { password: 'owner-password-1' },
  }), conflict.env, {})
  assert.equal(blocked.status, 503)
  // Phase 5D Stage 1: explicit configuration_error is preserved on
  // non-media paths (was flattened to service_unavailable).
  const blockedBody = await blocked.json()
  assert.equal(blockedBody.errorCode, 'configuration_error')
  assert.equal(blockedBody.retryable, false)

  // Invalid declared value and declared-without-branch-signal also
  // refuse the login write path (503, configuration_error) — the
  // guard fails closed once the owner opts in by setting the variable.
  for (const extra of [
    { VIDOZA_ENVIRONMENT: 'prod', CF_PAGES_BRANCH: 'main' },
    { VIDOZA_ENVIRONMENT: 'production' },
    { VIDOZA_ENVIRONMENT: 'preview' },
  ]) {
    const f = freshEnv(extra)
    await seedAuth(f.db, 'owner-password-1')
    const res = await handleApi(req('/api/admin/login', {
      method: 'POST', body: { password: 'owner-password-1' },
    }), f.env, {})
    assert.equal(res.status, 503, JSON.stringify(extra))
    assert.equal((await res.json()).errorCode, 'configuration_error')
  }

  // Unset (current production): unchanged behaviour.
  const legacy = freshEnv()
  await seedAuth(legacy.db, 'owner-password-1')
  const ok = await handleApi(req('/api/admin/login', {
    method: 'POST', body: { password: 'owner-password-1' },
  }), legacy.env, {})
  assert.equal(ok.status, 200)
})

test('WS3 scripts: dry-run by default, production restore refused', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vidoza-scripts-'))
  const marker = path.join(tmp, 'wrangler-called')
  const stub = path.join(tmp, 'wrangler-stub')
  fs.writeFileSync(stub, `#!/bin/sh\ntouch "${marker}"\n`, { mode: 0o755 })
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
  // input refused; isolated dry-run passes without invoking wrangler.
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
  ])
  assert.equal(drill.code, 0, drill.out)
  assert.match(drill.out, /dry-run/)
  assert.equal(fs.existsSync(marker), false, 'wrangler must never run here')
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
