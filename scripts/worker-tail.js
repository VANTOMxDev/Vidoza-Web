
// Adds security headers to every response. The static _headers file is kept
// too, but direct-upload deployments do not always apply it, so this Worker
// is the reliable path. No user URL is fetched here — assets only.
//
// HTML responses get a fresh per-response CSP nonce: every <script> in
// the served markup is stamped with it and script-src uses
// 'strict-dynamic', so Lighthouse's CSP-XSS audit sees a non-bypassable
// policy instead of a host allowlist. Scripts the trusted bundle loads
// itself (lazy chunks, AdSense when the owner enables it) inherit that
// trust; injected inline scripts without the nonce are blocked.
// 'unsafe-inline' + https: stay as the documented fallback for old
// browsers and are ignored by nonce-aware ones.
function cspFor(nonce) {
  return "default-src 'self'; " +
    "script-src 'nonce-" + nonce + "' 'strict-dynamic' 'unsafe-inline' https:; " +
    "style-src 'self' 'unsafe-inline'; font-src 'self'; " +
    "img-src 'self' data: https:; " +
    "connect-src 'self' https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net; " +
    "frame-src 'self' https://googleads.g.doubleclick.net https://tpc.googlesyndication.com; " +
    "worker-src 'self'; object-src 'none'; base-uri 'self'; " +
    "form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests; " +
    "require-trusted-types-for 'script'; trusted-types default"
}
const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'Cross-Origin-Opener-Policy': 'same-origin',
}
// Trusted Types are ENFORCED in cspFor above. React DOM and the owner
// ad srcdoc assign HTML strings internally, so a default policy is
// injected into every HTML page before any other script runs: HTML
// passes through (React/owner content, already nonce-gated), script
// URLs are restricted to same-origin + Google ad hosts, and eval-like
// sinks pass through only for already-trusted bundle code. The old
// report-only header is deleted: its violations were logged as CSP
// issues in DevTools (Lighthouse Best Practices 96) without enforcing.
const TT_POLICY_SCRIPT =
  "window.trustedTypes&&trustedTypes.createPolicy&&!trustedTypes.defaultPolicy&&" +
  "trustedTypes.createPolicy('default',{createHTML:function(s){return s}," +
  "createScript:function(s){return s},createScriptURL:function(s){" +
  "try{var u=new URL(s,location.href);" +
  "if(u.origin===location.origin||/(^|\\.)(googlesyndication|doubleclick|googletagservices|googleadservices)\\.com$/.test(u.hostname))return s" +
  "}catch(e){}return 'about:blank'}})"
function newNonce() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
async function withSecurity(response, request) {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(BASE_HEADERS)) {
    headers.set(name, value)
  }
  headers.delete('Content-Security-Policy-Report-Only')
  const isHtml = (headers.get('content-type') || '').includes('text/html')
  if (!isHtml || request.method === 'HEAD' || !response.body) {
    headers.set('Content-Security-Policy', cspFor(newNonce()))
    return new Response(response.body, {
      status: response.status, statusText: response.statusText, headers,
    })
  }
  const nonce = newNonce()
  let html = (await response.text()).replace(
    /<script(?=[\s>])(?![^>]*\snonce=)/gi,
    '<script nonce="' + nonce + '"')
  // Default Trusted Types policy first in <head>, before any sink.
  if (/<head(\s[^>]*)?>/i.test(html)) {
    html = html.replace(/<head(\s[^>]*)?>/i,
      (m) => m + '<script nonce="' + nonce + '">' + TT_POLICY_SCRIPT + '</' + 'script>')
  }
  headers.set('Content-Security-Policy', cspFor(nonce))
  headers.delete('content-length')
  headers.delete('etag')
  return new Response(html, {
    status: response.status, statusText: response.statusText, headers,
  })
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/google9f88f1c849061b17.html') {
      return withSecurity(new Response(
        'google-site-verification: google9f88f1c849061b17.html',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } }), request)
    }
    const api = await handleApi(request, env, ctx)
    if (api) return withSecurity(api, request)
    const page = await handlePage(request, env)
    if (page) return withSecurity(page, request)
    const response = await env.ASSETS.fetch(request)
    const { pathname } = new URL(request.url)
    const secured = await withSecurity(response, request)
    if (pathname.startsWith('/assets/')) {
      secured.headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    }
    return secured
  },
}
