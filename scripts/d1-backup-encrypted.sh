#!/usr/bin/env bash
# Encrypted D1 backup (WS3). Safe by default:
#   * DRY-RUN unless --execute is given (prints the plan, calls nothing).
#   * Requires --confirm-database to exactly match --database.
#   * Output must be *.age or *.gpg and OUTSIDE any git repository —
#     a dump contains the admin auth row and must never land in GitHub.
#   * Plaintext exists only briefly in a 0600 tmpfs file and is shredded;
#     encryption uses a public recipient (age/GPG), never a passphrase
#     in argv or the environment.
# Usage:
#   VIDOZA_BACKUP_AGE_RECIPIENT=age1... \
#     scripts/d1-backup-encrypted.sh --database vidoza-content-store \
#       --confirm-database vidoza-content-store \
#       --out ~/backups/vidoza-2026-12-18.sql.age [--execute]
# GPG alternative: VIDOZA_BACKUP_GPG_RECIPIENT=<key id/email> --out *.gpg
set -euo pipefail
umask 077

DB="" CONFIRM="" OUT="" EXECUTE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --database) DB="$2"; shift 2 ;;
    --confirm-database) CONFIRM="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --execute) EXECUTE=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -n "$DB" ] || { echo "refusing: --database is required" >&2; exit 2; }
[ -n "$OUT" ] || { echo "refusing: --out is required" >&2; exit 2; }
if [ "$CONFIRM" != "$DB" ]; then
  echo "refusing: --confirm-database must exactly match --database" >&2; exit 2
fi
case "$OUT" in
  *.age|*.gpg) ;;
  *) echo "refusing: output must end in .age or .gpg (never plaintext)" >&2; exit 2 ;;
esac
# Refuse output inside a git repository or the Vidoza project tree
# itself (dump must never be committed or shipped with the source;
# the local tree is not always a git checkout, hence both checks).
OUT_DIR="$(cd "$(dirname "$OUT")" 2>/dev/null && pwd || echo "")"
[ -n "$OUT_DIR" ] || { echo "refusing: output directory does not exist" >&2; exit 2; }
if git -C "$OUT_DIR" rev-parse --show-toplevel >/dev/null 2>&1; then
  echo "refusing: output is inside a git repository" >&2; exit 2
fi
_dir="$OUT_DIR"
while [ "$_dir" != "/" ]; do
  if [ -f "$_dir/worker-api.js" ] && [ -f "$_dir/public/_worker.js" ]; then
    echo "refusing: output is inside the Vidoza project tree" >&2; exit 2
  fi
  _dir="$(dirname "$_dir")"
done
if [ -e "$OUT" ]; then
  echo "refusing: output already exists (never overwrite a backup)" >&2; exit 2
fi

WRANGLER="${VIDOZA_WRANGLER_BIN:-wrangler}"
echo "plan: export D1 '$DB' -> encrypt -> $OUT"
if [ "$EXECUTE" -ne 1 ]; then
  echo "dry-run: nothing executed. Re-run with --execute on the owner's machine."
  exit 0
fi

command -v "$WRANGLER" >/dev/null 2>&1 || {
  echo "refusing: wrangler not found (owner machine / login required)" >&2; exit 2; }

TMPDIR_SAFE="/dev/shm"
[ -d "$TMPDIR_SAFE" ] && [ -w "$TMPDIR_SAFE" ] || TMPDIR_SAFE="${TMPDIR:-/tmp}"
PLAIN="$(mktemp "$TMPDIR_SAFE/vidoza-dump.XXXXXX.sql")"
cleanup() {
  if command -v shred >/dev/null 2>&1; then shred -u "$PLAIN" 2>/dev/null || rm -f "$PLAIN";
  else rm -f "$PLAIN"; fi
}
trap cleanup EXIT
chmod 600 "$PLAIN"

"$WRANGLER" d1 export "$DB" --remote --output "$PLAIN"
[ -s "$PLAIN" ] || { echo "export produced an empty file; aborting" >&2; exit 1; }

case "$OUT" in
  *.age)
    [ -n "${VIDOZA_BACKUP_AGE_RECIPIENT:-}" ] || {
      echo "refusing: set VIDOZA_BACKUP_AGE_RECIPIENT (public key)" >&2; exit 2; }
    age -r "$VIDOZA_BACKUP_AGE_RECIPIENT" -o "$OUT" "$PLAIN" ;;
  *.gpg)
    [ -n "${VIDOZA_BACKUP_GPG_RECIPIENT:-}" ] || {
      echo "refusing: set VIDOZA_BACKUP_GPG_RECIPIENT (key id/email)" >&2; exit 2; }
    gpg --batch --yes --encrypt --recipient "$VIDOZA_BACKUP_GPG_RECIPIENT" \
      --output "$OUT" "$PLAIN" ;;
esac
chmod 600 "$OUT"
echo "encrypted backup written: $OUT"
# Hash of the ENCRYPTED file only — safe to record in a log/note.
sha256sum "$OUT" 2>/dev/null || shasum -a 256 "$OUT"
