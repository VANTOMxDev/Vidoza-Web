# Phase 06 — Browser/Device Final Matrix

**التاريخ:** 2026-12-18 (Africa/Cairo). **النطاق:** محلي/معزول فقط — لا نشر، لا إنتاج، لا دومين، لا إعلانات، لا مفاتيح توقيع.
**الخلاصة الصادقة:** فحوص المصدر وHTTP المحلية واختبارات المشروع **PASS**، لكن **لا متصفح ولا جهاز حقيقي اختُبر في هذه الجولة** — محاولة Chromium headless المحلية فشلت بسياسة بيئة التشغيل (انظر §3)، فكل خانات المتصفحات الحقيقية **NOT TESTED** ولا ادّعاء توافق فعلي.

## 1. ما نُفّذ فعليًا اليوم (أدلة)

| الفحص | الطريقة | النتيجة |
|---|---|---|
| اختبارات المشروع | `npm test` في الشجرة المحلية (Node v24.22.1 / npm 10.9.4) | **184/184 PASS**، 0 fail |
| بناء نظيف معزول | نسخة محلية بلا `node_modules`/`dist` في `/tmp` + `npm ci --ignore-scripts` (137 حزمة) + `npm test` + `npm run build` | **PASS** — 184/184، Vite 5.4.21، 49 modules، `dist` ‏60 ملفًا / 1.5MB |
| مطابقة البناء | SHA-256 لكل ملف في `dist` النظيف مقابل `dist` الحالي | **مطابق بايت-ببايت** (60/60، صفر اختلاف) |
| خدمة HTTP محلية | خادم ثابت محلي على `dist` النظيف (127.0.0.1، ثم أُوقف) | **200** لكل من: `/`، `/instagram.html`، `/privacy.html`، `/status.html`، `/install.html`، `/offline.html`، `/sitemap.xml`، `/robots.txt`، `/site.webmanifest`، `/sw.js`، `/404.html` |
| روابط داخلية | استخراج `href="/…"` من 15 صفحة ومطابقتها بملفات `public/` | كلها موجودة؛ الاستثناء الوحيد `/api/latest-app` وهو route خادم (worker) لا ملف ثابت — متوقع |
| viewport/theme | فحص `index.html` وصفحات الأدلة | `viewport width=device-width, initial-scale=1.0` + `theme-color #191B1F` موجودان |

## 2. Fallbacks بالمصدر (PASS بالمصدر، لا بالجهاز)

عدّ آلي اليوم في `src/` + `public/` (JS/TS/HTML/CSS، بلا `dist`/`docs`):

- الحافظة: `clipboard.readText` ×1 داخل try/catch برسالة لصق يدوي؛ `clipboard.writeText` ×2 مع بديل يدوي. لا `execCommand` (×0 — قرار موثق).
- المشاركة: `navigator.share` ×2 مع إلغاء صامت وبديل نسخ الرابط.
- MP3: `webkitAudioContext` ×2 لتوافق Safari الأقدم؛ فشل التحويل ⇒ الصيغة الأصلية بتنبيه صريح.
- PWA: `beforeinstallprompt` ×2؛ تسجيل Service Worker محروس بـ`'serviceWorker' in navigator` مع catch؛ `site.webmanifest` صالح JSON: `display: standalone`، `dir: rtl`، `lang: ar`، أيقونات 192/512 (any + maskable)، خلفية/سمة `#191B1F`.
- SW (`public/sw.js`): لا يكاش `/api/*` ولا `/admin*` ولا `/install` ولا التنزيلات ولا غير-GET؛ تنقّل network-first مع `/offline.html` عند انقطاع الشبكة (بحسب المصدر والاختبارات — سلوك دون-اتصال على جهاز **NOT TESTED**).
- أندرويد: intent بحزمة التطبيق مع fallback إلى `/install` — لا تنزيل APK صامت (بالمصدر).
- اللغة: `vidoza-lang` في localStorage (×4) تتقدم على `?lang=`؛ `matchMedia` ×3 لتفضيلات النظام/الحركة.
- مخاطر تجميلية على المتصفحات الأقدم فقط: `color-mix()` ×2، `backdrop-filter` ×3 (بلا `-webkit-`)، `fetchpriority` ×6، `replaceChildren` ×6 — تدهور بصري محتمل، لا كسر وظيفي متوقع في أداة التنزيل الأساسية.
- لا `browserslist` صريح في `package.json` — الهدف الضمني متصفحات حديثة تدعم ES modules (Vite 5).

## 3. محاولة متصفح حقيقي — فشلت بالبيئة، NOT TESTED

- لا Firefox/Edge/WebKit/Playwright في البيئة (`which` فارغ، لا حزمة playwright).
- Chromium الوحيد (`/opt/meta-chromium/chrome`، «Muse Browser 158.0.8127.123») جُرّب headless محليًا على الخادم المحلي بعروض 320/390/768/1440 لالتقاط لقطات: **رفض البدء** برسالة `Hatch WebGL domain policy is required for browser startup` في المحاولات الأربع، وصفر لقطات أُنتجت. هذا قيد بيئة، لا عطل موقع — ولا يُلتفّ عليه.
- بالتالي: لا لقطات، لا فحص بصري 320–1440، لا console حقيقي، لا تفاعل فعلي في هذه الجولة.

## 4. المصفوفة النهائية — متصفحات/أجهزة حقيقية

| الفحص | Chrome كمبيوتر | Edge | Firefox | Safari | Chrome أندرويد | Samsung Internet |
|---|---|---|---|---|---|---|
| فتح + تحليل رابط + تنزيل فيديو | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED |
| MP3 (تحويل داخل المتصفح) | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED |
| زر «الصق الرابط» (الحافظة) | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED |
| «مشاركة الأداة» / نسخ QR | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED |
| عربي/English + ثبات بعد تحديث | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED |
| RTL/LTR + عرض ~320px بصريًا | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED |
| تثبيت PWA / شاشة رئيسية | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED |
| صفحة لا-اتصال (SW) | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED |
| «افتح في التطبيق» | — | — | — | — | NOT TESTED | NOT TESTED |
| لوحة مفاتيح فقط | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | — | — |

قائمة التنفيذ اليدوي الجاهزة للمالك (6 متصفحات × 10 فحوصات + السلوك المتوقع لكل fallback): `docs/BROWSER-DEVICE-CHECKLIST.md` — أولوية Safari ثم Firefox ثم Samsung؛ ~5 دقائق/متصفح مع تسجيل الإصدار/الجهاز/التاريخ ولقطة عند أي ❌.

## 5. التغييرات في هذه الجولة

لا تعديل كود — لم يثبت عيب يستدعي إصلاحًا. هذا التقرير فقط، ضمن التقارير الأربعة النهائية.

## 6. الحالة النهائية

**PARTIAL** — مصدر + بناء نظيف + HTTP محلي + اختبارات: **PASS** (184/184، بناء مطابق بايت-ببايت). توافق متصفحات/أجهزة حقيقية: **NOT TESTED / OWNER ACTION REQUIRED** بتنفيذ قائمة الفحص على جهاز حقيقي. لا وعد توافق قبل ذلك.
