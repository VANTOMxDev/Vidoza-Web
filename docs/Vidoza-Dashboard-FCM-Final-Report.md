# Vidoza — Phase 05 Final: Dashboard & FCM Audit
**التاريخ:** 2026-12-18 (Africa/Cairo). **النطاق:** تدقيق محلي فقط في `~/workspace/vidoza-web`.
**لم يتم:** نشر، دخول داشبورد بكلمة سر المالك، إرسال إشعار حقيقي، قراءة/كتابة أي سر، إعلانات (خارج النطاق صراحة ولم تُلمس)، تعديل كود في هذه المرحلة (التعديل الوحيد في هذه الجولة هو إصلاح حارس البيئة الموثق في تقرير D1، وهو يمس كتابات الأدمن عمومًا).
**تقرير سابق قُرئ:** `docs/Vidoza-Dashboard-FCM-Verification.md` + `docs/Vidoza-Remaining-Phases-Master-Report.md`.

## 1. الخلاصة الصادقة
مسار «إشعار التطبيق» + الدفع الفوري FCM موجود ومحقق محليًا بالكود والاختبارات: الحفظ في D1 أولًا، ثم دفع اختياري، وفشل الدفع لا يلغي الحفظ أبدًا، واستطلاع التطبيق عند الفتح fallback قائم. الداشبورد يعرض حالة التهيئة قبل الإرسال من boolean فقط بلا أي سر. **غير مثبت هنا:** جلسة داشبورد حقيقية من جوه، صلاحية سر الخادم الفعلي، ووصول الإشعار لهاتف حقيقي. لا عيب صغير مثبت وُجد في مسار FCM يستحق تعديل كود في هذه الجولة.

## 2. أدلة الكود (فحص مباشر اليوم)
- `worker-api.js`:
  - `validateAppAnnouncement`: عنوان ≤120، نص ≤500، رابط عبر `cleanUrl` (HTTPS فقط)، ورفض عنوان+نص فارغين.
  - `GET /api/admin/app-announcement`: يتطلب جلسة (`requireSession`، 401 بدونها) ويعيد `pushConfigured` boolean + CSRF فقط — لا مادة سر.
  - `POST /api/admin/app-announcement`: عبر `requireAdmin` (جلسة + CSRF بتوقيت ثابت)، جسم ≤16KB؛ «إرسال» يسكّ id جديدًا (يظهر حتى لمن أغلق السابق) والتفعيل/الإيقاف يحفظ id ووقت الإرسال؛ الإيقاف يعمل حتى بحقول فارغة (رجوع للمحفوظ)؛ **`storePut` يسبق الدفع دائمًا** وفشل الدفع لا يلغيه؛ الرد يحمل `push {configured, ok}`.
  - FCM: `FCM_TOPIC='vidoza_announcements'`، رسالة data-only (بلا `notification`) بأولوية HIGH وTTL 86400s وحمولة id/title/text/url/updatedAt كنصوص؛ `parseServiceAccount` يتحقق من الشكل فقط (project_id/client_email/وجود مفتاح)؛ JWT RS256 + OAuth scope رسائل Firebase؛ أخطاء تعود أكواد حالة فقط (`oauth_<status>`/`fcm_<status>`/`fcm_exception`) بلا تفاصيل حساسة؛ غير المهيأ يعيد `{configured:false, ok:false}` ولا يرمي أبدًا.
  - المسار العام `GET /api/app-announcement`: يعيد الإعلان المفعّل فقط أو `{enabled:false}`، محروس بمعدل طلبات، بلا بيانات مستخدمين.
- `public/admin.html`/`public/admin.js`: تبويب «إشعار التطبيق» (حقول + معاينة بـ textContent + `#app-ann-push-state` + زرا إرسال/حفظ)؛ `renderPushState(data.pushConfigured === true)` قبل الإرسال؛ رسائل نتيجة تفرّق ثلاث حالات (فوري نجح / مش مفعّل / فشل والحفظ باقٍ).
- مزامنة: `public/_worker.js` = `dist/_worker.js` (cmp) ويحمل كود FCM؛ اسم `FCM_SERVICE_ACCOUNT_JSON` يظهر كمرجع `env.` فقط في المصدر (فحص grep اليوم) — لا مادة مفتاح في `src`/`public`/`worker-api.js` (ظهور `BEGIN PRIVATE KEY` الوحيد هو فحص الشكل + مفاتيح وهمية في الاختبارات).

