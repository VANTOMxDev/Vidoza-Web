# Security Changelog
## 2026-12-16 — Phase 2.1 website (local, awaiting deploy approval)
- SEC-W01: HMAC-signed short-lived download URLs bound to URL+platform.
- SEC-W02: actual streaming 500MB cap + deadline/inactivity aborts.
- SEC-W03: durable D1 rate limiting + Retry-After; XFF no longer trusted.

- 2026-12-16: Phase 2.1 deployed to production (00806af4): SEC-W01 signed download URLs, SEC-W02 streamed 500MB cap, SEC-W03 durable D1 rate limiting. DOWNLOAD_SIGNING_SECRET configured as encrypted Pages secret (value never recorded).
