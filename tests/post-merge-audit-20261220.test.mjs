import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const worker = readFileSync(new URL('../worker-api.js', import.meta.url), 'utf8')
const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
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

test('CI secret scan exclude-dir options come before --', () => {
  assert.match(ci, /grep -RInE --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=\.git -- '/)
})

test('mp3 encoder load failure is not cached forever', () => {
  assert.match(mp3, /\.catch\(\(e\) => \{ encoderPromise = null; throw e \}\)/)
})
