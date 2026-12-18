import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const lum=h=>{const c=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2]};
const cr=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05)};
test('brand gradient lightest stop passes AA for white small text',()=>{assert.ok(cr('E1282E','FFFFFF')>=4.5,cr('E1282E','FFFFFF'))});
test('small red link on ink passes AA',()=>{assert.ok(cr('FF5A60','191B1F')>=4.5)});
test('identity red retained for large logo text',()=>{assert.match(readFileSync('public/admin.css','utf8'),/\.logo \.word \.za\{color:#E52A30\}/)});
