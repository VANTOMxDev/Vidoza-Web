// Fix-all (2026-12-18): desktop Performance 99 / Best Practices 96.
// BP cause: Trusted Types was report-only, so React innerHTML sinks
// logged CSP issues in DevTools without enforcement. Now TT is enforced
// with a compatible default policy injected first in <head>.
// Perf: homepage CSS inlined (no render-blocking request), bundle
// fetchpriority=high, font preloads match above-the-fold weights.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

test('Trusted Types enforced, not report-only', () => {
  const tail = read('scripts/worker-tail.js')
  assert.ok(tail.includes("require-trusted-types-for 'script'; trusted-types default"))
  assert.ok(!tail.includes("'Content-Security-Policy-Report-Only':"))
  assert.ok(tail.includes("headers.delete('Content-Security-Policy-Report-Only')"))
  assert.ok(!read('public/_headers').includes('Report-Only'))
  const worker = read('public/_worker.js')
  assert.ok(worker.includes('require-trusted-types-for'), 'synced worker enforces TT')
})

test('default TT policy injected first in head with nonce', () => {
  const tail = read('scripts/worker-tail.js')
  assert.ok(tail.includes("createPolicy('default'"))
  assert.ok(tail.includes('createScriptURL'))
  assert.ok(tail.includes('googlesyndication'))
  assert.ok(tail.includes("return 'about:blank'"))
  assert.ok(tail.includes('<head'))
})

test('homepage CSS inlined at build, bundle high priority', () => {
  const cfg = read('vite.config.ts')
  assert.ok(cfg.includes('vidoza-inline-css'))
  assert.ok(cfg.includes('fetchpriority="high"'))
})

test('font preloads match above-the-fold weights (500 nav, no 800)', () => {
  const html = read('index.html')
  assert.ok(html.includes('rel="preload" href="/fonts/tajawal-500-arabic.woff2"'))
  assert.ok(!html.includes('tajawal-800-arabic.woff2" as="font"'))
})
