<div align="center">

<img src="https://vidoza-web.pages.dev/icon.png" alt="أيقونة Vidoza" width="128" height="128" />

# Vidoza Web

**الصق الرابط، وخلّي Vidoza يتعرف عليه.**
موقع عربي لتنزيل الفيديو والصوت والصور من 8 منصات، بهوية Vidoza الداكنة والحمراء.

*Paste a link — Vidoza detects the platform and downloads the media for you.*

[![Live Site](https://img.shields.io/badge/Live-vidoza--web.pages.dev-C51D24)](https://vidoza-web.pages.dev)
[![Platforms](https://img.shields.io/badge/Platforms-8-191B1F)](#المنصات-المدعومة)
[![Status](https://img.shields.io/badge/Status-Live-2ea44f)](https://vidoza-web.pages.dev)
[![React](https://img.shields.io/badge/React-18-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Cloudflare Pages](https://img.shields.io/badge/Deploy-Cloudflare_Pages-F38020?logo=cloudflare&logoColor=white)](https://pages.cloudflare.com/)

[الموقع المباشر](https://vidoza-web.pages.dev) ·
[الخصوصية](https://vidoza-web.pages.dev/privacy) ·
[شروط الاستخدام](https://vidoza-web.pages.dev/terms) ·
[الإبلاغ عن مشكلة](https://github.com/vantom-404/Vidoza-Web/issues)

</div>

---

## نظرة عامة

**Vidoza Web** هو الواجهة الويب لتطبيق **Vidoza**: موقع عربي بالكامل (RTL) بخط Tajawal وهوية داكنة `#191B1F` مع أحمر Vidoza، يتيح تحليل روابط المحتوى العام وتنزيل الوسائط المتاحة من ثماني منصات — من غير حسابات، ومن غير ما تختار المنصة بنفسك.

> **Vidoza Web** is the web companion of the Vidoza app: an Arabic-first (RTL) media downloader for 8 platforms, with automatic platform detection and real server-side extraction.

## المميزات

- **اكتشاف تلقائي للمنصة** من الرابط الملصق، مع أيقونة واسم المنصة بالعربي.
- **تحليل تلقائي** بمجرد لصق الرابط أو كتابته، من غير ضغط أي زر.
- **جودات فعلية** معروضة قبل التنزيل: الدقة والحجم ونوع الملف.
- **أوضاع تنزيل**: فيديو، صوت فقط، أو الاثنان معًا.
- **كاروسيل وألبومات**: اختيار عناصر بعينها أو الكل، بترتيبها الأصلي.
- **تنزيل جماعي ZIP** للعناصر المحددة، مع تقدم وإلغاء وتقرير أخطاء.
- **صفحة مستقلة لكل منصة** بمحتوى إرشادي فريد وأسئلة شائعة خاصة بها.
- **سجل مؤقت** لآخر الروابط داخل جلسة التصفح فقط.
- **تكامل مع تطبيق أندرويد**: فتح الرابط في التطبيق للتجربة الكاملة.
- تصميم متجاوب، تباين ألوان مطابق WCAG AA، وحركة خفيفة تحترم إعداد تقليل الحركة.

## المنصات المدعومة

| المنصة | المحتوى | صفحة الدليل |
|---|---|---|
| Instagram | ريلز ومنشورات وصور وكاروسيل | [/instagram](https://vidoza-web.pages.dev/instagram) |
| Facebook | فيديو وريلز وألبومات | [/facebook](https://vidoza-web.pages.dev/facebook) |
| X | فيديو وصور | [/x](https://vidoza-web.pages.dev/x) |
| Pinterest | صور وفيديو | [/pinterest](https://vidoza-web.pages.dev/pinterest) |
| Threads | منشورات فيديو وصور | [/threads](https://vidoza-web.pages.dev/threads) |
| TikTok | فيديو وصوت | [/tiktok](https://vidoza-web.pages.dev/tiktok) |
| YouTube | فيديو وShorts وصوت | [/youtube](https://vidoza-web.pages.dev/youtube) |
| Snapchat | Spotlight وبروفايلات عامة | [/snapchat](https://vidoza-web.pages.dev/snapchat) |

## طريقة العمل

1. الصق رابط المحتوى العام في الحقل الرئيسي (أو استخدم زر اللصق من الحافظة).
2. يتعرف الموقع على المنصة تلقائيًا ويبدأ التحليل فورًا.
3. اختر العناصر والجودة ونوع التنزيل: فيديو أو صوت أو الاثنان.
4. نزّل ملفًا واحدًا، أو مجموعة كاملة في ملف ZIP واحد.

```text
Browser (React)
   │  اكتشاف المنصة محليًا من الرابط
   ├── POST /api/analyse   ← تحليل الرابط وإرجاع الوسائط والجودات
   └── GET  /api/download  ← تنزيل الملف المختار
            │
     Cloudflare Worker (محرك استخراج مستقل لكل منصة)
```

## التقنيات

| التقنية | الاستخدام |
|---|---|
| React 18 + TypeScript 5 | واجهة المستخدم |
| Vite 5 | خادم التطوير والبناء |
| Tailwind CSS 3 | نظام التنسيق والهوية |
| Cloudflare Pages | الاستضافة |
| Cloudflare Worker | محرك التحليل والتنزيل |
| sessionStorage | سجل مؤقت على مستوى التبويب |

## التشغيل المحلي

المتطلبات: Node.js بإصدار LTS حديث وnpm.

```bash
git clone https://github.com/vantom-404/Vidoza-Web.git
cd Vidoza-Web
npm install
npm run dev
```

افتح عنوان التطوير الذي يطبعه Vite في الطرفية. الموقع يعمل من غير أي متغيرات بيئة؛ ولو شغّلت خادم استخراج منفصلًا، عيّن `VITE_EXTRACTION_API_URL` في `.env.local` (انظر `.env.example`). لا تضع أي مفاتيح سرية في متغيرات `VITE_` أبدًا، لأنها تصل إلى المتصفح.

## البناء والنشر

```bash
npm run build     # tsc + vite build → dist/
npm run preview   # معاينة نسخة الإنتاج محليًا
```

النشر على **Cloudflare Pages**: أمر البناء `npm run build` ومجلد الإخراج `dist`، مع نشر `public/_worker.js` كـ Pages Function (Advanced Mode) حتى تعمل مسارات `/api/*` — رفع الأصول الثابتة وحدها لا يشغّل محرك الاستخراج. يوجد أيضًا سكربت نشر مباشر `deploy.mjs` في المشروع.

## بنية المشروع

```text
vidoza-web/
├── index.html               # العنوان والوصف وبيانات SEO والمشاركة
├── deploy.mjs               # سكربت النشر إلى Cloudflare Pages
├── public/
│   ├── _worker.js           # محرك التحليل والتنزيل على الحافة
│   ├── _headers             # هيدرز الأمان وكاش الأصول
│   ├── instagram.html …     # صفحات المنصات الثمانية (SEO)
│   ├── privacy.html         # سياسة الخصوصية
│   ├── terms.html           # شروط الاستخدام
│   ├── robots.txt · sitemap.xml · llms.txt
│   └── icon.png             # أيقونة Vidoza
└── src/
    ├── App.tsx              # الواجهة الرئيسية
    ├── components/          # أيقونات المنصات ومكونات الواجهة
    └── lib/
        ├── platforms.ts     # تعريف المنصات واكتشافها من الرابط
        ├── extraction.ts    # عقد واجهة الاستخراج والتحقق من الردود
        └── zip.ts           # إنشاء ملفات ZIP
```

## الخصوصية

- **السجل مؤقت فقط**: آخر 10 روابط تُحفظ في `sessionStorage` داخل تبويبك، وتتمسح تلقائيًا عند إغلاقه توفيرًا للمساحة.
- **لا قاعدة بيانات**، ولا تخزين دائم للروابط أو الملفات، ولا حسابات مستخدمين.
- لا يُطلب أي كلمة مرور أبدًا، ولا يتم تجاوز تسجيل الدخول أو DRM أو شروط المنصات — المحتوى العام فقط، وبمسؤولية المستخدم عن حقوقه.

## حدود صريحة

- الجودات العالية ذات الصوت المنفصل تنزّل **ملفين موسومين بوضوح** (فيديو + صوت)؛ الدمج في ملف واحد يتم داخل تطبيق أندرويد.
- الملفات الأكبر من **500MB** تُرفض برسالة واضحة.
- يوتيوب يحجب خوادم مراكز البيانات أحيانًا بشكل متقطع رغم أن الفيديو عام؛ عندها جرّب مرة أخرى أو استخدم التطبيق.
- المحتوى الخاص أو المقيّد أو الذي يتطلب تسجيل دخول غير متاح، وروابط الوسائط المؤقتة قد تنتهي — أعد التحليل قبل التنزيل.
- آليات المنصات تتغير باستمرار، وقد يتأثر استخراج منصة ما مؤقتًا حتى يُحدَّث محركها.

## المساهمة

1. اعمل Fork للمستودع وأنشئ فرعًا مستقلًا لكل تغيير.
2. حافظ على دعم RTL وإمكانية الوصول وتجربة الهاتف وهوية Vidoza.
3. اختبر التغيير محليًا قبل فتح Pull Request، ووضّح أي أثر على الخصوصية أو تجربة الاستخدام.
4. للإبلاغ عن مشكلة: [Issues](https://github.com/vantom-404/Vidoza-Web/issues).

## الترخيص

لا يوجد ملف ترخيص مستقل في المستودع حاليًا؛ جميع الحقوق محفوظة لمالك المشروع حتى يُضاف ترخيص صريح.

---

<div align="center">

تطوير **VANTOM** · **Vidoza** — الصق الرابط، وخلّي Vidoza يتعرف عليه 🐍

</div>
