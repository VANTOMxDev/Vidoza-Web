
// Adds security headers to every response. The static _headers file is kept
// too, but direct-upload deployments do not always apply it, so this Worker
// is the reliable path. No user URL is fetched here — assets only.
const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; " +
    "style-src-attr 'unsafe-inline'; font-src 'self'; " +
    "img-src 'self' data: https:; connect-src 'self'; object-src 'none'; " +
    "base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'Cross-Origin-Opener-Policy': 'same-origin',
  // Trusted Types in report-only: React DOM assigns innerHTML internally,
  // so enforcement would break rendering; report-only surfaces violations safely.
  'Content-Security-Policy-Report-Only': "require-trusted-types-for 'script'; trusted-types default",
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/google9f88f1c849061b17.html') {
      return new Response('google-site-verification: google9f88f1c849061b17.html', {
        headers: { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY_HEADERS },
      })
    }
    const api = await handleApi(request, env, ctx)
    if (api) {
      // Security headers on API responses too (admin endpoints included);
      // mutate in place so status, streaming body and Set-Cookie survive.
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        api.headers.set(name, value)
      }
      return api
    }
    const page = await handlePage(request, env)
    if (page) {
      const headers = new Headers(page.headers)
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value)
      return new Response(page.body, { status: page.status, headers })
    }
    const response = await env.ASSETS.fetch(request)
    const headers = new Headers(response.headers)
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value)
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/assets/')) {
      headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  },
}
