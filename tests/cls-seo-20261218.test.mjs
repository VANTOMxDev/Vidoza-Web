// CLS (mobile 0.172, Lighthouse 2026-12-18) + sitemap/site-name audit.
// Font weights actually used above the fold are preloaded so swap does
// not reflow Arabic text; the bundled hero description matches the
// dashboard-saved text so the idle /api/content swap cannot shift it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

test('above-the-fold Tajawal weights preloaded', () => {
  const html = read('index.html')
  for (const f of ['tajawal-400-arabic', 'tajawal-700-arabic', 'tajawal-500-arabic',
    'tajawal-900-arabic', 'tajawal-900-latin', 'fort-avenue-v']) {
    assert.ok(html.includes(`rel="preload" href="/fonts/${f}.woff2"`), f)
  }
})

test('scrollbar gutter stable, hero default matches saved text', () => {
  assert.ok(read('src/index.css').includes('scrollbar-gutter: stable'))
  for (const f of ['src/lib/content-defaults.json', 'src/lib/content-home-defaults.json']) {
    assert.ok(JSON.parse(read(f)).home.heroDesc.startsWith('تحميل فيديو وصور وصوت'), f)
  }
})

test('sitemap/robots/canonical/site-name signals consistent', () => {
  const sm = read('public/sitemap.xml')
  assert.ok(sm.includes('<loc>https://vidoza-web.pages.dev/</loc>'))
  assert.ok(sm.includes('<lastmod>2026-12-18</lastmod>'))
  assert.ok(!sm.includes('whats-new'))
  const robots = read('public/robots.txt')
  assert.ok(robots.includes('Sitemap: https://vidoza-web.pages.dev/sitemap.xml'))
  assert.ok(robots.includes('Disallow: /admin'))
  const html = read('index.html')
  assert.ok(html.includes('<link rel="canonical" href="https://vidoza-web.pages.dev/" />'))
  assert.ok(html.includes('<meta property="og:site_name" content="Vidoza" />'))
  assert.ok(html.includes('"@type": "WebSite"'))
  assert.ok(html.includes('"publisher": { "@id": "https://vidoza-web.pages.dev/#organization" }'))
  assert.ok(html.includes('"@type": "Organization"'))
})
