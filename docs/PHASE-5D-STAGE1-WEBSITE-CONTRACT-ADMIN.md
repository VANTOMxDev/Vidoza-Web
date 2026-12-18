# Phase 5D — المرحلة الأولى: Website Contract & Admin Remediation

- التاريخ: 2026-12-18 (Africa/Cairo)
- النطاق: محلي فقط داخل `~/workspace/vidoza-web`
- لم يتم: Deploy، Android، Cloudflare، دومين، Firebase، أي أسرار، تغيير كلمة سر.
- خط الأساس قبل العمل: اختبارات 152/152 (دفعة SEO المنشورة).

## التحقق المستقل مما سبق

| البند | النتيجة | الدليل |
|---|---|---|
| `minlength="12"` في 4 حقول كلمة سر جديدة | ✅ مؤكد | `public/admin.html`: `setup-pass`، `setup-pass2`، `sec-pass-new`، `sec-pass-new2` — ولا يوجد `minlength="8"` في أي مكان |
| حقلا كلمة السر الحالية بلا minlength | ✅ مقصود وصحيح | `login-pass` و`sec-pass-current` (`autocomplete="current-password"`): كلمة سر قديمة أقصر من 12 تظل تعمل حتى تُغيَّر، مطابق لتعليق `PASSWORD_MIN_LENGTH = 12` في `worker-api.js` |
| سياسة الخادم | ✅ | `PASSWORD_MIN_LENGTH = 12` + `passwordPolicyError` على setup وchange-password |
| عقد الأخطاء الأساسي | ✅ جزئيًا قبل الإصلاح | كل خطأ API يحمل `errorAr` + `errorCode` + `requestId` + `retryable` (+ `retryAfterSeconds` مع `Retry-After`)، و`X-Request-Id` في الهيدر يطابق `requestId` في الجسم |
| `not_found` / `method_not_allowed` retryable=false | ✅ على المسارات التي تصلها | `DIAGNOSTICS` + `HTTP_ERROR_CODES` (404/405) |
| `configuration_error` retryable=false | ⚠️ retryable صحيح لكن `errorCode` كان يضيع خارج مسارات media (انظر فجوة 1) |
| `X-Request-Id` على نجاحات JSON | ✅ | `jsonResponse` + الردود اليدوية (`/api/content`، `/api/app-announcement`، `/api/platform-status`، `/api/app-stats`، `/api/crash-report`) |

## الفجوات المثبتة (بفحص فعلي عبر `handleApi` قبل الإصلاح) والإصلاحات

### 1. `configuration_error` كان يظهر `service_unavailable` خارج media
مسار الخطأ غير-media في `handleApi` كان يبني الجسم من حالة HTTP فقط ويتجاهل `diagCode` الصريح.
أمثلة مثبتة قبل الإصلاح (503، `retryable:false` لكن كود خاطئ):
- `GET /api/admin/state` بدون D1 مربوطة.
- `GET /api/ads` بدون D1.
- تعارض حارس البيئة Preview/Production على `POST /api/admin/login`.

الإصلاح: تمرير `errorCode: e.diagCode || undefined` في فرع non-media.
بعد الإصلاح: الثلاثة ترجع `errorCode:"configuration_error"` و`retryable:false`.
ملحوظة: اختبار قديم في `tests/remediation-ws3-ws10.test.mjs` كان يثبّت السلوك الخاطئ
(`service_unavailable`) — حُدّث للعقد الصحيح مع توثيق السبب داخل الاختبار.

### 2. مسارات معروفة بطريقة خاطئة كانت ترجع 404 بدل 405
الفروع المزدوجة GET/POST والأحادية المشروطة بالطريقة كانت تسقط للـ404 النهائي في `handleAdmin`.
مثبت قبل الإصلاح (كلها 404 `not_found`): `PUT /api/admin/content`،
`DELETE /api/admin/app-announcement`، `PUT /api/admin/ads`، `DELETE /api/admin/seo`،
`PUT /api/admin/maintenance`، `PUT /api/admin/diagnostics`، `POST /api/admin/alerts`،
`GET /api/admin/alerts/action`، `POST /api/admin/crash-reports`،
`GET /api/admin/alerts/config`، `GET /api/admin/export`، `GET /api/admin/import`،
و`POST /ads.txt` (404، أو 200 لو ads.txt منشور).

