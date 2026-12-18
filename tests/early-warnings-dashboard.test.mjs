import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const html=readFileSync(new URL('../public/admin.html',import.meta.url),'utf8')
const js=readFileSync(new URL('../public/admin.js',import.meta.url),'utf8')
test('dashboard renders aggregate early warnings safely',()=>{
 assert.match(html,/id="early-warnings"/)
 assert.match(js,/function renderEarlyWarnings/)
 assert.match(js,/إنذار مبكر لمحركات الاستخراج/)
 assert.match(js,/warning\.reasonsAr/)
 assert.doesNotMatch(js,/earlyWarnings[^\n]*innerHTML/)
})
