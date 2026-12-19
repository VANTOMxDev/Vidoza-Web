#!/usr/bin/env bash
# Isolated D1 restore drill (Phase 03, hardened). Safe by default:
#   * DRY-RUN unless --execute is given. Dry-run verifies the input
#     checksum and resolves D1 identity READ-ONLY via wrangler
#     (d1 list/info --json), but never calls a wrangler write
#     (d1 execute) and decrypts nothing.
#   * Identity is resolved from Cloudflare, never trusted from the
#     command line: the target name and the known production name
#     (vidoza-content-store, hard-coded below — deliberately NOT an
#     argument, so production is resolved independently of the caller)
#     are looked up in `wrangler d1 list --json` and cross-checked with
#     `wrangler d1 info <name> --json` for both. The supplied
#     --database-id / --expected-database-id must equal the resolved
#     target UUID and --production-database-id must equal the resolved
#     production UUID; a fake/unknown UUID, a target aliasing the
#     production UUID under an isolated-sounding name, a missing
#     target/production inventory entry, duplicate/ambiguous inventory,
#     malformed JSON, a failed wrangler read, or no wrangler at all all
#     refuse (fail-closed) — including in dry-run. Identity is resolved
#     again immediately before the execute write (TOCTOU narrowing).
#     IDs are only ever printed masked. Parsing the wrangler JSON needs
#     python3 or node (VIDOZA_IDENTITY_PARSER=python3|node to force).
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

# ---- Name checks (defence-in-depth; resolved identity is primary) ----
# Strict name shape also prevents argument injection into wrangler
# (a leading '-' would be parsed as a flag).
[[ "$DB" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || die "invalid database name: $DB"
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
# Production is resolved independently of the caller: this name is
# hard-coded, never an argument, so a caller cannot point the
# "production" comparison at some other database to sneak an alias of
# the real production database past the check.
PRODUCTION_DB_NAME="vidoza-content-store"
PLAIN="" SQLITE_TMP="" IDENTITY_TMPDIR=""
cleanup() {
  for f in "$PLAIN" "$SQLITE_TMP"; do
    [ -n "$f" ] && [ -e "$f" ] || continue
    if command -v shred >/dev/null 2>&1; then shred -u "$f" 2>/dev/null || rm -f "$f";
    else rm -f "$f"; fi
  done
  if [ -n "$IDENTITY_TMPDIR" ] && [ -d "$IDENTITY_TMPDIR" ]; then
    rm -rf "$IDENTITY_TMPDIR"
  fi
}
trap cleanup EXIT

# Resolve target + production identity from Cloudflare (read-only:
# d1 list/info --json; never a write). Fail-closed on any missing,
# malformed, ambiguous or inconsistent Cloudflare data, on a fake
# supplied UUID, and on the target aliasing production. The JSON
# parser is python3 if present, else node (force with
# VIDOZA_IDENTITY_PARSER=python3|node); both implement identical rules
# and are both exercised by the regression tests.
resolve_identity() {
  command -v "$WRANGLER" >/dev/null 2>&1 || \
    die "wrangler not found; cannot resolve D1 identity from Cloudflare (fail-closed, dry-run included)"
  local parser="${VIDOZA_IDENTITY_PARSER:-auto}"
  case "$parser" in
    auto)
      if command -v python3 >/dev/null 2>&1; then parser="python3"
      elif command -v node >/dev/null 2>&1; then parser="node"
      else die "neither python3 nor node available to parse wrangler JSON; identity cannot be resolved (fail-closed)"; fi ;;
    python3|node)
      command -v "$parser" >/dev/null 2>&1 || \
        die "VIDOZA_IDENTITY_PARSER=$parser but $parser not found (fail-closed)" ;;
    *) die "VIDOZA_IDENTITY_PARSER must be auto, python3 or node" ;;
  esac
  if [ -n "$IDENTITY_TMPDIR" ] && [ -d "$IDENTITY_TMPDIR" ]; then
    rm -rf "$IDENTITY_TMPDIR"
  fi
  IDENTITY_TMPDIR="$(mktemp -d "${TMPDIR:-/tmp}/vidoza-d1-identity.XXXXXX")"
  chmod 700 "$IDENTITY_TMPDIR"
  local list_json="$IDENTITY_TMPDIR/list.json"
  local info_target_json="$IDENTITY_TMPDIR/info-target.json"
  local info_production_json="$IDENTITY_TMPDIR/info-production.json"
  "$WRANGLER" d1 list --json >"$list_json" 2>/dev/null || \
    die "wrangler d1 list --json failed; Cloudflare D1 inventory unavailable (fail-closed)"
  [ -s "$list_json" ] || \
    die "wrangler returned no Cloudflare data; identity unproven (fail-closed)"
  # Info failures are reported to the parser instead of dying here, so
  # the inventory itself is judged first (precise refusal reason); the
  # parser still refuses if either info read failed or returned nothing.
  local info_target_ok=1 info_production_ok=1
  "$WRANGLER" d1 info "$DB" --json >"$info_target_json" 2>/dev/null || info_target_ok=0
  "$WRANGLER" d1 info "$PRODUCTION_DB_NAME" --json >"$info_production_json" 2>/dev/null || info_production_ok=0
  [ -s "$info_target_json" ] || info_target_ok=0
  [ -s "$info_production_json" ] || info_production_ok=0
  if [ "$parser" = "python3" ]; then
    python3 - "$list_json" "$info_target_json" "$info_production_json" \
      "$DB" "$PRODUCTION_DB_NAME" "$DB_ID_LC" "$EXPECTED_ID_LC" "$PRODUCTION_ID_LC" \
      "$info_target_ok" "$info_production_ok" <<'PYEOF' || exit 2
