import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const indexable = ['index.html', ...['instagram','facebook','x','pinterest','threads','tiktok','youtube','snapchat','privacy','terms','status'].map(p=>`public/${p}.html`)]

test('seo audit 2026-12-19: unique titles/descriptions/canonicals, valid JSON-LD', () => {
  const titles = new Set(), descs = new Set(), canons = new Set()
  for (const f of indexable) {
    const s = read(f)
    const title = s.match(/<title>(.*?)<\/title>/s)[1].trim()
    const desc = s.match(/name="description" content="([^"]+)"/)[1]
    const canon = s.match(/rel="canonical" href="([^"]+)"/)[1]
    assert.ok(!titles.has(title), `dup title ${f}`); titles.add(title)
    assert.ok(!descs.has(desc), `dup desc ${f}`); descs.add(desc)
    assert.ok(canon.startsWith('https://vidoza-web.pages.dev'), f)
    assert.ok(!canons.has(canon), `dup canon ${f}`); canons.add(canon)
    assert.equal((s.match(/<h1/g) || []).length, 1, f)
    assert.ok(s.includes('property="og:site_name" content="Vidoza"'), f)
    for (const j of s.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) JSON.parse(j[1])
    assert.ok(!s.includes('href="/whats-new'), f)
    for (const img of s.matchAll(/<img[^>]*>/g)) assert.ok(img[0].includes('alt='), `${f} ${img[0]}`)
  }
})

test('seo audit 2026-12-19: non-indexable pages and robots/sitemap hygiene', () => {
  assert.ok(read('public/offline.html').includes('name="robots" content="noindex, nofollow"'))
  assert.ok(read('public/offline.html').includes('width="88" height="88"'))
  const install = read('public/install.html')
  assert.ok(install.includes('noindex'))
  assert.ok(!install.includes('hreflang'), 'noindex page must not declare hreflang alternates')
  const robots = read('public/robots.txt')
  assert.ok(robots.includes('Disallow: /admin'))
  assert.ok(robots.includes('Disallow: /api/'))
  assert.ok(robots.includes('Sitemap: https://vidoza-web.pages.dev/sitemap.xml'))
  const sitemap = read('public/sitemap.xml')
  assert.equal((sitemap.match(/<loc>/g) || []).length, 12)
  for (const bad of ['/admin', '/install', '/offline', '/whats-new', '/api/']) assert.ok(!sitemap.includes(`pages.dev${bad}`), bad)
})
