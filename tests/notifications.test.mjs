// Vidoza notifications upgrade tests: pure rules in src/lib/notices.ts
// (imported directly — Node strips erasable types) plus source-level
// wiring checks for the Notice card, CSS motion and preserved identity.
// No network, no production.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  NOTICE_META,
  notice,
  noticeDedupeKey,
  resolveAutoDismissMs,
  createNoticeRegistry,
} from '../src/lib/notices.ts'

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

test('kinds: success/info auto-dismiss, error/warning persist', () => {
  assert.equal(NOTICE_META.success.autoDismissMs, 6000)
  assert.equal(NOTICE_META.info.autoDismissMs, 8000)
  assert.equal(NOTICE_META.warning.autoDismissMs, null)
  assert.equal(NOTICE_META.error.autoDismissMs, null)
})

test('aria: polite status for success/info, assertive alert for warning/error', () => {
  for (const kind of ['success', 'info']) {
    assert.equal(NOTICE_META[kind].role, 'status', kind)
    assert.equal(NOTICE_META[kind].ariaLive, 'polite', kind)
  }
  for (const kind of ['warning', 'error']) {
    assert.equal(NOTICE_META[kind].role, 'alert', kind)
    assert.equal(NOTICE_META[kind].ariaLive, 'assertive', kind)
  }
})

test('auto-dismiss override: progress/announcement stay, explicit ms wins', () => {
  assert.equal(resolveAutoDismissMs('info', null), null)
  assert.equal(resolveAutoDismissMs('success', null), null)
  assert.equal(resolveAutoDismissMs('error', 3000), 3000)
  assert.equal(resolveAutoDismissMs('success', undefined), 6000)
  assert.equal(resolveAutoDismissMs('warning', undefined), null)
})

test('notice() carries kind + text unchanged', () => {
  assert.deepEqual(notice('error', 'فشل'), { kind: 'error', text: 'فشل' })
})

test('dedupe key: same kind+text (normalised) collides, other kind does not', () => {
  assert.equal(
    noticeDedupeKey('success', '  اتنسخ   الرابط '),
    noticeDedupeKey('success', 'اتنسخ الرابط'),
  )
  assert.notEqual(
    noticeDedupeKey('success', 'اتنسخ الرابط'),
    noticeDedupeKey('error', 'اتنسخ الرابط'),
  )
})

test('registry dedupe: only the first identical notice is visible', () => {
  const r = createNoticeRegistry()
  const key = noticeDedupeKey('success', 'تم')
  r.register({ id: 'a', key, clear: () => {} })
  r.register({ id: 'b', key, clear: () => {} })
  r.register({ id: 'c', key: noticeDedupeKey('info', 'تاني'), clear: () => {} })
  assert.equal(r.isVisible('a'), true)
  assert.equal(r.isVisible('b'), false)
  assert.equal(r.isVisible('c'), true)
  assert.equal(r.dismissibleCount(), 2)
})

test('registry: duplicate surfaces only after the first unregisters', () => {
  const r = createNoticeRegistry()
  const key = noticeDedupeKey('info', 'x')
  const off = r.register({ id: 'a', key, clear: () => {} })
  r.register({ id: 'b', key, clear: () => {} })
  assert.equal(r.isVisible('b'), false)
  off()
  assert.equal(r.isVisible('b'), true)
})

test('clearDuplicates: clearing one copy removes hidden copies too', () => {
  const r = createNoticeRegistry()
  const key = noticeDedupeKey('error', 'فشل النسخ')
  const cleared = []
  r.register({ id: 'a', key, clear: () => cleared.push('a') })
  r.register({ id: 'b', key, clear: () => cleared.push('b') })
  assert.equal(r.clearDuplicates(key, 'a'), 1)
  assert.deepEqual(cleared, ['b'])
})

test('clearAll («مسح الكل»): clears every dismissible notice incl. duplicates', () => {
  const r = createNoticeRegistry()
  const cleared = []
  const key = noticeDedupeKey('success', 'تم')
  r.register({ id: 'a', key, clear: () => cleared.push('a') })
  r.register({ id: 'b', key, clear: () => cleared.push('b') })
  r.register({ id: 'c', key: noticeDedupeKey('warning', 'خلي بالك'), clear: () => cleared.push('c') })
  r.register({ id: 'd', key: noticeDedupeKey('error', 'ثابت') }) // non-dismissible
  assert.equal(r.dismissibleCount(), 2)
  assert.equal(r.clearAll(), 3)
  assert.deepEqual(cleared.sort(), ['a', 'b', 'c'])
})

