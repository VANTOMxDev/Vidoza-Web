# Vidoza — GitHub Source Code Security Remediation Report

Date: 2026-12-19 (Africa/Cairo)
Repository: VANTOMxDev/Vidoza-Web
Baseline: main `9fdeed7ca1058e8cac08e2f586eede5b8477fe39`
(the prompt named `210e68ab…`; main had since advanced by the owner-approved
V-style CSS commit `9fdeed7c`, so the branch is based on current main)
Branch: `security/remediation-d1-kdf-deploy`
Android baseline: vc58 (untouched). Production impact: **NONE** —
no deploy, no production D1 write, no secret change, no merge.

## Findings verified from source

1. **Environment guard fail-open on unset** — CONFIRMED. Declared-invalid,
   declared-without-branch and env/branch conflict already failed closed,
   but a missing `VIDOZA_ENVIRONMENT` passed, and nothing proved which
   physical D1 the binding pointed at.
2. **PBKDF2 chaining** — CONFIRMED and reclassified. 600,000 is reached as
   6 chained rounds of 100,000 because Cloudflare Workers rejects a single
   `deriveBits` call above 100,000 iterations (proven in production
   2026-12-18). Chained 600k is **not** standard single-call
   PBKDF2-HMAC-SHA256 600k; the stored record also carried no algorithm
   version, so formats were implicit.
3. **Restore script name-based identity** — CONFIRMED. Production refusal
   relied on database name only.
4. **Deploy script no gate** — CONFIRMED. `node deploy.mjs` deployed
   production (branch `main` hardcoded) immediately.

## Fixes

### 01 — Fail-closed environment / D1 identity (`worker-api.js`, `public/_worker.js`)
Admin mutations (all non-GET/HEAD/OPTIONS `/api/admin/*` except logout)
now require a fully declared identity: `VIDOZA_ENVIRONMENT`
(production|preview), valid `CF_PAGES_BRANCH` consistent with it,
`VIDOZA_D1_DATABASE_ID` and `VIDOZA_PRODUCTION_D1_DATABASE_ID`
(UUID-format). Blocked (503 `configuration_error`, not retryable):
missing/unknown environment, missing/invalid branch, env/branch conflict,
missing/malformed D1 identity, preview bound to the production D1 ID,
production bound to a non-production ID. ID values are never returned or
logged — state/variable names only. Public GET and logout are unaffected.

**Owner action before merge/deploy:** set `VIDOZA_D1_DATABASE_ID` (the ID
bound in that environment — different for preview vs production) and
`VIDOZA_PRODUCTION_D1_DATABASE_ID` (same value in both) in both Pages
environments. Until then admin mutations will 503 after deploy; the public
site is unaffected. `VIDOZA_ENVIRONMENT`/`CF_PAGES_BRANCH` are already set.

### 02 — Versioned password KDF (`worker-api.js`)
New records: `auth.kdf = {algorithm:'PBKDF2-HMAC-SHA256-CHAINED',
version:2, iterations:600000, salt, hash}`, with legacy top-level
`salt/hash/iterations` kept exactly synced for rollback compatibility.
Verifier supports v2 and legacy implicit records (≤100k = standard
PBKDF2-HMAC-SHA256, >100k = chained v1). Rejected before deriving:
unknown algorithm/version, non-integer/≤0/>2,000,000 iterations, salt
<16 bytes or non-hex, hash not 32-byte hex, kdf↔mirror mismatch.
Constant-time comparison; fresh unique 16-byte salt per hash.
Setup/change-password write v2; login verifies any supported format and
upgrades legacy/<600k to v2 atomically in the same auth write, without
touching `sessionSecret` or existing sessions. No password reset forced.
Security endpoint/diagnostics report algorithm+version honestly, never
salt/hash. Standard single-call 600k remains impossible on Workers
(100k cap); this is documented, not disguised.