import json, re, sys
def die(m):
    print("refusing: " + m, file=sys.stderr); sys.exit(2)
UUID = re.compile(r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')
def mask(u): return u[:4] + '…' + u[-4:]
def load(path, label):
    try:
        raw = open(path, encoding='utf-8').read()
    except Exception:
        die("cannot read wrangler %s output; Cloudflare data unavailable (fail-closed)" % label)
    if not raw.strip():
        die("wrangler %s returned no data; Cloudflare data unavailable (fail-closed)" % label)
    cands = [raw]
    starts = [i for i in (raw.find('['), raw.find('{')) if i >= 0]
    ends = [i for i in (raw.rfind(']'), raw.rfind('}')) if i >= 0]
    if starts and ends and max(ends) > min(starts):
        cands.append(raw[min(starts):max(ends) + 1])
    for c in cands:
        try:
            return json.loads(c)
        except Exception:
            pass
    die("wrangler %s output is not valid JSON; identity unproven (fail-closed)" % label)
def entry(e, label):
    if not isinstance(e, dict):
        die("Cloudflare %s entry is malformed; identity unproven (fail-closed)" % label)
    name = e.get('name') or e.get('database_name')
    uuid = e.get('uuid') or e.get('id') or e.get('database_id')
    if not isinstance(name, str) or not name:
        die("Cloudflare %s entry has no database name; identity unproven (fail-closed)" % label)
    if not isinstance(uuid, str) or not UUID.match(uuid):
        die("Cloudflare %s entry for '%s' has no valid UUID; identity unproven (fail-closed)" % (label, name))
    return name, uuid.lower()
def unwrap_obj(v, label):
    if isinstance(v, dict) and isinstance(v.get('result'), dict):
        return v['result']
    if isinstance(v, dict):
        return v
    die("wrangler %s output is malformed; identity unproven (fail-closed)" % label)
try:
    list_path, info_t_path, info_p_path, target, prod_name, sup_t, sup_e, sup_p, info_t_ok, info_p_ok = sys.argv[1:11]
    inv_raw = load(list_path, 'd1 list')
    if isinstance(inv_raw, dict):
        inv = None
        for k in ('result', 'databases', 'd1_databases'):
            if isinstance(inv_raw.get(k), list):
                inv = inv_raw[k]; break
        if inv is None:
            die("Cloudflare D1 inventory is malformed; identity unproven (fail-closed)")
    elif isinstance(inv_raw, list):
        inv = inv_raw
    else:
        die("Cloudflare D1 inventory is malformed; identity unproven (fail-closed)")
    if not inv:
        die("Cloudflare D1 inventory is empty; identity unproven (fail-closed)")
    by_name, seen_uuid = {}, {}
    for e in inv:
        name, uuid = entry(e, 'inventory')
        if name.lower() in by_name:
            die("Cloudflare D1 inventory has duplicate name '%s'; ambiguous identity (fail-closed)" % name)
        if uuid in seen_uuid:
            die("Cloudflare D1 inventory maps UUID %s to both '%s' and '%s'; alias/ambiguous identity (fail-closed)" % (mask(uuid), seen_uuid[uuid], name))
        by_name[name.lower()] = (name, uuid)
        seen_uuid[uuid] = name
    if target.lower() not in by_name or by_name[target.lower()][0] != target:
        die("target '%s' is not in the Cloudflare D1 inventory; fake or unknown database (fail-closed)" % target)
    if prod_name.lower() not in by_name or by_name[prod_name.lower()][0] != prod_name:
        die("production '%s' is not in the Cloudflare D1 inventory; production cannot be resolved independently (fail-closed)" % prod_name)
    target_uuid = by_name[target.lower()][1]
    prod_uuid = by_name[prod_name.lower()][1]
    if target_uuid == prod_uuid:
        die("target '%s' resolves to the production database UUID %s; production alias refused" % (target, mask(prod_uuid)))
    if sup_t != target_uuid:
        die("supplied --database-id %s does not match the Cloudflare-resolved UUID %s for '%s'; fake or wrong UUID refused" % (mask(sup_t), mask(target_uuid), target))
    if sup_e != target_uuid:
        die("supplied --expected-database-id %s does not match the Cloudflare-resolved UUID %s for '%s'; fake or wrong UUID refused" % (mask(sup_e), mask(target_uuid), target))
    if sup_p != prod_uuid:
        die("supplied --production-database-id %s does not match the independently resolved production UUID %s; fake or wrong UUID refused" % (mask(sup_p), mask(prod_uuid)))
    if info_t_ok != '1':
        die("wrangler d1 info for target '%s' failed; target identity unproven (fail-closed)" % target)
    if info_p_ok != '1':
        die("wrangler d1 info for production '%s' failed; production identity unproven (fail-closed)" % prod_name)
    for path, want_name, want_uuid, label in (
            (info_t_path, target, target_uuid, 'target'),
            (info_p_path, prod_name, prod_uuid, 'production')):
        name, uuid = entry(unwrap_obj(load(path, 'd1 info'), 'd1 info'), 'd1 info')
        if name != want_name or uuid != want_uuid:
            die("wrangler d1 info for %s '%s' disagrees with the inventory (info: '%s' %s); ambiguous identity (fail-closed)" % (label, want_name, name, mask(uuid)))
    print("identity resolved from Cloudflare: target '%s' %s, production '%s' %s, inventory %d database(s); supplied IDs match resolved IDs" % (target, mask(target_uuid), prod_name, mask(prod_uuid), len(inv)))
except SystemExit:
    raise
except Exception:
    die("Cloudflare identity data could not be validated; identity unproven (fail-closed)")
PYEOF
  else
    node - "$list_json" "$info_target_json" "$info_production_json" \
      "$DB" "$PRODUCTION_DB_NAME" "$DB_ID_LC" "$EXPECTED_ID_LC" "$PRODUCTION_ID_LC" \
      "$info_target_ok" "$info_production_ok" <<'JSEOF' || exit 2
const fs = require('fs')
function die(m) { console.error('refusing: ' + m); process.exit(2) }
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const mask = (u) => u.slice(0, 4) + '…' + u.slice(-4)
function load(path, label) {
  let raw
  try { raw = fs.readFileSync(path, 'utf8') } catch {
    die(`cannot read wrangler ${label} output; Cloudflare data unavailable (fail-closed)`)
  }
  if (!raw.trim()) die(`wrangler ${label} returned no data; Cloudflare data unavailable (fail-closed)`)
  const cands = [raw]
  const starts = [raw.indexOf('['), raw.indexOf('{')].filter(i => i >= 0)
  const ends = [raw.lastIndexOf(']'), raw.lastIndexOf('}')].filter(i => i >= 0)
  if (starts.length && ends.length && Math.max(...ends) > Math.min(...starts))
    cands.push(raw.slice(Math.min(...starts), Math.max(...ends) + 1))
  for (const c of cands) { try { return JSON.parse(c) } catch {} }
  die(`wrangler ${label} output is not valid JSON; identity unproven (fail-closed)`)
}
function entry(e, label) {
  if (!e || typeof e !== 'object' || Array.isArray(e))
    die(`Cloudflare ${label} entry is malformed; identity unproven (fail-closed)`)
  const name = e.name || e.database_name
  const uuid = e.uuid || e.id || e.database_id
  if (typeof name !== 'string' || !name)
    die(`Cloudflare ${label} entry has no database name; identity unproven (fail-closed)`)
  if (typeof uuid !== 'string' || !UUID.test(uuid))
    die(`Cloudflare ${label} entry for '${name}' has no valid UUID; identity unproven (fail-closed)`)
  return [name, uuid.toLowerCase()]
}
function unwrapObj(v, label) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (v.result && typeof v.result === 'object' && !Array.isArray(v.result)) return v.result
    return v
  }
  die(`wrangler ${label} output is malformed; identity unproven (fail-closed)`)
}
try {
  const [listPath, infoTPath, infoPPath, target, prodName, supT, supE, supP, infoTOk, infoPOk] = process.argv.slice(2, 12)
  const invRaw = load(listPath, 'd1 list')
  let inv = null
  if (Array.isArray(invRaw)) inv = invRaw
  else if (invRaw && typeof invRaw === 'object') {
    for (const k of ['result', 'databases', 'd1_databases'])
      if (Array.isArray(invRaw[k])) { inv = invRaw[k]; break }
  }
  if (!inv) die('Cloudflare D1 inventory is malformed; identity unproven (fail-closed)')
  if (!inv.length) die('Cloudflare D1 inventory is empty; identity unproven (fail-closed)')
  const byName = new Map(), seenUuid = new Map()
  for (const e of inv) {
    const [name, uuid] = entry(e, 'inventory')
    if (byName.has(name.toLowerCase()))
      die(`Cloudflare D1 inventory has duplicate name '${name}'; ambiguous identity (fail-closed)`)
    if (seenUuid.has(uuid))
      die(`Cloudflare D1 inventory maps UUID ${mask(uuid)} to both '${seenUuid.get(uuid)}' and '${name}'; alias/ambiguous identity (fail-closed)`)
    byName.set(name.toLowerCase(), [name, uuid])
    seenUuid.set(uuid, name)
  }
  if (!byName.has(target.toLowerCase()) || byName.get(target.toLowerCase())[0] !== target)
    die(`target '${target}' is not in the Cloudflare D1 inventory; fake or unknown database (fail-closed)`)
  if (!byName.has(prodName.toLowerCase()) || byName.get(prodName.toLowerCase())[0] !== prodName)
    die(`production '${prodName}' is not in the Cloudflare D1 inventory; production cannot be resolved independently (fail-closed)`)
  const targetUuid = byName.get(target.toLowerCase())[1]
  const prodUuid = byName.get(prodName.toLowerCase())[1]
  if (targetUuid === prodUuid)
    die(`target '${target}' resolves to the production database UUID ${mask(prodUuid)}; production alias refused`)
  if (supT !== targetUuid)
    die(`supplied --database-id ${mask(supT)} does not match the Cloudflare-resolved UUID ${mask(targetUuid)} for '${target}'; fake or wrong UUID refused`)
  if (supE !== targetUuid)
    die(`supplied --expected-database-id ${mask(supE)} does not match the Cloudflare-resolved UUID ${mask(targetUuid)} for '${target}'; fake or wrong UUID refused`)
  if (supP !== prodUuid)
    die(`supplied --production-database-id ${mask(supP)} does not match the independently resolved production UUID ${mask(prodUuid)}; fake or wrong UUID refused`)
  if (infoTOk !== '1')
    die(`wrangler d1 info for target '${target}' failed; target identity unproven (fail-closed)`)
  if (infoPOk !== '1')
    die(`wrangler d1 info for production '${prodName}' failed; production identity unproven (fail-closed)`)
  for (const [path, wantName, wantUuid, label] of [
      [infoTPath, target, targetUuid, 'target'],
      [infoPPath, prodName, prodUuid, 'production']]) {
    const [name, uuid] = entry(unwrapObj(load(path, 'd1 info'), 'd1 info'), 'd1 info')
    if (name !== wantName || uuid !== wantUuid)
      die(`wrangler d1 info for ${label} '${wantName}' disagrees with the inventory (info: '${name}' ${mask(uuid)}); ambiguous identity (fail-closed)`)
  }
  console.log(`identity resolved from Cloudflare: target '${target}' ${mask(targetUuid)}, production '${prodName}' ${mask(prodUuid)}, inventory ${inv.length} database(s); supplied IDs match resolved IDs`)
} catch (e) {
  if (e && e.__die) throw e
  die('Cloudflare identity data could not be validated; identity unproven (fail-closed)')
}
JSEOF
  fi
}

