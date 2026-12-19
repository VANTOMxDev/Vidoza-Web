// Test-only attestation fixture (fake DBs; not a real secret).
import crypto from 'node:crypto'
export const ATTEST_SECRET = 'test-attestation-secret-0123456789abcdef'
export function makeAttestation(environment, databaseId, extra = {}) {
  const now = Date.now()
  const a = { v: 2, environment, databaseId,
    attestationId: '44444444-4444-4444-8444-444444444444',
    issuedAt: now - 1000, expiresAt: now + 30*24*3600_000, ...extra }
  if (!('sig' in extra)) {
    a.sig = crypto.createHmac('sha256', ATTEST_SECRET).update(
      ['vidoza-d1-attestation-v2', a.environment,
       a.databaseId.toLowerCase(), a.attestationId,
       a.issuedAt, a.expiresAt].join('\n')).digest('hex')
  }
  return a
}
