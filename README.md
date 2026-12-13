<div align="center">

# <span style="color:#ef4444">Vidoza</span> Web

### حمّل محتواك المفضّل بسهولة — واجهة موحّدة لاكتشاف روابط الوسائط

واجهة ويب عربية لاكتشاف روابط المحتوى من منصات التواصل المدعومة، وتجهيزها للتحليل عبر خادم استخراج خارجي.

[**فتح الموقع**](https://vidoza-web.pages.dev) · [المستودع](https://github.com/vantom-404/Vidoza-Web) · [الإبلاغ عن مشكلة](https://github.com/vantom-404/Vidoza-Web/issues)

![React](https://img.shields.io/badge/React-18-149eca?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5-646cff?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06b6d4?logo=tailwindcss&logoColor=white)
![Cloudflare Pages](https://img.shields.io/badge/Deploy-Cloudflare_Pages-f38020?logo=cloudflare&logoColor=white)

</div>

---

## المحتويات | Contents

- [نبذة عن المشروع](#نبذة-عن-المشروع)
- [المنصات المدعومة](#المنصات-المدعومة)
- [حالة المشروع](#حالة-المشروع-بشفافية)
- [التقنيات](#التقنيات)
- [التشغيل المحلي](#التشغيل-المحلي)
- [إعداد البيئة](#إعداد-البيئة)
- [ربط خادم الاستخراج](#ربط-خادم-الاستخراج)
- [البناء والنشر](#البناء-والنشر)
- [هيكل المشروع](#هيكل-المشروع)
- [الأمان والخصوصية](#الأمان-والخصوصية)
- [الاختبار واستكشاف الأخطاء](#الاختبار-واستكشاف-الأخطاء)
- [المساهمة](#المساهمة)
- [English](#english)

## نبذة عن المشروع

**Vidoza Web** مشروع واجهة أمامية (Frontend) عربية تساعد المستخدم على إدخال رابط محتوى، والتعرّف محليًا على المنصة المرتبط بها، ثم تجهيز طلب التحليل عند تهيئة خدمة Backend متوافقة.

أهداف المشروع:

- تجربة استخدام عربية واتجاه عرض من اليمين إلى اليسار (RTL).
- واجهة موحّدة للتعامل مع روابط منصات متعددة.
- فصل واجهة المستخدم عن محرك استخراج الوسائط.
- إتاحة ربط خدمة تحليل مستقلة دون وضع منطق الاستخراج داخل المتصفح.

> **مهم — حدود النسخة الحالية:** هذا المستودع يحتوي على واجهة Frontend، وليس محرك تنزيل مكتملًا. اكتشاف المنصة لا يعني استخراج الفيديو أو الصورة. يلزم تشغيل Backend متوافق لتقديم نتائج التحليل، كما أن تدفق تنزيل الملفات في الواجهة لم يكتمل بعد. لا تعتبر خيارات الجودة أو التنزيل الظاهرة دليلًا على أن التنزيل الفعلي يعمل.

## المنصات المدعومة

تتعرف الواجهة على المنصة اعتمادًا على اسم المضيف (Hostname) في الرابط:

| المنصة | التعرف على الرابط |
|---|---|
| Instagram | مدعوم |
| Facebook | مدعوم |
| X (Twitter) | مدعوم |
| Pinterest | مدعوم |
| Threads | مدعوم |
| TikTok | مدعوم |
| YouTube | مدعوم |
| Snapchat | مدعوم |

هذا الجدول يصف **اكتشاف المنصة في الواجهة** فقط، ولا يمثل ضمانًا لاستخراج محتوى كل منصة أو تجاوز قيودها.

## حالة المشروع بشفافية

| الجزء | الحالة الحالية |
|---|---|
| واجهة عربية RTL | متاحة |
| اكتشاف المنصة من الرابط | متاح محليًا |
| واجهة نتائج التحليل | مهيأة لاستقبال نتائج Backend |
| الاتصال بخادم استخراج | تكامل اختياري عبر متغير بيئة |
| محرك استخراج مضمّن في Frontend | غير موجود |
| تنزيل الوسائط فعليًا من الواجهة | غير مكتمل |
| سجل الروابط | مؤقت عبر `sessionStorage`، بحد أقصى 10 عناصر |
| Supabase | ملفات تكامل موجودة، لكنه غير موصول بتدفق الواجهة الحالي |

### خارطة الطريق

- [ ] إكمال تدفق تنزيل الملفات وربطه بنتائج استخراج فعلية.
- [ ] استكمال التكامل مع Backend والتحقق من عقد API.
- [ ] إضافة اختبارات آلية لوحدات اكتشاف المنصات ومعالجة النتائج.
- [ ] تحسين رسائل الخطأ وحالات التحميل وفشل الاتصال.
- [ ] مراجعة تدفق الخصوصية والاحتفاظ بالبيانات بعد تشغيل Backend.

## التقنيات

| التقنية | الاستخدام |
|---|---|
| React 18 | بناء واجهة المستخدم |
| TypeScript 5 | الأنواع والتحقق الساكن |
| Vite 5 | التطوير والبناء |
| Tailwind CSS 3 | تنسيق الواجهة |
| PostCSS + Autoprefixer | معالجة CSS |
| Cloudflare Pages | استضافة الواجهة |

## التشغيل المحلي

### المتطلبات

- Node.js بإصدار LTS حديث ومتوافق مع Vite 5.
- npm.
- Git (لاستنساخ المستودع).

### التثبيت والتشغيل

```bash
git clone https://github.com/vantom-404/Vidoza-Web.git
cd Vidoza-Web
npm ci
npm run dev
```

بعد بدء خادم Vite، افتح عنوان Local الظاهر في الطرفية.

### أوامر المشروع

```bash
npm run dev       # تشغيل خادم التطوير
npm run build     # فحص TypeScript وإنشاء نسخة الإنتاج
npm run preview   # معاينة مجلد dist محليًا
```

## إعداد البيئة

أنشئ ملفًا باسم `.env.local` في جذر المشروع عند الحاجة:

```dotenv
# اتركه فارغًا إذا لم يكن لديك خادم استخراج
VITE_EXTRACTION_API_URL=

# إعدادات اختيارية؛ ليست جزءًا من تدفق الواجهة الحالي
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

| المتغير | الغرض |
|---|---|
| `VITE_EXTRACTION_API_URL` | عنوان الأساس لخادم استخراج الوسائط |
| `VITE_SUPABASE_URL` | عنوان مشروع Supabase (اختياري) |
| `VITE_SUPABASE_ANON_KEY` | مفتاح العميل العام لـ Supabase (اختياري) |

**تنبيه أمني:** كل متغير يبدأ بـ `VITE_` يمكن تضمينه في كود المتصفح ويصبح مرئيًا للمستخدم. لا تضع مفاتيح سرية أو مفاتيح إدارية أو `service_role` ضمن هذه المتغيرات.

## ربط خادم الاستخراج

عند ضبط `VITE_EXTRACTION_API_URL`، تستخدم الواجهة نقطة النهاية التالية:

**Request**

```http
POST {VITE_EXTRACTION_API_URL}/analyse
Content-Type: application/json
```

```json
{
  "url": "https://example.com/media"
}
```

تفاصيل مهمة:

- مهلة طلب العميل الحالية: 30 ثانية.
- لا تُرسل بيانات اعتماد المتصفح مع الطلب.
- يجب أن يعيد الخادم بنية متوافقة مع الأنواع المعرفة في `src/lib/extraction.ts`.
- يقبل فحص العميل روابط الوسائط باستخدام HTTPS فقط وفق منطق الواجهة الحالي.
- تحقق العميل من الاستجابة لا يغني عن التحقق من البيانات في الخادم.

### متطلبات Backend الأمنية

يجب تأمين خدمة الاستخراج قبل إتاحتها للعامة:

1. منع SSRF وعدم السماح بجلب عناوين عشوائية يرسلها المستخدم.
2. تطبيق قائمة سماح للمضيفين والنطاقات المدعومة.
3. التحقق من DNS وعناوين IP، بما فيها العناوين الداخلية والمحلية، وإعادة التحقق بعد إعادة التوجيه.
4. فرض حدود لحجم الاستجابة ومدة الاتصال وعدد التحويلات.
5. تطبيق Rate Limiting ومكافحة إساءة الاستخدام.
6. ضبط CORS على النطاقات المطلوبة فقط.
7. عدم تسجيل روابط حساسة أو بيانات شخصية دون حاجة وسياسة معلنة.

راجع [SECURITY.md](./SECURITY.md) قبل تشغيل خدمة الاستخراج.

## البناء والنشر

### إنشاء نسخة الإنتاج

```bash
npm ci
npm run build
```

مجلد ملفات النشر الناتج:

```text
dist/
```

### النشر على Cloudflare Pages

الطريقة الموصى بها هي ربط مستودع GitHub بمشروع Cloudflare Pages وضبط الإعدادات التالية:

| الإعداد | القيمة |
|---|---|
| Framework preset | Vite |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | جذر المستودع |

أضف متغيرات البيئة المطلوبة من إعدادات Cloudflare Pages، مع الفصل بين بيئتي Preview وProduction عند الحاجة.

> يحتوي المستودع على `deploy.mjs` مخصص لبيئة تشغيل معينة ويعتمد على أداة Cloudflare تنفيذية بمسار ثابت. لا يُعد بديلًا عامًا عن إعدادات Cloudflare Pages، ولا يُنصح بتشغيله محليًا على Windows قبل مراجعته وتهيئته للبيئة المستهدفة.

يتضمن المستودع ملفات مثل `public/_headers` و`public/_worker.js`. بعد النشر، افحص استجابات الموقع الفعلية وتأكد من تطبيق ترويسات الأمان وتقديم الملفات بالشكل المتوقع؛ وجود الملفات في المستودع وحده لا يثبت تطبيقها في الإنتاج.

## هيكل المشروع

```text
Vidoza-Web/
├── public/
│   ├── _headers
│   ├── _worker.js
│   ├── 404.html
│   ├── privacy.html
│   ├── terms.html
│   ├── robots.txt
│   └── sitemap.xml
├── src/
│   ├── components/
│   │   └── PlatformIcon.tsx
│   ├── lib/
│   │   ├── extraction.ts
│   │   ├── platforms.ts
│   │   └── supabase.ts
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── supabase/
│   └── migrations/
├── index.html
├── package.json
├── package-lock.json
├── vite.config.ts
├── tailwind.config.js
├── postcss.config.js
├── deploy.mjs
└── SECURITY.md
```

## الأمان والخصوصية

- يتم اكتشاف المنصة من الرابط محليًا داخل المتصفح.
- لا يُرسل الرابط إلى خادم استخراج ما لم يتم ضبط `VITE_EXTRACTION_API_URL`.
- عند تفعيل الخادم، يُرسل الرابط إليه للتحليل؛ راجع سياسة الخصوصية الخاصة بالخدمة وممارسات التسجيل والاحتفاظ بالبيانات.
- يحتفظ سجل الواجهة بالعناصر في `sessionStorage` بحد أقصى 10 عناصر، وليس في قاعدة بيانات دائمة ضمن التدفق الحالي.
- لا تضع أسرارًا في ملفات البيئة المخصصة للواجهة.
- افحص ترويسات HTTP في بيئة الإنتاج بعد كل عملية نشر.

للمزيد: [سياسة الأمان](./SECURITY.md) · [سياسة الخصوصية](https://vidoza-web.pages.dev/privacy.html) · [شروط الاستخدام](https://vidoza-web.pages.dev/terms.html)

## الاختبار واستكشاف الأخطاء

لا يوجد حاليًا أمر اختبار آلي معرف في `package.json`. قبل النشر نفّذ:

```bash
npm ci
npm run build
npm run preview
```

ثم اختبر يدويًا:

- الروابط الصحيحة والخاطئة وروابط النطاقات غير المدعومة.
- فشل الاتصال بخادم الاستخراج وانتهاء المهلة.
- استجابات Backend غير الصالحة أو الناقصة.
- روابط الوسائط غير الآمنة أو غير المدعومة.
- عرض الواجهة على أحجام الشاشات المختلفة.

### مشكلات شائعة

| المشكلة | ما يجب التحقق منه |
|---|---|
| فشل `npm ci` | إصدار Node.js، واتصال الشبكة، وسلامة `package-lock.json` |
| فشل `npm run build` | رسائل TypeScript والبناء الظاهرة في الطرفية |
| تعذر تحليل الرابط | قيمة `VITE_EXTRACTION_API_URL`، وتوافر Backend، ومسار `/analyse` |
| فشل طلب API من المتصفح | إعداد CORS، وشهادة HTTPS، وسجل أخطاء الخادم |
| عدم ظهور تغييرات البيئة | أعد تشغيل خادم Vite بعد تعديل ملفات البيئة |

## المساهمة

نرحب بالمساهمات التي تحسن تجربة الاستخدام أو الاعتمادية أو الأمان.

1. أنشئ Fork للمستودع.
2. أنشئ فرعًا مستقلًا للتغيير.
3. اجعل التعديلات صغيرة وواضحة.
4. لا تضف أسرارًا أو بيانات مستخدمين إلى Git.
5. نفّذ `npm run build` قبل إرسال Pull Request.
6. اشرح المشكلة والحل، وأرفق خطوات إعادة الإنتاج عند إصلاح خطأ.

## الترخيص

لم تتم إضافة معلومات ترخيص صريحة في هذا الملف. راجع ملفات المستودع أو مالك المشروع قبل إعادة الاستخدام أو التوزيع.

---

## English

**Vidoza Web** is an Arabic RTL frontend for recognizing media links from supported social platforms and preparing them for analysis through an optional external extraction backend.

### Supported platforms

Instagram · Facebook · X · Pinterest · Threads · TikTok · YouTube · Snapchat

Platform recognition is performed locally using the URL hostname. It does **not** mean that media extraction or downloading is implemented.

### Current implementation status

- Arabic RTL frontend: available.
- Local platform detection: available.
- Optional backend integration: supported through `VITE_EXTRACTION_API_URL`.
- Built-in extraction engine: not included.
- Complete media download flow: not yet implemented.
- Recent-link history: session-only storage, limited to 10 entries.
- Supabase: optional integration files exist, but it is not connected to the current frontend flow.

### Quick start

```bash
git clone https://github.com/vantom-404/Vidoza-Web.git
cd Vidoza-Web
npm ci
npm run dev
```

### Build

```bash
npm run build
npm run preview
```

The production output is generated in `dist/`. Deploy it using Cloudflare Pages with `npm run build` as the build command and `dist` as the output directory.

### Backend endpoint

When configured, the frontend sends:

```http
POST {VITE_EXTRACTION_API_URL}/analyse
Content-Type: application/json

{"url":"https://example.com/media"}
```

The backend must validate all submitted URLs and protect against SSRF, unsafe redirects, private IP ranges, oversized responses, and abuse. Never expose secret keys through frontend `VITE_*` variables.

**Live site:** https://vidoza-web.pages.dev  
**Repository:** https://github.com/vantom-404/Vidoza-Web

---

<div align="center">

**Vidoza Web** · Built by **VANTOM**

</div>
