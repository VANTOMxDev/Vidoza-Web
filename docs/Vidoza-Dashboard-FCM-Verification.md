# Phase 05 (Remaining Phases) — Dashboard & FCM Verification
**التاريخ:** 2026-12-18. تدقيق محلي فقط في `~/workspace/vidoza-web` — لا نشر، لا إنتاج، لا قراءة/كتابة أسرار، لا إعلانات (خارج النطاق صراحة)، لا تعديل كود (لا عيب مثبت صغير وُجد). الداشبورد من جوه بكلمة سر المالك NOT TESTED، ووصول الإشعار على هاتف حقيقي NOT TESTED في هذه الجولة.

## A. Executive Summary
مسار «إشعار التطبيق» في الداشبورد + الإرسال الفوري FCM موجود ومحقق محليًا بالكود والاختبارات: حفظ الإعلان أولًا في D1، ثم دفع فوري اختياري عبر FCM HTTP v1 إلى topic واحد برسالة data-only عالية الأولوية، وفشل الدفع لا يلغي الحفظ أبدًا، والاستطلاع عند فتح التطبيق يبقى fallback. الداشبورد يعرض حالة «الإرسال الفوري مفعّل/مش مفعّل» قبل الإرسال من boolean فقط (`pushConfigured`) بلا أي سر. ما لم يُثبت هنا: جلسة داشبورد حقيقية، صلاحية السر الفعلي على الخادم، ووصول الإشعار لهاتف حقيقي بكل حالات التطبيق.

## B. Baseline Evidence
- `worker-api.js`: `validateAppAnnouncement` (عنوان ≤120، نص ≤500، رابط HTTPS فقط عبر `cleanUrl`)، `readAppAnnouncement`/`publicAppAnnouncement`، قسم FCM (`FCM_TOPIC = 'vidoza_announcements'`، `parseServiceAccount`، `serviceAccountJwt` RS256، `buildFcmMessage`، `sendFcmAnnouncement`)، ومسارا `/api/admin/app-announcement` GET/POST و`/api/app-announcement` العام.
- `public/admin.html`: تبويب «إشعار التطبيق» بحقول العنوان/النص/الرابط، معاينة، `#app-ann-state` و`#app-ann-push-state`، زرا «إرسال الإشعار» و«حفظ التفعيل/الإيقاف».
- `public/admin.js`: `loadAppAnnouncement`/`renderPushState`/`postAppAnnouncement` — رسائل نتيجة صادقة لثلاث حالات (فوري نجح / مش مفعّل / فشل والحفظ باقٍ).
- `public/_worker.js` متزامن مع `worker-api.js` (الفرق ذيل الأمان/التصدير فقط) ويحمل كود FCM.
- الاختبارات: `tests/fcm-push.test.mjs` (4) + `tests/dashboard-push-state.test.mjs` (1)، بمفاتيح وهمية وfetch محقون فقط.
- فحص أسرار محلي: اسم المتغير `FCM_SERVICE_ACCOUNT_JSON` يظهر كمرجع `env.` فقط في المصدر؛ لا مادة مفتاح خاصة في `src`/`public`/`worker-api.js` (الظهور الوحيد لسلسلة BEGIN PRIVATE KEY هو فحص الشكل داخل `parseServiceAccount`).

## C. Initial State
التنفيذ كان موجودًا أصلًا (FCM رُبط ونُشر سابقًا بموافقة المالك حسب سياق المشروع، والتطبيق vc57 يحمل FCM). هذه الجولة تدقيق تحقق محلي بترقيم Remaining Phases فقط: لا دخول داشبورد، لا إرسال إشعار، لا لمس سر الخادم، لا نشر.

## D. Identified Gaps
1. الداشبورد من جوه (تبويب الإشعار وباقي التبويبات) NOT TESTED هنا — حكم المالك بجلسة حقيقية.
2. `pushConfigured=true` يثبت شكل السر فقط (project_id/client_email/وجود مفتاح)؛ لا يثبت أن المفتاح صالح ولا أن للحساب صلاحية الإرسال لمشروع Firebase الفعلي — يثبت ذلك إرسال حقيقي ناجح فقط.
3. وصول الهاتف الحقيقي (مفتوح/خلفية/مقفول، إذن إشعارات، قيود بطارية، Force Stop) NOT TESTED هنا.
4. لا إعادة محاولة تلقائية عند فشل OAuth/FCM؛ الفشل يُبلَّغ في رد الإرسال والحفظ والاستطلاع يبقيان.
5. البث topic واحد لكل المستخدمين: لا استهداف ولا إيصالات وصول لكل جهاز، و`messageId` يعود في رد الأدمن فقط ولا تعرضه الواجهة.

## E. Changes Made
لا تعديل كود. هذا التقرير فقط. لم يُوجد عيب مثبت صغير يستحق إصلاحًا مع اختبار في هذه الجولة.

