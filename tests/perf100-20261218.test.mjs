// Performance 99 -> 100 attempt (2026-12-18): the point was lost to
// Speed Index / LCP because all content waited for the React bundle.
// A static above-the-fold shell identical to the first render paints
// header/hero/tool immediately; React replaces it on mount.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

test('static shell mirrors hero/tool first render', () => {
  const html = read('index.html')
  assert.ok(html.includes('class="hero-title mx-auto max-w-3xl font-black"'))
  assert.ok(html.includes('الصق الرابط، وخلّي'))
  const desc = JSON.parse(read('src/lib/content-home-defaults.json')).home.heroDesc
  assert.ok(html.includes(desc), 'shell heroDesc matches bundled default')
  assert.ok(html.includes('<textarea id="link"'))
  assert.ok(html.includes('href="/api/latest-app"'))
  assert.ok(html.includes('rel="preload" href="/icon-88.webp" as="image"'))
})

test('shell typing preserved, hero has no fade-in delay', () => {
  const app = read('src/App.tsx')
  assert.ok(app.includes("document.getElementById('link')"))
  assert.ok(app.includes('<section id="tool" className="pb-16 pt-10'))
  assert.ok(!app.includes('className="rise pb-16'))
})

test('image priorities: logo high, below-fold app icon lazy', () => {
  const app = read('src/App.tsx')
  assert.ok(app.includes('fetchPriority="high"'))
  assert.ok(app.includes('loading="lazy" decoding="async" fetchPriority="low"'))
})
