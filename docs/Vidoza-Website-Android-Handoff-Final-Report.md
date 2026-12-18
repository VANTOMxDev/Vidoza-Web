# Vidoza Phase 03 — Website-to-Android Handoff — Final Report

**التاريخ:** 2026-12-18 (Africa/Cairo). **النطاق:** محلي فقط.
**الممنوعات المحترمة:** لا signing key، لا بناء/توقيع APK، لا نشر، لا إنتاج، لا أسرار، لا D1 إنتاج.
**التقارير السابقة المقروءة:** `docs/PHASE-04-WEBSITE-ANDROID-HANDOFF.md` (ترقيم الخطة العشرية)، `docs/Vidoza-Website-Android-Handoff-Audit.md` (Remaining Phases Phase 03)، `docs/Vidoza-Remaining-Phases-Master-Report.md`، `docs/Vidoza-10-Phase-Execution-Tracker.md`.

## الحالة النهائية

**VERIFIED LOCALLY + ONE PROVEN DEFECT FIXED LOCALLY (UNRELEASED) — REAL-DEVICE TEST PENDING (OWNER).**

التنفيذ القائم سليم ومختبر محليًا. وُجد عيب مثبت واحد في سلسلة الاستقبال على أندرويد وأُصلح بأصغر تغيير (سطرا host في الـmanifest). الإصلاح **ليس داخل vc57 المنشور** ولا يدخل أي APK إلا ببناء لاحق يأمر به المالك؛ لم يُبنَ ولم يُوقَّع أي شيء في هذه الجولة.

## ما تم التحقق منه فعليًا (أدلة)

- **سياسة العرض** `src/lib/handoff.ts`: الزر «كمّل في تطبيق Vidoza / Continue in the Vidoza app» يُعرض فقط لأكواد حدود خادم مؤكدة (`region_restricted`، `storage`، `configuration_error`)، ويُرفض لكل أكواد المحتوى/الرابط/المصادقة الملتبسة (`invalid_link`، `content_private`، `content_deleted`، `unsupported_content`، `authentication_required`، `platform_refused`، …) وأكواد إعادة المحاولة والمجهول/المفقود.
- **الربط في الواجهة** `src/App.tsx`: `shouldOfferAppHandoff(outcome.diagnostic?.code)` ثم `setHandoff({url, code})` بالرابط الفاشل نفسه؛ الزر يختفي عند تعديل الرابط (`normaliseUrl(urls[0]) === handoff.url`) أو مسح الرسالة أو بدء تحليل جديد، ومخفي أثناء الانشغال. لا تنقّل تلقائي أبدًا — رابط عادي بضغطة المستخدم.
- **href** `buildAppHandoffHref`: على أندرويد intent بحزمة ثابتة `com.vidoza.app` يحفظ الرابط الأصلي كاملًا مع query وfallback مشفّر إلى `/install?url=<الأصلي>`؛ غير أندرويد وغير HTTPS (بما فيه `javascript:`) إلى صفحة التثبيت فقط، ولا يتحول غير HTTPS إلى intent أبدًا.
- **صفحة التثبيت** `public/install.js`: تعرض الرابط المعلّق بـ`textContent` وتقبل HTTPS فقط، وزر إعادة فتح intent على أندرويد بنفس الحزمة والfallback.
- **نصا AR/EN** في `src/lib/i18n.ts` (`continueInApp`/`continueInAppHint`) بصياغة اختيارية صادقة بلا وعد نجاح.
- **جهة أندرويد** `~/workspace/instasave-fixed/app/app/src/main/AndroidManifest.xml`: فلاتر VIEW/BROWSABLE للمنصات الثمانية، و`MainActivity` يستقبل `ACTION_VIEW` ويمرر الرابط للتحليل عند `UrlValidator.detectPlatform(url) != null`.

## العيب المثبت والإصلاح الأصغر

**العيب:** رابطا `https://m.facebook.com/…` و`https://mbasic.facebook.com/…` مقبولان في كل حلقة إلا واحدة:
1. الموقع يقبلهما (كشف المنصة بمطابقة لاحقة `facebook.com` في `src/lib/platforms.ts` و`worker-api.js`) فيبني لهما intent handoff عاديًا.
2. التطبيق نفسه يقبلهما: `UrlValidator.facebookPattern` في `Utils.kt` ينص صراحة على `(?:www\.|m\.|mbasic\.)?facebook\.com`، ومستخرج فيسبوك يقبل أي رابط يحوي `facebook.com`.
3. لكن intent-filter فيسبوك في الـmanifest كان يحوي فقط `facebook.com` و`www.facebook.com` و`fb.watch` و`www.fb.watch` — بلا `m.`/`mbasic.`.

