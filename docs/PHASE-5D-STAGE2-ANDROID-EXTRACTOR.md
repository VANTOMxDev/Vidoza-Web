# Phase 5D — المرحلة الثانية: عقد Android ExtractorHttp (timeout ≠ connection)

- التاريخ: 2026-12-18 (Africa/Cairo)
- النطاق: محلي فقط داخل `~/workspace/instasave-fixed` (مصدر Android).
- لم يتم: بناء APK، توقيع، نشر، رفع نسخة، Deploy، دومين، Firebase، أي أسرار،
  تغيير versionCode (ما زال 55).
- **حالة البوابة: PASS محليًا مع WARN** — العقد سليم في vc55، ووُجدت 5 عيوب
  مستهلكين مثبتة باختبارات فاشلة قبل الإصلاح، أُصلحت محليًا ونجحت كل
  الاختبارات غير الحية. الإصلاحات **ليست داخل APK vc55** (انظر WARN-1).

## خط الأساس (vc55 كما هو)

- `versionCode = 55` في `app/app/build.gradle.kts`.
- APK الموجود `Vidoza-v1.0-vc55.apk`: ‏2,957,395 بايت، SHA-256
  `b8b58a4ccb66b8174f2216f43e486a12cd16e6c418d91eaadbfc5773da5b9f37`
  — مطابق لما هو مسجل في `BUILD_NOTES.md` قسم vc55.
- اختبار العقد الأصلي `Vc55ExtractorHttpTest` ‏11/11 قبل أي تعديل
  (تشغيل مستقل في هذه المرحلة، offline، عملاء OkHttp محقونة، بلا شبكة حية).

## العقد المتحقق منه

`ExtractorCommon.kt`:

- `ExtractorHttp.get/getWithFinalUrl` ترجع `ExtractorHttpResult`
  ‏(Success/Failure) — لا `null` عارٍ أبدًا.
- الأنواع: `TIMEOUT` (socket/call timeout + HTTP 408/504)،
  `CONNECTION` (DNS/connect/TLS/شهادة/EOF/socket)، `UNSAFE_URL`
  (حارس `SecurityGuard` قبل أي طلب)، `OTHER` (جسم أكبر من سقف 12MB).
- `classifyTransportFailure` يمشي سلسلة الأسباب (حتى 8) والـtimeout أولًا
  لأن `SocketTimeoutException` وريث `InterruptedIOException`.
- `ExtractorTransportTracker`: لو ولا محاولة جابت رد HTTP، الخطأ النهائي
  يسمّي نوع النقل؛ لو المنصة ردّت فعلًا، رسالة المحتوى/تسجيل الدخول هي
  الصحيحة ويُكتم خطأ النقل.
- `Failure.detail` بالبناء: اسم كلاس الاستثناء أو كود HTTP فقط — لا URL
  ولا جسم رد.

### المستهلكون (كلهم متحقق منهم بالقراءة + اختبارات الحقن)

| المستهلك | السلوك |
|---|---|
| Instagram (سلسلة + Stories) | tracker عبر كل البدائل؛ `failureExceptionIfNoResponse` قبل رسالة خاص/تسجيل دخول |
| Facebook | tracker عبر UAين؛ لا رد = نوع النقل (وبعد إصلاح هذه المرحلة: رد فارغ ≠ اتصال) |
| X | محاولة واحدة typed؛ Failure تُرمى بنوعها مباشرة |
| Pinterest | tracker widget+صفحة (وبعد الإصلاح: رد widget يكتم timeout الصفحة) |
| Threads | tracker عبر UAين؛ لا رد = نوع النقل لا محذوف/خاص |
| TikTok (`TikTokSession.fetch`) | نتيجة typed؛ 408/504 = TIMEOUT؛ تصنيف عبر `classifyTransportFailure` |
| YouTube (watch + player + HLS) | tracker؛ أسباب العميل تسمّي «انتهت المهلة/تعذر الاتصال»؛ 408/504 في player = TIMEOUT |
| Snapchat | tracker عبر UAين؛ أول رد يُحلَّل وtimeout الثاني لا يعيد التسمية |
| ترجمة YouTube (`SubtitleSaver`) | timeout/connection منفصلان (وبعد الإصلاح: UNSAFE/OTHER ليستا اتصالًا) |
| فحص الرابط قبل التنزيل (`BasePlatformEngine.probe`) | بعد إصلاح هذه المرحلة: timeout/408/504 منفصلة عن connection |
| مهلة التحليل الكلية 60s (`withAnalyzeTimeout`) | رسالة «مهلة التحليل» تُشخَّص TIMEOUT؛ الإلغاء الخارجي يمرّ كما هو |