resolve_identity
echo "plan: decrypt $IN -> restore into isolated D1 '$DB' (id $(mask "$DB_ID_LC"), environment $ENVIRONMENT) -> verify schema_meta"
echo "checksum: sha256 verified (${ACTUAL_SHA256:0:12}…)"
if [ "$EXECUTE" -ne 1 ]; then
  echo "dry-run: identity resolved read-only (wrangler d1 list/info); no wrangler write called, nothing decrypted."
  echo "Re-run with --execute --confirm-execute $DB on the owner's machine."
  exit 0
fi

command -v sqlite3 >/dev/null 2>&1 || \
  die "sqlite3 not found; cannot prove SQL integrity locally, refusing to execute"

TMPDIR_SAFE="/dev/shm"
[ -d "$TMPDIR_SAFE" ] && [ -w "$TMPDIR_SAFE" ] || TMPDIR_SAFE="${TMPDIR:-/tmp}"
PLAIN="$(mktemp "$TMPDIR_SAFE/vidoza-restore.XXXXXX.sql")"
SQLITE_TMP="$(mktemp "$TMPDIR_SAFE/vidoza-restore-check.XXXXXX.db")"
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

# Re-resolve identity immediately before the write, so a database
# renamed/recreated/aliased since the first resolution cannot slip in.
resolve_identity
"$WRANGLER" d1 execute "$DB" --remote --env "$ENVIRONMENT" --file "$PLAIN"
echo "restore applied to isolated database '$DB' (environment $ENVIRONMENT)."
echo "verify (read-only):"
"$WRANGLER" d1 execute "$DB" --remote --env "$ENVIRONMENT" \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
