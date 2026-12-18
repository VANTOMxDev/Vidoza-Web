import { test } from 'node:test'
import assert from 'node:assert/strict'
import { __fcmTest } from '../worker-api.js'

const ann = { id: 'abc123', title: 'تحديث جديد', text: 'نزل إصدار جديد', url: 'https://vidoza-web.pages.dev/', updatedAt: 1766000000000 }

test('fcm message is data-only high-priority topic broadcast', () => {
  const m = __fcmTest.buildFcmMessage(ann).message
  assert.equal(m.topic, 'vidoza_announcements')
  assert.equal(m.notification, undefined)
  assert.equal(m.android.priority, 'HIGH')
  assert.deepEqual(m.data, {
    id: 'abc123', title: 'تحديث جديد', text: 'نزل إصدار جديد',
    url: 'https://vidoza-web.pages.dev/', updatedAt: '1766000000000',
  })
})

test('service account parsing rejects junk, accepts valid shape', () => {
  assert.equal(__fcmTest.parseServiceAccount(undefined), null)
  assert.equal(__fcmTest.parseServiceAccount('not json'), null)
  assert.equal(__fcmTest.parseServiceAccount(JSON.stringify({ project_id: 'x' })), null)
  const ok = __fcmTest.parseServiceAccount(JSON.stringify({
    project_id: 'vidoza-6a953',
    client_email: 'firebase-adminsdk@test.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n',
  }))
  assert.equal(ok.projectId, 'vidoza-6a953')
})

test('unconfigured push reports configured=false and never throws', async () => {
  const r = await __fcmTest.sendFcmAnnouncement(ann, {})
  assert.deepEqual(r, { configured: false, ok: false })
})

test('jwt signing + oauth + fcm send with injected fetch (fake key)', async () => {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'])
  const der = await crypto.subtle.exportKey('pkcs8', pair.privateKey)
  const b64 = Buffer.from(der).toString('base64').replace(/(.{64})/g, '$1\n')
  const env = { FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
    project_id: 'vidoza-6a953',
    client_email: 'firebase-adminsdk@test.iam.gserviceaccount.com',
    private_key: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`,
  }) }
  const calls = []
  const fakeFetch = async (url, opts) => {
    calls.push({ url, opts })
    if (url.includes('oauth2')) {
      return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) }
    }
    return { ok: true, json: async () => ({ name: 'projects/vidoza-6a953/messages/1' }) }
  }
  __fcmTest.resetFcmTokenCache()
  const r = await __fcmTest.sendFcmAnnouncement(ann, env, fakeFetch)
  assert.equal(r.ok, true)
  assert.equal(calls.length, 2)
  assert.match(calls[1].url, /fcm\.googleapis\.com\/v1\/projects\/vidoza-6a953\/messages:send/)
  assert.equal(JSON.parse(calls[1].opts.body).message.topic, 'vidoza_announcements')
  // JWT in oauth call is RS256 with messaging scope, no key material leaked
  const assertion = decodeURIComponent(calls[0].opts.body.split('assertion=')[1])
  const claims = JSON.parse(Buffer.from(assertion.split('.')[1], 'base64url').toString())
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/firebase.messaging')
  assert.ok(!calls[0].opts.body.includes('PRIVATE'))
})
