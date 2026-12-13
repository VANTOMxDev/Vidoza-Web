<div align="center">

<img src="https://vidoza-web.pages.dev/icon.png" alt="شعار Vidoza" width="120" height="120" />

# Vidoza Web

### الصق الرابط · اكتشف المحتوى · اختر الجودة · نزّل

**منصة ويب عربية لاكتشاف وتحليل وتنزيل الوسائط العامة من 8 منصات، مع اختيار العناصر والجودات التي يوفرها المصدر.**

*A clean, Arabic-first media discovery and download experience for publicly accessible content.*

<br />

[![الموقع المباشر](https://img.shields.io/badge/الموقع_المباشر-vidoza--web.pages.dev-C51D24?style=for-the-badge)](https://vidoza-web.pages.dev)
[![المنصات](https://img.shields.io/badge/المنصات-8-191B1F?style=for-the-badge)](#-المنصات-المدعومة)
[![الحالة](https://img.shields.io/badge/الحالة-Live-2ea44f?style=for-the-badge)](https://vidoza-web.pages.dev)

[![React](https://img.shields.io/badge/React-18-149ECA?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-5-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Cloudflare Pages](https://img.shields.io/badge/Cloudflare_Pages-Edge-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://pages.cloudflare.com/)

[![GitHub stars](https://img.shields.io/github/stars/vantom-404/Vidoza-Web?style=flat-square&logo=github)](https://github.com/vantom-404/Vidoza-Web/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/vantom-404/Vidoza-Web?style=flat-square&logo=github)](https://github.com/vantom-404/Vidoza-Web/network/members)
[![GitHub issues](https://img.shields.io/github/issues/vantom-404/Vidoza-Web?style=flat-square&logo=github)](https://github.com/vantom-404/Vidoza-Web/issues)
[![Last commit](https://img.shields.io/github/last-commit/vantom-404/Vidoza-Web?style=flat-square&logo=git)](https://github.com/vantom-404/Vidoza-Web/commits/main)

[**🚀 افتح الموقع**](https://vidoza-web.pages.dev) ·
[**📱 المنصات المدعومة**](#-المنصات-المدعومة) ·
[**🧰 دليل المطور**](#-دليل-المطور) ·
[**🔒 الخصوصية**](https://vidoza-web.pages.dev/privacy) ·
[**📄 شروط الاستخدام**](https://vidoza-web.pages.dev/terms) ·
[**🐞 الإبلاغ عن مشكلة**](https://github.com/vantom-404/Vidoza-Web/issues)

</div>

---

## 📚 المحتويات

- [نظرة عامة](#-نظرة-عامة)
- [لماذا Vidoza؟](#-لماذا-vidoza)
- [المميزات](#-المميزات)
- [المنصات المدعومة](#-المنصات-المدعومة)
- [طريقة العمل](#-طريقة-العمل)
- [دليل المطور](#-دليل-المطور)
  - [التقنيات](#-التقنيات)
  - [البنية المعمارية](#-البنية-المعمارية)
  - [دورة معالجة الطلب](#-دورة-معالجة-الطلب)
  - [البدء محليًا](#-البدء-محليًا)
  - [واجهات API](#-واجهات-api)
  - [النشر](#-النشر)
  - [بنية المشروع](#-بنية-المشروع)
- [الخصوصية والأمان](#-الخصوصية-والأمان)
- [القيود والملاحظات](#-القيود-والملاحظات)
- [خارطة الطريق](#-خارطة-الطريق)
- [المساهمة](#-المساهمة)
- [الترخيص](#-الترخيص)
- [English](#-english)

## 📖 نظرة عامة

**Vidoza Web** هي واجهة ويب عربية لتسهيل اكتشاف الوسائط العامة وتحليلها وتنزيلها من المنصات المدعومة.

الفكرة بسيطة: **رابط واحد يكفي للبدء**. الصق رابط المحتوى، وسيحاول الموقع تحديد المنصة تلقائيًا، ثم يطلب تحليل الوسائط المتاحة من خدمة المعالجة، ويعرض النتائج التي أعادها المصدر لتختار العنصر والجودة المناسبين.

يعتمد المشروع على واجهة عربية باتجاه RTL، وتصميم متجاوب، وهوية Vidoza الداكنة مع اللون الأحمر المميز.

> المنصة مخصصة للمحتوى المتاح للعامة الذي يحق للمستخدم الوصول إليه وتنزيله. اكتشاف المنصة لا يعني ضمان استخراج كل منشور أو كل صيغة أو جودة.

## 💡 لماذا Vidoza؟

| التحدي | ما يقدمه Vidoza |
|---|---|
| اختيار المنصة يدويًا قبل إدخال الرابط | اكتشاف المنصة تلقائيًا من الرابط |
| عدم وضوح الصيغ والجودات | عرض الخيارات التي تعيدها خدمة التحليل |
| المنشورات متعددة العناصر | إتاحة اختيار العناصر التي تم استخراجها |
| الحاجة إلى تنزيل عدة ملفات | تجميع العناصر المحددة في ZIP عند نجاح تنزيلها |
| واجهات معقدة أو تتطلب حسابًا | تجربة مباشرة دون مطالبة المستخدم بكلمات مرور حساباته الاجتماعية |

## ✨ المميزات

| الميزة | الوصف |
|---|---|
| 🔍 **اكتشاف المنصة** | تحديد المنصة من الرابط باستخدام تعريفات المنصات داخل التطبيق |
| ⚡ **تحليل الوسائط** | إرسال الرابط إلى خدمة التحليل واستلام الوسائط المتاحة |
| 🎬 **اختيار الجودة** | عرض الصيغ والجودات التي يوفرها رد التحليل، دون اختلاق خيارات غير متاحة |
| 🎧 **الفيديو والصوت** | التعامل مع مسارات الفيديو والصوت وفق ما يعيده المصدر |
| 🖼️ **المنشورات متعددة العناصر** | اختيار عناصر الوسائط التي نجح استخراجها |
| 📦 **تنزيل ZIP** | تجميع الملفات المختارة في أرشيف واحد من خلال الواجهة |
| 📚 **أدلة المنصات** | صفحات إرشادية مستقلة للمنصات المدعومة |
| 🕘 **سجل الجلسة** | سجل مؤقت لروابط التحليل ضمن جلسة التصفح |
| 🔗 **الروابط المشتركة** | استقبال رابط مدعوم عبر معامل `?url=` |
| 📱 **واجهة متجاوبة** | تجربة مناسبة للشاشات الكبيرة والهواتف |
| ♿ **إمكانية الوصول** | حالات تفاعل واضحة واحترام إعداد تقليل الحركة |
| 🔒 **صفحات قانونية** | صفحات سياسة الخصوصية وشروط الاستخدام |

### سلوك التنزيل

- الخيارات المعروضة تعتمد على البيانات التي تعيدها خدمة التحليل.
- قد يعيد المصدر الصوت والفيديو كمسارين منفصلين؛ في هذه الحالة يمكن تنزيلهما كملفين منفصلين.
- لا يفترض الموقع دمج مسارات الصوت والفيديو في ملف واحد.
- تنزيل المجموعات وإنشاء ZIP يعتمدان على نجاح استخراج العناصر وتنزيلها.

## 📱 المنصات المدعومة

يتضمن المشروع اكتشافًا للمنصات وصفحات إرشادية مستقلة لها:

| المنصة | أنواع المحتوى المستهدفة | صفحة الدليل |
|---|---|---|
| **Instagram** | Reels · منشورات · صور · Carousel | [افتح الدليل](https://vidoza-web.pages.dev/instagram) |
| **Facebook** | فيديو · Reels · ألبومات | [افتح الدليل](https://vidoza-web.pages.dev/facebook) |
| **X** | فيديو · صور | [افتح الدليل](https://vidoza-web.pages.dev/x) |
| **Pinterest** | صور · فيديو | [افتح الدليل](https://vidoza-web.pages.dev/pinterest) |
| **Threads** | منشورات فيديو · صور | [افتح الدليل](https://vidoza-web.pages.dev/threads) |
| **TikTok** | فيديو · صوت | [افتح الدليل](https://vidoza-web.pages.dev/tiktok) |
| **YouTube** | فيديو · Shorts · صوت | [افتح الدليل](https://vidoza-web.pages.dev/youtube) |
| **Snapchat** | Spotlight · محتوى عام | [افتح الدليل](https://vidoza-web.pages.dev/snapchat) |

**ملاحظة:** الدعم الفعلي يتأثر بإتاحة المحتوى وسياسات المنصة وآلية تقديم الوسائط. المحتوى الخاص أو المحمي أو الذي يتطلب تسجيل دخول غير مضمون، ولا يهدف المشروع إلى تجاوز أنظمة الحماية أو قيود الوصول.

## 🔄 طريقة العمل

```text
  1. لصق الرابط  →  2. اكتشاف المنصة  →  3. تحليل الوسائط  →  4. اختيار وتنزيل
```

1. **الصق الرابط:** أدخل رابطًا عامًا من إحدى المنصات المدعومة.
2. **اكتشاف المصدر:** يتعرف التطبيق على المنصة من خلال سجل تعريفات المنصات.
3. **تحليل المحتوى:** يرسل التطبيق طلبًا إلى Worker لتحليل الوسائط المتاحة.
4. **اختيار النتائج:** راجع العناصر والصيغ والجودات التي أعادها التحليل.
5. **التنزيل:** نزّل العنصر المطلوب أو اجمع العناصر المحددة في ZIP.

## 🧰 دليل المطور

### 🛠 التقنيات

| الطبقة | التقنية | الاستخدام |
|---|---|---|
| الواجهة | React 18 | بناء واجهة المستخدم |
| اللغة | TypeScript 5 | كتابة كود منظم مع فحص الأنواع |
| البناء | Vite 5 | خادم التطوير وبناء الإنتاج |
| التنسيق | Tailwind CSS 3 | تصميم الواجهة المتجاوبة |
| التشغيل الطرفي | Cloudflare Pages Worker | واجهات تحليل الوسائط وتقديم التنزيل |
| تخزين المتصفح | sessionStorage | سجل مؤقت مرتبط بتبويب المتصفح |
| الأرشفة | ZIP utility في الواجهة | تجميع الملفات المحددة |

### 🏗 البنية المعمارية

تتولى الواجهة مسؤولية إدخال الرابط والتعرف على المنصة وعرض النتائج واختيار الوسائط وتجميع ملفات ZIP. ويتولى Worker توفير نقطة الاتصال الخلفية لتحليل الروابط وتقديم الملفات المطلوبة.

```mermaid
flowchart TD
    USER[المستخدم]
    UI[واجهة React و TypeScript]
    DETECT[اكتشاف المنصة]
    ANALYSE[POST /api/analyse]
    WORKER[Cloudflare Pages Worker]
    EXTRACT[معالج استخراج المنصة]
    RESULTS[الوسائط والصيغ المتاحة]
    DOWNLOAD[GET /api/download]
    PROXY[التحقق وتقديم ملف الوسائط]
    ZIP[إنشاء ZIP في الواجهة]
    FILES[الملفات المنزلة]

    USER --> UI
    UI --> DETECT
    DETECT --> ANALYSE
    ANALYSE --> WORKER
    WORKER --> EXTRACT
    EXTRACT --> RESULTS
    RESULTS --> UI
    UI --> DOWNLOAD
    DOWNLOAD --> WORKER
    WORKER --> PROXY
    PROXY --> FILES
    RESULTS --> ZIP
    ZIP --> FILES
```

### 🔁 دورة معالجة الطلب

| المرحلة | المكوّن | المسؤولية |
|---|---|---|
| 1 | المتصفح | استقبال الرابط والتحقق الأولي منه |
| 2 | تعريفات المنصات | تحديد مصدر الرابط |
| 3 | `POST /api/analyse` | إرسال طلب تحليل المحتوى |
| 4 | Worker | معالجة الطلب وإرجاع بيانات الوسائط المتاحة |
| 5 | الواجهة | عرض العناصر والصيغ والجودات |
| 6 | `GET /api/download` | طلب تنزيل الوسيط المحدد عبر نقطة التنزيل |
| 7 | المتصفح | حفظ الملف أو تجميع الملفات المحددة |

### 💻 البدء محليًا

#### المتطلبات

- Node.js بإصدار LTS حديث.
- npm.
- متصفح حديث.

#### 1. استنساخ المستودع

```bash
git clone https://github.com/vantom-404/Vidoza-Web.git
cd Vidoza-Web
```

#### 2. تثبيت الاعتماديات

```bash
npm install
```

#### 3. تشغيل بيئة التطوير

```bash
npm run dev
```

افتح عنوان التطوير الذي يعرضه Vite في الطرفية.

#### أوامر المشروع

| الأمر | الوظيفة |
|---|---|
| `npm run dev` | تشغيل خادم التطوير |
| `npm run build` | إنشاء نسخة الإنتاج داخل `dist/` |
| `npm run preview` | معاينة نسخة الإنتاج محليًا |

> تشغيل واجهة Vite محليًا لا يعني تلقائيًا تشغيل بيئة Worker الإنتاجية. اختبر تكامل API باستخدام إعدادات Cloudflare المحلية المناسبة للمشروع عند الحاجة.

### 🔌 واجهات API

تتواصل الواجهة مع Worker عبر المسارات التالية:

| الطريقة | المسار | الوظيفة |
|---|---|---|
| `POST` | `/api/analyse` | تحليل رابط عام وإرجاع عناصر الوسائط والصيغ المتاحة |
| `GET` | `/api/download` | تقديم ملف الوسائط المحدد عبر خدمة التنزيل |

#### تحليل رابط

**الطلب:**

```http
POST /api/analyse
Content-Type: application/json

{
  "url": "https://www.example.com/public-post"
}
```

الرابط أعلاه مثال توضيحي وليس رابط منصة مدعومة بعينها. تفاصيل التحقق من الطلب وبنية الاستجابة الفعلية موجودة في:

- عميل API في الواجهة: `src/lib/extraction.ts`
- تنفيذ Worker: `public/_worker.js`

#### تنزيل عنصر وسائط

تستدعي الواجهة `/api/download` باستخدام الوسيط المحدد والمعاملات التي يتوقعها Worker. راجع تنفيذ الطرفين قبل تغيير أسماء الحقول أو طريقة تمرير رابط الوسائط.

> عند تعديل عقد API، حدّث الواجهة وWorker معًا، ثم اختبر التحليل والتنزيل الفعليين.

### 🚀 النشر على Cloudflare Pages

المشروع مصمم للعمل على Cloudflare Pages مع نشر وظائف Worker/API وفق إعدادات المشروع.

| الإعداد | القيمة |
|---|---|
| Framework preset | Vite |
| Build command | `npm run build` |
| Build output directory | `dist` |

#### بناء نسخة الإنتاج محليًا

```bash
npm run build
npm run preview
```

#### ملاحظة مهمة حول Worker

يوجد تنفيذ API في `public/_worker.js`. يجب التأكد من نشره ضمن إعداد Cloudflare Pages/Worker الصحيح للمشروع.

**رفع ملفات `dist/` الثابتة وحدها لا يكفي لتشغيل واجهات API.** بعد النشر، تحقق من أن Worker يعمل وأن المسارين التاليين متاحان:

- `/api/analyse`
- `/api/download`

يحتوي المستودع أيضًا على `deploy.mjs`، وهو سكربت نشر يعتمد على مسار أداة Cloudflare خاص ببيئة تشغيله الأصلية؛ راجعه وعدّله قبل استخدامه على نظام تشغيل مختلف، ولا تعتبره أمر نشر محمولًا على Windows بصورته الحالية.

### 🗂️ بنية المشروع

نظرة مختارة على الملفات والمجلدات الرئيسية:

```text
Vidoza-Web/
├── public/
│   ├── _worker.js              # واجهات تحليل وتنزيل الوسائط
│   ├── _headers                # ترويسات الاستجابة الثابتة
│   ├── site.webmanifest        # بيانات تطبيق الويب
│   ├── privacy.html            # سياسة الخصوصية
│   └── terms.html              # شروط الاستخدام
├── src/
│   ├── App.tsx                 # الواجهة الرئيسية
│   ├── main.tsx                # نقطة دخول React
│   ├── index.css               # التنسيقات العامة
│   ├── components/
│   │   └── PlatformIcon.tsx    # أيقونات المنصات
│   └── lib/
│       ├── platforms.ts        # تعريف المنصات واكتشاف الروابط
│       ├── extraction.ts       # عميل API والتحقق من الاستجابات
│       ├── zip.ts              # إنشاء ملفات ZIP
│       └── supabase.ts         # تكامل Supabase الاختياري
├── supabase/
│   └── migrations/             # ترحيلات قاعدة البيانات الاختيارية
├── deploy.mjs                  # أداة نشر مرتبطة بالبيئة
├── index.html                  # بيانات HTML وSEO
├── package.json
├── tailwind.config.js
└── vite.config.ts
```

هذه شجرة مختارة للتوضيح وليست قائمة حصرية بكل ملفات المستودع. وجود ملفات تكامل اختيارية لا يعني بالضرورة أن ميزة تعتمد عليها مفعّلة في مسار الاستخدام الأساسي.

## 🔒 الخصوصية والأمان

- لا يطلب التطبيق كلمات مرور حسابات المستخدمين على المنصات الاجتماعية.
- الاستخدام المقصود مخصص للمحتوى العام الذي يحق للمستخدم الوصول إليه وتنزيله.
- سجل الروابط مؤقت داخل `sessionStorage` ومرتبط بجلسة/تبويب المتصفح، وليس قاعدة بيانات دائمة للمستخدم.
- تمر طلبات التنزيل عبر Worker بدل الاعتماد على وجهة يحددها العميل دون تحقق.
- يتضمن تنفيذ Worker آليات للتحقق من عناوين URL والمضيفين والتحويلات وحدود الطلبات وحجم الاستجابة؛ راجع الكود الفعلي قبل توسيع صلاحيات Proxy أو إضافة مصادر جديدة.
- لا توجد حماية مطلقة من جميع مخاطر DNS أو تغيّر الوجهة على مستوى الشبكة؛ يجب مراجعة نموذج التهديد عند تعديل منطق جلب الروابط الخارجية.

للتفاصيل: [سياسة الخصوصية](https://vidoza-web.pages.dev/privacy) · [شروط الاستخدام](https://vidoza-web.pages.dev/terms)

## ⚠️ القيود والملاحظات

- تغيّر المنصات آليات عرض المحتوى وتقديم الوسائط وسياسات الوصول باستمرار؛ لذلك قد يتوقف استخراج منصة مؤقتًا.
- المحتوى الخاص أو المقيد أو المحمي بتسجيل الدخول غير مضمون.
- نجاح اكتشاف المنصة لا يضمن نجاح استخراج الوسائط.
- روابط CDN المؤقتة قد تنتهي صلاحيتها؛ أعد تحليل الرابط الأصلي إذا فشل التنزيل.
- قد يتم إرجاع الصوت والفيديو كملفين منفصلين؛ لا يعد دمجهما تلقائيًا في ملف واحد ميزة مضمونة في الموقع.
- تعتمد نتائج التنزيل على الوسائط التي يعيدها المصدر وعلى نجاح طلبات التنزيل.
- ملفات Supabase اختيارية، ولا ينبغي اعتبار وجودها دليلًا على تفعيل ميزة تعتمد على قاعدة بيانات.
- راجع التنفيذ الحالي في الواجهة وWorker قبل اعتبار أي تسمية في الواجهة ضمانًا لدعم صيغة أو منصة.

## 🗺️ خارطة الطريق

- [ ] تحسين ثبات استخراج الوسائط مع تغيّرات المنصات.
- [ ] تحسين تجربة تنزيل الملفات الكبيرة.
- [ ] تعميق التكامل بين الموقع وتطبيق Vidoza Android.
- [ ] تطوير صفحات الإرشاد والأسئلة الشائعة للمنصات.
- [ ] توسيع اختبارات التكامل لمسارات التحليل والتنزيل.

## 🤝 المساهمة

نرحب بتقارير الأخطاء والتحسينات والمساهمات العملية.

1. أنشئ Fork للمستودع.
2. أنشئ فرعًا مستقلًا للتغيير.
3. حافظ على تجربة العربية واتجاه RTL والتصميم المتجاوب.
4. حافظ على توافق عقد API بين الواجهة وWorker، أو حدّث الطرفين معًا.
5. اختبر المسارات المتأثرة محليًا قبل فتح Pull Request.
6. وضّح في طلب الدمج ما الذي تغيّر وما الاختبارات التي نفذتها.

- [الإبلاغ عن مشكلة](https://github.com/vantom-404/Vidoza-Web/issues)
- [اقتراح ميزة](https://github.com/vantom-404/Vidoza-Web/issues/new)

## 📄 الترخيص

لا يوجد ملف ترخيص مستقل مؤكد في المستودع حاليًا. إلى أن تتم إضافة ترخيص صريح، لا تفترض أن الشيفرة متاحة لإعادة التوزيع أو الاستخدام التجاري.

---

## 🌐 English

Vidoza Web is an Arabic-first web application for discovering, analyzing, and downloading publicly accessible media from supported platforms.

### Highlights

- Automatic platform recognition from supported URLs.
- Server-side media analysis through a Cloudflare Worker.
- Media item and quality selection based on the extraction response.
- Separate audio/video downloads when the source exposes separate streams.
- ZIP packaging for selected media items.
- Dedicated guide pages for eight supported platforms.
- Responsive RTL interface and temporary tab-scoped history.

### Supported platforms

Instagram, Facebook, X, Pinterest, Threads, TikTok, YouTube, and Snapchat.

Platform detection does not guarantee successful extraction for every post, format, or quality. Availability depends on public access, source-platform behavior, and the extraction service.

### Development

```bash
git clone https://github.com/vantom-404/Vidoza-Web.git
cd Vidoza-Web
npm install
npm run dev
```

Available scripts:

- `npm run dev` — start the development server.
- `npm run build` — create the production frontend in `dist/`.
- `npm run preview` — preview the production build locally.

### API

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/analyse` | Analyze a supported public media URL |
| `GET` | `/api/download` | Deliver the selected media through the Worker |

The frontend API client is located at `src/lib/extraction.ts`; the Worker implementation is located at `public/_worker.js`.

### Deployment

The project targets Cloudflare Pages. Use `npm run build` with `dist/` as the build output directory, and ensure the Pages Worker/API is deployed with the project. Uploading static assets alone does not provide the API endpoints.

### Privacy and limitations

The application does not request social-platform passwords. Private or login-protected content is not guaranteed to work. Temporary media URLs may expire, and audio/video streams may be delivered as separate files. Review the current Worker implementation and its security assumptions before changing proxy behavior.

### License

No standalone license has been confirmed in the repository. Do not assume redistribution or commercial-use permissions until an explicit license is added.

---

<div align="center">

<img src="https://vidoza-web.pages.dev/icon.png" alt="Vidoza" width="48" height="48" />

**Vidoza** — الصق الرابط، وخلّي Vidoza يتعرف عليه

تطوير <strong>VANTOM</strong> 🐍

[الموقع](https://vidoza-web.pages.dev) · [المستودع](https://github.com/vantom-404/Vidoza-Web) · [المشكلات](https://github.com/vantom-404/Vidoza-Web/issues)

</div>
