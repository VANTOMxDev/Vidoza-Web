// Desktop Lighthouse fixes (2026-12-18): CLS 0.082 on #platforms,
// Best Practices CSP issue, Agentic Browsing ARD identifiers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

test('ARD identifiers are domain-anchored urn:air URNs', () => {
  const ard = JSON.parse(read('public/.well-known/ard.json'))
  assert.ok(Array.isArray(ard.entries) && ard.entries.length >= 8)
  for (const e of ard.entries) {
    assert.match(e.identifier, /^urn:air:[a-zA-Z0-9.-]+(:[a-zA-Z0-9._-]+)+$/)
    assert.ok(e.identifier.startsWith('urn:air:vidoza-web.pages.dev:'))
    assert.ok(e.displayName && e.type)
    assert.ok(Boolean(e.url) !== Boolean(e.data), 'exactly one of url/data')
    assert.ok(e.representativeQueries.length >= 2 && e.representativeQueries.length <= 5)
  }
})

test('ad state is server-injected so off slots never collapse', () => {
  const worker = read('worker-api.js')
  assert.ok(worker.includes('id="vidoza-ads"'))
  assert.ok(worker.includes("pathname === '/'"))
  const app = read('src/App.tsx')
  assert.ok(app.includes("document.getElementById('vidoza-ads')"))
  assert.ok(app.includes('initial ? (initial[id] || null) : undefined'))
})

test('platforms section and cards reserve stable desktop height', () => {
  const app = read('src/App.tsx')
  assert.ok(app.includes('md:min-h-[560px]'))
  assert.ok(app.includes('min-h-[176px]'))
  assert.ok(app.includes('auto-rows-fr'))
})

test('CSP uses per-response nonce with strict-dynamic', () => {
  const tail = read('scripts/worker-tail.js')
  assert.ok(tail.includes("'strict-dynamic'"))
  assert.ok(tail.includes('crypto.getRandomValues'))
  assert.ok(tail.includes("object-src 'none'"))
  assert.ok(tail.includes("base-uri 'self'"))
  // AdSense + dashboard paths stay allowed.
  assert.ok(tail.includes('pagead2.googlesyndication.com'))
  assert.ok(tail.includes('googleads.g.doubleclick.net'))
  const worker = read('public/_worker.js')
  assert.ok(worker.includes("'strict-dynamic'"), 'synced worker carries CSP')
})
