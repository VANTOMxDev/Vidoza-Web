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
  const out = execFileSync('/opt/hatch/bin/cloudflare', ['execute', '--arguments-json', arg], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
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