### 03 — D1 restore identity (`scripts/d1-restore-isolated.sh`)
Requires `--database-id`, `--expected-database-id`,
`--production-database-id` (UUID-validated; target!=expected and
target/expected==production refused), `--environment`
(preview|restore|test|sandbox), `--sha256` verified before decryption
(also in dry-run). Identity is then resolved from Cloudflare, not
trusted from the command line: `wrangler d1 list --json` plus
`wrangler d1 info <name> --json` for the target and for the hard-coded
production name `vidoza-content-store` (deliberately not an argument,
so production is resolved independently). Supplied IDs must equal the
resolved UUIDs; a production alias under an isolated name, fake/unknown
UUIDs, missing/duplicate/malformed inventory, failed wrangler reads or
missing wrangler all refuse fail-closed, dry-run included. Dry-run
(default) performs only those read-only calls, never a wrangler write,
and decrypts nothing. `--execute` also requires
`--confirm-execute <database-name>`, decrypts to a 0600 tmpfs file,
validates core tables (`db`, `schema_meta`), local sqlite3 import +
`PRAGMA integrity_check` (refuses if sqlite3 unavailable), then
re-resolves identity immediately before the `d1 execute` write. IDs
printed masked only. JSON parsing needs python3 or node.

### 04 — Deploy gate (`deploy.mjs`)
Default is dry-run: exits 0, no connector/network call, prints project,
target, branch, build dir, planned phases, dist listing, D1 identity
env presence (names only), and `production action would occur: NO`.
`--preview` requires `--branch=<non-main>` + `--confirm-preview=vidoza-web`.
`--production` requires `--branch=main` + `--confirm-production=vidoza-web`
+ `--owner-authorized`. Unknown flags, conflicting modes and invalid
branches are rejected before any connector call. Preview deployments now
use the given branch instead of hardcoded `main`. Before any actual
preview/production deploy (and before dist/ is read or anything is
uploaded), one read-only connector call fetches the Pages project
config (both environments) and the account D1 inventory, validated
locally fail-closed: project/production_branch, `CONTENT_DB` binding in
both environments resolving into the inventory (fake UUIDs refused),
preview binding != production binding (alias refused), production
binding resolving to `vidoza-content-store`, and each environment's
declared identity (`VIDOZA_ENVIRONMENT`, `CF_PAGES_BRANCH`,
`VIDOZA_D1_DATABASE_ID`, `VIDOZA_PRODUCTION_D1_DATABASE_ID`) matching
its binding and the resolved production binding. Missing/malformed/
duplicate/inconsistent Cloudflare data refuses the deploy; config
values are never printed, IDs masked. Upload logic otherwise unchanged.

## Tests (actual, local isolated copy)

- `npm test` (`node --test tests/*.test.mjs`): **231/231 pass, 0 fail,
  0 skipped** (Node v24.22.1), including wrangler/connector-stub
  regression tests for Cloudflare-resolved restore identity (alias,
  fake UUIDs, missing/malformed inventory, dry-run read-only) and
  deployment-time binding-vs-inventory verification (refusal before any
  upload call). No real Cloudflare/production access was used.
- `bash -n scripts/d1-restore-isolated.sh` OK; `node --check deploy.mjs` OK.
- Clean build: `npm ci --ignore-scripts` (137 packages) then
  `npm run build` — success, 49 modules, dist 60 files.
  `node deploy.mjs` after build: dry-run exit 0, no deployment.
- Secret scan of changed files: clean (only the pre-existing
  `'BEGIN PRIVATE KEY'` format-check string in the FCM parser).

## Files changed

`worker-api.js`, `public/_worker.js` (regenerated via
`scripts/sync-worker.mjs`), `deploy.mjs`, `scripts/d1-restore-isolated.sh`,
`tests/remediation-ws3-ws10.test.mjs`,
`tests/admin-security-replacechildren.test.mjs`,
`tests/alerts-center.test.mjs`, `tests/audit-fixes-20261218.test.mjs`,
`tests/phase5d-stage1-contract-admin.test.mjs` (test env helpers now use a
valid isolated preview identity), new
`tests/security-remediation-scripts.test.mjs`, this report.
No branding, Android, release, ads, domain or `/whats-new` changes.

## Remaining risks / owner approval required

- Set the two D1 ID variables in both Pages environments **before**
  merging/deploying, or admin mutations 503 (by design).
- Chained KDF is a documented custom construction forced by the Workers
  100k cap; work factor is 600k total. Revisit if Workers lifts the cap.
- Restore execute path requires sqlite3 on the owner machine.
- Merge and any production deploy remain owner decisions; this branch/PR
  changes nothing live.
