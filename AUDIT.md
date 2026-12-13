# Vidoza Web — Phase 1 Audit (2026-12-13)

| File | Issue | Severity | Cause | Fix | Verification |
|---|---|---|---|---|---|
| deploy (Pages) | Blank page: index referenced missing JS asset, HTML fallback served | Critical | Asset hash mismatch in deployment | Rebuild+redeploy via deploy.mjs, chunked uploads | Live assets 200 JS/CSS, DOM render test |
| src/lib/extraction.ts | extractionBackendConfigured hardcoded true | Medium | Backend wiring shortcut | Derive from validated API URL (same-origin default) | Phase 2 |
| src/App.tsx | Auto-analyse races: stale responses could overwrite | Medium | No request sequencing | Sequence token + ignore stale, retry same link | Phase 2 |
| src/lib/extraction.ts | Response validation loose (platform id, dup ids, sizes) | Medium | Minimal sanitiser | Strict validation, reject malformed | Phase 2 |
| public/privacy.html, terms.html | Plain unstyled legal pages | Low | First version | Redesigned cards/identity | Live 200, visual |
| tailwind.config.js | faint text 3.7:1 contrast | Medium | #777980 on dark | #92959D ≥5.36:1, brandtext #FF5A60 | Computed ratios, live CSS |
| public/icon.png | Old icon, no PWA sizes | Low | Single asset | Merged logo, 192/512 icons, manifest | Live 200 |
| public/_worker.js | No extraction backend | High | Static-only site | worker-api.js engines + proxy, inlined | Live 8-platform test |
| deploy.mjs | Arg size limits with big worker/icons | Medium | 128KB CLI arg cap | Gzip worker, chunk phase A, skip worker/headers in assets | Deployments succeed |
| supabase/ | Optional schema, unused | Info | History is session-only by decision | Keep unused, no name in UI, no service-role in frontend | Bundle grep |
| SECURITY.md | Backend protections documented | Info | Pre-backend audit | Implemented in worker-api.js | Live security probes |

No secrets in source/bundle; .env gitignored; no source maps in production.
