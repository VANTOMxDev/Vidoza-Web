// Winter effects (2026-12-21, owner order): falling snow, Santa hat on
// the logo, Christmas header lights, snow on cards — one dashboard
// switch turns ALL of them on/off together. Default ON.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { makeAttestation, ATTEST_SECRET } from './d1-attestation-fixture.mjs'
import { handlePage, __adminSecurityTest as A } from '../worker-api.js'

function fakeD1() {
  const sqlite = new DatabaseSync(':memory:')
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
  return { prepare(sql) {
    return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) } } }
}
A.resetSchemaCache()
const db = fakeD1()
const env = {
  CONTENT_DB: db,
  VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
  VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
  VIDOZA_PRODUCTION_D1_DATABASE_ID: '22222222-2222-4222-8222-222222222222',
  VIDOZA_D1_ATTESTATION_SECRET: ATTEST_SECRET,
  VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1',
  ASSETS: { fetch: async () => new Response(
    '<!doctype html><html lang="ar" dir="rtl"><head><title>x</title></head><body>y</body></html>',
    { headers: { 'content-type': 'text/html; charset=utf-8' } }) },
}

await A.verifyEnvironmentAttestation(env)
await A.ensureSchema(db)

test('winter defaults ON and validates strictly', async () => {
  assert.equal((await A.readWinter(db)).enabled, true)
  assert.equal((await A.readWinter(null)).enabled, true)
  assert.deepEqual(A.validateWinter({ enabled: true }), { enabled: true })
  assert.deepEqual(A.validateWinter({ enabled: false }), { enabled: false })
  assert.deepEqual(A.validateWinter({}), { enabled: false })
  assert.throws(() => A.validateWinter(null))
  assert.throws(() => A.validateWinter('on'))
})

test('homepage injection carries winter state; toggle flips it', async () => {
  let res = await handlePage(
    new Request('https://vidoza-web.pages.dev/'), env)
  let html = await res.text()
  assert.match(html, /id="vidoza-winter">\{"enabled":true\}/)
  await A.storePut(db, A.WINTER_KEY,
    JSON.stringify({ enabled: false, updatedAt: 1 }))
  assert.equal((await A.readWinter(db)).enabled, false)
  res = await handlePage(new Request('https://vidoza-web.pages.dev/'), env)
  html = await res.text()
  assert.match(html, /id="vidoza-winter">\{"enabled":false\}/)
})

test('static guide pages get data-winter stamped from the switch', async () => {
  let res = await handlePage(
    new Request('https://vidoza-web.pages.dev/instagram'), env)
  assert.match(await res.text(), /<html data-winter="off" lang="ar"/)
  await A.storePut(db, A.WINTER_KEY,
    JSON.stringify({ enabled: true, updatedAt: 2 }))
  res = await handlePage(
    new Request('https://vidoza-web.pages.dev/instagram'), env)
  const guide = await res.text()
  assert.match(guide, /<html data-winter="on" lang="ar"/)
  // JS canvas snow is injected on guide/static pages too, not just home.
  assert.ok(guide.includes('/winter.js?v=20261222calm'))
})

test('all four effects exist in homepage + static CSS, dashboard switch wired', () => {
  const css = fs.readFileSync('src/index.css', 'utf8')
  for (const needle of ['.winter-snow', '.santa-hat', '.winter-lights',
    '.winter-on .neu-card::before', 'prefers-reduced-motion']) {
    assert.ok(css.includes(needle), 'index.css missing ' + needle)
  }
  const legal = fs.readFileSync('public/legal.css', 'utf8')
  for (const needle of ['.winter-snow',
    'html[data-winter="on"] .logo::after',
    'html[data-winter="on"] header::before',
    'html[data-winter="on"] .card::before',
    'html[data-winter="on"] .card::after']) {
    assert.ok(legal.includes(needle), 'legal.css missing ' + needle)
  }
  const app = fs.readFileSync('src/App.tsx', 'utf8')
  for (const needle of ['vidoza-winter', 'WinterLights', 'SantaHat', '/winter.js']) {
    assert.ok(app.includes(needle), 'App.tsx missing ' + needle)
  }
  const adminHtml = fs.readFileSync('public/admin.html', 'utf8')
  assert.ok(adminHtml.includes('data-tab="winter"'))
  assert.ok(adminHtml.includes('id="winter-enabled"'))
  const adminJs = fs.readFileSync('public/admin.js', 'utf8')
  assert.ok(adminJs.includes("api('/api/admin/winter'"))
  // Improved winter (owner, same day): JS canvas engine, hat worn on
  // the logo's top-right corner, snow-cap drips on cards.
  const engine = fs.readFileSync('public/winter.js', 'utf8')
  for (const needle of ['requestAnimationFrame', 'createRadialGradient',
    'drawCrystal', 'prefers-reduced-motion', 'data-winter', 'vidoza-winter',
    'snowBurst', 'pointerdown']) {
    assert.ok(engine.includes(needle), 'winter.js missing ' + needle)
  }
  assert.ok(css.includes('.santa-hat{position:absolute;top:-25px;right:-14px'))
  assert.ok(css.includes('transform:rotate(16deg)'))
  assert.ok(legal.includes('transform:rotate(16deg)'))
  assert.ok(css.includes('.winter-snow{position:fixed;inset:0;z-index:65'))
  assert.ok(app.includes('data-winter-burst="analyse"'))
  const qr = fs.readFileSync('src/components/QrShare.tsx', 'utf8')
  assert.ok(qr.includes('data-winter-burst="copy-link"'))
  assert.ok(engine.includes('[data-winter-burst]'))
  assert.ok(css.includes('.winter-on .neu-app-banner::before'))
  assert.ok(css.includes('.winter-on .neu-app-banner::after'))
  assert.ok(css.includes('.winter-on .winter-btn-snow::before'))
  assert.ok(app.includes('winter-btn-snow'))
  assert.ok(css.includes('.winter-on .neu-card::after'))
  assert.ok(legal.includes('right:-14px'))
  const indexHtml = fs.readFileSync('index.html', 'utf8')
  assert.ok(indexHtml.includes('/winter.js?v=20261222calm'))
  // Owner 2026-12-22: falling snow calmed (fewer/slower/smaller/softer).
  assert.ok(engine.includes('Math.max(34, Math.min(95, Math.round(W * H / 26000)))'))
  assert.ok(engine.includes('speed: 14 + z * 38'))
  assert.ok(engine.includes('alpha: 0.22 + z * 0.42'))
  // Owner 2026-12-22: snow removed from big headings + footer layer;
  // it stays on cards/buttons/FAQ cards only.
  assert.ok(!css.includes('.winter-on .neu-footer::before'))
  assert.ok(!legal.includes('html[data-winter="on"] footer::before'))
  // Owner 2026-12-22: no floating footer hat on any static page.
  assert.ok(legal.includes('html[data-winter="on"] footer .logo::after{content:none}'))
  assert.ok(!css.includes('.winter-on .neu-title::before'))
  assert.ok(!css.includes('.winter-on .hero-title::before'))
  assert.ok(!legal.includes('html[data-winter="on"] h1::before'))
  assert.ok(css.includes('.winter-on .neu-faq::before'))
  assert.ok(legal.includes('html[data-winter="on"] .faq details::before'))
  assert.ok(app.includes('winter-btn-snow rounded-2xl'))
  assert.ok(qr.includes('winter-btn-snow'))
  assert.ok(css.includes('@keyframes winter-wave'))
  assert.ok(legal.includes('@keyframes winter-wave'))
  assert.ok(app.includes('i * 0.12'))
})
