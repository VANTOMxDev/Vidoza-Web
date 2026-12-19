// Deploy dist/ to Cloudflare Pages project vidoza-web via the connector CLI.
//
// Phase 04 hardening: running this file NO LONGER deploys by default.
//   node deploy.mjs                                   -> dry-run, exits 0,
//     no network/connector call, prints the plan only.
//   node deploy.mjs --preview --branch=<non-main> --confirm-preview=vidoza-web
//   node deploy.mjs --production --branch=main \
//     --confirm-production=vidoza-web --owner-authorized
// Unknown flags, conflicting modes and invalid branches are rejected
// before dist/ contents are read (beyond a filename listing in dry-run)
// and before any connector call. Build first: npm run build
//
// Deployment-time binding verification (fail-closed): a --preview or
// --production run first makes ONE read-only connector call fetching
// the Pages project config (deployment_configs for BOTH environments)
// and the account D1 inventory, then validates locally, before dist/
// is read and before any upload/deployment write: project name and
// production branch, CONTENT_DB binding present in both environments,
// both binding UUIDs present in the inventory (fake UUIDs refused),
// preview binding != production binding (alias refused), production
// binding resolving to vidoza-content-store, and each environment's
// declared identity (VIDOZA_ENVIRONMENT, CF_PAGES_BRANCH,
// VIDOZA_D1_DATABASE_ID, VIDOZA_PRODUCTION_D1_DATABASE_ID) matching its
// binding and the independently resolved production binding. Missing,
// malformed, duplicate or inconsistent Cloudflare data, or a failed
// connector read, refuses the deploy. Config values/IDs are never
// printed (IDs masked). Dry-run makes no connector call at all.
// VIDOZA_CLOUDFLARE_BIN overrides the connector binary (tests stub it).
//
// Hard-won lessons (2026-12-13):
// 1. A single CLI argument cannot exceed ~128 KB (E2BIG), and the execute
//    sandbox can only reach api.cloudflare.com. NEVER fetch the JS bundle
//    from a URL inside the sandbox: the error JSON came back and was uploaded
//    AS the JS file (204 bytes) -> blank page while everything returned 200.
// 2. So: two phases. Phase A uploads all non-JS assets inline (base64).
//    Phase B sends the JS bundle gzip+base64 (~69 KB), inflates it inside
//    the sandbox with DecompressionStream, uploads it, then creates the
//    deployment.
// 3. _worker.js and _headers must be separate form parts in the deployment
//    request or uses_functions stays false and security headers disappear.
// 4. Asset store dedupes by hash with no delete: JS bytes get a deterministic
//    build stamp so a corrupt asset under an old hash is never reused.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { execFileSync } from 'node:child_process'

// ---- Phase 04 gate: parse + authorise BEFORE reading dist/ contents
// (beyond listing filenames) and before any execFileSync connector call.
const PROJECT = 'vidoza-web'
const BUILD_DIR = 'dist'
function gateFail(msg) {
  console.error(`refusing: ${msg}`)
  console.error('usage: node deploy.mjs [--dry-run] | --preview --branch=<non-main> --confirm-preview=vidoza-web | --production --branch=main --confirm-production=vidoza-web --owner-authorized')
  process.exit(2)
}
const modes = []
let branch = null, confirmPreview = null, confirmProduction = null, ownerAuthorized = false
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i]
  const eq = arg.indexOf('=')
  const flag = eq === -1 ? arg : arg.slice(0, eq)
  const inlineVal = eq === -1 ? null : arg.slice(eq + 1)
  const takeVal = () => {
    if (inlineVal !== null) return inlineVal
    if (i + 1 >= argv.length) gateFail(`${flag} requires a value`)
    return argv[++i]
  }
  switch (flag) {
    case '--dry-run': case '--preview': case '--production':
      if (inlineVal !== null) gateFail(`${flag} takes no value`)
      modes.push(flag.slice(2)); break
    case '--branch': branch = takeVal(); break
    case '--confirm-preview': confirmPreview = takeVal(); break
    case '--confirm-production': confirmProduction = takeVal(); break
    case '--owner-authorized':
      if (inlineVal !== null) gateFail('--owner-authorized takes no value')
      ownerAuthorized = true; break
    default: gateFail(`unknown flag: ${arg}`)
  }
}
if (modes.length > 1) gateFail(`conflicting modes: ${modes.map(m => '--' + m).join(' ')}`)
const mode = modes[0] || 'dry-run'
if (branch !== null) {
  const validBranch = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch)
    && !branch.includes('..') && !branch.includes('//')
    && !branch.endsWith('/') && !branch.endsWith('.') && branch.length <= 200
  if (!validBranch) gateFail(`invalid branch: ${JSON.stringify(branch)}`)
}
if (mode === 'dry-run') {
  if (confirmPreview !== null || confirmProduction !== null || ownerAuthorized)
    gateFail('confirmation flags are not accepted in dry-run mode; choose --preview or --production explicitly')
} else if (mode === 'preview') {
  if (!branch) gateFail('--preview requires --branch=<non-main>')
  if (branch === 'main') gateFail('--preview refuses branch main (that is production)')
  if (confirmPreview !== PROJECT) gateFail(`--preview requires --confirm-preview=${PROJECT}`)
  if (confirmProduction !== null || ownerAuthorized)
    gateFail('--confirm-production/--owner-authorized are not accepted in preview mode')
} else if (mode === 'production') {
  if (branch !== 'main') gateFail('--production requires --branch=main')
  if (confirmProduction !== PROJECT) gateFail(`--production requires --confirm-production=${PROJECT}`)
  if (!ownerAuthorized) gateFail('--production requires --owner-authorized')
  if (confirmPreview !== null) gateFail('--confirm-preview is not accepted in production mode')
}

