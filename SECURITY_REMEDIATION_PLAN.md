# Vidoza Security Remediation Plan (Phase 2)
Baseline: Phase 1 audit 2026-12-16 (SEC-W01..W15, SEC-A01..A12).
Rules: no rebuild, no feature removal, identity preserved, same Android
signing certificate, no production deploy without explicit approval,
no fix claimed without verification.

## Stages
- 2.1: SEC-A01, SEC-A02 (Android worker), SEC-W01, SEC-W02, SEC-W03 (this doc set, local only)
- 2.2: SEC-A03, SEC-A04, SEC-W04, SEC-W05, SEC-W06, SEC-W08, SEC-W09
- 2.3: SEC-A05..A12, SEC-W10..W15

## Deployment gate for 2.1 website part (approval required)
1. Owner sets Pages secret `DOWNLOAD_SIGNING_SECRET` (>=32 random chars)
   in Cloudflare dashboard (Settings > Variables and secrets) — value
   never in code/Git/chat. Without it analyse/download fail closed 503.
2. Optional: Cloudflare dashboard Rate Limiting rules as an extra edge
   layer (not verified to exist; D1 durable limiter is in code).
   Suggested: /api/analyse 20/min/IP, /api/download 30/min/IP.
3. Deploy, then verify live: unsigned download 403, analyse->download
   works, preview Range works, dashboard login works.
