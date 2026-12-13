<div align="center">

<img src="https://vidoza-web.pages.dev/icon.png" alt="أيقونة Vidoza" width="128" height="128" />

# Vidoza Web

**واجهة عربية لاكتشاف الوسائط وتحليل روابط المحتوى العام وتنزيل الملفات المتاحة.**

[![React](https://img.shields.io/badge/React-18-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Cloudflare Pages](https://img.shields.io/badge/Deploy-Cloudflare_Pages-F38020?logo=cloudflare&logoColor=white)](https://pages.cloudflare.com/)

[الموقع المباشر](https://vidoza-web.pages.dev) · [المستودع](https://github.com/vantom-404/Vidoza-Web) · [الإبلاغ عن مشكلة](https://github.com/vantom-404/Vidoza-Web/issues)

</div>

---

## عن المشروع

Vidoza Web هو تطبيق ويب عربي بالكامل باتجاه RTL، يوفّر تدفقًا مباشرًا للتعامل مع روابط الوسائط: الصق الرابط، دع النظام يتعرف على المنصة، حلّل المحتوى العام، ثم اختر العنصر والجودة ونوع الملف المتاح.

تم بناء الواجهة بهوية داكنة مع درجات الأحمر الخاصة بـ Vidoza، وخط Tajawal، وتصميم متجاوب للهواتف والحواسيب.

**الموقع:** https://vidoza-web.pages.dev

## المنصات المدعومة

| المنصة | صفحة الدليل |
|---|---|
| Instagram | [/instagram](https://vidoza-web.pages.dev/instagram) |
| Facebook | [/facebook](https://vidoza-web.pages.dev/facebook) |
| X | [/x](https://vidoza-web.pages.dev/x) |
| Pinterest | [/pinterest](https://vidoza-web.pages.dev/pinterest) |
| Threads | [/threads](https://vidoza-web.pages.dev/threads) |
| TikTok | [/tiktok](https://vidoza-web.pages.dev/tiktok) |
| YouTube | [/youtube](https://vidoza-web.pages.dev/youtube) |
| Snapchat | [/snapchat](https://vidoza-web.pages.dev/snapchat) |

تتضمن الصفحات الثابتة محتوى إرشاديًا مستقلًا لكل منصة، مع بيانات SEO وملفات sitemap وrobots وبيانات منظمة.

## المزايا

- اكتشاف المنصة تلقائيًا من الرابط.
- تحليل المحتوى العام باستخدام Cloudflare Pages Worker.
- عرض الوسائط والمتغيرات والجودات التي يعيدها محرك المنصة.
- اختيار تنزيل الفيديو أو الصوت المنفصل عند توفره.
- تحديد عناصر متعددة من المنشورات التي تحتوي على أكثر من وسيط.
- تجميع العناصر المحددة في ملف ZIP.
- سجل روابط مؤقت داخل جلسة التصفح، بحد أقصى 10 روابط.
- دعم الروابط التي تتم مشاركتها إلى الموقع عبر معامل `?url=`.
- واجهة RTL متجاوبة، وخيارات حركة تراعي إعداد تقليل الحركة في النظام.
- صفحات الخصوصية وشروط الاستخدام.

> **ملاحظة حول الصوت والفيديو:** وضع «الاثنان معًا» قد ينزّل الفيديو والصوت كملفين منفصلين عندما يوفّر المصدر مسارين منفصلين. لا يعني ذلك دمجهما في ملف واحد داخل الموقع.

## البنية التقنية

```text
Vidoza-Web/
├── public/
│   ├── _worker.js          # تحليل الروابط، التنزيل، وهيدرز الأمان
│   ├── _headers             # إعدادات هيدرز وكاش الأصول
│   ├── platform pages       # صفحات SEO الثابتة للمنصات
│   ├── privacy.html         # سياسة الخصوصية
│   ├── terms.html           # شروط الاستخدام
│   └── site.webmanifest
├── src/
│   ├── App.tsx              # واجهة React الرئيسية
│   ├── main.tsx             # نقطة تشغيل التطبيق
│   ├── index.css            # الأنماط العامة ومتغيرات الهوية
│   ├── components/
│   │   └── PlatformIcon.tsx # أيقونات المنصات
│   └── lib/
│       ├── platforms.ts     # تعريف المنصات واكتشاف الرابط
│       ├── extraction.ts    # عميل API والتحقق من البيانات
│       ├── zip.ts           # إنشاء ملفات ZIP
│       └── supabase.ts      # تكامل اختياري غير مستخدم في التدفق الأساسي
├── supabase/
│   └── migrations/          # مخططات اختيارية
├── deploy.mjs               # سكربت النشر المباشر إلى Cloudflare Pages
├── index.html               # Metadata وSEO وStructured Data
├── package.json
├── tailwind.config.js
└── vite.config.ts
```

### تدفق الطلب

```text
Browser (React)
   │
   ├── Detect platform locally
   │
   ├── POST /api/analyse
   │        │
   │        ▼
   │   Cloudflare Pages Worker
   │        └── Platform extraction handler
   │
   └── GET /api/download
            │
            ▼
       Validated media proxy
```

### واجهات API

| الطريقة | المسار | الوظيفة |
|---|---|---|
| `POST` | `/api/analyse` | تحليل رابط عام وإرجاع عناصر الوسائط والمتغيرات |
| `GET` | `/api/download` | تمرير ملف الوسائط بعد التحقق من عنوان المصدر |

مثال طلب التحليل:

```http
POST /api/analyse
Content-Type: application/json

{
  "url": "https://www.example.com/public-post"
}
```

عقد البيانات والتحقق من استجابة الخادم موجودان في `src/lib/extraction.ts`، أما منطق API فيوجد في `public/_worker.js`.

## التقنيات

| التقنية | الاستخدام |
|---|---|
| React 18 | واجهة المستخدم |
| TypeScript 5 | الأنواع والتحقق الساكن |
| Vite 5 | خادم التطوير والبناء |
| Tailwind CSS 3 | نظام التنسيق |
| Cloudflare Pages | الاستضافة وتشغيل Worker |
| sessionStorage | سجل مؤقت على مستوى التبويب |

## التشغيل محليًا

### المتطلبات

- Node.js بإصدار LTS حديث.
- npm.

### التثبيت

```bash
git clone https://github.com/vantom-404/Vidoza-Web.git
cd Vidoza-Web
npm install
npm run dev
```

افتح عنوان التطوير الذي يطبعه Vite في الطرفية.

### متغيرات البيئة

يستخدم الموقع Worker على نفس النطاق افتراضيًا. عند تشغيل API منفصل، يمكنك إنشاء `.env.local`:

```env
VITE_EXTRACTION_API_URL=https://your-api.example.com
```

يجب أن يوفر الخادم الخارجي المسارين `/api/analyse` و`/api/download` مع إعداد CORS مناسب.

**لا تضع مفاتيح سرية أو رموز وصول في متغيرات تبدأ بـ `VITE_`**؛ هذه القيم تُضمّن في ملفات الواجهة التي تصل إلى المتصفح.

## البناء والنشر

### بناء نسخة الإنتاج

```bash
npm run build
npm run preview
```

يتم إنشاء ملفات الإنتاج في مجلد `dist/`.

### Cloudflare Pages

إعدادات البناء القياسية:

| الإعداد | القيمة |
|---|---|
| Build command | `npm run build` |
| Build output directory | `dist` |
| Framework preset | Vite |

يوجد سكربت نشر مباشر في `deploy.mjs`:

```bash
npm run build
node deploy.mjs
```

يعتمد السكربت على بيئة تنفيذ Cloudflare CLI المهيأة مسبقًا في بيئة النشر. راجع محتواه قبل استخدامه محليًا؛ فهو يستدعي المسار التنفيذي `/opt/hatch/bin/cloudflare` ولا يُعد سكربتًا عامًا لأنظمة Windows.

**تنبيه مهم:** يجب نشر `public/_worker.js` كـ Pages Function/Worker بوضع Advanced Mode. رفع ملفات `dist/` كأصول ثابتة فقط لا يشغّل مسارات API.

## الأمان والخصوصية

- لا يطلب الموقع بيانات تسجيل الدخول إلى حسابات المنصات.
- يقتصر الاستخدام المقصود على المحتوى العام الذي يملك المستخدم حق الوصول إليه وتنزيله.
- سجل الروابط مؤقت في `sessionStorage`، بحد أقصى 10 عناصر، وينتهي مع جلسة التبويب.
- لا يحتفظ المشروع بملفات التنزيل في قاعدة بيانات.
- يطبّق Worker التحقق من HTTPS وقوائم المضيفين المسموح بها والتحقق من التحويلات وحدود الطلبات وحجم البيانات.
- تُضاف هيدرز أمنية عبر Worker وملف `_headers`.
- لا توفر بيئة Workers تحققًا عامًا مباشرًا من عنوان IP الناتج عن DNS لكل اسم مضيف؛ راجع [SECURITY.md](SECURITY.md) لفهم حدود الحماية الحالية.

للإبلاغ عن مشكلة أمنية حساسة، لا تنشر تفاصيل الاستغلال علنًا؛ تواصل مع مالك المشروع عبر قناة خاصة.

## حدود معروفة

- قد تتغير آليات المنصات أو صيغ صفحاتها، مما يؤثر على نجاح الاستخراج.
- المحتوى الخاص أو المحمي أو الذي يتطلب تسجيل دخول غير مضمون الدعم.
- قد تنتهي روابط CDN المؤقتة؛ أعد تحليل الرابط قبل محاولة التنزيل مرة أخرى.
- قد تتوفر مسارات الصوت والفيديو منفصلة، ولا يدمجها الموقع في ملف واحد.
- ملفات Supabase اختيارية وليست جزءًا من تدفق التطبيق الأساسي حاليًا.
- لا تُذكر نتائج بناء أو اختبارات آلية هنا إلا بعد تنفيذها على نسخة العمل ذاتها.

## المساهمة

1. أنشئ Fork للمستودع.
2. أنشئ فرعًا مستقلًا لكل تغيير.
3. حافظ على دعم RTL وإمكانية الوصول وتجربة الهاتف.
4. اختبر التغيير محليًا قبل فتح Pull Request.
5. وضّح أي تغيير يؤثر على API أو الأمان أو بيانات المستخدم.

## الترخيص

لا يوجد ملف ترخيص مستقل في المستودع حاليًا. لا تفترض أن المشروع مرخّص للاستخدام أو إعادة التوزيع قبل إضافة ترخيص صريح.

---

<div align="center">

**Vidoza Web** · Built with care by **VANTOM**

</div>