### ErrorDiagnosis

- رسالتا TIMEOUT/CONNECTION مثبّتتان باختبار لتشخيصهما لفئتيهما.
- `diagnoseError` يمشي سلسلة الأسباب: DNS/TLS/شهادة = CONNECTION،
  ‏408/504 = TIMEOUT، ‏451/geo = REGION_RESTRICTED، و«connection refused»
  ليست SOURCE_REFUSED (إصلاحات سابقة متحقق منها باختبارات Vc53/Vc55).
- أثر الصحة وكود الخادم: TIMEOUT وCONNECTION كلاهما PLATFORM/`timeout`
  — الفصل للمستخدم فقط، بلا تغيير عقد صحة/خادم. الاستثناءات المقصودة
  من إصلاحات هذه المرحلة مذكورة مع كل عيب.

## العيوب المثبتة والإصلاحات (5)

أُضيفت 5 اختبارات أولًا وفشلت كلها قبل الإصلاح (11 الأصلية ناجحة)،
ثم نجحت بعده. لا إصلاح بلا إثبات.

1. **إلغاء المكالمة كان CONNECTION**: `InterruptedIOException("Canceled")`
   (إلغاء OkHttp) كان يسقط في fallback الـIOException فيُصنَّف CONNECTION.
   الإصلاح: `InterruptedIOException` غير-timeout = `OTHER`.
2. **رسالة OTHER كانت تُشخَّص CONNECTION**: صياغتها «تعذر الاتصال بـ…»
   (جسم ضخم/إلغاء) تطابق نمط CONNECTION في `diagnoseError`.
   الإصلاح: «تعذر استخراج الوسائط من …» = EXTRACTION_FAILED
   ‏(PLATFORM/`extraction_failed` بدل `timeout` — أدق).
   وأُضيف اختبار يثبّت تشخيص الأنواع الأربعة كلٌّ لفئته
   ‏(TIMEOUT/CONNECTION/INVALID_LINK/EXTRACTION_FAILED).
3. **Pinterest: رد widget ثم timeout صفحة كان يُسمّى TIMEOUT** رغم أن
   المنصة ردّت (HTTP 200 غير قابل للتحليل) — خرق لعقد الـtracker، لأنه
   كان يستخدم `lastFailure` مباشرة. الإصلاح:
   `failureExceptionIfNoResponse`، وإلا رسالة استخراج
   ‏(EXTRACTION_FAILED بدل TIMEOUT؛ PLATFORM في الحالتين).
4. **Facebook: رد HTTP فارغ كان CONNECTION**: ‏403 بجسم فارغ من UAين
   كان يرمي «تعذر الوصول… تحقق من الاتصال» رغم وصول رد فعلي، و200 فارغ
   كذلك. الإصلاح: لا رد أصلًا = نوع النقل كما كان؛ رد فارغ غير-2xx =
   رسالة خاص/محذوف القائمة؛ 200 فارغ = رسالة استخراج
   ‏(تغيّر أثر الصحة من PLATFORM إلى CONTENT_OR_LOCAL لرد 403 الفارغ —
   مقصود: المنصة ردّت).
5. **فحص الرابط قبل التنزيل كان يخلط timeout بـconnection**: أي استثناء
   في `probe` كان «تأكد من الاتصال»، و408/504 كانا «مش جاهز للتنزيل».
   الإصلاح: تصنيف عبر `classifyTransportFailure` + فرع 408/504،
   بنفس فصل الصياغات. وترجمة YouTube: فرع else كان يجعل UNSAFE_URL/OTHER
   رسالة اتصال — صار يستخدم `messageAr` لنوعهما (فحص كود؛ لا اختبار
   وحدة لأن `SubtitleSaver` يحتاج Context).

