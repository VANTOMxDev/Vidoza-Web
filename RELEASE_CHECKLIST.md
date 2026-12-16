# Release Checklist — Phase 2.1 website
- [x] Local tests 15/15, tsc pass, worker synced
- [x] Owner approval to deploy
- [x] Owner sets DOWNLOAD_SIGNING_SECRET in Cloudflare Pages (secret, >=32 chars)
- [x] Optional owner dashboard rate-limit rules (/api/analyse, /api/download)
- [x] Deploy; verify unsigned download 403, analyse->download, preview Range,
      batch, MP3, ZIP, dashboard login, announcement preserved
- [x] GitHub commit after live verification (separate commit, secret scan)

Deployed 2026-12-16, deployment 00806af4-c232-4577-acb4-df76756f33ce; rollback: previous deployment 9edad1d2-c4a0-4051-98d5-6588c00ee0c4.
