import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const app = readFileSync('src/App.tsx','utf8')
const css = readFileSync('src/index.css','utf8')
const adminCss = readFileSync('public/admin.css','utf8')
test('neumorphic homepage surfaces and reference composition', () => {
  for (const cls of ['neu-page','neu-download','neu-circle','neu-title','neu-faq','neu-app-banner','neu-footer']) assert.ok(app.includes(cls), cls)
  assert.match(app, /الصق الرابط هنا/)
  assert.match(app, /PASTE YOUR LINK/)
  assert.match(app, /حمّل من أي مكان/)
  assert.ok(app.indexOf('id="faq"') < app.indexOf('id="app"'), 'FAQ before app banner')
  assert.match(css, /--neu-inset/)
  assert.match(css, /prefers-reduced-motion/)
})
test('neumorphic dashboard is CSS-only presentation', () => {
  assert.match(adminCss, /Neumorphic dashboard/)
  assert.match(adminCss, /--neu-raise/)
})
test('footer platforms are icons, not names', () => {
  const footer = app.slice(app.indexOf('neu-footer'))
  assert.match(footer, /<PlatformIcon id=\{p\.id\} className="h-5 w-5" \/>/)
  assert.match(footer, /aria-label=\{name\}/)
  assert.doesNotMatch(footer, /hover:underline">\{lang === 'en' \? p\.nameEn : p\.nameAr\}/)
  // Phone: balanced 4 over 4; desktop (md+): all eight in one row.
  assert.match(footer, /grid w-fit grid-cols-4[^"]*md:flex md:flex-nowrap/)
})
test('functionality anchors preserved', () => {
  assert.match(app, /\/api\/latest-app/)
  assert.match(app, /onAnalyse/)
  assert.doesNotMatch(app, /whats-new/)
})
