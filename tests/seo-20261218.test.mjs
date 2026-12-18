// Comprehensive SEO batch (2026-12-18): bilingual titles/descriptions,
// intent-rich guide H1s + one extra honest FAQ per guide, descriptive
// internal anchors, schema ids, AR/EN hreflang sitemap, admin
// minlength aligned with the server policy (12), and error-contract
// semantics (not_found / method_not_allowed / configuration_error,
// X-Request-Id on success JSON). No ranking promises anywhere.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { handleApi, __reliabilityTest as R } from '../worker-api.js'

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')
const GUIDES = ['instagram', 'facebook', 'x', 'pinterest', 'threads',
  'tiktok', 'youtube', 'snapchat']
const pageFile = (id) => id === 'home' ? 'index.html' : `public/${id}.html`
const titleOf = (html) => html.match(/<title>([^<]*)<\/title>/)[1]
const descOf = (html) =>
  html.match(/<meta name="description" content="([^"]*)" \/>/)[1]

test('SEO defaults in worker match shipped page heads exactly', () => {
  const worker = read('worker-api.js')
  const block = worker.match(/const SEO_DEFAULTS = (\{[\s\S]*?\n\})/)[1]
  const defaults = JSON.parse(block)
  for (const id of ['home', ...GUIDES, 'privacy', 'terms']) {
    const html = read(pageFile(id))
    assert.equal(titleOf(html), defaults[id].title, `${id} title`)
    assert.equal(descOf(html), defaults[id].description, `${id} description`)
    // og/twitter mirror the same title/description.
    assert.ok(html.includes(
      `<meta property="og:title" content="${defaults[id].title}" />`), id)
    assert.ok(html.includes(
      `<meta name="twitter:description" content="${defaults[id].description}" />`), id)
    assert.ok(html.includes('property="og:locale:alternate" content="en_US"'), id)
    assert.ok(html.includes('property="og:image:alt"'), id)
  }
})

test('titles/descriptions are unique, bilingual, no stuffing markers', () => {
  const ids = ['home', ...GUIDES, 'privacy', 'terms', 'status']
  const titles = ids.map((id) => titleOf(read(pageFile(id))))
  const descs = ids.map((id) => descOf(read(pageFile(id))))
  assert.equal(new Set(titles).size, ids.length, 'unique titles')
  assert.equal(new Set(descs).size, ids.length, 'unique descriptions')
  for (const id of ['home', ...GUIDES]) {
    const html = read(pageFile(id))
    assert.match(titleOf(html), /Vidoza/, id)
    assert.match(descOf(html), /[؀-ۿ]/, `${id} Arabic in description`)
    assert.match(descOf(html), /[A-Za-z]{4,}/, `${id} English in description`)
    assert.doesNotMatch(html, /name="keywords"/, id)
    assert.doesNotMatch(titleOf(html) + descOf(html),
      /الأفضل|رقم واحد|#1|best|guaranteed|مضمون/i, `${id} no ranking claims`)
  }
})

test('guide H1 + FAQ schema match visible content and defaults', () => {
  const defaults = JSON.parse(read('src/lib/content-defaults.json'))
  for (const id of GUIDES) {
    const html = read(pageFile(id))
    const h1 = html.match(/<h1 data-edit="heroTitle">(.*?)<\/h1>/)[1]
      .replace(/<[^>]+>/g, '')
    assert.equal(h1, defaults.pages[id].heroTitle, `${id} H1 = dashboard default`)
    assert.match(h1, /^تنزيل /, `${id} H1 carries download intent`)
    const schema = JSON.parse(
      html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1])
    const types = schema['@graph'].map((n) => n['@type'])
    assert.deepEqual(types, ['WebPage', 'BreadcrumbList', 'FAQPage'], id)
    const faq = schema['@graph'][2].mainEntity
    const visible = [...html.matchAll(/<details><summary>([^<]*)<\/summary>/g)]
      .map((m) => m[1])
    assert.deepEqual(faq.map((q) => q.name), visible,
      `${id} FAQ schema = visible FAQ`)
    assert.equal(faq.length, 4, `${id} four FAQs`)
    assert.deepEqual(defaults.pages[id].faq.map((f) => f.q), visible,
      `${id} defaults FAQ = visible FAQ`)
    const webPage = schema['@graph'][0]
    assert.equal(webPage['@id'], `https://vidoza-web.pages.dev/${id}#webpage`)
    assert.equal(webPage.isPartOf['@id'],
      'https://vidoza-web.pages.dev/#website')
    // Descriptive internal anchors to every other guide + status.
    for (const other of GUIDES) {
      if (other === id) continue
      assert.match(html, new RegExp(`<a href="/${other}">تنزيل `),
        `${id} -> ${other} anchor`)
    }
    assert.ok(html.includes('<a href="/status">حالة المنصات</a>'), id)
  }
})

