# Security Remediation Report — Phase 2.1 (website, LOCAL ONLY, not deployed)
Date: 2026-12-16. Status vocabulary: Fixed / Partial / Not Fixed / Not Tested.

## SEC-W01 — Media proxy authorization
- Original severity: Medium. Status: Fixed and verified live 2026-12-16 (deployment 00806af4; signed Range 206, tampered/unsigned 403).
- Files changed: worker-api.js, public/_worker.js (generated), src/lib/extraction.ts, src/App.tsx, src/components/BatchPanel.tsx, tests/security-phase21.test.mjs
- Implementation: analyse signs every variant url/audioUrl with HMAC-SHA256
  token `exp.sig` (secret env DOWNLOAD_SIGNING_SECRET, >=32 chars, fail-closed
  503 if absent) binding exact media URL + platform + expiry (60 min,
  reusable for Range/preview). Download verifies timing-safe, rejects
  missing/tampered/expired with 403 Arabic message; unknown platform 400.
  Frontend passes sig/audioSig on download, preview, MP3, ZIP, batch.
- Verification: tests 1-3, 12-14 (valid, reuse, tamper url/platform/exp,
  missing, expired, unsigned integration 403 with upstream never called).
- Residual risk: token holder can reuse/share link until expiry (by design
  for Range); TikTok `src` param not bound into signature (host-validated
  to tiktok only); broad CDN suffixes remain but now require a signature.

## SEC-W02 — Download size enforcement
- Original severity: Medium. Status: Fixed; local stream tests 26/26, live signed download verified 2026-12-16.
- Files changed: worker-api.js, public/_worker.js, tests/security-phase21.test.mjs
- Implementation: actual streamed byte counter (chunk-at-a-time, bounded
  memory) aborts upstream past 500MB regardless of declared length;
  declared-length 413 kept; overall deadline 10 min + inactivity 30s;
  downstream cancel aborts upstream; safeFetch page reads now deadline-bound
  (slow-drip). Env overrides can only tighten caps (staging/tests).
- Verification: tests 4-10, 13-15 (chunked over-cap, valid small, slow-drip,
  deadline, cancel, declared 413, Range 206 passthrough + filename).
- Residual risk: client receives a truncated stream on abort (no clean
  error body possible mid-stream); very slow legitimate downloads >10 min
  or >30s stalls will abort — re-analyse/retry.

## SEC-W03 — Distributed rate limiting
- Original severity: Medium. Status: Partial — deployed live 2026-12-16 (durable D1 limiter in code,
  locally verified with fake D1; Cloudflare dashboard rules NOT verified
  and not claimed).
- Files changed: worker-api.js, public/_worker.js, tests/security-phase21.test.mjs
- Implementation: fixed 60s-window counters in D1 (atomic upsert) for
  analyse/download/app-stats/crash-report/admin login/setup/change-password;
  in-memory limiter kept as first layer; 429 + Retry-After; limits
  configurable via RATE_LIMIT_* env; buckets keyed by truncated SHA-256
  of IP (raw IPs never stored); clientIp trusts cf-connecting-ip only
  (X-Forwarded-For ignored). D1 failure degrades to in-memory only.
- Verification: tests 11-12 (shared-counter block at limit, Retry-After,
  no raw IP in bucket key, XFF spoof ignored).
- Residual risk: fixed-window boundary burst (2x across window edge);
  D1 write per protected request; if D1 down, per-isolate limits only;
  edge WAF rules still owner's dashboard choice.

## SEC-A01 / SEC-A02 — Android (pending Android worker)
- Status: Not Tested here. Placeholder only; see Android Phase 2.1 report.