// ---- Deployment-time binding-vs-inventory verification (fail-closed).
// Runs only for --preview/--production, before dist/ is read and before
// any connector write. See header comment for the full rule set.
const CF_BIN = process.env.VIDOZA_CLOUDFLARE_BIN || '/opt/hatch/bin/cloudflare'
const PRODUCTION_DB_NAME = 'vidoza-content-store'
const D1_UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const maskId = (u) => `${u.slice(0, 4)}…${u.slice(-4)}`
function bindingFail(msg) {
  console.error(`refusing: binding verification failed: ${msg} (fail-closed; no deployment attempted)`)
  process.exit(2)
}
// The connector wraps the execute return value in an envelope whose
// exact shape is not relied on: search (bounded) for the payload object
// carrying {project, databases}, parsing JSON strings along the way.
// Anything unrecognised is missing Cloudflare data -> refuse.
function findBindingPayload(node, depth = 0) {
  if (depth > 6 || node === null || node === undefined) return null
  if (typeof node === 'string') {
    const t = node.trim()
    if ((t.startsWith('{') || t.startsWith('[')) && t.length <= 5_000_000) {
      try { return findBindingPayload(JSON.parse(t), depth + 1) } catch { return null }
    }
    return null
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findBindingPayload(item, depth + 1)
      if (found) return found
    }
    return null
  }
  if (typeof node === 'object') {
    if ('project' in node && 'databases' in node) return node
    for (const key of ['result', 'data', 'content', 'output', 'text']) {
      if (key in node) {
        const found = findBindingPayload(node[key], depth + 1)
        if (found) return found
      }
    }
  }
  return null
}
function verifyBindingsBeforeDeploy() {
  const code = `async () => { // VIDOZA_BINDING_INVENTORY_CHECK_V1 read-only: GETs only
  const project = await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/pages/projects/vidoza-web\`});
  const databases = [];
  let page = 1, totalPages = 1;
  do {
    const res = await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/d1/database?per_page=100&page=\${page}\`});
    const rows = res && res.result;
    if (!Array.isArray(rows)) return {error:"d1-inventory-malformed"};
    databases.push(...rows);
    totalPages = (res.result_info && res.result_info.total_pages) || 1;
    page++;
    if (page > 50) return {error:"d1-inventory-too-large"};
  } while (page <= totalPages);
  return {project: project && project.result, databases};
}`
  let stdout
  try {
    stdout = execFileSync(CF_BIN,
      ['execute', '--arguments-json', JSON.stringify({ code })],
      { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
  } catch {
    bindingFail('Cloudflare connector read failed; binding config/inventory unavailable')
  }
  let parsed = null
  try { parsed = JSON.parse(stdout) } catch {
    const start = Math.min(...[stdout.indexOf('{'), stdout.indexOf('[')].filter(i => i >= 0))
    const end = Math.max(stdout.lastIndexOf('}'), stdout.lastIndexOf(']'))
    if (Number.isFinite(start) && end > start) {
      try { parsed = JSON.parse(stdout.slice(start, end + 1)) } catch { parsed = null }
    }
  }
  const payload = findBindingPayload(parsed)
  if (!payload) bindingFail('Cloudflare binding config/inventory missing or unrecognised in connector output')
  if (payload.error) bindingFail(`Cloudflare read reported ${String(payload.error).slice(0, 80)}`)
  const project = payload.project
  const databases = payload.databases
  if (!project || typeof project !== 'object' || Array.isArray(project))
    bindingFail('Pages project config missing from Cloudflare data')
  if (project.name !== PROJECT)
    bindingFail(`Pages project name is not ${PROJECT}`)
  if (project.production_branch !== 'main')
    bindingFail('Pages production_branch is not main (or missing)')
  if (!Array.isArray(databases) || databases.length === 0)
    bindingFail('D1 inventory is missing or empty')
  const inventory = new Map() // uuid -> name
  const inventoryNames = new Map() // lower name -> uuid
  for (const entry of databases) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      bindingFail('D1 inventory contains a malformed entry')
    const name = entry.name || entry.database_name
    const uuid = entry.uuid || entry.id || entry.database_id
    if (typeof name !== 'string' || !name)
      bindingFail('D1 inventory entry has no database name')
    if (typeof uuid !== 'string' || !D1_UUID_RE.test(uuid))
      bindingFail(`D1 inventory entry '${name}' has no valid UUID`)
    const lc = uuid.toLowerCase()
    if (inventory.has(lc))
      bindingFail(`D1 inventory maps UUID ${maskId(lc)} to both '${inventory.get(lc)}' and '${name}'; alias/ambiguous`)
    if (inventoryNames.has(name.toLowerCase()))
      bindingFail(`D1 inventory has duplicate name '${name}'; ambiguous`)
    inventory.set(lc, name)
    inventoryNames.set(name.toLowerCase(), lc)
  }
  const configs = project.deployment_configs
  if (!configs || typeof configs !== 'object')
    bindingFail('Pages deployment_configs missing from Cloudflare data')
  const resolved = {}
  for (const envName of ['production', 'preview']) {
    const config = configs[envName]
    if (!config || typeof config !== 'object')
      bindingFail(`Pages ${envName} deployment config missing`)
    const binding = config.d1_databases && config.d1_databases.CONTENT_DB
    const bindingId = binding && (binding.id || binding.database_id)
    if (typeof bindingId !== 'string' || !D1_UUID_RE.test(bindingId))
      bindingFail(`Pages ${envName} CONTENT_DB binding is missing or not a UUID`)
    const lc = bindingId.toLowerCase()
    if (!inventory.has(lc))
      bindingFail(`Pages ${envName} CONTENT_DB binding ${maskId(lc)} is not in the D1 inventory; fake or unknown database`)
    resolved[envName] = { config, bindingId: lc, dbName: inventory.get(lc) }
  }
  const prod = resolved.production
  const prev = resolved.preview
  if (prod.dbName !== PRODUCTION_DB_NAME)
    bindingFail(`production CONTENT_DB binding resolves to '${prod.dbName}', not ${PRODUCTION_DB_NAME}`)
  if (prev.bindingId === prod.bindingId)
    bindingFail(`preview CONTENT_DB binding aliases the production database ${maskId(prod.bindingId)}`)
  if (prev.dbName === PRODUCTION_DB_NAME)
    bindingFail('preview CONTENT_DB binding resolves to the production database name')
  // Declared identity in BOTH environments must match the bindings and
  // the independently resolved production binding; a half-declared or
  // inconsistent config blocks any deploy, not just that environment's.
  for (const envName of ['production', 'preview']) {
    const { config, bindingId } = resolved[envName]
    const vars = config.env_vars
    if (!vars || typeof vars !== 'object')
      bindingFail(`Pages ${envName} env_vars missing; declared D1 identity unproven`)
    const declared = (name) => {
      const v = vars[name]
      const value = v && typeof v === 'object' ? v.value : undefined
      if (typeof value !== 'string' || !value.trim())
        bindingFail(`Pages ${envName} ${name} is missing or not a plain-text value; declared D1 identity unproven`)
      return value.trim()
    }
    if (declared('VIDOZA_ENVIRONMENT') !== envName)
      bindingFail(`Pages ${envName} VIDOZA_ENVIRONMENT does not declare '${envName}'`)
    // CF_PAGES_BRANCH contract (Option B, unified with runtime):
    // optional claim — direct-upload deployments may not carry it.
    // Absent never proves or disproves identity (attestation does);
    // when present it must be valid and consistent with the role.
    const branchVar = vars['CF_PAGES_BRANCH']
    const declaredBranch = branchVar && typeof branchVar === 'object' &&
      typeof branchVar.value === 'string' ? branchVar.value.trim() : ''
    if (declaredBranch) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(declaredBranch) ||
          declaredBranch.includes('..') || declaredBranch.includes('//') ||
          declaredBranch.endsWith('/') || declaredBranch.endsWith('.'))
        bindingFail(`Pages ${envName} CF_PAGES_BRANCH is invalid`)
      if (envName === 'production' && declaredBranch !== 'main')
        bindingFail('Pages production CF_PAGES_BRANCH is not main')
      if (envName === 'preview' && declaredBranch === 'main')
        bindingFail('Pages preview CF_PAGES_BRANCH declares main (production)')
    }
    const declaredBound = declared('VIDOZA_D1_DATABASE_ID')
    if (!D1_UUID_RE.test(declaredBound) || declaredBound.toLowerCase() !== bindingId)
      bindingFail(`Pages ${envName} VIDOZA_D1_DATABASE_ID does not match its CONTENT_DB binding ${maskId(bindingId)}`)
    const declaredProd = declared('VIDOZA_PRODUCTION_D1_DATABASE_ID')
    if (!D1_UUID_RE.test(declaredProd) || declaredProd.toLowerCase() !== prod.bindingId)
      bindingFail(`Pages ${envName} VIDOZA_PRODUCTION_D1_DATABASE_ID does not match the resolved production binding ${maskId(prod.bindingId)}`)
  }
  console.log(`binding verification: OK — production CONTENT_DB '${prod.dbName}' ${maskId(prod.bindingId)}, ` +
    `preview CONTENT_DB '${prev.dbName}' ${maskId(prev.bindingId)}, inventory ${inventory.size} database(s); ` +
    `declared identity matches bindings in both environments`)
}

