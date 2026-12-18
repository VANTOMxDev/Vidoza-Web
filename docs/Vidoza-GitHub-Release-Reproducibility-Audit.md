# Phase 07 — GitHub Release Reproducibility Audit (Remaining Phases)
**التاريخ:** 2026-12-18. محلي فقط — لا نشر إصدار، لا دفع GitHub، لا إعادة تنظيم مستودع، لا أسرار/مفاتيح، لا رفع أصل مرخّص. حالة GitHub عن بُعد **NOT TESTED** في هذه الجولة المحلية.

## A. Executive Summary
أحدث إصدار محلي موثق هو **vc57**: بصمتا APK وZIP المصدر على القرص مطابقتان حرفيًا للموثق، وملاحظات الإصدار AR/EN تحمل SHA-256 في القسمين، وZIP المصدر نظيف من أسماء ملفات الأسرار. معيار إعادة الإنتاج مكتوب أصلًا في `docs/RELEASE-REPRODUCIBILITY.md`. الفجوتان: (1) سطر في BUILD_NOTES ما زال يقول إن نشر vc57 «pending» — توثيق محلي متأخر عن الواقع المعلن؛ (2) إعادة بناء نظيفة من نسخة GitHub وحدها **NOT TESTED** (الشجرة المحلية ليست مستودع Git أصلًا، والثنائيات المرخّصة خارج GitHub عمدًا).

## B. Baseline Evidence
- `~/workspace/instasave-fixed/Vidoza-v1.0-vc57.apk` + `Vidoza-vc57-source.zip` على القرص.
- `~/workspace/instasave-fixed/BUILD_NOTES.md` قسم vc57 (سطر 3515 وما بعده).
- `~/workspace/instasave-fixed/github-release/RELEASE_NOTES_v1.0-vc57.md` (AR/EN).
- `docs/RELEASE-REPRODUCIBILITY.md` (المعيار)، `RELEASE_CHECKLIST.md`، `package.json`/`package-lock.json`، `public/fonts/`، `public/lame.min.js` + `public/lame-LICENSE.txt`.

## C. Initial State
الممارسة الفعلية سليمة وموثقة: بصمة SHA-256 + حجم بالبايت في BUILD_NOTES وملاحظات الإصدار، مصدر ZIP منقّى من الأسرار، توقيع v1+v2+v3 بنفس الشهادة (موثق)، وفحص أسرار قبل أي رفع. الثنائيات (خطوط/أيقونات) حية على الموقع ولا تُرفع لـGitHub — قيد معروف وموثق في المعيار.

## D. Identified Gaps
1. **توثيق متأخر:** BUILD_NOTES سطر 3520 ما زال يقول «GitHub Release v1.0-vc57 Latest publish pending» بينما النشر أُعلن منجزًا في نفس اليوم — السطر يحتاج تحديثًا في دفعة توثيق لاحقة (لم يُعدَّل هنا: خارج نطاق تقرير محلي، ولا تحقق عن بُعد في هذه الجولة).
2. **لا بناء نظيف من GitHub:** الشجرة المحلية `~/workspace/vidoza-web` ليست مستودع Git (`git rev-parse` يفشل)؛ إعادة الإنتاج من نسخة GitHub نظيفة ومقارنة الناتج **NOT TESTED**.
3. **ثنائيات خارج GitHub:** إعادة بناء الموقع من GitHub وحده لا تستعيد الخطوط (Tajawal ×10 + Fort Avenue subset) والأيقونات بصيغتها الحالية — فقدان النسخة المحلية/الحية يعني فقدانها؛ التخفيف نسخة احتياطية عند المالك.
4. ترخيص Fort Avenue شخصي/غير تجاري (subset حرف V): لا يُرفع ولا يُعاد توزيعه؛ أي إعادة إنتاج عامة تحتاج بديلًا مرخّصًا أو إذنًا.

## E. Changes Made
لا تعديل كود ولا توثيق قائم. هذه الوثيقة فقط.

