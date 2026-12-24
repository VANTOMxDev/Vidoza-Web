import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

test('dashboard shows instant-push configured state before sending', () => {
  const html = fs.readFileSync(new URL('../public/admin.html', import.meta.url), 'utf8')
  const js = fs.readFileSync(new URL('../public/admin.js', import.meta.url), 'utf8')
  assert.match(html, /id="app-ann-push-state"/)
  assert.match(html, /admin\.js\?v=20261223fbmerge/)
  assert.match(js, /renderPushState\(data\.pushConfigured === true\)/)
  assert.match(js, /الإرسال الفوري \(Firebase\) مفعّل وجاهز/)
})
