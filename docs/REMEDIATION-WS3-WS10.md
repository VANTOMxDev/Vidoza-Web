# Vidoza Web — Comprehensive Remediation WS3–WS10 (local, 2026-12-18)

Scope: local code only in `vidoza-web`. Nothing here was deployed.
Production, D1 bindings, DNS/domain, Firebase, and Phase 5D–5H were
not touched. Homepage HTML/CSS/JS (the Lighthouse-100 surface:
mobile/desktop all 100, Agentic 4/4, WS4 PASS, no real-user data)
were deliberately not modified; every change below is backend,
admin UI text, scripts, robots/sitemap, tests, or docs.

Baseline before: `node --test tests/*.test.mjs` = 128/128.
After: 143/143 (15 new in `tests/remediation-ws3-ws10.test.mjs`;
one old fixture password updated to satisfy the new policy).

## WS3 — D1 isolation, schema versioning, backup/restore

Already done before this batch (audit appendix): Preview has its own
D1 (`vidoza-content-preview`) and a different signing secret;
production unchanged; isolated restore drill with real production
copy in memory only.

Added locally:

- **Schema versioning** (`SCHEMA_VERSION = 1`, table `schema_meta`):
  recorded after migrations; a database recorded as newer than the
  code fails closed with 503 (rollback guard). Cold isolates take a
  fast path: 1 read instead of ~15 DDL statements + PRAGMA probes
  (also the WS7 D1-statement reduction). Bump `SCHEMA_VERSION`
  whenever `ensureSchema`/migrations change shape.
- **Preview/Production guard** (`environmentGuard`): admin POSTs
  (except logout) refuse with 503 when `VIDOZA_ENVIRONMENT`
  conflicts with the Pages branch signal (`production` on a non-main
  deployment, or `preview` on `main`). Unset keeps legacy behaviour
  so current production cannot break before the owner sets it.
  **Owner step (BLOCKED here):** set `VIDOZA_ENVIRONMENT=production`
  on the production environment and `=preview` on Preview in
  Cloudflare Pages settings, then verify a Preview admin login works
  against the Preview database only. Code cannot see which physical
  database a binding points at — the binding separation itself stays
  a Cloudflare-settings fact to re-verify there.
- **Encrypted backup/restore scripts**
  (`scripts/d1-backup-encrypted.sh`, `scripts/d1-restore-isolated.sh`):
  dry-run by default; `--execute` required; backup output must be
  `.age`/`.gpg` outside any git repo and outside this project tree,
  encrypted to a public recipient (no passphrase in argv/env),
  plaintext only briefly in a 0600 tmpfs file, then shredded.
  Restore **refuses production targets unconditionally**
  (`vidoza-content-store`, any `production`/`prod` name), requires an
  isolated-looking target (`preview|restore|test|sandbox`) plus an
  exact `--confirm-target`, and refuses plaintext input.
  **Owner step (BLOCKED here):** run a real encrypted backup from a
  machine logged into Cloudflare, store two copies outside
  Cloudflare/GitHub, and repeat the isolated restore drill from the
  encrypted file. Never commit a dump: it contains the admin auth row.

## WS4 — Performance

PASS by the updated measurement (Lighthouse 100/100, Agentic 4/4).
No performance code was changed in this batch. Remaining CLS fixes
from the audit appendix (ad-slot reservation, single `/api/ads`
fetch, guide font preload) were already published. Re-measure after
any future homepage change; do not trade the 100s for speculative
optimisation. Real-user (field) data: none available — lab only.

## WS5 — Admin session security

Added locally, all backward compatible with the current login:

- **Idle timeout** 4h inside the 12h absolute cap; expired-idle
  sessions are deleted server-side. Legacy sessions get a fresh idle
  window on first request (grace), so the open owner session is not
  cut by the upgrade itself.
- **Rotation**: password change now rotates `sessionSecret`, revokes
  every other session, deletes the old session, and reissues the
  current one (new sid + `Set-Cookie` + new CSRF; `admin.js` adopts
  `data.csrf`). A leaked old cookie/CSRF dies at password change.
- **Cookie**: issued as `__Host-vidoza_admin` (Secure, HttpOnly,
  SameSite=Strict, Path=/, no Domain); the legacy `vidoza_admin`
  name is read-only fallback until expiry; logout (CSRF-required,
  already shipped) clears both names.