## 3. اختبارات فعلية اليوم
- مجموعة مستهدفة (fcm-push + dashboard-push-state + alerts-center + notifications + early-warnings-dashboard + phase04-05-handoff): **44/44 PASS**.
- المجموعة الكاملة `npm test`: **184/184 PASS** (قبل إصلاح حارس البيئة وبعده).
- مثبت بالاختبارات (مفاتيح وهمية وfetch محقون فقط): رسالة data-only HIGH topic ثابت؛ رفض service account الغائب/غير JSON/الناقص وقبول الشكل السليم؛ غير المهيأ لا يرمي؛ توقيع JWT + OAuth + إرسال عبر fetch محقون بلا مادة مفتاح في جسم OAuth؛ عرض حالة التهيئة قبل الإرسال.
- داشبورد من جوه / إرسال حقيقي / هاتف حقيقي: **NOT TESTED** في هذه الجولة.

## 4. فجوات ومخاطر متبقية
1. `pushConfigured=true` يثبت شكل السر فقط — لا يثبت صلاحية المفتاح ولا إذن الإرسال لمشروع Firebase الفعلي؛ يثبت ذلك إرسال حقيقي ناجح فقط.
2. وصول الهاتف (مفتوح/خلفية/مقفول، إذن إشعارات، قيود بطارية، Force Stop) عند المالك.
3. لا إعادة محاولة تلقائية عند فشل OAuth/FCM ولا timeout صريح على نداءي OAuth/FCM (قد يطيل رد الداشبورد عند تعليق الشبكة؛ الحفظ سابق للدفع فلا فقدان) — تحسين مقترح لاحق بقرار منفصل، لم يُنفذ هنا.
4. كاش توكن OAuth في ذاكرة الـisolate غير مربوط بهوية حساب الخدمة — تدوير السر لحساب/مشروع مختلف داخل نفس الـisolate قد يستخدم توكنًا قديمًا حتى انتهائه (يُبلَّغ كفشل دفع، والحفظ والاستطلاع باقيان).
5. بث topic واحد لكل المستخدمين: لا استهداف ولا إيصالات وصول لكل جهاز؛ `messageId` في رد الأدمن فقط ولا تعرضه الواجهة. TTL 24 ساعة ثم الاعتماد على استطلاع الفتح.

## 5. خطوات المالك للإغلاق
1. فتح الداشبورد بجلسة حقيقية ومراجعة تبويب «إشعار التطبيق» وحالة الإرسال الفوري قبل الإرسال.
2. إرسال تجريبي لهاتف حقيقي: التطبيق مفتوح/خلفية/مقفول (مش Force Stop) مع إذن الإشعارات، والتأكد أن إرسالًا جديدًا بعد الإغلاق يعيد الإظهار بلا تكرار.
3. إن ظهر «مش مفعّل» أو فشل فوري: نقطة الفحص سر/صلاحية Firebase على الخادم، والإشعار يظل يظهر عند فتح التطبيق.

## 6. الحالة النهائية
**VERIFIED LOCALLY — DASHBOARD-INSIDE & REAL-DEVICE PUSH PENDING (OWNER).** لا نشر ولا تعديل كود FCM في هذه الجولة؛ الإعلانات لم تُلمس.

Update 2026-12-18 23:23 EET: dashboard outside check — /admin 200, /api/admin/content|alerts|stats 401 unauthenticated, /status 200, /whats-new 404. Inside-dashboard with owner password: NOT TESTED (password not requested/entered).

Update 2026-12-18 23:33 EET — OWNER DASHBOARD-INSIDE VERIFICATION: owner sent the inside-dashboard diagnostics output; all sections healthy. App notification enabled and appearing in the app, last sent 18/12/2026 18:45. D1 connected and working (20 saved keys, 22 stats rows, 62 changelog entries, 531ms check). Saved site content healthy (announcement bar off, FAQ 8, backups 10). App notification enabled («تحديث جديد للتطبيق 🎉»). Maintenance off. SEO: no edits, default titles. All 8 platforms working on both website and app (Instagram, Facebook, X, Pinterest, Threads, TikTok, YouTube, Snapchat). No active failure alerts (consecutive-failure threshold 5). Admin security: password stored encrypted PBKDF2 x100000, upgrade to x600000 scheduled automatically on logout + fresh login (current open session does not trigger it — owner logout/login still needed for the upgrade), 1 open session, 0 failed login attempts in last 24h. Site pages/files all 200 (/, /admin, /status, /privacy, /terms, /sw.js, /site.webmanifest, /sitemap.xml). Latest-app button points to Vidoza-v1.0-vc58.apk (latest GitHub release). Dashboard-inside is therefore owner-verified for diagnostics; PBKDF2 600k upgrade remains pending owner logout/login.

Update late 2026-12-18 — PBKDF2 x600000: owner logout/login + cache clear did not upgrade. Root cause was the Cloudflare Workers 100,000-iteration deriveBits cap silently failing the login rehash. Fixed by chaining 6 x 100,000 PBKDF2 rounds in pbkdf2Hex (legacy hashes unchanged), tests 188/188, published live deployment 4c9d079d, live checks pass. Owner: one more logout/login, diagnostics should show x600000.
