# Vidoza — Production → GitHub Sync Branch (local only, 2026-12-20)

Prepared locally at the owner's approval. **Nothing was pushed to GitHub and nothing was deployed.**

- GitHub `main` HEAD verified read-only 2026-12-20: `bdff84787d8fe0f18ebf08cf8957920be0fc5e19` (PR #5 merge; PR #4 merged at `fd946daf`).
- Production source of truth for this snapshot: `~/workspace/vidoza-web-neumorphic/` (live deployment `be79bc39`).
- Local branch: `sync/production-2026-12-20` in `~/workspace/vidoza-web-github-sync/`.

## Production changes not yet on GitHub main

Deployments after the merge: Pinterest originals fallback `77990145`, announcement bar without «مسح» `e187c36d`, X FxTwitter fallback `69d77ee9`, Snapchat dead-Spotlight exclusion `26addfa1`, Neumorphic website+dashboard `c268b897`, footer platform icons `cdac4ae0`, footer icons 4+4/one-row `be79bc39`.

Files carrying those changes (push candidates):

- `worker-api.js`, `public/_worker.js` (Pinterest/X/Snapchat fixes)
- `src/App.tsx` (announcement bar, Neumorphic layout, footer icons)
- `src/index.css`, `public/admin.css` (Neumorphic website + dashboard)
- `tests/pinterest-originals-fallback.test.mjs`
- `tests/x-fxtwitter-fallback.test.mjs`
- `tests/snapchat-dead-spotlight.test.mjs`
- `tests/neumorphic-redesign-20261220.test.mjs`
- `docs/Vidoza-Website-Neumorphic-Redesign-Report.md`

## Not included

- Post-merge audit fixes (branch `audit/post-merge-2026-12-20`, commit `23cf2f2`) are **not** in production and are deliberately not part of this sync; merge them separately if approved.
- Binary assets (fonts woff2, PNG/WebP icons) stay local/live only — the GitHub upload tool is text-only, same documented limitation as before.
- No `.env`, keys, service account, google-services.json, keystores, or D1 backups in this tree (verified).

## Verification (2026-12-20, local)

- `npm test`: **251/251 pass**, exit 0.
- Secret scan: clean except dummy test fixtures (`AAAA` FCM key) and the CI scan pattern itself.
- No push, no deploy, no production change.
