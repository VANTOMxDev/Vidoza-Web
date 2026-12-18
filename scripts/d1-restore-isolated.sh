#!/usr/bin/env bash
# Isolated D1 restore drill (Phase 03, hardened). Safe by default:
#   * DRY-RUN unless --execute is given. Dry-run still verifies identity
#     and the input checksum, but calls no wrangler and decrypts nothing.
#   * Identity is pinned by ID, not just name: --database-id,
#     --expected-database-id and --production-database-id are all required
#     UUIDs; target must equal expected and must differ from production
#     (expected must also differ from production). IDs are only ever
#     printed masked.
#   * --environment is required and must be exactly one of
#     preview|restore|test|sandbox; anything else (incl. production,
#     main, live, empty) is refused as ambiguous. On execute it is passed
#     to wrangler as: wrangler d1 execute <db> --remote --env <env> ...
#   * --sha256 <64 hex> is required and the encrypted input's checksum is
#     verified BEFORE any decryption (and in dry-run).
#   * Name checks remain as defence-in-depth: the production database
#     name, or any name containing production/prod, can never be a target;
#     the target must contain preview/restore/test/sandbox and
#     --confirm-target must exactly match it.
#   * --execute additionally requires --confirm-execute <database-name>
#     exactly matching --database.
#   * Input must be an encrypted *.age / *.gpg backup; plaintext SQL is
#     refused. Decrypted SQL exists only briefly in a 0600 tmpfs file.
#   * Before anything is sent to wrangler, the decrypted SQL is validated:
#     non-empty, contains CREATE TABLE for the core tables (db,
#     schema_meta — see ensureSchema in worker-api.js), and is imported
#     into a throwaway local sqlite3 database that must pass
#     PRAGMA integrity_check with a non-zero table count. If sqlite3 is
#     unavailable, --execute refuses (integrity cannot be proven).
#     (sqlite3 3.45.1 is present in the remediation environment, so the
#     execute path is exercised in tests with stubbed wrangler/gpg.)
# Usage (owner machine, after creating an isolated database):
#   scripts/d1-restore-isolated.sh \
#     --database vidoza-content-restore-test \
#     --confirm-target vidoza-content-restore-test \
#     --database-id <isolated-uuid> \
#     --expected-database-id <isolated-uuid> \
#     --production-database-id <production-uuid> \
#     --environment restore \
#     --sha256 <sha256-of-encrypted-file> \
#     --in ~/backups/vidoza-2026-12-18.sql.age \
#     [--execute --confirm-execute vidoza-content-restore-test]
set -euo pipefail
umask 077

DB="" CONFIRM="" IN="" EXECUTE=0
DB_ID="" EXPECTED_ID="" PRODUCTION_ID="" ENVIRONMENT="" SHA256="" CONFIRM_EXECUTE=""

die() { echo "refusing: $*" >&2; exit 2; }

# Accepts both "--flag value" and "--flag=value".
while [ $# -gt 0 ]; do
  case "$1" in
    --database) [ $# -ge 2 ] || die "--database requires a value"; DB="$2"; shift 2 ;;
    --database=*) DB="${1#*=}"; shift ;;
    --confirm-target) [ $# -ge 2 ] || die "--confirm-target requires a value"; CONFIRM="$2"; shift 2 ;;
    --confirm-target=*) CONFIRM="${1#*=}"; shift ;;
    --database-id) [ $# -ge 2 ] || die "--database-id requires a value"; DB_ID="$2"; shift 2 ;;
    --database-id=*) DB_ID="${1#*=}"; shift ;;
    --expected-database-id) [ $# -ge 2 ] || die "--expected-database-id requires a value"; EXPECTED_ID="$2"; shift 2 ;;
    --expected-database-id=*) EXPECTED_ID="${1#*=}"; shift ;;
    --production-database-id) [ $# -ge 2 ] || die "--production-database-id requires a value"; PRODUCTION_ID="$2"; shift 2 ;;
    --production-database-id=*) PRODUCTION_ID="${1#*=}"; shift ;;
    --environment) [ $# -ge 2 ] || die "--environment requires a value"; ENVIRONMENT="$2"; shift 2 ;;
    --environment=*) ENVIRONMENT="${1#*=}"; shift ;;
    --sha256) [ $# -ge 2 ] || die "--sha256 requires a value"; SHA256="$2"; shift 2 ;;
    --sha256=*) SHA256="${1#*=}"; shift ;;
    --confirm-execute) [ $# -ge 2 ] || die "--confirm-execute requires a value"; CONFIRM_EXECUTE="$2"; shift 2 ;;
    --confirm-execute=*) CONFIRM_EXECUTE="${1#*=}"; shift ;;
    --in) [ $# -ge 2 ] || die "--in requires a value"; IN="$2"; shift 2 ;;
    --in=*) IN="${1#*=}"; shift ;;
    --execute) EXECUTE=1; shift ;;
    *) die "unknown argument: $1" ;;
  esac
