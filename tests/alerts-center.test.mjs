// Dashboard alerts center («مركز التنبيهات») tests: unified classified
// list (platform web/app, crash, sent announcement, system), severity,
// read state, soft-dismiss clear with no hard delete, active alerts
// not reopening after clear, and unauthenticated route rejection.
// Local fake D1 only — no network, no production, no password.
import { test } from 'node:test'
import { makeAttestation } from './d1-attestation-fixture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { handleApi, __alertsTest as A } from '../worker-api.js'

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
  return {
    sqlite,
    prepare(sql) {
      return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) }
    },
  }
}

async function freshDb() {
  A.resetSchemaCache()
  const db = fakeD1()
  await A.verifyEnvironmentAttestation({ CONTENT_DB: db, ...VALID_PREVIEW_ENV }); await A.ensureSchema(db)
  return db
}

function seedAlert(db, { platform = 'youtube', source = 'web', resolved = null, peak = 6, threshold = 5, started = Date.now() - 3600000 } = {}) {
  db.sqlite.prepare(
    'INSERT INTO alerts (platform, source, started_at, resolved_at, reason, peak_failures, threshold) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(platform, source, started, resolved, 'platform_refused', peak, threshold)
  if (!resolved) {
    // Keep the streak alive in platform_status, otherwise the alert
    // sync (correctly) auto-resolves it on the next read.
    db.sqlite.prepare(
      'INSERT INTO platform_status (platform, source, last_failure_at, last_failure_reason, consecutive_failures) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT(platform, source) DO UPDATE SET consecutive_failures = excluded.consecutive_failures',
    ).run(platform, source, started, 'platform_refused', peak)
  }
  return db.sqlite.prepare('SELECT last_insert_rowid() AS id').get().id
}

function seedCrash(db, exception = 'java.lang.NullPointerException') {
  db.sqlite.prepare(
    'INSERT INTO crash_reports (received_at, version_code, android_sdk, device_model, exception_class, message, frames) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(Date.now() - 60000, 51, 34, 'Pixel', exception, 'boom', JSON.stringify(['a.b.C:1']))
  return db.sqlite.prepare('SELECT last_insert_rowid() AS id').get().id
}

function seedStore(db, key, value) {
  db.sqlite.prepare('INSERT INTO db (k, v, exp) VALUES (?, ?, NULL)').run(key, JSON.stringify(value))
}

test('severity: active escalates with peak, resolved is low, crash repeats escalate', () => {
  assert.equal(A.platformAlertSeverity({ active: true, peakFailures: 6, threshold: 5 }), 'high')
  assert.equal(A.platformAlertSeverity({ active: true, peakFailures: 10, threshold: 5 }), 'critical')
  assert.equal(A.platformAlertSeverity({ active: true, peakFailures: 12, threshold: 8 }), 'high')
  assert.equal(A.platformAlertSeverity({ active: true, peakFailures: 16, threshold: 8 }), 'critical')
  assert.equal(A.platformAlertSeverity({ active: false, peakFailures: 99, threshold: 5 }), 'low')
  assert.equal(A.crashAlertSeverity(1), 'medium')
  assert.equal(A.crashAlertSeverity(5), 'high')
})

test('validateAlertAction: only known actions and well-formed ids', () => {
  assert.deepEqual(A.validateAlertAction({ action: 'clear-all' }), { action: 'clear-all', ids: [] })
  assert.deepEqual(
    A.validateAlertAction({ action: 'read', ids: ['alert:3', 'system:external-alerts'] }),
    { action: 'read', ids: ['alert:3', 'system:external-alerts'] })
  assert.throws(() => A.validateAlertAction({ action: 'delete-everything' }))
  assert.throws(() => A.validateAlertAction({ action: 'read', ids: [] }))
  assert.throws(() => A.validateAlertAction({ action: 'clear-one', ids: ['alert:1; DROP TABLE alerts'] }))
  assert.throws(() => A.validateAlertAction(null))
})

test('center classifies web/app/error/announcement/system with unread counter', async () => {
  const db = await freshDb()
  seedAlert(db, { platform: 'youtube', source: 'web', peak: 12 })
  seedAlert(db, { platform: 'tiktok', source: 'app', resolved: Date.now() - 1000, peak: 5 })
  seedCrash(db)
  seedStore(db, 'appAnnouncement', {
    enabled: true, id: 'abc123', title: 'تحديث جديد', text: 'نص الإشعار',
    url: '', updatedAt: Date.now() - 7200000,
  })
  seedStore(db, 'maintenance', { enabled: true, message: 'صيانة', updatedAt: Date.now() - 1000 })

  const center = await A.readAlertCenter(db)
  const byKind = Object.fromEntries(center.items.map((i) => [i.id.split(':')[0] + ':' + i.kind, i]))
  const web = center.items.find((i) => i.kind === 'platform' && i.categories.includes('web'))
  const app = center.items.find((i) => i.kind === 'platform' && i.categories.includes('app'))
  const crash = center.items.find((i) => i.kind === 'crash')
  const ann = center.items.find((i) => i.kind === 'announcement')
  const maint = center.items.find((i) => i.id.startsWith('system:maintenance'))
  const external = center.items.find((i) => i.id === 'system:external-alerts')

  assert.deepEqual(web.categories, ['web', 'error'])
  assert.equal(web.severity, 'critical')
  assert.equal(web.active, true)
  assert.deepEqual(app.categories, ['app', 'error'])
  assert.equal(app.severity, 'low')
  assert.deepEqual(crash.categories, ['app', 'error'])
  assert.equal(crash.severity, 'medium')
  assert.deepEqual(ann.categories, ['announcement', 'app'])
  assert.ok(ann.title.includes('تحديث جديد'))
  assert.deepEqual(maint.categories, ['system', 'web'])
  assert.equal(maint.severity, 'high')
  assert.deepEqual(external.categories, ['system'])
  assert.equal(center.totalCount, 6)
  assert.equal(center.unreadCount, 6)
  assert.equal(center.activeCount, 1)
  assert.ok(byKind)
  for (const item of center.items) {
    assert.ok(item.title.length > 3, item.id)
    assert.ok(Array.isArray(item.details) && item.details.length >= 1, item.id)
    assert.equal(item.read, false, item.id)
  }
})

test('mark read / unread / read-all updates unread counter only', async () => {
  const db = await freshDb()
  const id = seedAlert(db)
  seedCrash(db)
  let center = await A.applyAlertAction(db, { action: 'read', ids: [`alert:${id}`] })
  assert.equal(center.items.find((i) => i.id === `alert:${id}`).read, true)
  assert.equal(center.unreadCount, center.totalCount - 1)
  center = await A.applyAlertAction(db, { action: 'unread', ids: [`alert:${id}`] })
  assert.equal(center.unreadCount, center.totalCount)
  center = await A.applyAlertAction(db, { action: 'read-all' })
  assert.equal(center.unreadCount, 0)
  assert.equal(center.readCount, center.totalCount)
})

test('clear-read removes only read items; rows are soft-dismissed, not deleted', async () => {
  const db = await freshDb()
  const readId = seedAlert(db, { platform: 'youtube' })
  const keptId = seedAlert(db, { platform: 'x', resolved: Date.now() })
  await A.applyAlertAction(db, { action: 'read', ids: [`alert:${readId}`] })
  const center = await A.applyAlertAction(db, { action: 'clear-read' })
  assert.ok(!center.items.some((i) => i.id === `alert:${readId}`))
  assert.ok(center.items.some((i) => i.id === `alert:${keptId}`))
  const rows = db.sqlite.prepare('SELECT id, dismissed_at FROM alerts ORDER BY id').all()
  assert.equal(rows.length, 2, 'no hard delete')
  assert.ok(rows[0].dismissed_at > 0)
  assert.equal(rows[1].dismissed_at, null)
})

test('clear-all empties the center but never deletes announcement/maintenance data', async () => {
  const db = await freshDb()
  seedAlert(db)
  seedCrash(db)
  seedStore(db, 'appAnnouncement', {
    enabled: true, id: 'keepme', title: 'إشعار', text: 'نص', url: '', updatedAt: Date.now(),
  })
  seedStore(db, 'maintenance', { enabled: true, message: 'صيانة', updatedAt: Date.now() })
  const center = await A.applyAlertAction(db, { action: 'clear-all' })
  assert.equal(center.totalCount, 0)
  assert.equal(center.unreadCount, 0)
  const ann = JSON.parse(db.sqlite.prepare("SELECT v FROM db WHERE k='appAnnouncement'").get().v)
  assert.equal(ann.enabled, true, 'announcement itself untouched')
  const maint = JSON.parse(db.sqlite.prepare("SELECT v FROM db WHERE k='maintenance'").get().v)
  assert.equal(maint.enabled, true, 'maintenance itself untouched')
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM alerts').get().n, 1)
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM crash_reports').get().n, 1)
})

test('cleared active platform alert does not reopen during the same failure streak', async () => {
  const db = await freshDb()
  db.sqlite.prepare(
    'INSERT INTO platform_status (platform, source, last_failure_at, last_failure_reason, consecutive_failures) VALUES (?, ?, ?, ?, ?)',
  ).run('youtube', 'web', Date.now() - 1000, 'platform_refused', 9)
  let center = await A.readAlertCenter(db)
  const active = center.items.find((i) => i.kind === 'platform' && i.active)
  assert.ok(active, 'sync opens the alert')
  center = await A.applyAlertAction(db, { action: 'clear-one', ids: [active.id] })
  assert.ok(!center.items.some((i) => i.kind === 'platform'))
  center = await A.readAlertCenter(db)
  assert.ok(!center.items.some((i) => i.kind === 'platform'), 'still cleared after re-sync')
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM alerts').get().n, 1, 'no duplicate row')
})

test('new app announcement (new id) arrives unread after the old was cleared', async () => {
  const db = await freshDb()
  seedStore(db, 'appAnnouncement', {
    enabled: true, id: 'old1', title: 'قديم', text: 'نص', url: '', updatedAt: Date.now() - 1000,
  })
  let center = await A.applyAlertAction(db, { action: 'clear-one', ids: ['announcement:old1'] })
  assert.ok(!center.items.some((i) => i.kind === 'announcement'))
  db.sqlite.prepare("UPDATE db SET v = ? WHERE k = 'appAnnouncement'").run(JSON.stringify({
    enabled: true, id: 'new2', title: 'جديد', text: 'نص', url: '', updatedAt: Date.now(),
  }))
  center = await A.readAlertCenter(db)
  const ann = center.items.find((i) => i.kind === 'announcement')
  assert.ok(ann && ann.read === false && ann.title.includes('جديد'))
})

test('alerts routes reject unauthenticated requests (auth unchanged)', async () => {
  const db = await freshDb()
  const env = { CONTENT_DB: db, ...VALID_PREVIEW_ENV, DOWNLOAD_SIGNING_SECRET: 'local-test-secret-local-test-secret-0123456789' }
  const get = await handleApi(new Request('https://vidoza-web.pages.dev/api/admin/alerts'), env, {})
  assert.equal(get.status, 401)
  const post = await handleApi(new Request('https://vidoza-web.pages.dev/api/admin/alerts/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'clear-all' }),
  }), env, {})
  assert.equal(post.status, 401)
})

test('dashboard UI wiring: filters, search, confirm-before-clear, empty states', () => {
  const html = fs.readFileSync(new URL('../public/admin.html', import.meta.url), 'utf8')
  const js = fs.readFileSync(new URL('../public/admin.js', import.meta.url), 'utf8')
  const css = fs.readFileSync(new URL('../public/admin.css', import.meta.url), 'utf8')
  for (const marker of [
    'id="alerts-search"', 'id="alerts-severity"', 'id="alerts-read-filter"',
    'data-alert-cat="web"', 'data-alert-cat="app"', 'data-alert-cat="system"',
    'data-alert-cat="error"', 'data-alert-cat="announcement"',
    'id="alerts-read-all"', 'id="alerts-clear-read"', 'id="alerts-clear-all"',
    'id="alerts-confirm"', 'role="alertdialog"', 'id="alerts-unread-chip"',
    'مسح المقروء', 'مسح الكل', 'تحديد الكل كمقروء',
  ]) assert.ok(html.includes(marker), marker)
  for (const marker of [
    'confirmAlertClear', 'filteredAlertItems', 'alerts-empty',
    'مفيش تنبيهات خالص', 'مفيش تنبيهات مطابقة',
    "action: 'clear-read'", "action: 'clear-all'", "action: 'clear-one'",
    'تحديد كمقروء', 'تفاصيل التنبيه', 'غير مقروء',
  ]) assert.ok(js.includes(marker), marker)
  // Every clear path goes through the confirmation dialog.
  assert.ok((js.match(/confirmAlertClear\(/g) || []).length >= 4)
  for (const marker of ['.alerts-cat.is-active', '.sev-pill-critical', '.alerts-confirm-card', '#191B1F', '#E52A30', 'Tajawal']) {
    assert.ok(css.includes(marker), marker)
  }
})
