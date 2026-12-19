# Vidoza PR #4 — Complete Security Remediation Report

Date: 2026-12-19. Branch: `security/remediation-d1-kdf-deploy`.
Baseline corrected: HEAD at start `ca4ead6` (attestation v2 mandatory
HMAC, zero-write recorder, CI green runs 50420033307 / 50420037461),
not `e832f2bc`. No merge, no deploy, no production writes, no secrets,
vc58 untouched.

## Decision

**OPERATIONAL SECURITY REMEDIATION PARTIALLY COMPLETE** — not
READY FOR MERGE. Remaining: owner-browser upload of the prepared
multi-job CI workflow (GitHub App lacks workflows permission, 403),
real CI run on the new HEAD, attestation seeding + per-environment
secret/kid before any merge/deploy, live Wrangler JSON verification
(NOT TESTED against real Cloudflare), D1 key custody + real isolated
restore, PBKDF2 ×600000 owner confirmation.

## Fixes this round

- Per-database schema/rate-schema caches (WeakMap keyed by DB object):
  an attested DB no longer unlocks schema DDL on another DB in the
  same isolate. FIXED — Local Tests Only.
- Attestation payload now canonical with app id, nonce (UUID) and
  kid; `VIDOZA_D1_ATTESTATION_KEY_ID` must match (unknown kid fails
  closed; rotation = new kid+secret+row). Duplicate/conflicting rows
  fail closed (exactly-one probe). FIXED — Local Tests Only.
- CF_PAGES_BRANCH unified Option B: optional claim in runtime AND
  deploy gate; absent never proves identity, present must be valid
  and role-consistent. FIXED — Local Tests Only.
- Sanitized Wrangler fixtures added
  (`tests/fixtures/wrangler-d1-{list,info}.sanitized.json`); restore
  duplicate/ambiguous/malformed/TOCTOU cases already covered by
  `security-remediation-scripts.test.mjs`. Live shape NOT TESTED.
- CI workflow prepared locally as 4 jobs (static/test/security/build),
  least-privilege, SHA-pinned, fixed secret-scan pattern, push to
  main + remediation branch. Upload needs owner browser (403
  integration); no new CI run claimed for it.
- New tests: `tests/pr4-complete-remediation.test.mjs` (9 tests):
  unknown/missing kid, rotation, replay across env/DB,
  duplicate/conflicting, missing nonce, tampered payload, branch
  contract, zero-write old-schema GETs, per-db cache, source sync.

## D1 access/write matrix (summary)

| Endpoint | Method | D1 | Identity required | Can write |
|---|---|---|---|---|
| /api/content, /api/app-announcement, /api/platform-status, /api/ads, /ads.txt | GET/HEAD | read (storeGet) | no | no (expired-row delete only if attested) |
| /api/analyse, /api/download | POST/GET | maintenance read, stats, rate-limit | writes gated by d1WritesAllowed | best-effort only when attested |
| /api/app-stats | POST | stats + rate-limit | gated | best-effort only when attested |
| /api/crash-report | POST | insert | assertEnvironmentGuard | only when attested |
| /api/admin/* mutations (except logout) | POST | read/write | assertEnvironmentGuard before routing | only when attested |
| /api/admin/* GET | GET | read | no | no (schema DDL only on attested DB) |
| /api/admin/logout | POST | session delete | exempt by design | own session row only |
| ensureSchema/migrations | internal | DDL | attested DB object only | never before proof |

## Evidence

- `npm test`: 241/241 pass, 0 fail, 0 skipped, exit 0.
- `npm run build`: success, exit 0.
- Prior CI (single-job workflow, HEAD ca4ead6): runs 50420033307 and
  50420037461 SUCCESS. New multi-job workflow: prepared, NOT TESTED.
- PBKDF2-HMAC-SHA256-CHAINED unchanged: 6×100,000 sequential rounds,
  legacy verify + login-only upgrade preserved.
- Source sync: `public/_worker.js` regenerated from `worker-api.js`
  + tail; sync test in suite.

## Known limits

HMAC proves row authenticity, not physical DB id (runtime binding
exposes none); clone+secret copy indistinguishable — re-attest after
restore/clone. `--owner-authorized` is a gate flag, not cryptographic
authorization. Logout single-row delete exemption documented.
