# Vidoza PR #4 — Security Remediation Final Audit
Date: 2026-12-19 (Africa/Cairo). Branch: security/remediation-d1-kdf-deploy.
Base: 9fdeed7ca1058e8cac08e2f586eede5b8477fe39.
Previous HEAD: e832f2bc04e8fa85bdef6ef4ad4b7ed113aeba4d.
Decision: PARTIALLY READY (not MERGE APPROVED / not PRODUCTION READY).

## Findings & fixes
1. D1 identity (CRITICAL, PARTIAL): attestation is now v2, HMAC-SHA256
   signature MANDATORY (per-environment secret >=32 chars, never stored
   in DB), attestationId + issuedAt/expiresAt (max 90 days, expiry and
   future-iat rejected). Env UUIDs remain claims only. Residual limit:
   a fully cloned DB + copied secret is indistinguishable at runtime —
   Cloudflare D1 binding exposes no authoritative physical ID; proof
   therefore also requires deployment-time binding verification
   (deploy gate) and owner re-attestation after any restore/clone.
2. Zero-write (CRITICAL, fixed): schema DDL/migrations now write only
   to DB objects verified this isolate; identity proof (read-only,
   60s cache) runs at request entry before routing; expired-row delete
   gated. Instrumented recorder test proves zero INSERT/UPDATE/DELETE/
   CREATE/ALTER/DROP across admin setup/login + public GETs under
   misbound production attestation. Logout/public GET still serve.
3. Backup/restore (HIGH, PARTIAL): runbook added
   (docs/D1-BACKUP-RESTORE-RUNBOOK.md) separating Integrity /
   Decryption / Isolated Restore / Offline Custody. Real key custody
   and real isolated restore remain OWNER ACTION REQUIRED.
4. CI (HIGH, fixed): .github/workflows/ci.yml — PR to main + push to
   remediation branch, contents:read only, SHA-pinned actions, timeout,
   npm ci, syntax, worker-sync diff, secret scan, npm test, build.
   No deploy, no production secrets, no pull_request_target.
5. PBKDF2: unchanged PBKDF2-HMAC-SHA256-CHAINED 6x100k, legacy compat,
   upgrade on login only (existing regression tests pass).
6. Deploy/restore gates: unchanged dry-run defaults (existing tests).

## Tests
npm test: 232/232 pass, 0 fail, 0 skipped (local, exit 0).
npm run build: success. CI run: see PR #4 checks after push.

## Owner actions before merge/deploy
- Seed attestation v2 (signed, <=90d) in preview+production DBs and set
  VIDOZA_D1_ATTESTATION_SECRET per environment (different values).
- Move D1 backup key offline to two separate locations; isolated
  restore test of the real backup.
- Confirm PBKDF2 x600000 after fresh logout/login.

## Production impact
No merge, no deploy, no Production D1 writes, no Cloudflare secret
changes, no vc58 changes.

## CI push blocker (verified 2026-12-19)
Commit 2bc38cfd3431270472cc1ed9e94ecaa63572d140 pushed to the branch.
Pushing `.github/workflows/ci.yml` was refused by GitHub:
403 "Resource not accessible by integration" (GitHub App lacks
workflows permission). Workflow file is ready locally at
.github/workflows/ci.yml; owner must grant workflows permission to the
Muse GitHub App or add the file himself, then CI will run on PR/push.
No CI run exists yet — not claimed.