## F. Test Results
- `npm test` كاملة: **184/184 PASS** (2026-12-18، محليًا).
- مجموعة مستهدفة (handoff + early-warning + dashboard early-warnings + FCM + push-state + alerts-center + notifications): **44/44 PASS**.
- مثبت بالاختبارات: رسالة FCM data-only بلا `notification`، أولوية HIGH، topic ثابت، وحمولة id/title/text/url/updatedAt كنصوص؛ `parseServiceAccount` يرفض الغائب/غير JSON/الناقص ويقبل الشكل السليم؛ غير المهيأ يعيد `{configured:false, ok:false}` ولا يرمي أبدًا؛ توقيع JWT RS256 بمفتاح وهمي + OAuth + إرسال FCM عبر fetch محقون (نداءان، scope رسائل Firebase، لا مادة مفتاح في جسم OAuth)؛ الداشبورد يعرض حالة التهيئة قبل الإرسال من `data.pushConfigured`.
- إرسال حقيقي/هاتف حقيقي/داشبورد من جوه: NOT TESTED. لا سر قُرئ أو كُتب.

## G. Regression Assessment
لا تغيير كود في هذه الجولة. بالفحص: «إرسال الإشعار» يسكّ id جديدًا فيظهر حتى لمن أغلق السابق، والتفعيل/الإيقاف العادي يحفظ id ووقت الإرسال؛ الإيقاف يعمل حتى بحقول فارغة (رجوع للمحفوظ)؛ الحفظ يسبق الدفع وفشل الدفع لا يلغيه؛ الرد يحمل `push {configured, ok}` والواجهة تفرّق الحالات الثلاث بنص صادق.

## H. Security and Privacy Assessment
GET الإداري يتطلب جلسة (`requireSession`، 401 بدونها) ويعيد `pushConfigured` boolean + CSRF فقط؛ POST عبر `requireAdmin` (جلسة + CSRF بتوقيت ثابت). السر يبقى في `env.FCM_SERVICE_ACCOUNT_JSON` المشفر على الخادم ولا يظهر في المصدر/الواجهة/الردود؛ أخطاء FCM تعود أكواد حالة فقط (`oauth_<status>`/`fcm_<status>`/`fcm_exception`) بلا تفاصيل حساسة. التحقق: عنوان/نص بحدود طول، رابط HTTPS فقط، جسم طلب ≤16KB. المسار العام `/api/app-announcement` يعيد الإعلان المفعّل فقط أو `{enabled:false}` ومحروس بمعدل طلبات. لا بيانات مستخدمين في رسالة topic.

## I. Owner Actions
1. فتح الداشبورد بجلسة حقيقية: مراجعة تبويب «إشعار التطبيق» وحالة الإرسال الفوري الظاهرة قبل الإرسال.
2. اختبار هاتف حقيقي بإرسال تجريبي: التطبيق مفتوح/في الخلفية/مقفول (مش Force Stop)، مع إذن الإشعارات مفعّلًا، والتأكد أن الإغلاق ثم إرسال جديد يعيد الإظهار.
3. إن ظهر «مش مفعّل» أو فشل فوري: السر/صلاحية Firebase على الخادم هي نقطة الفحص، والإشعار يظل يظهر عند فتح التطبيق.

## J. Remaining Risks
- شكل سر سليم مع مفتاح ملغي/صلاحية ناقصة لا ينكشف إلا عند إرسال حقيقي.
- قيود أندرويد (إذن إشعارات، بطارية، Force Stop) قد تؤخر/تمنع الوصول رغم نجاح FCM.
- كاش توكن OAuth في ذاكرة الـisolate فقط؛ تجديده قبل الانتهاء بـ60 ثانية موجود، وفشل التجديد يُبلَّغ بلا إعادة محاولة.
- TTL الرسالة 24 ساعة: جهاز غائب أطول من ذلك يعتمد على استطلاع فتح التطبيق.

## K. Acceptance Criteria
حفظ قبل دفع وفشل دفع لا يلغي الحفظ: PASS (كود). رسالة data-only HIGH topic + dedupe بنفس id: PASS (اختبارات). حالة تهيئة قبل الإرسال بلا سر: PASS (كود+اختبار). حماية جلسة/CSRF وتحقق مدخلات: PASS (فحص مصدر). لا أسرار في المصدر: PASS (فحص محلي). مجموعة الموقع كاملة: PASS (184/184). داشبورد من جوه ووصول هاتف حقيقي وصلاحية سر فعلي: NOT TESTED — بيد المالك.

## L. Final Phase Status
**VERIFIED LOCALLY — DASHBOARD-INSIDE & REAL-DEVICE PUSH PENDING (OWNER)**. الإعلانات خارج نطاق هذه المرحلة ولم تُلمس. لا نشر ولا تعديل في هذه الجولة.

## M. Next Phase Recommendation
إغلاق المرحلة نهائيًا يكون باختبار المالك: جلسة داشبورد + إرسال تجريبي لهاتف حقيقي بكل الحالات. أي إعادة محاولة تلقائية أو استهداف أجهزة قرار منفصل لاحق.
