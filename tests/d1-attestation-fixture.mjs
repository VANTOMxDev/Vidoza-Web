// Test-only attestation fixture (fake DBs; not a real secret).
import crypto from 'node:crypto'
export const ATTEST_SECRET = 'test-attestation-secret-0123456789abcdef'
export function makeAttestation(environment, databaseId, extra = {}) {
  const now = Date.now()
  const a = { v: 2, environment, databaseId,
    attestationId: '44444444-4444-4444-8444-444444444444',
    nonce: '55555555-5555-4555-8555-555555555555', kid: 'test-key-1',
    issuedAt: now - 1000, expiresAt: now + 30*24*3600_000, ...extra }
  if (!('sig' in extra)) {
    a.sig = crypto.createHmac('sha256', ATTEST_SECRET).update(
      ['vidoza-d1-attestation-v2', 'vidoza', a.environment,
       a.databaseId.toLowerCase(), a.attestationId, a.nonce, a.kid,
       a.issuedAt, a.expiresAt].join('\n')).digest('hex')
  }
  return a
}
