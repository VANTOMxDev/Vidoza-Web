# Phase 01 — Vidoza vc57 Real-Device Validation Audit
**التاريخ:** 2026-12-18. محلي فقط — لا إنتاج/نشر/أسرار، وsigning-key مستبعد تمامًا (لا قراءة مفتاح ولا نسخ ولا تدريب). لم يُوجد ملف مواصفة «Remaining Phases» محليًا؛ اتُّبعت أقسام A–M المعتمدة في تقارير المراحل السابقة (`docs/PHASE-03-D1-BACKUP-RECOVERY.md`).

## A. Executive Summary
الـAPK المحلي vc57 سليم البنية والتوقيع والهوية ومطابق للبصمة الموثقة، وكود FCM واختباراته المحلية ناجحة. لكن **التحقق على جهاز حقيقي لم يتم بعد** — إرسال الداشبورد والتطبيق مفتوح/خلفية/مغلق ينتظر اختبار المالك على هاتفه. الحالة: **PARTIAL — محلي PASS، جهاز حقيقي NOT TESTED / OWNER**.

## B. Baseline Evidence
- `~/workspace/instasave-fixed/Vidoza-v1.0-vc57.apk` و`Vidoza-vc57-source.zip` (فحص فعلي اليوم).
- `~/workspace/instasave-fixed/BUILD_NOTES.md` قسم vc57: اختبارات 423/423، توقيع 13/13، بصمة موثقة.
- مصدر `app/app/src/main/java/com/example/data/push/` (`VidozaMessagingService.kt`، `PushAnnouncement.kt`، `PushNotifier.kt`) و`PushAnnouncementTest.kt`.
- مقارنة vc56 المحلي (`Vidoza-v1.0-vc56.apk`) للهوية/الشهادة.

## C. Initial State
vc57 = FCM إعلانات داشبورد فورية (topic `vidoza_announcements`، رسالة data عالية الأولوية، dedupe برقم إشعار ثابت من announcement id، فحص فتح التطبيق vc43 يبقى fallback). منشور كـGitHub Release Latest حسب السجل؛ اختبار الهاتف لم يُسجَّل بعد.

## D. Identified Gaps
1. جهاز حقيقي: التثبيت فوق vc56 مع حفظ البيانات، قبول إشعارات، وصول فوري مفتوح/خلفية/مغلق (لا Force Stop)، عدم تكرار الإشعار — كلها NOT TESTED.
2. سلوك OEM/بطارية (تقييد خلفية) وAndroid 13+ إذن `POST_NOTIFICATIONS` على جهاز فعلي: غير مختبر.
3. لا يوجد جهاز/محاكي قابل للتشغيل في هذه البيئة للتحقق التفاعلي — الفحص هنا بنيوي/مصدري فقط.
4. ملاحظة توثيقية: `apksigner verify` الافتراضي (minSdk 26) يطبع `v1=false` رغم وجود توقيع JAR؛ الصحيح `--min-sdk-version 21` ويعطي v1/v2/v3=true (موثق في `sign-v123.sh`). ليست عيبًا في الـAPK.

## E. Changes Made
لا تعديل كود. هذا التقرير فقط. صفر نشر/إنتاج/أسرار/signing-key.

