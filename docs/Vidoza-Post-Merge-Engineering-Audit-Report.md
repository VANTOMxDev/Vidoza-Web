# Vidoza — Post-Merge Engineering Audit Report

Date: 2026-12-20 (Africa/Cairo) · Owner: VANTOM 👻
Production: https://vidoza-web.pages.dev · Repo: VANTOMxDev/Vidoza-Web · Android vc58 untouched.

## A. Executive Summary
- GitHub main HEAD (verified live): `bdff84787d8fe0f18ebf08cf8957920be0fc5e19` (PR #5 merge). PR #4 merge `fd946daf…`, PR #5 merge = HEAD. Both merged, verified via GitHub API.
- Latest CI on HEAD: run 50503080175, 4/4 jobs success (static/test/security/build). Node-20 deprecation warnings on pinned actions, non-failing.
- Production verified live: homepage, 8 guides, privacy/terms/status/install/offline live; `/whats-new` 404; sitemap exactly 12 URLs; robots includes `Disallow: /api/`; canonical/hreflang verified in merged source (live head tags not exposed by text fetch — caveat).
- Production is ahead of GitHub main: Pinterest `/originals/` fallback (deployment 77990145) and announcement-bar change (e187c36d) were deployed after the merges and are not on main. This audit branch carries the deployed worker code so a future merge does not regress them; the announcement UI change in `src/` still needs syncing to GitHub before any deploy from main.
- Implemented 4 small verified fixes (below). No merge, no deploy, no D1/Cloudflare/Firebase/Android change.
- Overall: healthy; remaining items are external/owner (Search Console processing, real-device browsers/TalkBack, ads state decision, TikTok `src` signing as a follow-up).

## B. Findings Classification
### VERIFIED ISSUE FIXED AND TESTED
1. Download candidate fallback dead after header timeout: one shared AbortController for all candidates; a 20s header timeout on candidate 1 aborted fallbacks (Pinterest 1200x/736x, fresh TikTok URLs). Fixed: fresh controller per candidate, winning controller kept for body stream.
2. Pinterest `decodeURIComponent(finalUrl)` could throw URIError on malformed `%` escapes → unclassified 500. Fixed: guarded decode, raw URL fallback.
3. CI secret-scan `--exclude-dir` options placed after `--`, treated as filenames; excludes did nothing in real CI. Fixed locally in `.github/workflows/ci.yml`; upload requires owner's browser (GitHub integration returns 403 for workflow files) — pending that upload.
4. MP3 encoder load failure cached forever (memoised rejected promise). Fixed: clear promise on rejection so retry can succeed.

### EXISTING AND WORKING
Extractor isolation/SSRF allowlists, privacy/logging (no URL/IP logging, aggregate stats, session-only history), dashboard textContent rendering + CSRF, RTL/LTR + reduced-motion + focus-visible, unified error contract, worker sync byte-exact, PBKDF2/attestation (not reopened), D1 backup/restore (complete, not repeated).

### LOCAL TESTS ONLY
All fixes above; bundle sizes (main JS 214.48 kB / gzip 70.98 kB); historical Lighthouse 100s are lab data, not field CWV.

### EXTERNAL VERIFICATION REQUIRED
- Google Search Console: sitemap submitted, previously "Couldn't fetch", 0 discovered, site name "Cloudflare", homepage indexed, 1 click/5 impressions/position 2.8. Technical side verified sound (12 URLs, robots, canonical/hreflang in source); processing/indexing is Google's. Recheck scheduled 2026-12-20 midday Cairo.
- Live `/api/ads` returns both slots enabled with test creative, contradicting recorded ads-off state. Cause undetermined from public API (saved enabled vs missing row vs read fallback to test defaults in `defaultAds`). No production setting changed; owner dashboard check needed. Note `defaultAds` fail-open to test ads is by earlier design; changing it is an owner decision.

### NOT TESTED
Real Chrome/Firefox/Edge/Safari, Android TalkBack, screen readers, keyboard-only on physical devices. Manual matrix: open site + dashboard in each browser; Tab through header/tool/result/dialogs checking visible focus and order; TalkBack swipe through homepage, analyse a link, start/cancel download, trigger an error and confirm announcement; toggle Arabic/English and confirm dir flip; enable reduced motion and confirm animations stop; 320px width check. Record pass/fail per row; do not mark complete until performed.

### NO ISSUE FOUND
Privacy/data minimisation, extractor fetch isolation, dashboard rendering safety, error contract/coalescing, dependencies except unused `lamejs` npm dep (vendored script is used; removal optional, not done to avoid lockfile churn).

### Documented, not fixed in this round (evidence in audit notes)
TikTok download `src` unsigned (public content only; sign `src` at analyse time as follow-up), SW cache-first unhashed assets, BatchPanel unmount/cancel, ZIP aggregate memory cap, stale analyse after clear, dashboard editorDirty sticky, health read-modify-write race + double count, IG/Threads second-UA overwrite + 429/5xx classification, QR focus trap, dashboard tab aria-selected, dashboard api timeout, stale PR #1/#2 open.

## C. Change Inventory
| File | Reason | Modification | Tests |
|---|---|---|---|
| worker-api.js | fallback timeout + Pinterest decode | per-candidate AbortController; guarded decodeURIComponent | post-merge-audit test + full suite |
| public/_worker.js | sync | regenerated via scripts/sync-worker.mjs | sync check |
| src/lib/mp3.ts | cached encoder failure | clear promise on rejection, typed promise | post-merge-audit test + build |
| .github/workflows/ci.yml | secret-scan excludes broken | move --exclude-dir before -- (local; browser upload pending) | post-merge-audit test |
| tests/post-merge-audit-20261220.test.mjs | regression protection | 4 tests | itself |
| docs/Vidoza-Post-Merge-Engineering-Audit-Report.md | this report | new | — |

## D. Test Evidence
- Baseline (merged tree): `npm test` exit 0, 244/244 pass, 0 fail/skip. `npm run build` exit 0.
- After fixes: `npm test` exit 0, **248/248 pass, 0 fail, 0 skipped**. `npm run build` exit 0 (tsc + vite; main JS 214.48 kB, gzip 70.98 kB).
- One intermediate failure (Range passthrough 500) was caused by the first controller edit dropping the body-stream controller; fixed and re-verified in the 248/248 run.
- CI: latest main run 50503080175 success; branch CI pending workflow upload/branch push verification.

## E. Security Review
No new secrets, permissions, external services, data collection, D1 writes, auth changes, or deployment changes. Secret scan clean (only fake test fixtures).

## F. Remaining Work
- Owner: ads state check in dashboard; upload fixed ci.yml via browser; sync announcement UI change to GitHub; real-device browser/TalkBack matrix; decide TikTok `src` signing follow-up.
- External Google: sitemap processing/site name.
- Code defects documented above, none critical.

## G. Final Decision
**IMPROVEMENTS IMPLEMENTED — LOCAL VALIDATION PASSED**
