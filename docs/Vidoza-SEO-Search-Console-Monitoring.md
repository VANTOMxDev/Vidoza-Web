# Phase 08 — SEO / Search Console Monitoring (Remaining Phases)
**التاريخ:** 2026-12-18. محلي فقط — لا دخول Search Console في هذه الجولة، لا نشر، لا دومين (مؤجل بقرار المالك)، لا وعود ترتيب/ظهور.

## A. Executive Summary
ملفات SEO المحلية سليمة ومتسقة بالكامل (sitemap/robots/canonical/hreflang/schema/عناوين فريدة)، واختبارات SEO ضمن **184/184 PASS**. حالة Google المعروفة بتاريخ 2026-12-18 (لم تُعاد قراءتها هنا): الصفحة الرئيسية مفهرسة، وsitemap أُعيد إرساله وما زال «Couldn't fetch»، واسم الموقع الظاهر «Cloudflare» بدل Vidoza — حالتان من جهة Google لا عطل مصدر مثبت. هذه الوثيقة تثبّت خطة مراقبة دورية بعتبات تصعيد واضحة بدل تغييرات كود غير مبررة.

## B. Baseline Evidence
- محلي اليوم: `public/sitemap.xml`، `public/robots.txt`، `index.html` + `public/*.html`، ملف تحقق Google `public/google9f88f1c849061b17.html` موجود.
- تقارير سابقة: `docs/PHASE-5D-STAGE7-SEO-SEARCHCONSOLE.md`، `docs/PHASE-09-SEARCH-CONSOLE-SEO.md` (ترقيم خطة العشر؛ هذه مخرَج Phase 08 من Remaining Phases).
- أدلة Google المعروفة 2026-12-18: رئيسية مفهرسة، نقرة واحدة/5 ظهور/متوسط موضع 2.8 بلا استعلامات ظاهرة، sitemap ‏12 رابطًا أُعيد إرساله وبقي Couldn't fetch، الاسم الظاهر Cloudflare.

## C. Initial State
12 صفحة قابلة للفهرسة: رئيسية + 8 أدلة منصات + privacy/terms/status. صفحة `/install` خارج sitemap عمدًا (`noindex, nofollow`، بلا canonical/وصف — متسق مع قصدها). الدومين المخصص مؤجل بقرار المالك ولا يُعاد طرحه هنا.

## D. Identified Gaps
1. «Couldn't fetch» للـsitemap في Search Console رغم سلامته محليًا — **BLOCKED خارجي** (جهة Google).
2. اسم الموقع «Cloudflare» في النتائج رغم `og:site_name=Vidoza` و`WebSite.name=Vidoza` — تحكم محدود على نطاق فرعي pages.dev؛ **BLOCKED خارجي**.
3. لا استعلامات ظاهرة وبيانات ظهور ضئيلة بعد — وتيرة Google الطبيعية لموقع حديث، لا إجراء مصدر.

## E. Changes Made
لا تعديل مصدر. لا صفحات doorway ولا حشو كلمات أُضيف. هذه الوثيقة (خطة المراقبة) فقط.

## F. Test Results
فحص محلي آلي اليوم:
- sitemap: **12 `<loc>`**، **36 hreflang** (ar/en/x-default × 12)، `lastmod` ‏2026-12-18 لكلها، whats-new غائب.
- robots: `Allow: /` مع حجب `/admin` و`/api/admin/` فقط + سطر Sitemap الصحيح.
- **12 صفحة** بـself-canonical مطلق مطابق لروابط sitemap، و3 hreflang لكل صفحة، و`og:site_name=Vidoza` فيها كلها.
- عناوين فريدة 13/13 (بما فيها install) ثنائية اللغة، ووصف meta في الصفحات الـ12 القابلة للفهرسة.
- schema: الرئيسية WebSite+Organization+WebApplication+FAQPage **بلا تقييمات مزيفة** (لا `aggregateRating` في أي صفحة)، والأدلة WebPage+BreadcrumbList+FAQPage — JSON-LD واحد بكل صفحة من الـ12.
- `npm test`: **184/184 PASS** منها مجموعة SEO (تفرد عناوين/أوصاف، hreflang الـ12، 404 whats-new الثابت، تطابق FAQ schema مع المرئي، تطابق افتراضيات worker مع رؤوس الصفحات).
- Google حيًا / Search Console: **NOT TESTED** في هذه الجولة المحلية — الحالة أعلاه من أدلة 2026-12-18 المعروفة.

## G. Regression Assessment
لا أثر؛ فحص قراءة فقط.

## H. Security and Privacy Assessment
robots يحجب الأدمن وواجهاته فقط ولا يكشف شيئًا؛ لا بيانات مستخدم في ملفات SEO؛ ملف التحقق عام بطبيعته. لا أسرار في هذه الوثيقة.

## I. Owner Actions — خطة المراقبة
1. **إيقاع:** إعادة فحص Search Console بعد أيام من آخر إرسال، ثم أسبوعيًا حتى تستقر الحالة، ثم شهريًا.
2. **في كل فحص سجّل:** حالة جلب sitemap، عدد الصفحات المفهرسة من 12، اسم الموقع الظاهر، النقرات/الظهور/الموضع، وأي استعلامات جديدة.
3. **عتبات تصعيد:** إن بقي Couldn't fetch بعد فحصين متتاليين ⇒ إعادة إرسال واحدة + فحص رابط sitemap بـURL Inspection؛ إن ظهرت أخطاء فهرسة جديدة (5xx/محجوب بـrobots) ⇒ تحقيق مصدر فوري؛ إن بقي الاسم Cloudflare أسابيع ⇒ لا إجراء كود (قرار دومين منفصل للمالك وحده).
4. لا تغيير عناوين/أوصاف جماعي دون بيانات استعلامات حقيقية — التخمين يضر أكثر مما ينفع.

## J. Remaining Risks
استمرار Couldn't fetch يؤخر اكتشاف الأدلة رغم فهرسة الرئيسية؛ بقاء اسم Cloudflare يضعف الهوية في النتائج؛ لا ضمان ترتيب أو ظهور لأي بحث مهما سلمت الملفات.

## K. Acceptance Criteria
- sitemap/robots/canonical/hreflang/schema/عناوين محليًا: **PASS**.
- خطة مراقبة بعتبات تصعيد مكتوبة: **PASS**.
- جلب sitemap عند Google + اسم موقع Vidoza: **BLOCKED خارجي** (حالة معروفة، لم تُعاد قراءتها هنا).
- فهرسة الأدلة الـ11 الباقية: **NOT TESTED** هنا.

## L. Final Phase Status
**PARTIAL — SEO محلي PASS + خطة مراقبة جاهزة؛ حالتا Google BLOCKED خارجيًا بانتظار الوقت/إعادة فحص المالك.**

## M. Next Phase Recommendation
لا تغيير كود SEO مبرر حاليًا؛ إعادة فحص Search Console وفق الإيقاع أعلاه، وأي خطوة دومين بقرار مالك منفصل.
