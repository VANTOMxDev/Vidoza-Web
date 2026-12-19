// Phase 04 (Website-to-Android handoff) + Phase 05 (engine early
// warning) local tests. Synthetic data only: no network, no
// production D1, no real URLs beyond clearly-fake examples.
import { test } from 'node:test'
import { makeAttestation } from './d1-attestation-fixture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {
  APP_HANDOFF_CODES, shouldOfferAppHandoff, buildAppHandoffHref,
} from '../src/lib/handoff.ts'
import { __reliabilityTest as R, __alertsTest as A } from '../worker-api.js'

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8')

// ------------------------------------------------------------ Phase 04

test('handoff: only confirmed server-side limits offer the app CTA', () => {
  assert.deepEqual([...APP_HANDOFF_CODES],
    ['region_restricted', 'storage', 'configuration_error'])
  for (const code of APP_HANDOFF_CODES) {
    assert.equal(shouldOfferAppHandoff(code), true, code)
  }
})

test('handoff: never for content/link/auth-conflating or retry codes', () => {
  for (const code of [
    'invalid_link', 'content_private', 'content_deleted',
    'unsupported_content', 'try_another_link', 'quality_unavailable',
    'authentication_required', 'platform_refused', 'rate_limit',
    'timeout', 'connection', 'transfer_failed', 'extraction_failed',
    'other', 'not_found', 'method_not_allowed', '', 'nonsense',
    null, undefined,
  ]) {
    assert.equal(shouldOfferAppHandoff(code), false, String(code))
  }
})

test('handoff href: Android intent preserves original URL + install fallback', () => {
  const url = 'https://www.tiktok.com/@example/video/123?x=1&y=2'
  const href = buildAppHandoffHref(url, true, 'https://vidoza-web.pages.dev')
  assert.ok(href.startsWith(
    'intent://www.tiktok.com/@example/video/123?x=1&y=2#Intent;'))
  assert.ok(href.includes('scheme=https;package=com.vidoza.app;'))
  assert.ok(href.includes('S.browser_fallback_url=' +
    encodeURIComponent(
      'https://vidoza-web.pages.dev/install?url=' + encodeURIComponent(url))))
  assert.ok(href.endsWith(';end'))
})

test('handoff href: non-Android and non-HTTPS go to /install with URL kept', () => {
  const url = 'https://youtu.be/example123'
  assert.equal(buildAppHandoffHref(url, false, 'https://x.example'),
    '/install?url=' + encodeURIComponent(url))
  assert.equal(buildAppHandoffHref('http://youtu.be/example123', true,
    'https://x.example'),
    '/install?url=' + encodeURIComponent('http://youtu.be/example123'))
  assert.equal(buildAppHandoffHref('javascript:alert(1)', true,
    'https://x.example'),
    '/install?url=' + encodeURIComponent('javascript:alert(1)'))
})

test('handoff UI: CTA is user-initiated, gated, AR/EN, tied to failed URL', () => {
  const app = read('src/App.tsx')
  const i18n = read('src/lib/i18n.ts')
  assert.ok(app.includes('shouldOfferAppHandoff(outcome.diagnostic?.code)'))
  assert.ok(app.includes('setHandoff({ url, code: outcome.diagnostic!.code })'))
  assert.ok(app.includes('normaliseUrl(urls[0]) === handoff.url'))
  assert.ok(app.includes(
    'href={buildAppHandoffHref(handoff.url, isAndroid, window.location.origin)}'))
  assert.ok(app.includes('{t.continueInApp}'))
  assert.ok(app.includes('{t.continueInAppHint}'))
  // No auto-navigation to the app anywhere in the handoff path.
  assert.ok(!/location\.(href|assign|replace)\s*=?.*intent:/.test(app))
  assert.ok(i18n.includes("continueInApp: 'كمّل في تطبيق Vidoza'"))
  assert.ok(i18n.includes("continueInApp: 'Continue in the Vidoza app'"))
  assert.ok(i18n.includes('continueInAppHint:'))
})