الإصلاح: خريطة `API_ALLOWED_METHODS` لكل مسارات API المعروفة (33 مسارًا)؛
المسار المعروف الواصل لنهاية `handleAdmin` = 405 `method_not_allowed`،
والمجهول يظل 404 `not_found`، و`/ads.txt` له حارس طريقة GET/HEAD صريح
(وHEAD بلا جسم). الاثنان `retryable:false`.

### 3. غياب `Allow` على كل ردود 405
الإصلاح: `handleApi` يضيف `Allow: <الطرق المسموحة>, OPTIONS` من نفس الخريطة
(OPTIONS معالجة عالميًا). مثال: `PUT /api/admin/content` →
`Allow: GET, POST, OPTIONS`.

### 4. `X-Request-Id` غائب عن نجاحات API غير-JSON
مثبت قبل الإصلاح: `HEAD /api/latest-app` → 302 بلا هيدر،
`OPTIONS /api/analyse` → 204 بلا هيدر، وبالفحص البرمجي: نجاح
`/api/download` (بث ملف) ونجاح `/ads.txt` (نص) بلا هيدر.

الإصلاح: إضافة `X-Request-Id: newRequestId()` للأربعة.
نجاح التحميل الموقّع 206 مؤكد باختبار محدّث في `tests/security-phase21.test.mjs`.

### 5. نموذج الإعداد الأول في admin.js بلا فحص طول 12
`change-pass-form` كان يفحص `next.length < 12` برسالة عربية، بينما
`setup-form` اعتمد على `minlength` والخادم فقط.
الإصلاح: نفس الفحص والرسالة في `setup-form` قبل الإرسال (توحيد admin).

## الملفات المعدلة

| الملف | التغيير |
|---|---|
| `worker-api.js` | خريطة `API_ALLOWED_METHODS`، 405 للمسارات المعروفة، `Allow`، حفظ `diagCode` خارج media، `X-Request-Id` على download/latest-app/OPTIONS/ads.txt، حارس طريقة ads.txt، تصدير الخريطة لاختبارات الاعتمادية |
| `public/_worker.js` | أُعيد توليده بـ `node scripts/sync-worker.mjs` (يحمل نفس الإصلاحات؛ جاهز لأي نشر مستقبلي معتمد، لم يُنشر) |
| `public/admin.js` | فحص طول 12 في نموذج الإعداد الأول |
| `tests/phase5d-stage1-contract-admin.test.mjs` | جديد: 7 اختبارات (minlength موحد HTML/JS/خادم، 18 حالة 405+Allow، 404 للمجهول، configuration_error خارج media ×3، X-Request-Id غير-JSON، نجاحات JSON وتفرد requestId، تغطية الخريطة لكل المسارات) |
| `tests/remediation-ws3-ws10.test.mjs` | تحديث توقع قديم خاطئ إلى `configuration_error` + `retryable:false` |
| `tests/security-phase21.test.mjs` | تأكيد `X-Request-Id` على نجاح تحميل موقّع 206 |
| `docs/PHASE-5D-STAGE1-WEBSITE-CONTRACT-ADMIN.md` | هذا التقرير |

لم تُعدَّل: `public/admin.html` (كان صحيحًا)، أي ملف Android، أي إعداد Cloudflare.

بصمات SHA-256 بعد الإصلاح:
- `worker-api.js`: `d2d5960a93c61f7946317e8a90baa9dec22a8e71b99dc565e6ac7e350f06ac91`
- `public/_worker.js`: `5de25d86f3c7fbf3172c5eeac7262494c6bf5c152f324c5fc3f73ee8aa777bd1`
- `public/admin.js`: `6535c3a973a1339cebee2a17f4459731b1ba85d41b79ff056f6b574a428a5196`

