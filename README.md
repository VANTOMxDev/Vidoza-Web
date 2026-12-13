<div align="center">

# Vidoza Web

**واجهة عربية عصرية لاكتشاف الوسائط وتحليل الروابط وتنزيل المحتوى العام المدعوم.**

[![React](https://img.shields.io/badge/React-18-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Cloudflare Pages](https://img.shields.io/badge/Deploy-Cloudflare_Pages-F38020?logo=cloudflare&logoColor=white)](https://pages.cloudflare.com/)

[الموقع المباشر](https://vidoza-web.pages.dev) · [المستودع](https://github.com/vantom-404/Vidoza-Web) · [الإبلاغ عن مشكلة](https://github.com/vantom-404/Vidoza-Web/issues)

</div>

---

## نظرة عامة

Vidoza Web هو تطبيق ويب عربي باتجاه RTL، صُمم لتقديم تجربة بسيطة ومباشرة: الصق رابط المحتوى، تعرّف على المنصة تلقائيًا، حلّل الوسائط المتاحة، ثم اختر العنصر والجودة وطريقة التنزيل.

يركّز المشروع على واجهة داكنة متناسقة مع هوية Vidoza، مع دعم الشاشات الصغيرة وإظهار رسائل واضحة عند تعذّر الوصول إلى المحتوى.

> **تنبيه حول التوافق:** يعتمد نجاح التحليل والتنزيل على إتاحة المحتوى للعامة وعلى تغيّرات المنصات نفسها. قد تتوقف بعض الروابط أو صيغ الوسائط دون إشعار مسبق.

## المنصات

| المنصة | المعرّف الداخلي |
|---|---|
| Instagram | `instagram` |
| Facebook | `facebook` |
| X | `x` |
| Pinterest | `pinterest` |
| Threads | `threads` |
| TikTok | `tiktok` |
| YouTube | `youtube` |
| Snapchat | `snapchat` |

## المزايا الحالية

- اكتشاف المنصة من رابط المحتوى تلقائيًا.
- تحليل المحتوى العام عبر Cloudflare Worker.
- عرض عناصر المنشور والجودات التي يعيدها المحرك.
- اختيار تنزيل الفيديو أو الصوت عندما يوفر المصدر رابطًا صوتيًا منفصلًا.
- تنزيل عدة عناصر محددة في ملف ZIP.
- سجل مؤقت لآخر الروابط داخل الجلسة باستخدام `sessionStorage` (حتى 10 عناصر).
- واجهة عربية RTL بخط Tajawal، وتصميم داكن متجاوب.
- صفحات الخصوصية وشروط الاستخدام، وملفات SEO الأساسية.

**ملاحظة:** خيار «الفيديو والصوت» قد ينتج ملفين منفصلين عند توفر مساري فيديو وصوت منفصلين؛ لا ينفّذ الموقع دمج المسارين في ملف واحد.

## كيف تعمل البنية؟

يتكوّن المشروع من واجهة React وخادم Cloudflare Worker مضمّن في وضع Pages Advanced Mode:

```text
Browser
  │
  ├── React UI
  │     ├── Detect platform
  │     ├── Render media items and variants
  │     └── Request downloads
  │
  ▼
Cloudflare Pages Worker  (public/_worker.js)
  ├── POST /api/analyse
  │     └── Platform-specific extraction handlers
  │
  ├── GET /api/download
  │     └── Validated media proxy
  │
  └── Static assets
        ├── Security headers
        └── Vite build output
```

### واجهات الخادم

| Method | Endpoint | الوظيفة |
|---|---|---|
| `POST` | `/api/analyse` | تحليل رابط وإرجاع بيانات الوسائط |
| `GET` | `/api/download` | تمرير تنزيل ملف وسائط بعد التحقق من المصدر |

مثال طلب التحليل:

```http
POST /api/analyse
Content-Type: application/json

{
  "url": "https://www.example.com/public-post"
}
```

يعيد الخادم كائن تحليل يحتوي على المنصة والعناصر والمتغيرات المتاحة. راجع `src/lib/extraction.ts` لمعرفة عقد البيانات الذي تتوقعه الواجهة.

## التقنيات المستخدمة

| التقنية | الاستخدام |
|---|---|
| React 18 | بناء الواجهة |
| TypeScript 5 | الأنواع والتحقق وقت التطوير |
| Vite 5 | التطوير والبناء |
| Tailwind CSS 3 | التنسيق والتصميم المتجاوب |
| Cloudflare Pages Worker | واجهات التحليل والتنزيل والهيدرز الأمنية |
| sessionStorage | سجل مؤقت على مستوى التبويب |

## بدء التشغيل محليًا

### المتطلبات

- Node.js بإصدار LTS حديث.
- npm.

### التثبيت والتشغيل

```bash
git clone https://github.com/vantom-404/Vidoza-Web.git
cd Vidoza-Web
npm install
npm run dev
```

افتح عنوان التطوير الذي يعرضه Vite في الطرفية.

### إعداد عنوان API اختياري

افتراضيًا، تتصل الواجهة بالـ Worker على نفس النطاق. إذا كنت تشغّل API منفصلًا، أنشئ ملف `.env.local`:

```env
VITE_EXTRACTION_API_URL=https://your-api.example.com
```

يجب أن يدعم الخادم المسارين `/api/analyse` و`/api/download` وأن يطبّق ضوابط CORS المناسبة. لا تضع مفاتيح أو أسرارًا في متغيرات `VITE_*` لأنها تُضمّن في ملفات الواجهة.

## البناء والنشر

### بناء نسخة الإنتاج

```bash
npm run build
npm run preview
```

يُنتج Vite ملفات الموقع داخل مجلد `dist/`. أيقونة العلامة المتجهة موجودة في `public/icon.svg` وتُنسخ ضمن الأصول.

### النشر على Cloudflare Pages

إعدادات البناء القياسية:

| الإعداد | القيمة |
|---|---|
| Build command | `npm run build` |
| Build output directory | `dist` |
| Framework preset | Vite |

يحتوي المستودع أيضًا على `deploy.mjs` للنشر المباشر. راجع السكربت وإعدادات حساب Cloudflare قبل استخدامه؛ لا تضع رموز الوصول في المستودع.

**مهم:** يعتمد تشغيل واجهات API على نشر `public/_worker.js` في وضع Cloudflare Pages Advanced Mode. رفع ملفات `dist/` كأصول ثابتة فقط لا يشغّل منطق Worker.

## هيكل المشروع

```text
Vidoza-Web/
├── public/
│   ├── _worker.js          # API التحليل والتنزيل + Security Headers
│   ├── _headers             # سياسات الاستجابة والكاش
│   ├── site.webmanifest     # بيانات تطبيق الويب
│   ├── robots.txt
│   ├── sitemap.xml
│   ├── privacy.html
│   ├── terms.html
│   └── 404.html
├── src/
│   ├── App.tsx              # التطبيق والواجهة الرئيسية
│   ├── main.tsx             # نقطة تشغيل React
│   ├── index.css            # متغيرات التصميم والأنماط العامة
│   ├── components/
│   │   └── PlatformIcon.tsx
│   └── lib/
│       ├── platforms.ts     # تعريف المنصات واكتشافها
│       ├── extraction.ts    # عميل API والتحقق من الرد
│       ├── zip.ts           # إنشاء ملفات ZIP
│       └── supabase.ts      # تكامل اختياري غير مستخدم في التدفق الأساسي
├── supabase/
│   └── migrations/          # مخططات مستقبلية اختيارية
├── deploy.mjs
├── index.html
├── package.json
├── tailwind.config.js
└── vite.config.ts
```

## الخصوصية والأمان

- لا يطلب الموقع كلمة مرور حسابات المنصات.
- يُحفظ سجل الروابط في `sessionStorage` داخل التبويب، بحد أقصى 10 عناصر، ويُحذف عند انتهاء الجلسة.
- لا تُخزّن ملفات التنزيل داخل قاعدة بيانات المشروع.
- يفرض Worker قائمة مضيفين مسموح بها، ويتحقق من HTTPS والتحويلات قبل جلب المصادر.
- يطبّق Worker حدودًا للطلبات، وحدودًا لحجم صفحات التحليل والتنزيل، وهيدرز أمنية.
- لا تزال حماية DNS rebinding على مستوى عنوان IP المحلول محدودة في بيئة Workers؛ راجع [SECURITY.md](SECURITY.md) قبل توسيع مصادر الجلب.
- استخدم المحتوى العام الذي تملك حق تنزيله، واحترم حقوق النشر وشروط المنصات.

لإبلاغ عن ثغرة أمنية، يُرجى عدم نشر تفاصيل الاستغلال علنًا؛ استخدم قناة تواصل خاصة مع مالك المشروع.

## حدود معروفة

- تغيّر واجهات المنصات أو آليات الحماية قد يؤثر في استخراج المحتوى.
- المحتوى الخاص أو المحمي أو الذي يتطلب تسجيل دخول غير مضمون الدعم.
- لا يدمج الموقع مسارات الصوت والفيديو في ملف واحد.
- تكامل Supabase موجود كملفات اختيارية، لكنه ليس جزءًا من التدفق الأساسي الحالي.
- لم تُدرج نتائج بناء أو اختبارات آلية هنا ما لم تُنفّذ على نسخة العمل نفسها.

## المساهمة

1. أنشئ Fork للمستودع.
2. أنشئ فرعًا مستقلًا للتغيير.
3. حافظ على TypeScript وRTL وإمكانية الوصول.
4. اختبر التغيير محليًا قبل إرسال Pull Request.
5. اشرح التغيير وأي تأثير على API أو الأمان.

## الترخيص

لم يُضف ملف ترخيص مستقل إلى المستودع بعد. لا تفترض وجود ترخيص مفتوح المصدر قبل إضافته صراحةً.

---

<div align="center">

**Vidoza** · Built with care by **VANTOM**

</div>