// ------------------------------------------------------------ Phase 05

const NOW = 1_800_000_000_000
const base = {
  faultStreak: 0, recentSamples: 0, recentFailures: 0,
  recentFaultFailures: 0, recentTimeoutConnectionFailures: 0,
  lastSuccessAt: NOW - 7200000, lastFailureAt: NOW - 3600000,
  lastErrorCode: 'timeout',
}
const ev = (patch) => R.evaluateEarlyWarning({ ...base, ...patch }, NOW)

test('early warning: single failure / no fault data never warns', () => {
  assert.equal(ev({ faultStreak: 1, recentFaultFailures: 1 }).level, 'none')
  assert.equal(ev({ lastErrorCode: 'content_private' }).level, 'none')
  assert.equal(ev({ lastFailureAt: null, faultStreak: 9 }).level, 'none')
})

test('early warning: sustained fault streak watch then warning', () => {
  const watch = ev({ faultStreak: 2 })
  assert.equal(watch.level, 'watch')
  assert.deepEqual(watch.signals, ['sustained_fault_streak'])
  assert.equal(ev({ faultStreak: 3 }).level, 'warning')
  assert.equal(ev({ faultStreak: 7 }).level, 'warning')
})

test('early warning: failure rate needs min samples + fault failures', () => {
  // High rate but too few samples: false-positive guard.
  assert.equal(ev({
    recentSamples: 4, recentFailures: 4, recentFaultFailures: 4,
  }).level, 'none')
  // Enough samples but failures are content-specific, not faults.
  assert.equal(ev({
    recentSamples: 20, recentFailures: 15, recentFaultFailures: 0,
  }).level, 'none')
  const watch = ev({
    recentSamples: 20, recentFailures: 8, recentFaultFailures: 3,
  })
  assert.equal(watch.level, 'watch')
  assert.ok(watch.signals.includes('high_recent_failure_rate'))
  assert.equal(watch.metrics.failureRatePercent, 40)
  assert.equal(ev({
    recentSamples: 20, recentFailures: 12, recentFaultFailures: 5,
  }).level, 'warning')
})

test('early warning: timeout/connection repetition catches flapping', () => {
  assert.equal(ev({
    recentTimeoutConnectionFailures: 2, recentFaultFailures: 2,
  }).level, 'none')
  assert.equal(ev({
    recentTimeoutConnectionFailures: 3, recentFaultFailures: 3,
  }).level, 'watch')
  const warning = ev({
    recentTimeoutConnectionFailures: 5, recentFaultFailures: 5,
  })
  assert.equal(warning.level, 'warning')
  assert.ok(warning.signals.includes('timeout_connection_repetition'))
})

test('early warning: recovery suppresses, heavy repetition downgrades', () => {
  const recovered = {
    lastSuccessAt: NOW - 60000, lastFailureAt: NOW - 3600000,
    faultStreak: 0, recentSamples: 20, recentFailures: 12,
    recentFaultFailures: 5,
  }
  const quiet = ev(recovered)
  assert.equal(quiet.recovered, true)
  assert.equal(quiet.level, 'none')
  const heavy = ev({ ...recovered, recentTimeoutConnectionFailures: 6 })
  assert.equal(heavy.level, 'watch')
  assert.deepEqual(heavy.signals, ['timeout_connection_repetition'])
})

test('early warning: stale failures are ignored; output has no URL data', () => {
  const stale = ev({
    faultStreak: 9, recentTimeoutConnectionFailures: 9,
    recentFaultFailures: 9, lastFailureAt: NOW - 25 * 3600000,
    lastSuccessAt: NOW - 26 * 3600000,
  })
  assert.equal(stale.level, 'none')
  const warning = ev({ faultStreak: 3 })
  assert.ok(!JSON.stringify(warning).includes('http'))
  assert.ok(warning.reasonsAr.length >= 1)
})

