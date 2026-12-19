# D1 Backup & Restore Runbook (owner procedure)

Status separation (never conflated):
- Integrity Verified: SHA-256 of encrypted file matches creation record.
- Decryption Verified: only after an isolated decrypt test.
- Isolated Restore Tested: only after restore into a non-production DB
  with `PRAGMA integrity_check` = ok and core-table checks.
- Owner Offline Key Custody Completed: only after owner confirms two
  separate offline copies. Muse never receives/transfers/deletes the key.

## Custody (owner only)
1. Verify SHA-256 of `vidoza-d1-*.sql.gpg` before any decrypt.
2. Keep encrypted backup and private key in different locations.
3. Store the private key in TWO offline locations (e.g. encrypted USB
   + password-manager secure note), neither beside the backup.
4. Verify each copy can be read (fingerprint only; never print key,
   never pass it in command-line arguments or logs).
5. Do not delete any existing copy until both offline copies verified.

## Isolated restore (never production)
1. `scripts/d1-restore-isolated.sh` dry-run first (default): resolves
   target identity from Cloudflare inventory, refuses production/alias/
   fake UUIDs, validates checksum before decrypt, SQL + integrity
   checks locally. Dry-run never invokes a mutating wrangler command.
2. Execution requires explicit confirmation flags in the script and a
   proven non-production target ID re-resolved immediately before write.
3. After restore: integrity_check, core tables, row counts, read test.
4. Re-attest the restored DB out-of-band (attestation v2, signed,
   <=90-day expiry) before any deployment writes to it; a cloned
   attestation from production must be replaced, never reused.

## Failure / emergency
- Key lost: backup is unrecoverable by design; create a fresh backup
  from production under owner authorization, do not weaken encryption.
- Checksum mismatch: stop; do not decrypt; use the other copy.
- Identity cannot be proven: refuse execution (fail closed).