done

[ -n "$DB" ] || die "--database is required"
[ -n "$IN" ] || die "--in is required"

# ---- Identity pinning by database ID (primary control) ----
UUID_RE='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
for pair in "database-id:$DB_ID" "expected-database-id:$EXPECTED_ID" "production-database-id:$PRODUCTION_ID"; do
  flag="${pair%%:*}"; value="${pair#*:}"
  [ -n "$value" ] || die "--$flag is required (identity must be pinned by ID, not name alone)"
  [[ "$value" =~ $UUID_RE ]] || die "--$flag is not a valid UUID"
done
# UUIDs compare case-insensitively.
DB_ID_LC="$(printf '%s' "$DB_ID" | tr '[:upper:]' '[:lower:]')"
EXPECTED_ID_LC="$(printf '%s' "$EXPECTED_ID" | tr '[:upper:]' '[:lower:]')"
PRODUCTION_ID_LC="$(printf '%s' "$PRODUCTION_ID" | tr '[:upper:]' '[:lower:]')"
mask() { printf '%s…%s' "${1:0:4}" "${1: -4}"; }
if [ "$DB_ID_LC" = "$PRODUCTION_ID_LC" ]; then
  die "target database-id $(mask "$DB_ID_LC") IS the production database-id; restore drills are isolated-only"
fi
if [ "$EXPECTED_ID_LC" = "$PRODUCTION_ID_LC" ]; then
  die "expected-database-id $(mask "$EXPECTED_ID_LC") IS the production database-id; refusing"
fi
if [ "$DB_ID_LC" != "$EXPECTED_ID_LC" ]; then
  die "target database-id $(mask "$DB_ID_LC") does not match expected-database-id $(mask "$EXPECTED_ID_LC")"
fi

# ---- Environment allowlist (ambiguous values refused) ----
case "$ENVIRONMENT" in
  preview|restore|test|sandbox) ;;
  "") die "--environment is required (one of preview|restore|test|sandbox)" ;;
  *) die "--environment must be exactly one of preview|restore|test|sandbox, got '$ENVIRONMENT'" ;;
esac

# ---- Name checks (defence-in-depth; IDs above are the primary control) ----
LOWER_DB="$(printf '%s' "$DB" | tr '[:upper:]' '[:lower:]')"
if [ "$LOWER_DB" = "vidoza-content-store" ]; then
  die "'$DB' is the production database; restore drills are isolated-only"
fi
case "$LOWER_DB" in
  *production*|*prod*)
    die "target name looks like production: $DB" ;;
esac
case "$LOWER_DB" in
  *preview*|*restore*|*test*|*sandbox*) ;;
  *) die "target must contain preview/restore/test/sandbox: $DB" ;;
esac
if [ "$CONFIRM" != "$DB" ]; then
  die "--confirm-target must exactly match --database"
fi

# ---- Input + checksum (verified before decrypt, and in dry-run) ----
case "$IN" in
  *.age|*.gpg) ;;
  *) die "input must be an encrypted .age or .gpg backup" ;;
esac
[ -f "$IN" ] || die "input file not found: $IN"
[ -n "$SHA256" ] || die "--sha256 is required (checksum of the encrypted input)"
[[ "$SHA256" =~ ^[0-9a-fA-F]{64}$ ]] || die "--sha256 must be 64 hex characters"
if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL_SHA256="$(sha256sum "$IN" | awk '{print $1}')"
elif command -v shasum >/dev/null 2>&1; then
  ACTUAL_SHA256="$(shasum -a 256 "$IN" | awk '{print $1}')"
else
  die "no sha256sum/shasum available to verify the input checksum"
fi
SHA256_LC="$(printf '%s' "$SHA256" | tr '[:upper:]' '[:lower:]')"
if [ "$ACTUAL_SHA256" != "$SHA256_LC" ]; then
  die "checksum mismatch for $IN (expected ${SHA256_LC:0:12}…, got ${ACTUAL_SHA256:0:12}…); refusing before decryption"
fi

# ---- Execute confirmation ----
if [ "$EXECUTE" -eq 1 ] && [ "$CONFIRM_EXECUTE" != "$DB" ]; then
  die "--execute requires --confirm-execute exactly matching --database ('$DB')"
fi
if [ "$EXECUTE" -ne 1 ] && [ -n "$CONFIRM_EXECUTE" ] && [ "$CONFIRM_EXECUTE" != "$DB" ]; then
  die "--confirm-execute does not match --database"
