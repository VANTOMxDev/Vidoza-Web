# Phase 03 (Remaining Phases) — Website-to-Android Handoff Audit
**التاريخ:** 2026-12-18. تدقيق محلي فقط في `~/workspace/vidoza-web` — لا نشر، لا إنتاج، لا أسرار، لا إعلانات، لا تعديل كود (لا عيب مثبت صغير وُجد).

## A. Executive Summary
زر «كمّل في تطبيق Vidoza / Continue in the Vidoza app» موجود ومحروس بسياسة نقية مختبرة: يظهر فقط عند حدود خادم مؤكدة، بضغطة المستخدم فقط، ويحمل الرابط الأصلي الذي فشل تحليله، مع fallback لصفحة التثبيت والرابط محفوظ. التدقيق الحالي تحقق من الكود والاختبارات فعليًا محليًا؛ فتح التطبيق على جهاز أندرويد حقيقي NOT TESTED في هذه الجولة.

## B. Baseline Evidence
- `src/lib/handoff.ts`: `APP_HANDOFF_CODES`، `shouldOfferAppHandoff(code)`، `buildAppHandoffHref(url, isAndroid, origin)`.
- `src/App.tsx`: حالة `handoff {url, code}`، زر داخل رسالة خطأ التحليل، وزر «افتح الرابط في التطبيق» القائم يستخدم نفس `buildAppHandoffHref`.
- `src/lib/i18n.ts`: `continueInApp` و`continueInAppHint` بالعربية والإنجليزية.
- `public/install.js`: يعرض الرابط المعلّق (HTTPS فقط، عبر `textContent`) وزر إعادة فتح intent على أندرويد.
- `tests/phase04-05-handoff-early-warning.test.mjs`: 5 اختبارات handoff ضمن المجموعة.

## C. Initial State
التنفيذ كان موجودًا أصلًا من جولة سابقة (موثق في `docs/PHASE-04-WEBSITE-ANDROID-HANDOFF.md` بترقيم الخطة العشرية). هذه الجولة تدقيق تحقق محلي بترقيم Remaining Phases، لا إعادة تنفيذ.

## D. Identified Gaps
1. الزر مربوط بمسار خطأ التحليل فقط؛ أخطاء التنزيل/ZIP لا تعرضه، وكودا `storage` و`configuration_error` قد يظهران نادرًا في مسار التحليل.
2. سلوك intent/fallback على متصفحات أندرويد الحقيقية غير مؤكد هنا — اختبار جهاز مطلوب.
3. كود أندرويد (فلاتر VIEW/BROWSABLE في manifest) خارج نطاق هذا التدقيق ولم يُفحص هنا؛ الاعتماد على سياق المشروع السابق.

## E. Changes Made
لا تعديل كود. هذا التقرير فقط. لم يُوجد عيب مثبت صغير يستحق إصلاحًا مع اختبار في هذه الجولة.

## F. Test Results
- `npm test` كاملة: **184/184 PASS** (2026-12-18، محليًا).
- مجموعة مستهدفة (handoff + early-warning + dashboard early-warnings + FCM + push-state + alerts-center + notifications): **44/44 PASS**.
- تغطية handoff المثبتة بالاختبارات: القائمة المسموحة بالضبط (`region_restricted`، `storage`، `configuration_error`)؛ الرفض لكل أكواد المحتوى/الرابط/المصادقة الملتبسة وإعادة المحاولة والمجهول/المفقود؛ intent أندرويد يحفظ الرابط الأصلي كاملًا مع query وfallback تثبيت مشفّر؛ غير أندرويد وغير HTTPS إلى `/install?url=`؛ بوابة الكود في الواجهة وربط الزر بالرابط الفاشل نفسه ونصا AR/EN ولا تنقّل تلقائي.
- جهاز أندرويد حقيقي: NOT TESTED. نشر: لم يتم في هذه الجولة.

## G. Regression Assessment
لا تغيير كود، فلا انحدار من هذه الجولة. بالفحص: تعديل الرابط بعد الفشل يُخفي الزر (`normaliseUrl(urls[0]) === handoff.url`)، ومسح الرسالة أو تحليل جديد يمسح الحالة، والزر مخفي أثناء الانشغال (`!busy`).

## H. Security and Privacy Assessment
لا تحويل تلقائي أبدًا — رابط عادي بضغطة المستخدم. الحزمة ثابتة `com.vidoza.app` ولا تُبنى من مدخلات المستخدم؛ رابط غير HTTPS لا يتحول intent أبدًا (بما فيه `javascript:` — مختبر). الرابط الأصلي ينتقل فقط إلى التطبيق أو صفحة تثبيت الموقع نفسه. لا تخزين جديد ولا تتبع ولا أسرار. صفحة التثبيت تعرض الرابط المعلّق بـ`textContent` وتقبل HTTPS فقط.

## I. Owner Actions
1. اختبار جهاز أندرويد حقيقي: رابط مقيّد جغرافيًا يظهر الزر والضغط يفتح التطبيق بالرابط نفسه؛ وبدون التطبيق مثبّتًا يقع على صفحة التثبيت والرابط محفوظ ثم زر إعادة الفتح بعد التثبيت.
2. تأكد بصري من الزر في الوضعين العربي والإنجليزي.

## J. Remaining Risks
- اختلاف سلوك intent/fallback بين متصفحات أندرويد حتى اختبار الجهاز.
- التطبيق نفسه قد يفشل على نفس المحتوى لأسباب أخرى — النص صادق («ممكن ينجح») ولا يعد بالنجاح.
- أخطاء التنزيل الكبيرة (>500MB) أثناء التنزيل لا تعرض الزر حاليًا لأن الربط بمسار التحليل فقط.

## K. Acceptance Criteria
CTA اختياري بضغطة المستخدم فقط: PASS (كود+اختبارات). فقط لحدود خادم مؤكدة، أبدًا لغير صالح/خاص/محذوف/غير مدعوم/تسجيل دخول: PASS (اختبارات). حفظ الرابط الأصلي + fallback تثبيت: PASS (اختبارات). عربي/إنجليزي: PASS. مجموعة الموقع كاملة: PASS (184/184). جهاز حقيقي: NOT TESTED — بيد المالك.

## L. Final Phase Status
**VERIFIED LOCALLY — DEVICE TEST PENDING (OWNER)**. لا نشر ولا تعديل في هذه الجولة.

## M. Next Phase Recommendation
Phase 04 (early warning) مدققة في `docs/Vidoza-Extraction-Early-Warning-Audit.md`. أي توسيع للزر لمسار أخطاء التنزيل قرار منفصل بعد اختبار الجهاز.