if (mode === 'dry-run') {
  const shownBranch = branch || 'main'
  console.log(`mode: dry-run (default; no deployment will happen)`)
  console.log(`project: ${PROJECT} (Cloudflare Pages)`)
  console.log(`target: preview/production deployment of ${BUILD_DIR}/ — NOT executed`)
  console.log(`branch: ${shownBranch}${branch ? '' : ' (default production branch; shown for planning only)'}`)
  console.log(`build dir: ${BUILD_DIR}/`)
  if (fs.existsSync(BUILD_DIR) && fs.statSync(BUILD_DIR).isDirectory()) {
    // Filename listing only — contents are not read in dry-run.
    const list = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? list(path.join(d, e.name)) : [path.relative(BUILD_DIR, path.join(d, e.name))])
    const files = list(BUILD_DIR).sort()
    console.log(`build output: present, ${files.length} file(s):`)
    for (const f of files) console.log(`  ${f}`)
  } else {
    console.log(`build output: MISSING (${BUILD_DIR}/ not found — run npm run build first)`)
  }
  console.log('planned commands (not run):')
  console.log('  binding check: read-only Pages config + D1 inventory verification (fail-closed, before any upload)')
  console.log('  phaseA: upload small assets via Cloudflare connector execute (check-missing + assets/upload)')
  console.log('  phaseB1: upload JS bundle if missing; phaseLarge: upload large assets')
  console.log(`  phaseB2: upsert hashes + create deployment (branch=${shownBranch}, _worker.js + _headers form parts)`)
  // D1 identity: presence only, values are never printed.
  const d1EnvNames = ['VIDOZA_ENVIRONMENT', 'VIDOZA_D1_DATABASE_ID', 'D1_DATABASE_ID',
    'VIDOZA_PRODUCTION_DATABASE_ID', 'VIDOZA_PREVIEW_DATABASE_ID', 'CONTENT_DB_ID']
  const present = d1EnvNames.filter(n => process.env[n])
  console.log(`D1 identity env: ${present.length ? present.map(n => `${n}=set`).join(', ') : 'none of ' + d1EnvNames.join('/')} (values not shown)`)
  console.log('production action would occur: NO')
  process.exit(0)
}