## F. Test Results (أُعيدت اليوم محليًا)
- `sha256sum Vidoza-v1.0-vc57.apk` = `8de63dac0d774bae51f48d38cce4c3ddd9ff3b531640b9f2393c75ea9f585920` — مطابقة للموثق؛ الحجم 3,268,016 B.
- `sha256sum Vidoza-vc57-source.zip` = `f08a185201fabea8fc65f45fb4c24b0efee4754f21a1f3ef404fb529fab0b441`؛ 266 ملفًا؛ صفر `google-services`/keystore/service-account/`.env` داخل الـZIP (فحص أسماء فقط).
- `aapt2 dump badging`: `com.vidoza.app`، versionCode 57، versionName 1.0، minSdk 26، targetSdk 36، compileSdk 36، label `Vidoza`.
- أذونات: INTERNET، ACCESS_NETWORK_STATE، POST_NOTIFICATIONS، FOREGROUND_SERVICE(+DATA_SYNC/MEDIA_PLAYBACK)، WRITE_EXTERNAL_STORAGE (maxSdk 28)، WAKE_LOCK، RECEIVE_BOOT_COMPLETED، ACCESS_WIFI_STATE، SYSTEM_ALERT_WINDOW، `com.google.android.c2dm.permission.RECEIVE`.
- Manifest: `allowBackup=false`، `usesCleartextTraffic=false`، networkSecurityConfig موجود، `VidozaMessagingService`/`FirebaseMessagingService` مع `com.google.firebase.MESSAGING_EVENT` وexported=false للخدمة.
- `sign-v123.sh --verify-only` (تحقق فقط، بلا مفتاح): `SCHEMES_OK v1=true v2=true v3=true`، موقّع واحد، `CERT_OK 4735bd43…ca92`، `ZIPALIGN_OK`، rc=0. شهادة vc56 المحلي مطابقة البصمة نفسها → التثبيت فوقه مصمم لحفظ البيانات (نفس package/cert، لا تغيير مخطط حسب BUILD_NOTES).
- Android مستهدف: `:app:testDebugUnitTest --offline --tests com.example.PushAnnouncementTest` = **5/5 PASS** (محاولة أولى فشلت بقفل journal-cache لعملية Gradle أخرى، أُعيدت ونجحت BUILD SUCCESSFUL).
- موقع: `npm test` = **184/184 PASS** (يشمل اختبارات FCM push وحالة الداشبورد).
- موثق سابقًا ولم يُعَد كاملًا اليوم: وحدة أندرويد غير الحية 423/423 واختبارات سكربت التوقيع 13/13 عند البناء.

## G. Regression Assessment
لا أثر؛ لا تغيير كود/إعدادات. vc57 يضيف FCM فقط فوق vc56 بنفس الهوية.

## H. Security and Privacy Assessment
لا token يُخزَّن أو يُسجَّل (topic broadcast فقط)، روابط الإشعار تمر بـ`SecurityGuard.isSafeRemoteUrl` (https آمن فقط)، حدود طول للعنوان/النص/id، فشل صامت بلا crash. لا أسرار في هذا التقرير؛ محتوى `google-services.json` لم يُقرأ.

## I. Owner Actions (اختبار الجهاز — الخطوة الحاسمة)
1. ثبّت vc57 فوق vc56 وتأكد أن البيانات/الإعدادات باقية.
2. اسمح بالإشعارات عند الطلب.
3. من الداشبورد أرسل إعلانًا والتطبيق: (أ) مفتوح، (ب) في الخلفية، (ج) مغلق (ليس Force Stop) — يجب أن يصل فورًا في الثلاثة دون إعادة فتح.
4. أعد الإرسال/افتح التطبيق وتأكد من عدم تكرار الإشعار نفسه.
5. أكّد النتيجة بالتاريخ فقط — بلا لقطات تحمل بيانات خاصة إن أمكن.

## J. Remaining Risks
تأخير/حجب FCM بسبب قيود بطارية OEM أو Force Stop (سلوك Android متوقع وموثق للمستخدم)، ورفض إذن الإشعارات يجعل الوصول صامتًا مع بقاء fallback فتح التطبيق.

## K. Acceptance Criteria
بنية/هوية/توقيع APK محليًا: PASS. كود FCM + اختبارات محلية: PASS. تثبيت فوق vc56 وحفظ بيانات على جهاز: NOT TESTED. وصول فوري مفتوح/خلفية/مغلق على جهاز: NOT TESTED. عدم تكرار: NOT TESTED على جهاز.

## L. Final Phase Status
**PARTIAL — المحلي PASS، إغلاق الجهاز الحقيقي OWNER ACTION REQUIRED**

## M. Next Phase Recommendation
إغلاق Phase 01 نهائيًا بعد تأكيد المالك في I. لا إعادة بناء/نشر مطلوبة من هذا الفحص.