النتيجة: intent الموقع الموجَّه لحزمة `com.vidoza.app` برابط `m.facebook.com` لا يجد نشاطًا مطابقًا داخل الحزمة، فيقع المتصفح على `browser_fallback_url` (صفحة التثبيت) **رغم أن التطبيق مثبّت وقادر على الرابط** — أي أن الـhandoff يفشل صامتًا لهذه الصيغة الشائعة من روابط فيسبوك.

**الإصلاح (محلي، غير منشور):** إضافة سطري host فقط إلى intent-filter فيسبوك في `AndroidManifest.xml`:
`m.facebook.com` و`mbasic.facebook.com`، مع تعليق يشرح السبب. لا تغيير كود، لا تغيير سلوك آخر، لا صلاحيات جديدة.
**التحقق:** الـmanifest بعد التعديل XML سليم البنية (فحص `ElementTree.parse`)، والسطران في موضعهما داخل فلتر فيسبوك (سطرا 84–85).
**حدّ الإصلاح:** لا يسري على أي جهاز حتى يدخل بناء APK لاحقًا بأمر المالك؛ vc57 الحالي لا يحمله. اختبار الجهاز بعد ذلك البناء ما زال مطلوبًا.

## فجوات موثقة لم تُصلح (ليست الأصغر / تحتاج قرارًا)

- **`fb.com` و`t.co`:** الموقع يقبلهما كفيسبوك/إكس، لكن التطبيق لا يكشفهما (`detectPlatform` بلا `fb.com`، و`t.co` يُجمع في `extractLinks` فقط بلا كشف منصة) ولا الـmanifest يحويهما؛ الـhandoff لهما يقع حاليًا على صفحة التثبيت والرابط محفوظ (فشل آمن لا صامت داخل التطبيق). إصلاحهما سلسلة كاملة (manifest + كشف + مستخرج، و`t.co` هدفه قد لا يكون منشور إكس أصلًا) — قرار منفصل، لم يُلمس.
- الزر مربوط بمسار خطأ التحليل فقط؛ أخطاء التنزيل/ZIP (مثل >500MB أثناء التنزيل) لا تعرضه.
- سلوك intent/fallback يختلف بين متصفحات أندرويد — غير مؤكد حتى اختبار جهاز حقيقي.

## الاختبارات الفعلية في هذه الجولة (محليًا، 2026-12-18)

- `node --test tests/phase04-05-handoff-early-warning.test.mjs tests/early-warnings-dashboard.test.mjs` → **13/13 PASS** (منها 5 handoff: القائمة المسموحة بالضبط، الرفض الشامل، حفظ الرابط+fallback، غير أندرويد/غير HTTPS، بوابة الواجهة وAR/EN ولا تنقّل تلقائي).
- `npm run build` → **ناجح** (tsc + vite، 49 module).
- `npm test` كاملة بعد الإصلاح → **184/184 PASS**.
- فحص XML للـmanifest المعدَّل → سليم.
- **NOT TESTED:** جهاز أندرويد حقيقي (فتح التطبيق بالرابط، fallback بدون تثبيت، إعادة الفتح بعد التثبيت، صيغة `m.facebook.com` بعد بناء يحمل الإصلاح)، وأي نشر أو إنتاج.

## أمان وخصوصية

لا تحويل تلقائي، لا تتبع، لا تخزين جديد، لا أسرار. الحزمة ثابتة ولا تُبنى من مدخلات المستخدم؛ الرابط الأصلي ينتقل بضغطة المستخدم فقط إلى التطبيق أو صفحة تثبيت الموقع نفسه. إضافة hostين لفلتر VIEW لا تمنح صلاحية جديدة؛ الاستقبال ما زال محروسًا بـ`detectPlatform` داخل التطبيق.

## إجراءات المالك التالية

1. عند بناء APK لاحق بأمره: التأكد أن إصلاح `m./mbasic.facebook.com` داخل، ثم اختبار جهاز: رابط مقيّد جغرافيًا يفتح التطبيق بالرابط نفسه؛ رابط `m.facebook.com` يفتح التطبيق لا صفحة التثبيت؛ وبدون التطبيق مثبّتًا fallback التثبيت والرابط محفوظ.
2. قرار منفصل إن أراد دعم `fb.com`/`t.co` في التطبيق أو توسيع الزر لمسار أخطاء التنزيل.
