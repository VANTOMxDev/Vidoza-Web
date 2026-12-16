/* Vidoza service worker (Website-3 PWA).
 * Safe caching only:
 * - /api/*, /admin*, downloads and non-GET: network only, never cached.
 * - Page navigations: network-first (fresh HTML always wins), offline
 *   fallback page when the network is gone. HTML is never served stale.
 * - Hashed static assets (/assets/, fonts, icons, css/js): cache-first.
 * Bump VERSION to invalidate every cache on the next visit. */
const VERSION = 'vidoza-pwa-v1'
const STATIC_CACHE = VERSION + '-static'
const PRECACHE = ['/offline.html', '/icon-192.png', '/icon-512.png', '/fonts.css']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

function isStaticAsset(url) {
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/fonts/') ||
    /\.(?:css|js|woff2|png|webp|svg|ico)$/.test(url.pathname)
  )
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  // Never cache API, admin, install redirect or download streams.
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/admin') ||
    url.pathname === '/install' ||
    url.pathname === '/sw.js'
  ) {
    return
  }
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/offline.html')),
    )
    return
  }
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit
        return fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(STATIC_CACHE).then((cache) => cache.put(req, copy))
          }
          return res
        })
      }),
    )
  }
})
