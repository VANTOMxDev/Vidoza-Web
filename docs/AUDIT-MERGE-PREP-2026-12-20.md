# Audit merge prep — 2026-12-20 (local only, NOT merged/deployed)

Clean local candidate applying audit fixes 1–3 from branch
`audit/post-merge-2026-12-20` (23cf2f2) onto the current production/main
sync tree (`~/workspace/vidoza-web-github-sync`, merge 8d0f871, tests 251/251).

- Tree: `~/workspace/vidoza-web-audit-merge-prep`
- Local branch: `audit-merge-prep-2026-12-20` (no remote; nothing pushed)
- No GitHub merge, no deploy, production/Cloudflare/D1/Firebase/Android untouched.

## Applied (only these)

1. Fresh `AbortController` per download-fallback candidate (`worker-api.js`,
   regenerated `public/_worker.js` via `node scripts/sync-worker.mjs`) — a
   header timeout on one candidate no longer aborts the fallbacks after it.
2. Guarded Pinterest `decodeURIComponent` (`worker-api.js` + `_worker.js`) —
   malformed `%` escapes in the final URL no longer throw.
3. MP3 engine load failure no longer cached forever (`src/lib/mp3.ts`) —
   `encoderPromise` is cleared on failure so a retry can succeed.

Files changed vs sync tree: `worker-api.js`, `public/_worker.js`,
`src/lib/mp3.ts`, plus new `tests/post-merge-audit-20261220.test.mjs`
(adapted: covers fixes 1–3 only) and this note. Nothing else.

Preserved production work (verified present, not reverted): Pinterest
originals fallback, X FxTwitter fallback, Snapchat dead-Spotlight exclusion
(`snapchatMediaAlive`, `sc-cdn.net`), announcement bar, Neumorphic design,
footer icons. The audit tree predated the Snapchat exclusion — a naive merge
would have reverted it; this candidate does not.

## Verification (2026-12-20, local)

- `npm test`: **254/254 pass** (251 existing + 3 new audit tests), exit 0.
- `npm run build`: exit 0 (tsc + vite, 49 modules).
- Secret scan: no `.env`/keystore/`google-services.json`/private-key files;
  no private-key/GitHub-token/AWS-key patterns outside tests/docs.

## Still separate: CI fix 4

The CI secret-scan `--exclude-dir` ordering fix in `.github/workflows/ci.yml`
is **not** in this candidate. Uploading `ci.yml` needs the owner's browser
(workflow scope) — do that separately; it is not required for fixes 1–3.

## Next steps IF the owner approves (none done yet)

1. Push branch `audit-merge-prep-2026-12-20` to GitHub.
2. Open PR / merge to `main` (expect no conflicts: only the files above).
3. Deploy to Cloudflare Pages production.
4. Live-verify: home + `/api` health, a Pinterest pin link, a download with
   fallback, MP3 conversion retry, Snapchat/X links still behaving.
5. Separately upload the `ci.yml` fix from the owner's browser.
