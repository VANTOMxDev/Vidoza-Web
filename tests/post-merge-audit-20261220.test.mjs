// Adapted 2026-12-20 for audit-merge-prep: covers code fixes 1-3 only.
// Fix 4 (CI secret-scan --exclude-dir) is intentionally NOT in this candidate;
// uploading ci.yml needs the owner's browser, separately. See docs/AUDIT-MERGE-PREP-2026-12-20.md
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const worker = readFileSync(new URL('../worker-api.js', import.meta.url), 'utf8')
const mp3 = readFileSync(new URL('../src/lib/mp3.ts', import.meta.url), 'utf8')

test('download fallback gets a fresh AbortController per candidate', () => {
  assert.match(worker, /streamController = new AbortController\(\)/)
  assert.match(worker, /async function fetchCandidate\(streamController\)/)
  assert.doesNotMatch(worker, /const streamController = new AbortController/)
})

test('pinterest finalUrl decode cannot throw on malformed % escapes', () => {
  assert.match(worker, /try \{ final = decodeURIComponent\(final\) \} catch/)
  assert.throws(() => decodeURIComponent('https://pin.it/%zz'), URIError)
})

test('mp3 encoder load failure is not cached forever', () => {
  assert.match(mp3, /\.catch\(\(e\) => \{ encoderPromise = null; throw e \}\)/)
})