- **Password policy (new passwords only)**: 12–200 chars, not a
  repeated character, no predictable substrings (`vidoza`,
  `password`, `123456`). Login never checks length — an existing
  shorter password keeps working until the owner changes it.
  Dashboard hint text updated to 12.
- **Concurrent-session cap**: 5; a new login revokes the oldest
  beyond the cap, never the fresh session. Revocation (single/all
  others) already existed and is unchanged.
- Still owner-side (BLOCKED): logout/login once to finish the PBKDF2
  100k→600k upgrade if pending, review the open session + failed
  attempt in «أمان الحساب», external alert channel decision, 2FA
  (not implemented; would be a separate approved feature).

## WS6 — Browser matrix

| Environment | Status | Evidence |
|---|---|---|
| Headless Chromium 158, local `dist` simulation | PASS (audit) | RTL/LTR, language persistence, 320–1440 responsive, clean console |
| Chrome / Edge real, Android Chrome device | NOT TESTED | needs owner device |
| Firefox, Safari iOS/macOS, Samsung Internet | NOT TESTED | needs real browsers/devices |

No browser binary is available in this VM, so no new live browser
test was possible; instead `tests/remediation-ws3-ws10.test.mjs`
asserts the source-level fallbacks those browsers depend on:
`requestIdleCallback` → `setTimeout 800` (Safari), `navigator.share`
→ clipboard path, `webkitAudioContext`, service-worker absence →
silent skip, 30s analyse client abort. These prove the fallbacks
exist, not that Safari/Firefox behave — that stays NOT TESTED until
a real device pass. Owner checklist when devices are available:
homepage analyse+download, MP3 conversion, share/copy, language
switch persistence, PWA install prompt, admin login/logout.

## WS7 — Usage / D1 writes (plan unknown — do not claim one)

Cloudflare plan/billing remains **BLOCKED** (403 on subscriptions in
the audit); the numbers below compare against published Workers/D1
**Free** limits only as the narrowest scenario. If the account is
Paid, margins are far larger. Owner step: confirm plan + Time
Travel window (7 vs 30 days) in the dashboard and set usage alerts.

Audit usage (30 days, ~5 real days): Functions ~6,270 requests,
D1 ~17,950 rows read / ~1,260 rows written, 0.44 MiB storage —
~1% of one Free day. No cost action needed at this scale.

Write/call reductions already in place: `/api/ads` fetched once for
both slots and injected into homepage HTML; `/api/content` cached
60s/SWR; session last-seen write at most every 5 minutes; analyse
coalescing for identical in-flight URLs; stats/health fire-and-forget.
Added in this batch: schema fast path (1 read per cold isolate
instead of ~15 DDL statements).

Deliberately not reduced: the durable rate-limit D1 write per
protected request (analyse/download/app-stats/login). Sampling or
skipping it would weaken cross-isolate abuse protection to save a
write that is currently ~1% of the Free daily budget. Revisit only
if daily writes approach ~50% of the confirmed plan limit; the
documented next step then is aggregating counters (memory + KV) and
keeping D1 for durable data. Download streaming (≤500MB) costs
requests/subrequests, not bandwidth billing; the risk is abuse,
already bounded by signed URLs + rate limits.

## WS8 — Error contract, timeouts, retry, engine isolation

Unified error contract (additive; `errorAr` unchanged for old
clients). Every API error body now carries:

```json
{
  "errorAr": "…",
  "errorCode": "invalid_link | unauthorized | rate_limit | …",
  "requestId": "<uuid, also the X-Request-Id header>",
  "retryable": true,
  "retryAfterSeconds": 60,
  "diagnostic": { "code": "…", "labelAr": "…",
                  "suggestionAr": "…", "retryable": true }
}
```

`diagnostic` stays media-only (analyse/download) with its existing
shape; `errorCode` equals `diagnostic.code` there and is
HTTP-derived elsewhere (`unauthorized`, `forbidden`, `not_found`,
`method_not_allowed`, `conflict`, `payload_too_large`,
`unprocessable_content`, `rate_limit`, `service_unavailable`,
`internal_error`, …). `retryAfterSeconds` appears only with a
`Retry-After` header. Success bodies are unchanged (only the
`X-Request-Id` header is added).