test('clearLatest (Esc): clears most recent visible dismissible only', () => {
  const r = createNoticeRegistry()
  const cleared = []
  r.register({ id: 'a', key: 'info:1', clear: () => cleared.push('a') })
  r.register({ id: 'b', key: 'error:2', clear: () => cleared.push('b') })
  assert.equal(r.clearLatest(), true)
  assert.deepEqual(cleared, ['b'])
  const empty = createNoticeRegistry()
  empty.register({ id: 'x', key: 'error:z' })
  assert.equal(empty.clearLatest(), false)
})

test('Notice card wiring: kinds, icons, Esc, focus, pause, clear-all', () => {
  const src = read('src/components/Notice.tsx')
  for (const marker of [
    "data-kind", 'notice-icon', 'notice-kind', 'notice-countdown',
    'aria-live', 'aria-atomic', 'NoticeClearAll', 'clearLatest',
    'clearAll', 'clearDuplicates', 'prefers-reduced-motion',
    'refocusAfterDismiss', 'onMouseEnter', 'onFocus',
    "e.key !== 'Escape'",
  ]) assert.ok(src.includes(marker), marker)
  // «مسح الكل» renders only with 2+ visible dismissible notices.
  assert.ok(src.includes('if (count < 2) return null'))
})

test('CSS: four kind colours on identity surface, soft in/out, reduced motion', () => {
  const css = read('src/index.css')
  for (const marker of [
    '.notice-card[data-kind="success"]', '.notice-card[data-kind="error"]',
    '.notice-card[data-kind="warning"]', '.notice-card[data-kind="info"]',
    '@keyframes notice-in', '@keyframes notice-out', '.notice-leaving',
    '.notice-clear-all', 'Tajawal',
  ]) assert.ok(css.includes(marker), marker)
  const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.ok(reduced.includes('.notice-card'), 'reduced-motion kills notice animation')
  assert.ok(reduced.includes('.notice-countdown'), 'reduced-motion hides countdown')
})

test('call sites state kinds explicitly; announcement bar preserved manual', () => {
  const app = read('src/App.tsx')
  for (const marker of [
    "makeNotice('success', t.shareCopied)", "makeNotice('error', t.shareFailed)",
    "makeNotice('warning', t.clipboardEmpty)", "makeNotice('error', t.noticeUnsupported)",
    "makeNotice('success', t.mp3Done)", "makeNotice('warning', t.mp3Fallback)",
    'variant="bar"', 'autoDismissMs={null}', '<NoticeClearAll label={t.clearAllNotices} />',
  ]) assert.ok(app.includes(marker), marker)
  const batch = read('src/components/BatchPanel.tsx')
  assert.ok(batch.includes("failed === 0 ? 'success' : done > 0 ? 'warning' : 'error'"))
  const qr = read('src/components/QrShare.tsx')
  assert.ok(qr.includes('<Notice kind="error"'), 'QR failure is an error notice')
})

test('i18n: clear-all + kind labels in Arabic and English', () => {
  const i18n = read('src/lib/i18n.ts')
  for (const marker of [
    "clearAllNotices: 'مسح الكل'", "clearAllNotices: 'Clear all'",
    "success: 'نجاح'", "error: 'خطأ'", "warning: 'تحذير'", "info: 'معلومة'",
    "success: 'Success'", "error: 'Error'", "warning: 'Warning'", "info: 'Info'",
    "clearNotice: 'مسح'",
  ]) assert.ok(i18n.includes(marker), marker)
})

test('preserved: hero 2.75rem, Fort Avenue glitch V + red za, language persistence', () => {
  const css = read('src/index.css')
  assert.ok(css.includes('.hero-title{font-size:2.75rem'))
  assert.ok(css.includes('.v-glitch'))
  const app = read('src/App.tsx')
  assert.ok(app.includes('className="v-glitch" data-text="V"'))
  assert.ok(app.includes('<span className="text-brandlight">za</span>'))
  const i18n = read('src/lib/i18n.ts')
  assert.ok(i18n.includes("export const LANG_KEY = 'vidoza-lang'"))
  assert.ok(app.includes('localStorage.setItem(LANG_KEY, lang)'))
})

test('analyse: same link never runs twice in parallel (no duplicate error notice)', () => {
  const app = read('src/App.tsx')
  assert.ok(app.includes('const analysingUrl = useRef<string | null>(null)'))
  assert.ok(app.includes('if (analysingUrl.current === url) return'))
  assert.ok(app.includes('analysingUrl.current = url'))
  assert.ok(app.includes('if (analysingUrl.current === url) analysingUrl.current = null'))
})
