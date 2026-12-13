# Vidoza Web — security notes

Audited 2026-12-13. The site is a static React/Vite frontend on Cloudflare
Pages. There is **no server, Worker, or Pages Function** in this project, and
the browser never fetches a user-supplied URL: platform detection is local
string/host matching, and extraction is delegated to the Android app or a
future backend (`VITE_EXTRACTION_API_URL`, currently unset).

## In place

- React text rendering only — no `dangerouslySetInnerHTML`, no `eval`.
- Only `https:` media/thumbnail URLs from a future backend are rendered;
  backend responses are shape-validated and size-capped client-side
  (`src/lib/extraction.ts`), with a 30 s timeout and no credentials sent.
- Security headers via `public/_headers`: CSP, `nosniff`,
  `X-Frame-Options: DENY` + `frame-ancestors 'none'`, Referrer-Policy,
  Permissions-Policy, HSTS, COOP.
- No secrets in source or bundle; `.env` is gitignored; only the public
  Supabase anon key may ever be configured. No production source maps.
- Supabase migration: RLS on, anon insert with length checks, anon may
  select only the `platform` column (stored URLs are not publicly readable),
  no update/delete.
- Analyse button is disabled while a request runs (client-side throttling).

## Required before any extraction backend goes live

The backend will fetch user-supplied URLs, so it is an SSRF surface. It must:

1. Accept only `https` URLs whose host is on the platform allowlist
   (the 8 platforms in `src/lib/platforms.ts`, exact host or subdomain).
2. Resolve DNS and block private, loopback, link-local, and metadata
   addresses (10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, ::1, fc00::/7,
   fe80::/10), re-checking after every redirect; cap redirects (≤5) and
   re-validate each hop's host against the allowlist.
3. Enforce timeouts (connect + total), response size caps, and content-type
   checks before returning or proxying any file.
4. Rate-limit per IP (and globally) on `/analyse` and download endpoints;
   queue or reject excess instead of fetching unboundedly.
5. CORS: allow only the site's own origin, never `*` with credentials.
6. Never expose service keys, signed internal URLs, or upstream error bodies
   to the client; return the typed `AnalysisResult` shape only.
7. No open redirects: never redirect to a user-supplied URL.

## Phase 5/6 review (2026-12-13, backend live)
- CSP connect-src tightened to 'self' (API is same-origin); img-src https: kept for platform thumbnails.
- SSRF: allowlists + private-IP blocking + redirect re-validation implemented in worker-api.js; Workers cannot resolve DNS, so rebinding is mitigated by never fetching user-chosen hosts.
- Rate limits: 20 analyse/min + 30 download/min per IP (in-memory, best-effort per isolate).
- Supabase: deliberately NOT linked — history is session-only to save storage (VANTOM decision), no name in UI, no service-role anywhere in frontend. Schema kept unused for a possible future stats use with RLS.