Timeouts/retry (unchanged values, now documented as the contract):
server analyse deadline 25s (below the web client's 30s abort),
per-hop fetch 15s, ≤5 redirects revalidated per hop, download
stream deadline 10min + 30s inactivity, signed URL TTL 1h. Upstream
attempts are bounded per extractor (audit matrix: TikTok/Snapchat 1,
Instagram/Threads/Pinterest 2, X 4, Facebook ≤7, YouTube bounded by
the 25s deadline) with no blind retry loop; the client retries only
when `retryable` is true and the user asks. Engine isolation:
per-platform fetch allowlists (`PLATFORM_FETCH_HOSTS`) — a test now
asserts no extractor can fetch another platform's host; cookies are
scope-bound; health/stats are per platform+source, so one engine's
failure cannot degrade another. Network failure classifies as
`connection`/`timeout`, auth/blocked as its own non-fault category,
geo-restriction as `region_restricted` (all shipped in the audit
appendix; covered by existing tests).

## WS9 — API contract matrix

Android uses only announcement/stats/crash (+ GitHub for updates);
analyse/download contracts serve the web client. No versioned paths
exist — changes must stay additive (new fields only), which this
batch honours.

| Endpoint | Contract | Result |
|---|---|---|
| `GET /api/app-announcement` | `{enabled:false}` or notice fields | PASS (test) |
| `POST /api/app-stats` | `{platform,kind,ok}` + optional `errorCode`,`latencyMs`; extras ignored | PASS (test) |
| `POST /api/crash-report` | 7 sanitized fields, opt-in | PASS (existing tests) |
| `GET /api/platform-status` | 8 web + 8 app rows, stable keys | PASS (test) |
| `GET /api/content` | overrides or `{}`, ETag/cache | PASS (test) |
| `POST /api/analyse` | result or unified error + diagnostic | PASS (tests) |
| `GET /api/download` | signed, Range/HEAD, 500MB cap | PASS (existing tests) |
| `GET /api/latest-app` | 302 to newest release APK | PASS (audit, live) |
| `/api/admin/*` | session + CSRF on writes, 401/403 unified errors | PASS (tests) |
| unknown `/api/*` | 404 JSON unified error | PASS (test) |

Regression suite: `npm test` (143 tests). Run it plus
`node scripts/sync-worker.mjs` after every `worker-api.js` edit, and
`npm run build` before any approved deploy.

## WS10 — Discoverability

Updated facts accepted: homepage indexed; live sitemap healthy
(audit counted 12 URLs = home + 8 guides + privacy/terms/status;
the "11" in the update matches the non-home count — local sitemap
still lists all 12 and a test pins that); Google's sitemap status
is stale (2026-12-15, 0 discovered) and the displayed site name
still shows "Cloudflare" despite correct `WebSite.name=Vidoza`,
`og:site_name`, `application-name`, manifest and `llms.txt` signals.
Both are Google-side refresh matters: **BLOCKED** on Search Console
access from the owner's account (request indexing / resubmit
sitemap there; the name follows Google's own processing — no code
change can force it, and no domain/DNS change is authorised).

Local fixes in this batch: `robots.txt` also disallows
`/api/admin/`; every sitemap URL carries a truthful `lastmod`
(2026-12-18, last content modification); tests pin sitemap/robots/
canonical/`og:site_name`/noindex consistency and stable
`/whats-new` 404 (including query strings). Known weak signals left
unchanged on purpose (no proven defect, Lighthouse/SEO risk of
churn): hreflang `?lang=` variants canonicalising to the clean URL,
266-char bilingual meta description, square 512px `og:image`.
Revisit only with Search Console query data in hand.

## BLOCKED on the owner (nothing here was executed on his account)

1. Set `VIDOZA_ENVIRONMENT` per Pages environment; re-verify Preview
   binding points at the Preview database with its own secret.
2. Real encrypted D1 backup (two off-Cloudflare copies) + isolated
   restore drill from the encrypted file, using the scripts above.
3. Admin logout/login (PBKDF2 upgrade), session/failed-login review.
4. Confirm Cloudflare plan, Time Travel window, usage alerts.
5. Search Console: resubmit sitemap, request indexing, watch the
   site-name refresh. No domain purchase (postponed by owner).
6. Real-browser/device pass (Safari/Firefox/Edge/Android Chrome).
7. Approve any deploy of this local batch — it is not published.
