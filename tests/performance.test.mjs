// Performance fixes (2026-12-17, VANTOM's Lighthouse numbers):
// /api/content on the critical path, render-blocking fonts.css,
// font-swap CLS, unused JS. Source-level + subset-sync checks.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

test('homepage defaults subset matches full defaults for kept keys', () => {
  const full = JSON.parse(read('src/lib/content-defaults.json'))
  const sub = JSON.parse(read('src/lib/content-home-defaults.json'))
  for (const k of ['announcement', 'home', 'links', 'linksVisibility']) {
    assert.deepEqual(sub[k], full[k], k)
  }
  assert.deepEqual(sub.pages, {})
  const content = read('src/lib/content.ts')
  assert.ok(content.includes("from './content-home-defaults.json'"))
  assert.ok(content.includes("fetch('/api/content?scope=home'"))
})

test('content fetch deferred off critical path, defaults first', () => {
  const app = read('src/App.tsx')
  assert.ok(app.includes('requestIdleCallback'))
  assert.ok(app.includes('useState<SiteContent>(DEFAULT_CONTENT)'))
})

test('fonts: no render-blocking fonts.css on homepage, critical preloads', () => {
  const html = read('index.html')
  assert.ok(!html.includes('href="/fonts.css"'))
  assert.ok(html.includes('rel="preload" href="/fonts/tajawal-900-arabic.woff2"'))
  assert.ok(html.includes('rel="preload" href="/fonts/fort-avenue-v.woff2"'))
  const css = read('src/index.css')
  assert.ok(css.includes("font-family:'Fort Avenue'"))
  assert.ok(css.includes('tajawal-900-arabic.woff2'))
  assert.ok(css.includes('font-display:swap'))
  assert.ok(css.includes("'Tajawal Fallback'"))
  assert.ok(css.includes('.hero-title{font-size:2.75rem'))
  const headers = read('public/_headers')
  assert.ok(headers.includes('/fonts.css\n  Cache-Control: public, max-age=31536000, immutable'))
})

test('JS split: batch/QR lazy, MP3/ZIP dynamic', () => {
  const app = read('src/App.tsx')
  assert.ok(app.includes("lazy(() => import('./components/BatchPanel'))"))
  assert.ok(app.includes("lazy(() => import('./components/QrShare'))"))
  assert.ok(app.includes("await import('./lib/mp3')"))
  assert.ok(app.includes("await import('./lib/zip')"))
  assert.ok(!app.includes("from './lib/mp3'"))
  assert.ok(!app.includes("from './components/BatchPanel'"))
})

test('worker: scope=home slice + ETag/SWR cache', () => {
  const w = read('worker-api.js')
  assert.ok(w.includes("searchParams.get('scope')"))
  assert.ok(w.includes('stale-while-revalidate=86400'))
  assert.ok(w.includes("request.headers.get('If-None-Match')"))
})