## الاختبارات والبناء

- قبل: `npm test` = 152/152.
- بعد: `npm test` = **159/159** (7 جديدة)، صفر فشل.
- `npm run build` (`tsc -b && vite build`): ناجح — 47 وحدة،
  `dist/assets/index-*.js` ‏212.07 kB (gzip 70.12 kB).
- تحقق من `dist`: `dist/admin.html` فيه 4× `minlength="12"`،
  و`dist/_worker.js` يحمل `API_ALLOWED_METHODS`.
- فحص يدوي مستقل عبر `handleApi` (fake D1 محلي) قبل/بعد أكد كل فجوة وإصلاحها،
  بما فيه تطابق `X-Request-Id` مع `requestId` في أجسام الأخطاء.

## الفجوات الباقية / ملاحظات (لم تُصلح عمدًا — خارج الإثبات أو النطاق)

1. **أسبقية الإعداد على الطريقة/المسار داخل admin بدون D1**: بدون قاعدة مربوطة،
   `PUT /api/admin/content` و`GET /api/admin/unknown` يرجعان 503
   `configuration_error` (retryable=false) بدل 405/404، لأن فحص `!db` يسبق
   توجيه admin. هذا سلوك قائم متسق مع باقي مسارات admin الأحادية؛ تغيير
   الأسبقية قرار منتج لم يُطلب، فتُرك وموثّق هنا.
2. **صفحات HTML بلا `X-Request-Id`**: ردود الصفحات (`/whats-new` 404،
   صفحة الصيانة 503، `/admin` والأصول الثابتة عبر ASSETS) ليست API ولا تحمل
   الهيدر. عقد API نفسه مكتمل الآن؛ إضافتها للصفحات قرار لاحق إن أُريد.
3. **HEAD على مسارات admin GET** يرجع 405 (مثل `/api/admin/state`) بينما
   المسارات العامة تقبل GET/HEAD — سلوك قائم، لم يُغيَّر.
4. **الصيانة على media**: `503` مع `Retry-After: 3600` وتشخيص `other`
   ‏(`retryable:true` بعد ساعة) — متسق مع `retryAfterSeconds`، تُرك كما هو.
5. **النشر**: كل ما سبق محلي فقط. الموقع الحي ما زال على دفعة SEO
   (152/152) حتى يأمر VANTOM بالنشر صراحة.

## ملحق النشر — 2026-12-18 (بموافقة 𝐕𝐀𝐍𝐓𝐎𝐌 👻)

- نُشرت المرحلة الأولى حيًا على https://vidoza-web.pages.dev — deployment `26e41b86`.
- قبل النشر: `npm test` ‏159/159، `npm run build` ناجح، فحص أسرار نظيف.
- إصلاح أداة النشر: الـWorker تجاوز حد وسيط CLI كـgzip، فصار يُرسل Brotli (المفكك في بيئة التنفيذ يدعم `brotli`) — تعديل في `deploy.mjs` فقط، بلا تغيير وظائف.
- تحقق حي: الرئيسية والأدلة الثمانية والخصوصية والشروط و`/admin` و`/status` ‏200، `/whats-new` ‏404، sitemap ‏12 رابطًا، `og:site_name=Vidoza`، CSP فيه nonce وstrict-dynamic وفرض Trusted Types، واجهات الأدمن المحمية 401 `unauthorized` من غير دخول، `PUT /api/admin/content` ‏405 مع `Allow: GET, POST, OPTIONS`، مسار مجهول 404 `not_found`، `minlength="12"` ×4 في `/admin` الحي، المنصات operational، الإعلانات التجريبية مقفولة في الإعدادات المحفوظة (حالة سابقة).
- لم يتغير: كلمة سر الأدمن أو جلساته، دومين، Firebase.
- vc55 وسورس الموقع النضيف جاهزان لرفع GitHub من المتصفح بعد هذا التقرير.
