// Phase 08 (release reproducibility standard) + Phase 10 (AR/EN
// accessibility audit fixes) — local source-level tests only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8')

// ------------------------------------------------------------ Phase 08
test('release standard documents SHA-256, source of truth, licensing, checklist', () => {
  const doc = read('docs/RELEASE-REPRODUCIBILITY.md')
  for (const needle of ['SHA-256', 'مصدر الحقيقة', 'fort-avenue-v.woff2',
    'lame-LICENSE.txt', 'package-lock.json', 'sign-v123.sh',
    '87edfda7fa391edb8c93717688333a619c9d9268722f2691467748b7b7d79db0',
    'a0cb5a9ba791a4575f45be332ec1513e3b6fe8f71fcd06d0cd185e775f7e2948']) {
    assert.ok(doc.includes(needle), needle)
  }
  assert.ok(!/BEGIN (RSA |EC )?PRIVATE KEY|DOWNLOAD_SIGNING_SECRET\s*=/.test(doc))
})

// ------------------------------------------------------------ Phase 10
test('skip link on homepage and all 12 static legal/guide pages', () => {
  const app = read('src/App.tsx')
  assert.ok(app.includes('href="#main"') && app.includes('t.skipToContent'))
  assert.ok(app.includes('<main id="main" tabIndex={-1}>'))
  for (const page of ['instagram', 'facebook', 'x', 'tiktok', 'youtube',
    'snapchat', 'pinterest', 'threads', 'privacy', 'terms', 'status', 'install']) {
    const html = read(`public/${page}.html`)
    assert.ok(html.includes('class="skip-link" href="#main"'), page)
    assert.ok(html.includes('<main id="main" tabindex="-1">'), page)
  }
  assert.ok(read('public/legal.css').includes('.skip-link:focus-visible'))
  assert.ok(read('public/lang-pages.js').includes('"Skip to content"'))
})

test('radiogroups: roving tabindex + arrow/Home/End keyboard handler', () => {
  const helper = read('src/lib/radioGroup.ts')
  for (const k of ['ArrowRight', 'ArrowLeft', 'Home', 'End', "dir === 'rtl'"]) {
    assert.ok(helper.includes(k), k)
  }
  for (const f of ['src/App.tsx', 'src/components/BatchPanel.tsx']) {
    const s = read(f)
    assert.ok(s.includes('onKeyDown={radioGroupKeyDown}'), f)
    assert.ok(s.includes('tabIndex={mode === m ? 0 : -1}'), f)
  }
})

test('QR dialog traps Tab, focuses close on open, restores opener focus', () => {
  const qr = read('src/components/QrShare.tsx')
  assert.ok(qr.includes('closeRef.current?.focus()'))
  assert.ok(qr.includes("e.key !== 'Tab'"))
  assert.ok(qr.includes('opener?.focus'))
  assert.ok(qr.includes('aria-modal="true"'))
})

test('video preview labelled, stages expose aria-current, ad label localized', () => {
  const app = read('src/App.tsx')
  assert.ok(app.includes('aria-label={t.previewOf(item.position + 1'))
  assert.ok(app.includes("aria-current={i === stage ? 'step' : undefined}"))
  assert.ok(app.includes('label={t.adLabel} testLabel={t.adTestLabel}'))
  assert.ok(!app.includes('label="إعلان"'))
  const i18n = read('src/lib/i18n.ts')
  assert.ok(i18n.includes("adLabel: 'Advertisement'"))
  assert.ok(i18n.includes("skipToContent: 'Skip to content'"))
})

test('guide link target at least 24px (WCAG 2.5.8 AA)', () => {
  assert.ok(read('src/App.tsx').includes('flex min-h-6 items-center text-xs font-bold'))
})

test('contrast tokens stay AA for small text on ink/card/field', () => {
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }
  const cr = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
    return (x + 0.05) / (y + 0.05)
  }
  for (const fg of ['#FFFFFF', '#A5A5AA', '#92959D', '#FF5A60']) {
    for (const bg of ['#191B1F', '#202126', '#151619']) {
      assert.ok(cr(fg, bg) >= 4.5, `${fg} on ${bg} = ${cr(fg, bg).toFixed(2)}`)
    }
  }
})