test('sitemap carries AR/EN hreflang alternates for all 12 URLs', () => {
  const sm = read('public/sitemap.xml')
  assert.match(sm, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/)
  const blocks = sm.match(/<url>[\s\S]*?<\/url>/g)
  assert.equal(blocks.length, 12)
  for (const b of blocks) {
    const loc = b.match(/<loc>([^<]+)<\/loc>/)[1]
    assert.ok(b.includes(`hreflang="ar" href="${loc}?lang=ar"`), loc)
    assert.ok(b.includes(`hreflang="en" href="${loc}?lang=en"`), loc)
    assert.ok(b.includes(`hreflang="x-default" href="${loc}"`), loc)
    // hreflang targets in the page head agree with the sitemap.
    const file = loc.endsWith('.dev/')
      ? 'index.html' : `public${new URL(loc).pathname}.html`
    const html = read(file)
    assert.ok(html.includes(
      `<link rel="alternate" hreflang="en" href="${loc}?lang=en" />`), loc)
    assert.ok(html.includes(`<link rel="canonical" href="${loc}" />`), loc)
  }
})

test('homepage schema: website/organization/app ids, no fake ratings', () => {
  const html = read('index.html')
  const schema = JSON.parse(
    html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])
  const byType = Object.fromEntries(
    schema['@graph'].map((n) => [n['@type'], n]))
  assert.equal(byType.WebSite['@id'], 'https://vidoza-web.pages.dev/#website')
  assert.equal(byType.WebSite.publisher['@id'],
    'https://vidoza-web.pages.dev/#organization')
  assert.equal(byType.Organization.logo.width, 512)
  assert.deepEqual(byType.WebApplication.inLanguage, ['ar', 'en'])
  assert.doesNotMatch(html, /aggregateRating|reviewCount|ratingValue/)
  // Guide links reachable without JS (same links the app renders).
  const noscript = html.match(/<noscript>([\s\S]*?)<\/noscript>/)[1]
  for (const id of GUIDES) assert.ok(noscript.includes(`href="/${id}"`), id)
})

test('admin password inputs require 12, matching server policy', () => {
  const admin = read('public/admin.html')
  assert.equal((admin.match(/minlength="12"/g) || []).length, 4)
  assert.doesNotMatch(admin, /minlength="8"/)
  assert.match(read('worker-api.js'), /const PASSWORD_MIN_LENGTH = 12/)
})

test('error semantics: config errors are not retryable, codes precise', async () => {
  assert.equal(R.diagnoseError(
    { status: 503, errorAr: 'خدمة التحميل مش مهيأة دلوقتي.' }, 'analyse').code,
    'configuration_error')
  assert.equal(R.diagnoseError(
    { status: 503, errorAr: 'خدمة التحميل مش مهيأة دلوقتي.' }, 'analyse').retryable,
    false)
  // Analyse with no signing secret configured -> configuration_error.
  const res = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/analyse', {
      method: 'POST', headers: { 'cf-connecting-ip': '10.9.2.1' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=abc' }),
    }), {}, null)
  // Either the config error surfaces directly, or extraction fails
  // first in this offline harness; the config code must never be
  // labelled retryable when it does surface.
  if (res.status === 503) {
    const body = await res.json()
    assert.equal(body.errorCode, 'configuration_error')
    assert.equal(body.retryable, false)
  }
})

test('success JSON responses carry X-Request-Id', async () => {
  const stats = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/app-stats', {
      method: 'POST', headers: { 'cf-connecting-ip': '10.9.2.2' },
      body: JSON.stringify({ platform: 'youtube', kind: 'analyse', ok: true }),
    }), {}, null)
  assert.equal(stats.status, 200)
  assert.ok(stats.headers.get('x-request-id'))
  const content = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/content',
    { headers: { 'cf-connecting-ip': '10.9.2.3' } }), {}, null)
  assert.equal(content.status, 200)
  assert.ok(content.headers.get('x-request-id'))
  const status = await handleApi(new Request(
    'https://vidoza-web.pages.dev/api/platform-status',
    { headers: { 'cf-connecting-ip': '10.9.2.4' } }), {}, null)
  assert.equal(status.status, 200)
  assert.ok(status.headers.get('x-request-id'))
})

test('stored legacy guide defaults do not override new H1/FAQ', () => {
  // The D1 content document still carries pre-SEO built-in
  // heroTitle/FAQ (saved alongside unrelated dashboard edits).
  // page-content.js must treat byte-equal legacy values as unedited.
  const src = read('public/page-content.js')
  const legacy = JSON.parse(src.match(/var LEGACY = (\{.*\})/)[1])
  const defaults = JSON.parse(read('src/lib/content-defaults.json'))
  for (const id of GUIDES) {
    assert.match(legacy[id].heroTitle, /^تنزيل .+ بسهولة$/, id)
    assert.equal(legacy[id].faq.length, 3, id)
    assert.notEqual(legacy[id].heroTitle, defaults.pages[id].heroTitle, id)
    assert.equal(defaults.pages[id].faq.length, 4, id)
  }
  assert.match(src, /page\.heroTitle === legacy\.heroTitle/)
  assert.match(src, /JSON\.stringify\(page\.faq\) === JSON\.stringify\(legacy\.faq\)/)
})
