// Keeps the three copies of worker code / content defaults in sync:
//   1. Injects src/lib/content-defaults.json into worker-api.js between the
//      /*DEFAULTS:START*/ ... /*DEFAULTS:END*/ markers (admin prefill copy).
//   2. Regenerates public/_worker.js = worker-api.js + scripts/worker-tail.js
//      (security headers + default export). The direct-upload deploy ships
//      public/_worker.js only, so this must run before every deploy after
//      editing worker-api.js or the content defaults.
// Usage: node scripts/sync-worker.mjs
import fs from 'node:fs'

const defaults = fs.readFileSync('src/lib/content-defaults.json', 'utf8').trim()
JSON.parse(defaults) // fail loudly on invalid JSON

let api = fs.readFileSync('worker-api.js', 'utf8')
const start = '/*DEFAULTS:START*/'
const end = '/*DEFAULTS:END*/'
const i = api.indexOf(start)
const j = api.indexOf(end)
if (i < 0 || j < 0 || j < i) throw new Error('DEFAULTS markers not found in worker-api.js')
api = api.slice(0, i + start.length) + '\n' + defaults + '\n' + api.slice(j)
fs.writeFileSync('worker-api.js', api)

const tail = fs.readFileSync('scripts/worker-tail.js', 'utf8')
fs.writeFileSync('public/_worker.js', api.replace(/\n*$/, '\n') + tail.replace(/^\n+/, '\n'))
console.log('worker synced: defaults injected, public/_worker.js regenerated')