## F. Test Results
تحقق قراءة فقط على القرص اليوم:
- `Vidoza-v1.0-vc57.apk`: ‏3,268,016 بايت، SHA-256 `8de63dac0d774bae51f48d38cce4c3ddd9ff3b531640b9f2393c75ea9f585920` — **مطابق** لـBUILD_NOTES ولملاحظات الإصدار AR وEN (سطرا SHA-256، واحد بكل قسم).
- `Vidoza-vc57-source.zip`: ‏1,602,274 بايت، 266 مدخلًا، SHA-256 `f08a185201fabea8fc65f45fb4c24b0efee4754f21a1f3ef404fb529fab0b441` — **مطابق** لـBUILD_NOTES.
- فحص أسماء مداخل ZIP: لا `google-services.json` ولا service-account ولا keystore/JKS ولا `.env` — **نظيف**.
- بيئة محلية: Node v24.22.1 / npm 10.9.4؛ `package-lock.json` موجود (90,982 بايت) ⇒ `npm ci` قابل للتكرار من القفل؛ اعتماديات معلنة: React 18.3.1، Vite 5.4.x، TS 5.5.3، Tailwind 3.4.10.
- `npm test` محليًا: **184/184 PASS**.
- أصول مرخّصة محليًا: خطوط Tajawal (OFL) + Fort Avenue subset + `lame-LICENSE.txt` بجانب `lame.min.js` — موثقة في المعيار.
- بناء نظيف من GitHub / مطابقة أصول الإصدار عن بُعد / حالة Latest: **NOT TESTED** (محلي فقط بأمر المهمة).

## G. Regression Assessment
لا أثر؛ فحص قراءة فقط.

## H. Security and Privacy Assessment
لا أسرار في أي ملف فُحص أو كُتب؛ البصمات والحجوم بيانات تحقق علنية أصلًا في ملاحظات الإصدار. المعيار يفرض فحص أسرار قبل كل رفع ويمنع رفع الأصل المرخّص — ملتزم به في vc57 بحسب فحص ZIP.

## I. Owner Actions
1. عند دفعة التوثيق التالية: تحديث سطر BUILD_NOTES 3520 ليعكس حالة نشر vc57 الفعلية (بعد تأكيدها من GitHub).
2. نسخة احتياطية خاصة من ثنائيات الموقع (خطوط/أيقونات) خارج الشجرة المحلية.
3. عند الإصدار القادم: اعتماد قائمة تحقق `RELEASE-REPRODUCIBILITY.md` والموافقة الصريحة على النشر كالمعتاد.

## J. Remaining Risks
- التزام المعيار مستقبلًا يعتمد على تطبيقه كل إصدار؛ الاختبارات تثبّت الوثيقة لا الالتزام البشري.
- دون بناء نظيف مجرّب، تبقى إعادة الإنتاج من GitHub وحده ادّعاءً غير مختبر — خاصة مع الثنائيات خارج المستودع.
- توثيق متأخر (سطر pending) قد يضلّل أي مراجعة لاحقة إن لم يُحدَّث.

## K. Acceptance Criteria
- بصمات vc57 على القرص مطابقة للموثق AR/EN: **PASS**.
- ZIP مصدر نظيف من أسماء الأسرار: **PASS**.
- معيار مكتوب (بصمة/مصدر حقيقة/ترخيص/اعتماديات/قائمة تحقق): **PASS**.
- بلا نشر/دفع/رفع مرخّص في هذه الجولة: **PASS**.
- بناء نظيف من GitHub + حالة الإصدار عن بُعد: **NOT TESTED**.

## L. Final Phase Status
**PARTIAL — تحقق محلي PASS (بصمات/نظافة/معيار)، إعادة إنتاج من GitHub نظيفة وحالة عن بُعد NOT TESTED، وسطر توثيق متأخر يحتاج تحديثًا.**

## M. Next Phase Recommendation
بموافقة منفصلة لاحقًا: تحقق قراءة فقط من أصول إصدار vc57 على GitHub ومطابقتها للبصمات المحلية + تحديث سطر BUILD_NOTES؛ وبناء نظيف تجريبي من نسخة مستودع في مجلد مؤقت دون نشر.