console.log(`mode: ${mode} deployment of project ${PROJECT}, branch ${branch}`)
// Fail-closed: prove the binding config against the D1 inventory
// before dist/ is read and before any upload/deployment write.
verifyBindingsBeforeDeploy()
if (!fs.existsSync(BUILD_DIR) || !fs.statSync(BUILD_DIR).isDirectory()) {
  console.error(`refusing: ${BUILD_DIR}/ not found — run npm run build first`)
  process.exit(2)
}
// ---- end Phase 04 gate; existing upload logic below, unchanged except
// the deployment branch now comes from the authorised --branch value.

function walk(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])
}
const manifest = {}, contents = {}
const SKIP = new Set(['/_worker.js','/_headers'])
let jsRel = null
for (const f of walk('dist')) {
  const rel = '/' + path.relative('dist', f)
  let buf = fs.readFileSync(f)
  if (rel.startsWith('/assets/') && rel.endsWith('.js')) {
    jsRel = rel
    const stamp = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)
    buf = Buffer.concat([buf, Buffer.from(`\n/*vidoza-build:${stamp}*/\n`)])
  }
  if (SKIP.has(rel)) continue
  contents[rel] = buf
  const b64 = buf.toString('base64')
  manifest[rel] = crypto.createHash('sha256').update(b64 + path.extname(f).slice(1)).digest('hex').slice(0, 32)
}
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.css': 'text/css; charset=utf-8' }
const smallPayload = Object.entries(manifest)
  .filter(([rel]) => rel !== jsRel && rel !== '/_worker.js' && rel !== '/_headers' && contents[rel].length <= 60000)
  .map(([rel, hash]) => ({ key: hash, value: contents[rel].toString('base64'), metadata: { contentType: types[path.extname(rel)] || 'application/octet-stream' }, base64: true }))