function fakeD1() {
  const sqlite = new DatabaseSync(':memory:')
  const wrap = (sql, args) => ({
    async run() { sqlite.prepare(sql).run(...args); return {} },
    async first() { return sqlite.prepare(sql).get(...args) ?? null },
    async all() { return { results: sqlite.prepare(sql).all(...args) } },
  })
  return {
    sqlite,
    prepare(sql) {
      return { ...wrap(sql, []), bind: (...args) => wrap(sql, args) }
    },
  }
}

test('early warning integration: aggregates only, additive in alerts payload', async () => {
  A.resetSchemaCache()
  const db = fakeD1()
  db.sqlite.exec('CREATE TABLE schema_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER)')
  db.sqlite.prepare("INSERT INTO schema_meta VALUES ('d1_identity_attestation', ?, 0)")
    .run(JSON.stringify(makeAttestation('preview','11111111-1111-4111-8111-111111111111')))
  await A.verifyEnvironmentAttestation({ CONTENT_DB: db,
    VIDOZA_ENVIRONMENT: 'preview', CF_PAGES_BRANCH: 'feature-x',
    VIDOZA_D1_DATABASE_ID: '11111111-1111-4111-8111-111111111111',
    VIDOZA_PRODUCTION_D1_DATABASE_ID: '22222222-2222-4222-8222-222222222222',
    VIDOZA_D1_ATTESTATION_SECRET: 'test-attestation-secret-0123456789abcdef', VIDOZA_D1_ATTESTATION_KEY_ID: 'test-key-1' })
  await A.ensureSchema(db)
  const now = Date.now()
  // TikTok web: sustained fault streak + repeated timeouts (synthetic).
  db.sqlite.prepare(
    'INSERT INTO platform_status (platform, source, last_success_at,' +
    ' last_failure_at, last_failure_reason, last_event_at,' +
    ' consecutive_failures, fault_streak, last_error_code)' +
    ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run('tiktok', 'web', now - 7200000, now - 60000, 'timeout',
    now - 60000, 3, 3, 'timeout')
  // Instagram web: only private-content failures — must not warn.
  db.sqlite.prepare(
    'INSERT INTO platform_status (platform, source, last_success_at,' +
    ' last_failure_at, last_failure_reason, last_event_at,' +
    ' consecutive_failures, fault_streak, last_error_code)' +
    ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run('instagram', 'web', now - 7200000, now - 60000, 'content_private',
    now - 60000, 0, 0, 'content_private')
  for (let i = 0; i < 5; i++) {
    db.sqlite.prepare(
      'INSERT INTO diagnostic_logs (at, platform, source, kind, code)' +
      ' VALUES (?, ?, ?, ?, ?)',
    ).run(now - 60000 - i * 1000, 'tiktok', 'web', 'analyse', 'timeout')
  }
  for (let i = 0; i < 6; i++) {
    db.sqlite.prepare(
      'INSERT INTO diagnostic_logs (at, platform, source, kind, code)' +
      ' VALUES (?, ?, ?, ?, ?)',
    ).run(now - 60000 - i * 1000, 'instagram', 'web', 'analyse',
      'content_private')
  }

  const warnings = await R.readEarlyWarnings(db, now)
  assert.equal(warnings.length, 1)
  assert.equal(warnings[0].platform, 'tiktok')
  assert.equal(warnings[0].source, 'web')
  assert.equal(warnings[0].level, 'warning')
  assert.ok(!JSON.stringify(warnings).includes('http'))

  const center = await A.readAlertCenter(db)
  assert.ok(Array.isArray(center.earlyWarnings))
  assert.equal(center.earlyWarnings.length, 1)
  assert.equal(center.earlyWarnings[0].platform, 'tiktok')
  // Existing center contract unchanged alongside the additive field.
  assert.ok(Array.isArray(center.items))
  assert.equal(typeof center.unreadCount, 'number')
})