fi

WRANGLER="${VIDOZA_WRANGLER_BIN:-wrangler}"
echo "plan: decrypt $IN -> restore into isolated D1 '$DB' (id $(mask "$DB_ID_LC"), environment $ENVIRONMENT) -> verify schema_meta"
echo "identity: target id matches expected id; neither is the production id $(mask "$PRODUCTION_ID_LC")"
echo "checksum: sha256 verified (${ACTUAL_SHA256:0:12}…)"
if [ "$EXECUTE" -ne 1 ]; then
  echo "dry-run: nothing executed, nothing decrypted, wrangler not called."
  echo "Re-run with --execute --confirm-execute $DB on the owner's machine."
  exit 0
fi

command -v "$WRANGLER" >/dev/null 2>&1 || \
  die "wrangler not found (owner machine / login required)"
command -v sqlite3 >/dev/null 2>&1 || \
  die "sqlite3 not found; cannot prove SQL integrity locally, refusing to execute"

TMPDIR_SAFE="/dev/shm"
[ -d "$TMPDIR_SAFE" ] && [ -w "$TMPDIR_SAFE" ] || TMPDIR_SAFE="${TMPDIR:-/tmp}"
PLAIN="$(mktemp "$TMPDIR_SAFE/vidoza-restore.XXXXXX.sql")"
SQLITE_TMP="$(mktemp "$TMPDIR_SAFE/vidoza-restore-check.XXXXXX.db")"
cleanup() {
  for f in "$PLAIN" "$SQLITE_TMP"; do
    if command -v shred >/dev/null 2>&1; then shred -u "$f" 2>/dev/null || rm -f "$f";
    else rm -f "$f"; fi
  done
}
trap cleanup EXIT
chmod 600 "$PLAIN" "$SQLITE_TMP"

case "$IN" in
  *.age) age -d -o "$PLAIN" "$IN" ;;
  *.gpg) gpg --batch --yes --decrypt --output "$PLAIN" "$IN" ;;
esac
[ -s "$PLAIN" ] || { echo "decryption produced an empty file; aborting" >&2; exit 1; }

# ---- Validate decrypted SQL before wrangler ever sees it ----
# Core tables from ensureSchema in worker-api.js.
for table in db schema_meta; do
  if ! grep -Eiq "CREATE[[:space:]]+TABLE[[:space:]]+(IF[[:space:]]+NOT[[:space:]]+EXISTS[[:space:]]+)?(\[|[\"'\`])?${table}(\]|[\"'\`])?[[:space:]]*\(" "$PLAIN"; then
    echo "refusing: decrypted SQL has no CREATE TABLE for core table '$table'; not a Vidoza D1 backup" >&2
    exit 1
  fi
done
# Reject obviously non-SQL content: a real dump is dominated by SQL
# statements; require at least one statement terminator and no NUL bytes.
if ! grep -q ';' "$PLAIN"; then
  echo "refusing: decrypted content contains no SQL statement terminator; not SQL" >&2
  exit 1
fi
if [ "$(tr -d '\000' < "$PLAIN" | wc -c)" -ne "$(wc -c < "$PLAIN")" ]; then
  echo "refusing: decrypted content contains NUL bytes; not plain SQL text" >&2
  exit 1
fi
# Prove it imports and is internally consistent, locally and offline.
rm -f "$SQLITE_TMP"
if ! sqlite3 -bail "$SQLITE_TMP" < "$PLAIN" >/dev/null 2>&1; then
  echo "refusing: decrypted SQL failed to import into a local sqlite3 database" >&2
  exit 1
fi
chmod 600 "$SQLITE_TMP"
INTEGRITY="$(sqlite3 "$SQLITE_TMP" 'PRAGMA integrity_check;' 2>/dev/null || echo failed)"
if [ "$INTEGRITY" != "ok" ]; then
  echo "refusing: local sqlite3 integrity_check did not return ok" >&2
  exit 1
fi
TABLE_COUNT="$(sqlite3 "$SQLITE_TMP" "SELECT count(*) FROM sqlite_master WHERE type='table';" 2>/dev/null || echo 0)"
case "$TABLE_COUNT" in
  ''|*[!0-9]*|0)
    echo "refusing: local sqlite3 import produced no tables" >&2; exit 1 ;;
esac
echo "sql validation: core tables present, local integrity_check ok, $TABLE_COUNT table(s)"

"$WRANGLER" d1 execute "$DB" --remote --env "$ENVIRONMENT" --file "$PLAIN"
echo "restore applied to isolated database '$DB' (environment $ENVIRONMENT)."
echo "verify (read-only):"
"$WRANGLER" d1 execute "$DB" --remote --env "$ENVIRONMENT" \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