// Large assets (e.g. lame.min.js) upload gzip+base64 one per call, like the JS bundle.
const largeAssets = Object.entries(manifest)
  .filter(([rel]) => rel !== jsRel && rel !== '/_worker.js' && rel !== '/_headers' && contents[rel].length > 60000)
  .map(([rel, hash]) => ({ rel, key: hash, len: contents[rel].length,
    gzB64: zlib.gzipSync(contents[rel], { level: 9 }).toString('base64'),
    contentType: types[path.extname(rel)] || 'application/octet-stream' }))
const jsGzB64 = zlib.gzipSync(contents[jsRel], { level: 9 }).toString('base64')
// Brotli (2026-12-18): worker outgrew the ~120 KB CLI arg limit as gzip;
// sandbox DecompressionStream accepts 'brotli'.
const workerGzB64 = zlib.brotliCompressSync(fs.readFileSync('dist/_worker.js'), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).toString('base64')
const headersFile = fs.readFileSync('dist/_headers', 'utf8')

function runExecute(code, label) {
  const arg = JSON.stringify({ code })
  if (arg.length > 120000) throw new Error(`${label} argument too large: ${arg.length}`)
  const out = execFileSync(CF_BIN, ['execute', '--arguments-json', arg], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
  console.log(label, out.slice(0, 2000))
  return out
}

const chunks=[];{let cur=[],len=0;for(const p of smallPayload){const l=JSON.stringify(p).length;if(len+l>90000&&cur.length){chunks.push(cur);cur=[];len=0}cur.push(p);len+=l}if(cur.length)chunks.push(cur)}
for(const chunk of chunks){
const phaseA = `async () => {
  const manifest=${JSON.stringify(manifest)};
  const payload=${JSON.stringify(chunk)};
  const tok=await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/pages/projects/vidoza-web/upload-token\`});
  const H={Authorization:"Bearer "+tok.result.jwt,"Content-Type":"application/json"};
  const cm=await (await fetch("https://api.cloudflare.com/client/v4/pages/assets/check-missing",{method:"POST",headers:H,body:JSON.stringify({hashes:Object.values(manifest)})})).json();
  const missing=cm.result||[];
  const toUpload=payload.filter(p=>missing.includes(p.key));
  if(toUpload.length){
    const up=await (await fetch("https://api.cloudflare.com/client/v4/pages/assets/upload",{method:"POST",headers:H,body:JSON.stringify(toUpload)})).json();
    if(!up.success) return {error:"upload-small",details:up.errors};
  }
  return {phase:"A",uploadedSmall:toUpload.length,missingCount:missing.length};
}`
runExecute(phaseA, 'phaseA')
}

// Phase B split in two execute calls (2026-12-15): the worker grew with
// the admin dashboard, so JS bundle + worker in one argument exceeded the
// ~120 KB CLI limit. B1 uploads the JS bundle if missing; B2 upserts
// hashes and creates the deployment with _worker.js + _headers.
const phaseB1 = `async () => {
  const jsKey=${JSON.stringify(manifest[jsRel])};
  const jsGzB64=${JSON.stringify(jsGzB64)};
  const jsLen=${contents[jsRel].length};
  const tok=await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/pages/projects/vidoza-web/upload-token\`});
  const H={Authorization:"Bearer "+tok.result.jwt,"Content-Type":"application/json"};
  const cm=await (await fetch("https://api.cloudflare.com/client/v4/pages/assets/check-missing",{method:"POST",headers:H,body:JSON.stringify({hashes:[jsKey]})})).json();
  const missing=cm.result||[];
  if(missing.includes(jsKey)){
    const gz=Uint8Array.from(atob(jsGzB64),c=>c.charCodeAt(0));
    const stream=new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"));
    const buf=new Uint8Array(await new Response(stream).arrayBuffer());
    if(buf.length!==jsLen) return {error:"js-length-mismatch",got:buf.length,want:jsLen};
    let bin=""; for(let i=0;i<buf.length;i+=32768) bin+=String.fromCharCode.apply(null,buf.subarray(i,i+32768));
    const up=await (await fetch("https://api.cloudflare.com/client/v4/pages/assets/upload",{method:"POST",headers:H,body:JSON.stringify([{key:jsKey,value:btoa(bin),metadata:{contentType:"text/javascript; charset=utf-8"},base64:true}])})).json();
    if(!up.success) return {error:"upload-js",details:up.errors};
  }
  return {phase:"B1",jsUploaded:missing.includes(jsKey)};
}`
runExecute(phaseB1, 'phaseB1')
for (const asset of largeAssets) {
  const phaseLarge = `async () => {
  const key=${JSON.stringify(asset.key)};
  const gzB64=${JSON.stringify(asset.gzB64)};
  const wantLen=${asset.len};
  const tok=await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/pages/projects/vidoza-web/upload-token\`});
  const H={Authorization:"Bearer "+tok.result.jwt,"Content-Type":"application/json"};
  const cm=await (await fetch("https://api.cloudflare.com/client/v4/pages/assets/check-missing",{method:"POST",headers:H,body:JSON.stringify({hashes:[key]})})).json();
  const missing=cm.result||[];
  if(missing.includes(key)){
    const gz=Uint8Array.from(atob(gzB64),c=>c.charCodeAt(0));
    const stream=new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"));
    const buf=new Uint8Array(await new Response(stream).arrayBuffer());
    if(buf.length!==wantLen) return {error:"length-mismatch",got:buf.length,want:wantLen};
    let bin=""; for(let i=0;i<buf.length;i+=32768) bin+=String.fromCharCode.apply(null,buf.subarray(i,i+32768));
    const up=await (await fetch("https://api.cloudflare.com/client/v4/pages/assets/upload",{method:"POST",headers:H,body:JSON.stringify([{key,value:btoa(bin),metadata:{contentType:${JSON.stringify(asset.contentType)}},base64:true}])})).json();
    if(!up.success) return {error:"upload-large",details:up.errors};
  }
  return {phase:"large",rel:${JSON.stringify(asset.rel)},uploaded:missing.includes(key)};
}`
  runExecute(phaseLarge, 'phaseLarge ' + asset.rel)
}
const phaseB2 = `async () => {
  const manifest=${JSON.stringify(manifest)};
  const tok=await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/pages/projects/vidoza-web/upload-token\`});
  const H={Authorization:"Bearer "+tok.result.jwt,"Content-Type":"application/json"};
  await fetch("https://api.cloudflare.com/client/v4/pages/assets/upsert-hashes",{method:"POST",headers:H,body:JSON.stringify({hashes:Object.values(manifest)})});
  const form=new FormData();
  form.append("manifest",JSON.stringify(manifest));
  form.append("branch",${JSON.stringify(branch)});
  const wgz=Uint8Array.from(atob(${JSON.stringify(workerGzB64)}),c=>c.charCodeAt(0));
  const workerText=await new Response(new Blob([wgz]).stream().pipeThrough(new DecompressionStream("brotli"))).text();
  form.append("_worker.js",new Blob([workerText],{type:"application/javascript+module"}),"_worker.js");
  form.append("_headers",new Blob([${JSON.stringify(headersFile)}],{type:"text/plain"}),"_headers");
  const dep=await cloudflare.request({method:"POST",path:\`/accounts/\${accountId}/pages/projects/vidoza-web/deployments\`,body:form});
  return {phase:"B2",deploymentId:dep.result.id,url:dep.result.url};
}`
runExecute(phaseB2, 'phaseB2')