### الملفات المعدلة (مصدر محلي فقط)

| الملف | SHA-256 بعد الإصلاح |
|---|---|
| `app/app/src/main/java/com/example/data/network/ExtractorCommon.kt` | `e6cb99ab1eab0da8e1644298d32606e758f6698574e20d7fb71662465e30c857` |
| `app/app/src/main/java/com/example/data/network/PinterestExtractor.kt` | `ed8ba75d280c2ac770ccb03fd9fed58d9aa3f509d4693eb58e35ff9dffd070cd` |
| `app/app/src/main/java/com/example/data/network/FacebookExtractor.kt` | `ef924a842068bbfb173d0775e8464893cca3b0282a41f6cd82224452020ceb7f` |
| `app/app/src/main/java/com/example/utils/YouTubeSubtitles.kt` | `5c51c8b8d11a270642256fcd7ac8259aded4b7f22e773c3205f2171282cf90f6` |
| `app/app/src/main/java/com/example/data/engine/PlatformEngine.kt` | `f7ec41f6ca3523c7800a7caa5da16e6bf82878560368f8a3aa632b10e81b8331` |
| `app/app/src/test/java/com/example/Vc55ExtractorHttpTest.kt` ‏(+5 اختبارات) | `d2d9cc28a62f77da98a1d7cc2db141d044dfcc24ad19d204972dcfefc3f5b2b1` |

## الاختبارات

- قبل الإصلاح: `Vc55ExtractorHttpTest` ‏16 اختبارًا، 5 فاشلة (الجديدة)،
  11 ناجحة — إثبات العيوب.
- بعد الإصلاح: `Vc55ExtractorHttpTest` ‏**16/16**.
- كل الاختبارات غير الحية offline: **418/418**، صفر فشل/خطأ/تخطي،
  31 فئة (413 من vc55 + 5 جديدة). استُبعدت 3 فئات حية الشبكة
  ‏(`ExtractorLiveTest`، `DownloadFlowLiveTest`، `Vc23PlatformLiveTest`)
  — لم تُشغَّل، فلا ادعاء سلوك حي.
- الأمر: Gradle المثبّت محليًا `--offline :app:testDebugUnitTest`
  بفئات غير حية صريحة (الـwrapper يحاول التنزيل ويفشل بلا شبكة).
  تجميع debug فقط ضمن الاختبارات — لا APK ولا توقيع.

## WARN / BLOCKED

- **WARN-1 (الأهم): المصدر المحلي الآن يختلف عن vc55.** الإصلاحات الخمسة
  ليست في APK vc55 ولا في سورس vc55 المضغوط. شحنها يحتاج موافقة
  𝐕𝐀𝐍𝐓𝐎𝐌 👻 على نسخة تالية (بناء + توقيع + اختبار جهاز + نشر) —
  لم يُرفع versionCode ولم يُبنَ شيء في هذه المرحلة بأمر النطاق.
  اختبار vc55 على الجهاز ما زال مطلوبًا أصلًا.
- **WARN-2: فشل مختلط في سلسلة** (timeout ثم connection أو العكس) يسمّي
  آخر محاولة فقط (`lastFailure`). لا أولوية «صحيحة» مثبتة؛ تُرك وموثّق.
- **WARN-3: جسمان غير مسقوفين** خارج `ExtractorHttp`: رد
  `TikTokSession.fetch` و`YouTubeExtractor.playerRequest` يُقرآن
  بـ`body.string()` بلا سقف 12MB. خارج عقد timeout/connection؛
  لم يُصلح هنا.
- **WARN-4: انهيار boolean باقٍ في موضعين**: `isValidVideoStream`
  (فحص بث Instagram؛ timeout الفحص قد ينتهي برسالة خاص/تسجيل دخول)
  و`probeVariantSize` (حجم مجهول فقط، غير ضار). خارج عقد get؛ موثّق.
- **WARN-5**: `RangeDownloader` (مرحلة التنزيل) يرجع اسم كلاس الاستثناء
  فقط؛ تشخيص مرحلة DOWNLOAD يغطي أنواع IOException هناك. خارج النطاق.
- **BLOCKED**: لا شيء داخل النطاق المحلي. الشحن والجهاز والحيّ كما في
  WARN-1.
