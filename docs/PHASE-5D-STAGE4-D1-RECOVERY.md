# Vidoza Phase 5D — Stage 4: D1 Recovery (محلي فقط)

التاريخ: 2026-12-18. النطاق: مراجعة كود/سكربتات محلية + تدريب معزول اصطناعي
في `~/workspace/vidoza-web` فقط. **لم يتم**: أي كتابة/استعادة على D1 إنتاج،
تغيير bindings، أسرار، موارد Cloudflare جديدة، نشر، دومين، Firebase.

## حالة البوابة (Gate)

**PARTIAL — المحلي PASS، وجاهزية استعادة الإنتاج BLOCKED** على خطوات المالك
(نسخة مشفرة خارجية حقيقية + استعادة معزولة على Cloudflare + ضبط
`VIDOZA_ENVIRONMENT`). لا تُغلق المرحلة كـ PASS كاملة قبل تنفيذها.

## الأدلة

### 1) إصدار المخطط و`schema_meta` (`worker-api.js`)
- `SCHEMA_VERSION = 1`؛ جدول `schema_meta (k, v, updated_at)` يُكتب بعد
  تشغيل الـ migrations في `ensureSchema` (upsert على `schema_version`).
- قاعدة مسجلة بإصدار **أحدث** من الكود: فشل مغلق 503 (حماية rollback) —
  كود أقدم لا يكتب على مخطط أحدث.
- إصدار مساوٍ: مسار سريع بقراءة واحدة لكل cold isolate بدل ~15 DDL/PRAGMA.
- إصدار أقدم/مفقود/غير رقمي: يسقط للـ DDL الكامل idempotent + migrations
  ثم يعيد التسجيل (self-heal، لكنه يخفي تلف قيمة الإصدار بدل التنبيه).
- الـ migrations: `migrateStatsSource` (إعادة إنشاء جدولين + DROP بعد النسخ،
  بلا transaction وبلا تحمّل سباق isolates — isolateان متزامنان قد يتصادمان
  على `CREATE TABLE ..._new`)، و`migrateHealthColumns`/
  `migrateAlertCenterColumns` إضافية فقط مع تحمّل duplicate-column.
- جدول `rate_limits` خارج `ensureSchema`/`schema_meta`: يُنشأ كسولًا في
  `ensureRateSchema`، فلا يغطيه إصدار المخطط ولا يظهر في قاعدة مستعادة قبل
  أول طلب محمي.
- اختبارات موجودة (`tests/remediation-ws3-ws10.test.mjs`): تسجيل الإصدار،
  المسار السريع = قراءة واحدة، إصدار أحدث = رفض 503.

### 2) حارس Preview/Production (`environmentGuard`)
- تعارض `VIDOZA_ENVIRONMENT` مع إشارة فرع Pages (`production` على غير
  `main` أو `preview` على `main`) = رفض 503 `configuration_error`
  غير قابل لإعادة المحاولة، على كل `POST /api/admin/*` عدا logout
  (كل كتابات الأدمن POST فعلًا — لا PUT/DELETE في الكود).
- **Fail-open مقصود حاليًا**: قيمة غير مضبوطة/غير صالحة، أو مضبوطة بلا
  إشارة فرع (`declared-no-branch-signal`)، تمرّ بسلوك قديم حتى لا ينكسر
  الإنتاج الحالي. أي أن الحارس لا يحمي فعليًا قبل ضبط المتغير في البيئتين،
  وتوفر `CF_PAGES_BRANCH` وقت تشغيل الـ Function غير مؤكد من الكود وحده.
- سطح غير محروس: كتابات غير الأدمن (`app-stats`، `crash-report`،
  إحصائيات analyse/download، `rate_limits`) — لو شارك Preview قاعدة
  الإنتاج لتلوثت الإحصائيات حتى مع الحارس.
- الكود لا يرى أي قاعدة فيزيائية يشير إليها الـ binding؛ فصل الـ bindings
  والأسرار حقيقة إعدادات Cloudflare يجب إعادة تأكيدها هناك.

### 3) سكربتا النسخ/الاستعادة (`scripts/`)
أُعيد تشغيل الحمايات اليوم (dry-run/رفض فقط، صفر تنفيذ):
- الاستعادة ترفض `vidoza-content-store` صراحة (rc=2)، وأي اسم فيه
  `prod`/`production` (حتى `vidoza-prodtest`، rc=2)، وعدم تطابق
  `--confirm-target`، ومدخلًا غير مشفر؛ والهدف المعزول السليم dry-run rc=0.
- النسخ: dry-run افتراضيًا، `--confirm-database` مطابق تمامًا، مخرج
  `.age`/`.gpg` فقط وخارج أي git وخارج شجرة المشروع، رفض الكتابة فوق
  موجود؛ وكل الرفض أعلاه rc=2 كما هو متوقع. النسخ **لا يرفض الإنتاج
  عمدًا** — وظيفته تصدير الإنتاج قراءةً فقط؛ الرفض المطلق في الاستعادة.
- ثغرات موثقة (لم تُصلح في هذه المرحلة — مراجعة فقط):
  1. فحص مستقبِل التشفير (`VIDOZA_BACKUP_*_RECIPIENT`) ووجود `age`/`gpg`
     يحدث **بعد** التصدير، فيوجد ملف نصي مؤقت قبل الرفض (يُفرم عند الخروج).
  2. خطوة تحقق الاستعادة تطبع قائمة الجداول فقط رغم أن خطة السكربت تقول
     «verify schema_meta» — لا فحص لقيمة الإصدار ولا عدّ صفوف ولا
     `integrity_check`، ولا فرض أن الهدف فارغ/جديد قبل التطبيق.
  3. الحماية بالاسم فقط: لا تحقق من حساب Cloudflare المسجل ولا من هوية
     القاعدة الفعلية؛ نسخ قاعدة Preview بالخطأ ممكن لو كُتب اسمها.

### 4) تدريب معزول محلي (أُعيد اليوم)
SQLite اصطناعية 11 جدولًا × 3 صفوف: dump ← استعادة لقاعدة جديدة ←
بصمة محتوى متطابقة (`76f7d929…`)، 33 صفًا، `integrity_check = ok`.
يثبت آلية الاستعادة محليًا فقط، لا نسخة الإنتاج ولا Cloudflare.

### 5) اختبارات الموقع
`npm test`: **159/159 PASS** (2026-12-18، محلي).

## Blockers — خطوات المالك
1. ضبط `VIDOZA_ENVIRONMENT=production` للإنتاج و`=preview` لـ Preview في
   Cloudflare Pages، وإعادة تأكيد فصل الـ D1 bindings والسر المختلف هناك،
   ثم اختبار دخول أدمن على Preview ضد قاعدته فقط.
2. نسخة مشفرة حقيقية بـ `--execute` من جهاز مسجل في Cloudflare، بمفتاح
   age/GPG خاص عند المالك، ونسختان خارج Cloudflare/GitHub.
3. استعادة تلك النسخة لقاعدة restore معزولة على Cloudflare ومقارنة
   `schema_meta` وعدّ الصفوف — عندها فقط تُغلق البوابة.
4. (تحسين لاحق بموافقة منفصلة) نقل فحص المستقبِل قبل التصدير، وتقوية
   تحقق الاستعادة، ومعالجة سباق `migrateStatsSource`.
