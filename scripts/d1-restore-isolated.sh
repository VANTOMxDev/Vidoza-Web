#!/usr/bin/env bash
# Isolated D1 restore drill (WS3). Safe by default:
#   * DRY-RUN unless --execute is given (prints the plan, calls nothing).
#   * REFUSES production targets unconditionally: the production database
#     name, or any name containing production/prod, can never be a target.
#   * Target must look isolated: name contains preview, restore, test,
#     or sandbox, and --confirm-target must exactly match it.
#   * Input must be an encrypted *.age / *.gpg backup; plaintext SQL is
#     refused. Decrypted SQL exists only briefly in a 0600 tmpfs file.
# Usage (owner machine, after creating an isolated database):
#   scripts/d1-restore-isolated.sh --database vidoza-content-restore-test \
#     --confirm-target vidoza-content-restore-test \
#     --in ~/backups/vidoza-2026-12-18.sql.age [--execute]
set -euo pipefail
umask 077

DB="" CONFIRM="" IN="" EXECUTE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --database) DB="$2"; shift 2 ;;
    --confirm-target) CONFIRM="$2"; shift 2 ;;
    --in) IN="$2"; shift 2 ;;
    --execute) EXECUTE=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -n "$DB" ] || { echo "refusing: --database is required" >&2; exit 2; }
[ -n "$IN" ] || { echo "refusing: --in is required" >&2; exit 2; }
LOWER_DB="$(printf '%s' "$DB" | tr '[:upper:]' '[:lower:]')"
# Hard production refusal — no flag overrides this.
if [ "$LOWER_DB" = "vidoza-content-store" ]; then
  echo "refusing: '$DB' is the production database; restore drills are isolated-only" >&2
  exit 2
fi
case "$LOWER_DB" in
  *production*|*prod*)
    echo "refusing: target name looks like production: $DB" >&2; exit 2 ;;
esac
case "$LOWER_DB" in
  *preview*|*restore*|*test*|*sandbox*) ;;
  *) echo "refusing: target must contain preview/restore/test/sandbox: $DB" >&2; exit 2 ;;
esac
if [ "$CONFIRM" != "$DB" ]; then
  echo "refusing: --confirm-target must exactly match --database" >&2; exit 2
fi
case "$IN" in
  *.age|*.gpg) ;;
  *) echo "refusing: input must be an encrypted .age or .gpg backup" >&2; exit 2 ;;
esac
[ -f "$IN" ] || { echo "refusing: input file not found: $IN" >&2; exit 2; }

WRANGLER="${VIDOZA_WRANGLER_BIN:-wrangler}"
echo "plan: decrypt $IN -> restore into isolated D1 '$DB' -> verify schema_meta"
if [ "$EXECUTE" -ne 1 ]; then
  echo "dry-run: nothing executed. Re-run with --execute on the owner's machine."
  exit 0
fi

command -v "$WRANGLER" >/dev/null 2>&1 || {
  echo "refusing: wrangler not found (owner machine / login required)" >&2; exit 2; }

TMPDIR_SAFE="/dev/shm"
[ -d "$TMPDIR_SAFE" ] && [ -w "$TMPDIR_SAFE" ] || TMPDIR_SAFE="${TMPDIR:-/tmp}"
PLAIN="$(mktemp "$TMPDIR_SAFE/vidoza-restore.XXXXXX.sql")"
cleanup() {
  if command -v shred >/dev/null 2>&1; then shred -u "$PLAIN" 2>/dev/null || rm -f "$PLAIN";
  else rm -f "$PLAIN"; fi
}
trap cleanup EXIT
chmod 600 "$PLAIN"

case "$IN" in
  *.age) age -d -o "$PLAIN" "$IN" ;;
  *.gpg) gpg --batch --yes --decrypt --output "$PLAIN" "$IN" ;;
esac
[ -s "$PLAIN" ] || { echo "decryption produced an empty file; aborting" >&2; exit 1; }

"$WRANGLER" d1 execute "$DB" --remote --file "$PLAIN"
echo "restore applied to isolated database '$DB'."
echo "verify (read-only):"
"$WRANGLER" d1 execute "$DB" --remote \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
