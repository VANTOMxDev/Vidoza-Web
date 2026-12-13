<div align="center">

<img src="https://vidoza-web.pages.dev/icon.png" alt="Vidoza logo / شعار Vidoza" width="120" height="120" />

# Vidoza Web

### الصق الرابط · اكتشف المحتوى · اختر الجودة · نزّل
### Paste a link · Discover media · Choose quality · Download

**منصة ويب عربية لاكتشاف وتحليل وتنزيل الوسائط العامة من 8 منصات، مع اختيار العناصر والجودات التي يوفرها المصدر.**

**An Arabic-first web app to discover, analyze, and download publicly accessible media from 8 platforms, with media and quality selection based on source availability.**

<br />

[![🌐 LIVE WEBSITE](https://img.shields.io/badge/الموقع_المباشر-vidoza--web.pages.dev-C51D24?style=for-the-badge)](https://vidoza-web.pages.dev)
[![Supported platforms](https://img.shields.io/badge/Platforms-8-191B1F?style=for-the-badge)](#-المنصات-المدعومة--supported-platforms)
[![Status](https://img.shields.io/badge/Status-Live-2ea44f?style=for-the-badge)](https://vidoza-web.pages.dev)

[![React](https://img.shields.io/badge/React-18-149ECA?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-5-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Cloudflare Pages](https://img.shields.io/badge/Cloudflare_Pages-Edge-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://pages.cloudflare.com/)

[![GitHub stars](https://img.shields.io/github/stars/vantom-404/Vidoza-Web?style=flat-square&logo=github)](https://github.com/vantom-404/Vidoza-Web/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/vantom-404/Vidoza-Web?style=flat-square&logo=github)](https://github.com/vantom-404/Vidoza-Web/network/members)
[![GitHub issues](https://img.shields.io/github/issues/vantom-404/Vidoza-Web?style=flat-square&logo=github)](https://github.com/vantom-404/Vidoza-Web/issues)
[![Last commit](https://img.shields.io/github/last-commit/vantom-404/Vidoza-Web?style=flat-square&logo=git)](https://github.com/vantom-404/Vidoza-Web/commits/main)

[**🚀 افتح الموقع / Live Website**](https://vidoza-web.pages.dev) ·
[**📱 المنصات / Platforms**](#-المنصات-المدعومة--supported-platforms) ·
[**🧰 دليل المطور / Developer Guide**](#-دليل-المطور--developer-guide) ·
[**🔒 الخصوصية / Privacy**](https://vidoza-web.pages.dev/privacy) ·
[**📄 الشروط / Terms**](https://vidoza-web.pages.dev/terms) ·
[**🐞 الإبلاغ عن مشكلة / Report an issue**](https://github.com/vantom-404/Vidoza-Web/issues)

</div>

---

## 📚 المحتويات | Contents

- [نظرة عامة | Overview](#-نظرة-عامة--overview)
- [لماذا Vidoza؟ | Why Vidoza?](#-لماذا-vidoza--why-vidoza)
- [المميزات | Features](#-المميزات--features)
- [المنصات المدعومة | Supported platforms](#-المنصات-المدعومة--supported-platforms)
- [طريقة العمل | How it works](#-طريقة-العمل--how-it-works)
- [دليل المطور | Developer guide](#-دليل-المطور--developer-guide)
- [الخصوصية والأمان | Privacy and security](#-الخصوصية-والأمان--privacy-and-security)
- [القيود والملاحظات | Limitations](#-القيود-والملاحظات--limitations)
- [خارطة الطريق | Roadmap](#-خارطة-الطريق--roadmap)
- [المساهمة | Contributing](#-المساهمة--contributing)
- [الترخيص | License](#-الترخيص--license)

## 📖 نظرة عامة | Overview

**Vidoza Web** هي واجهة ويب عربية لتسهيل اكتشاف الوسائط العامة وتحليلها وتنزيلها من المنصات المدعومة.

**Vidoza Web** is an Arabic-first web application for discovering, analyzing, and downloading publicly accessible media from supported platforms.

الفكرة بسيطة: **رابط واحد يكفي للبدء**. الصق رابط المحتوى، وسيحاول الموقع تحديد المنصة تلقائيًا، ثم يطلب تحليل الوسائط المتاحة من خدمة المعالجة، ويعرض النتائج التي أعادها المصدر لتختار العنصر والجودة المناسبين.

The workflow is simple: **one link is all you need to get started**. Paste a URL, let the app identify the platform, request media analysis, and review the items and qualities actually returned by the source.

يعتمد المشروع على واجهة عربية باتجاه RTL، وتصميم متجاوب، وهوية Vidoza الداكنة مع اللون الأحمر المميز.

The project features an Arabic right-to-left (RTL) interface, responsive layouts, and Vidoza's dark visual identity with its signature red accent.

> **تنبيه | Notice:** المنصة مخصصة للمحتوى المتاح للعامة الذي يحق للمستخدم الوصول إليه وتنزيله. اكتشاف المنصة لا يضمن استخراج كل منشور أو كل صيغة أو جودة.
>
> The application is intended for publicly accessible content that users are authorized to access and download. Platform detection does not guarantee extraction of every post, format, or quality.

## 💡 لماذا Vidoza؟ | Why Vidoza?

| التحدي | Challenge | ما يقدمه Vidoza | What Vidoza offers |
|---|---|---|---|
| اختيار المنصة يدويًا | Manually selecting a platform | اكتشاف المنصة تلقائيًا من الرابط | Automatic platform detection from the URL |
| عدم وضوح الصيغ والجودات | Unclear formats and qualities | عرض الخيارات التي تعيدها خدمة التحليل | Show formats and qualities returned by the analyzer |
| المنشورات متعددة العناصر | Multi-item posts | اختيار العناصر التي تم استخراجها | Select successfully extracted media items |
| تنزيل عدة ملفات | Downloading multiple files | تجميع العناصر المحددة في ZIP عند نجاح التنزيل | Package selected items into a ZIP when downloads succeed |
| واجهات معقدة أو تتطلب حسابًا | Complex interfaces or mandatory accounts | تجربة مباشرة دون طلب كلمات مرور الحسابات الاجتماعية | A direct workflow that does not ask for social account passwords |

## ✨ المميزات | Features

| الميزة | Feature | الوصف | Description |
|---|---|---|---|
| 🔍 اكتشاف المنصة | Platform detection | تحديد المنصة من الرابط باستخدام تعريفات المنصات داخل التطبيق | Identify the source using the app's platform definitions |
| ⚡ تحليل الوسائط | Media analysis | إرسال الرابط إلى خدمة التحليل واستلام الوسائط المتاحة | Send the URL to the analyzer and receive available media |
| 🎬 اختيار الجودة | Quality selection | عرض الصيغ والجودات التي يوفرها رد التحليل | Display formats and qualities returned by the analysis response |
| 🎧 الفيديو والصوت | Video and audio | التعامل مع مسارات الفيديو والصوت وفق ما يعيده المصدر | Handle video and audio streams according to source availability |
| 🖼️ المنشورات متعددة العناصر | Multi-item posts | اختيار عناصر الوسائط التي نجح استخراجها | Select media items that were successfully extracted |
| 📦 تنزيل ZIP | ZIP downloads | تجميع الملفات المختارة في أرشيف واحد من خلال الواجهة | Package selected files into one archive in the frontend |
| 📚 أدلة المنصات | Platform guides | صفحات إرشادية مستقلة للمنصات المدعومة | Dedicated guide pages for supported platforms |
| 🕘 سجل الجلسة | Session history | سجل مؤقت لروابط التحليل ضمن جلسة التصفح | Temporary history of analyzed URLs within the browser session |
| 🔗 الروابط المشتركة | Shared links | استقبال رابط مدعوم عبر معامل `?url=` | Accept a supported URL through the `?url=` query parameter |
| 📱 واجهة متجاوبة | Responsive UI | تجربة مناسبة للشاشات الكبيرة والهواتف | Layouts for desktop and mobile screens |
| ♿ إمكانية الوصول | Accessibility | حالات تفاعل واضحة واحترام إعداد تقليل الحركة | Clear interaction states and reduced-motion preferences |
| 🔒 صفحات قانونية | Legal pages | صفحات سياسة الخصوصية وشروط الاستخدام | Privacy policy and terms of use pages |

### سلوك التنزيل | Download behavior

- الخيارات المعروضة تعتمد على البيانات التي تعيدها خدمة التحليل.
  - Available options depend on the data returned by the analysis service.
- قد يعيد المصدر الصوت والفيديو كمسارين منفصلين؛ في هذه الحالة يمكن تنزيلهما كملفين منفصلين.
  - The source may expose audio and video as separate streams; these can be downloaded as separate files.
- لا يفترض الموقع دمج مسارات الصوت والفيديو في ملف واحد.
  - The website does not claim to merge separate audio and video streams into one file.
- تنزيل المجموعات وإنشاء ZIP يعتمدان على نجاح استخراج العناصر وتنزيلها.
  - Batch downloads and ZIP creation depend on successful extraction and downloads.

## 📱 المنصات المدعومة | Supported platforms

يتضمن المشروع اكتشافًا للمنصات وصفحات إرشادية مستقلة لها.

The project includes platform detection and dedicated guide pages for the following services.

| المنصة | Platform | أنواع المحتوى المستهدفة | Content types | صفحة الدليل | Guide |
|---|---|---|---|---|---|
| Instagram | Instagram | Reels · منشورات · صور · Carousel | Reels · Posts · Images · Carousel | [افتح / Open](https://vidoza-web.pages.dev/instagram) | [Guide](https://vidoza-web.pages.dev/instagram) |
| Facebook | Facebook | فيديو · Reels · ألبومات | Video · Reels · Albums | [افتح / Open](https://vidoza-web.pages.dev/facebook) | [Guide](https://vidoza-web.pages.dev/facebook) |
| X | X | فيديو · صور | Video · Images | [افتح / Open](https://vidoza-web.pages.dev/x) | [Guide](https://vidoza-web.pages.dev/x) |
| Pinterest | Pinterest | صور · فيديو | Images · Video | [افتح / Open](https://vidoza-web.pages.dev/pinterest) | [Guide](https://vidoza-web.pages.dev/pinterest) |
| Threads | Threads | منشورات فيديو · صور | Video posts · Images | [افتح / Open](https://vidoza-web.pages.dev/threads) | [Guide](https://vidoza-web.pages.dev/threads) |
| TikTok | TikTok | فيديو · صوت | Video · Audio | [افتح / Open](https://vidoza-web.pages.dev/tiktok) | [Guide](https://vidoza-web.pages.dev/tiktok) |
| YouTube | YouTube | فيديو · Shorts · صوت | Videos · Shorts · Audio | [افتح / Open](https://vidoza-web.pages.dev/youtube) | [Guide](https://vidoza-web.pages.dev/youtube) |
| Snapchat | Snapchat | Spotlight · محتوى عام | Spotlight · Public content | [افتح / Open](https://vidoza-web.pages.dev/snapchat) | [Guide](https://vidoza-web.pages.dev/snapchat) |

**ملاحظة | Note:** الدعم الفعلي يتأثر بإتاحة المحتوى وسياسات المنصة وآلية تقديم الوسائط. المحتوى الخاص أو المحمي أو الذي يتطلب تسجيل دخول غير مضمون، ولا يهدف المشروع إلى تجاوز أنظمة الحماية أو قيود الوصول.

Actual availability depends on public access, platform policies, and media delivery behavior. Private, protected, or login-required content is not guaranteed to work. The project is not intended to bypass access controls or platform protections.

## 🔄 طريقة العمل | How it works

```text
  1. لصق الرابط       →  2. اكتشاف المنصة  →  3. تحليل الوسائط  →  4. اختيار وتنزيل
     Paste URL       →     Detect source  →    Analyze media   →   Select & download
```

1. **الصق الرابط | Paste a URL:** أدخل رابطًا عامًا من إحدى المنصات المدعومة.
   - Enter a publicly accessible URL from a supported platform.
2. **اكتشاف المصدر | Detect the source:** يتعرف التطبيق على المنصة من خلال سجل تعريفات المنصات.
   - The app identifies the platform using its platform registry.
3. **تحليل المحتوى | Analyze media:** يرسل التطبيق طلبًا إلى Worker لتحليل الوسائط المتاحة.
   - The app sends a request to the Worker to analyze available media.
4. **اختيار النتائج | Select results:** راجع العناصر والصيغ والجودات التي أعادها التحليل.
   - Review the media items, formats, and qualities returned by the analyzer.
5. **التنزيل | Download:** نزّل العنصر المطلوب أو اجمع العناصر المحددة في ZIP.
   - Download an individual item or package selected items into a ZIP archive.

## 🧰 دليل المطور | Developer guide

### 🛠 التقنيات | Technology stack

| الطبقة | Layer | التقنية | Technology | الاستخدام | Purpose |
|---|---|---|---|---|---|
| الواجهة | Frontend | React 18 | React 18 | بناء واجهة المستخدم | Build the user interface |
| اللغة | Language | TypeScript 5 | TypeScript 5 | كتابة كود منظم مع فحص الأنواع | Typed and maintainable application code |
| البناء | Build tooling | Vite 5 | Vite 5 | خادم التطوير وبناء الإنتاج | Development server and production builds |
| التنسيق | Styling | Tailwind CSS 3 | Tailwind CSS 3 | تصميم الواجهة المتجاوبة | Responsive interface styling |
| التشغيل الطرفي | Edge runtime | Cloudflare Pages Worker | Cloudflare Pages Worker | واجهات تحليل الوسائط وتقديم التنزيل | Media analysis and download endpoints |
| تخزين المتصفح | Browser storage | sessionStorage | sessionStorage | سجل مؤقت مرتبط بتبويب المتصفح | Temporary tab-scoped history |
| الأرشفة | Archiving | ZIP utility | ZIP utility | تجميع الملفات المحددة | Package selected files |

### 🏗 البنية المعمارية | Architecture

تتولى الواجهة مسؤولية إدخال الرابط والتعرف على المنصة وعرض النتائج واختيار الوسائط وتجميع ملفات ZIP. ويتولى Worker توفير نقطة الاتصال الخلفية لتحليل الروابط وتقديم الملفات المطلوبة.

The frontend handles URL input, platform recognition, result rendering, media selection, and ZIP packaging. The Worker provides the backend API boundary for media analysis and file delivery.

```mermaid
flowchart TD
    USER["المستخدم / User"]
    UI["واجهة React + TypeScript"]
    DETECT["اكتشاف المنصة / Platform detection"]
    ANALYSE["POST /api/analyse"]
    WORKER["Cloudflare Pages Worker"]
    EXTRACT["معالج الاستخراج / Extraction handler"]
    RESULTS["الوسائط والصيغ / Media and variants"]
    DOWNLOAD["GET /api/download"]
    PROXY["التحقق وتقديم الملف / Validated media delivery"]
    ZIP["إنشاء ZIP / ZIP packaging"]
    FILES["الملفات المنزلة / Downloaded files"]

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

### 🔁 دورة معالجة الطلب | Request lifecycle

| المرحلة | Stage | المكوّن | Component | المسؤولية | Responsibility |
|---|---|---|---|---|---|
| 1 | 1 | المتصفح | Browser | استقبال الرابط والتحقق الأولي منه | Accept and initially validate the URL |
| 2 | 2 | تعريفات المنصات | Platform registry | تحديد مصدر الرابط | Identify the source platform |
| 3 | 3 | `POST /api/analyse` | `POST /api/analyse` | إرسال طلب تحليل المحتوى | Request media analysis |
| 4 | 4 | Worker | Worker | معالجة الطلب وإرجاع بيانات الوسائط المتاحة | Process the request and return available media data |
| 5 | 5 | الواجهة | Frontend | عرض العناصر والصيغ والجودات | Render available items, formats, and qualities |
| 6 | 6 | `GET /api/download` | `GET /api/download` | طلب تنزيل الوسيط المحدد عبر نقطة التنزيل | Request the selected media through the download endpoint |
| 7 | 7 | المتصفح | Browser | حفظ الملف أو تجميع الملفات المحددة | Save the file or package selected files |

### 💻 البدء محليًا | Getting started

#### المتطلبات | Prerequisites

- Node.js بإصدار LTS حديث.
  - A recent Node.js LTS release.
- npm.
  - npm package manager.
- متصفح حديث.
  - A modern web browser.

#### 1. استنساخ المستودع | Clone the repository

```bash
git clone https://github.com/vantom-404/Vidoza-Web.git
cd Vidoza-Web
```

#### 2. تثبيت الاعتماديات | Install dependencies

```bash
npm install
```

#### 3. تشغيل بيئة التطوير | Start the development server

```bash
npm run dev
```

افتح عنوان التطوير الذي يعرضه Vite في الطرفية.

Open the local development URL printed by Vite in your terminal.

#### أوامر المشروع | Available scripts

| الأمر | Command | الوظيفة | Description |
|---|---|---|---|
| `npm run dev` | `npm run dev` | تشغيل خادم التطوير | Start the development server |
| `npm run build` | `npm run build` | إنشاء نسخة الإنتاج داخل `dist/` | Build the production frontend in `dist/` |
| `npm run preview` | `npm run preview` | معاينة نسخة الإنتاج محليًا | Preview the production build locally |

> **ملاحظة | Note:** تشغيل واجهة Vite محليًا لا يعني تلقائيًا تشغيل بيئة Worker الإنتاجية. اختبر تكامل API باستخدام إعدادات Cloudflare المحلية المناسبة للمشروع عند الحاجة.
>
> Running the Vite frontend locally does not automatically run the production Worker environment. Use the project's appropriate local Cloudflare setup when testing API integration.

### 🔌 واجهات API | API reference

تتواصل الواجهة مع Worker عبر المسارات التالية.

The frontend communicates with the Worker through these endpoints.

| الطريقة | Method | المسار | Endpoint | الوظيفة | Purpose |
|---|---|---|---|---|---|
| `POST` | `POST` | `/api/analyse` | `/api/analyse` | تحليل رابط عام وإرجاع عناصر الوسائط والصيغ المتاحة | Analyze a public URL and return available media entries and variants |
| `GET` | `GET` | `/api/download` | `/api/download` | تقديم ملف الوسائط المحدد عبر خدمة التنزيل | Deliver the selected media through the download service |

#### تحليل رابط | Analyze a URL

**الطلب | Request**

```http
POST /api/analyse
Content-Type: application/json

{
  "url": "https://www.example.com/public-post"
}
```

الرابط أعلاه مثال توضيحي وليس رابط منصة مدعومة بعينها. تفاصيل التحقق من الطلب وبنية الاستجابة الفعلية موجودة في:

The URL above is illustrative, not a specific supported-platform URL. Request validation and the actual response contract are implemented in:

- عميل API في الواجهة | Frontend API client: `src/lib/extraction.ts`
- تنفيذ Worker | Worker implementation: `public/_worker.js`

#### تنزيل عنصر وسائط | Download a media item

تستدعي الواجهة `/api/download` باستخدام الوسيط المحدد والمعاملات التي يتوقعها Worker. راجع تنفيذ الطرفين قبل تغيير أسماء الحقول أو طريقة تمرير رابط الوسائط.

The frontend calls `/api/download` with the selected media resource and the parameters expected by the Worker. Review both implementations before changing field names or how media URLs are passed.

> عند تعديل عقد API، حدّث الواجهة وWorker معًا، ثم اختبر التحليل والتنزيل الفعليين.
>
> When changing the API contract, update the frontend and Worker together, then test real analysis and download flows.

### 🚀 النشر على Cloudflare Pages | Deployment

المشروع مصمم للعمل على Cloudflare Pages مع نشر وظائف Worker/API وفق إعدادات المشروع.

The project is designed for Cloudflare Pages, with Worker/API functionality deployed according to the project's configuration.

| الإعداد | Setting | القيمة | Value |
|---|---|---|---|
| إطار العمل | Framework preset | Vite | Vite |
| أمر البناء | Build command | `npm run build` | `npm run build` |
| مجلد ناتج البناء | Build output directory | `dist` | `dist` |

#### بناء نسخة الإنتاج محليًا | Build for production locally

```bash
npm run build
npm run preview
```

#### ملاحظة مهمة حول Worker | Important Worker note

يوجد تنفيذ API في `public/_worker.js`. يجب التأكد من نشره ضمن إعداد Cloudflare Pages/Worker الصحيح للمشروع.

The API implementation is located in `public/_worker.js`. Ensure it is deployed through the correct Cloudflare Pages/Worker configuration for this project.

**رفع ملفات `dist/` الثابتة وحدها لا يكفي لتشغيل واجهات API.** بعد النشر، تحقق من أن Worker يعمل وأن المسارين التاليين متاحان:

**Uploading only the static `dist/` assets is not sufficient to run the API endpoints.** After deployment, verify that the Worker is active and both endpoints are reachable:

- `/api/analyse`
- `/api/download`

يحتوي المستودع أيضًا على `deploy.mjs`، وهو سكربت نشر يعتمد على مسار أداة Cloudflare خاص ببيئة تشغيله الأصلية؛ راجعه وعدّله قبل استخدامه على نظام تشغيل مختلف، ولا تعتبره أمر نشر محمولًا على Windows بصورته الحالية.

The repository also includes `deploy.mjs`, a deployment helper that references a Cloudflare executable path specific to its original environment. Review and adapt it before using it on another operating system; it is not currently a portable Windows deployment command.

### 🗂️ بنية المشروع | Project structure

نظرة مختارة على الملفات والمجلدات الرئيسية.

A selected overview of the main files and directories.

```text
Vidoza-Web/
├── public/
│   ├── _worker.js              # واجهات تحليل وتنزيل الوسائط / Media API
│   ├── _headers                # ترويسات الاستجابة / Response headers
│   ├── site.webmanifest        # بيانات تطبيق الويب / Web app metadata
│   ├── privacy.html            # سياسة الخصوصية / Privacy policy
│   └── terms.html              # شروط الاستخدام / Terms of use
├── src/
│   ├── App.tsx                 # الواجهة الرئيسية / Main application
│   ├── main.tsx                # نقطة دخول React / React entry point
│   ├── index.css               # التنسيقات العامة / Global styles
│   ├── components/
│   │   └── PlatformIcon.tsx    # أيقونات المنصات / Platform icons
│   └── lib/
│       ├── platforms.ts        # تعريف المنصات / Platform definitions
│       ├── extraction.ts       # عميل API / API client
│       ├── zip.ts              # إنشاء ملفات ZIP / ZIP generation
│       └── supabase.ts         # تكامل اختياري / Optional Supabase integration
├── supabase/
│   └── migrations/             # ترحيلات اختيارية / Optional migrations
├── deploy.mjs                  # أداة نشر مرتبطة بالبيئة / Environment-specific deploy helper
├── index.html                  # بيانات HTML وSEO / HTML and SEO metadata
├── package.json
├── tailwind.config.js
└── vite.config.ts
```

هذه شجرة مختارة للتوضيح وليست قائمة حصرية بكل ملفات المستودع. وجود ملفات تكامل اختيارية لا يعني بالضرورة أن ميزة تعتمد عليها مفعّلة في مسار الاستخدام الأساسي.

This is a selected overview, not an exhaustive file listing. The presence of optional integration files does not necessarily mean a related feature is active in the primary workflow.

## 🔒 الخصوصية والأمان | Privacy and security

- لا يطلب التطبيق كلمات مرور حسابات المستخدمين على المنصات الاجتماعية.
  - The application does not ask for users' social-platform passwords.
- الاستخدام المقصود مخصص للمحتوى العام الذي يحق للمستخدم الوصول إليه وتنزيله.
  - The intended workflow is for public content the user is authorized to access and download.
- سجل الروابط مؤقت داخل `sessionStorage` ومرتبط بجلسة/تبويب المتصفح، وليس قاعدة بيانات دائمة للمستخدم.
  - Link history is temporary, stored in `sessionStorage`, and scoped to the browser session/tab rather than a permanent user database.
- تمر طلبات التنزيل عبر Worker بدل الاعتماد على وجهة يحددها العميل دون تحقق.
  - Download requests pass through the Worker rather than trusting an unvalidated client-provided destination.
- يتضمن تنفيذ Worker آليات للتحقق من عناوين URL والمضيفين والتحويلات وحدود الطلبات وحجم الاستجابة؛ راجع الكود الفعلي قبل توسيع صلاحيات Proxy أو إضافة مصادر جديدة.
  - The Worker implementation includes URL/host validation, redirect checks, request limits, and response-size safeguards. Review the actual code before expanding proxy behavior or adding new sources.
- لا توجد حماية مطلقة من جميع مخاطر DNS أو تغيّر الوجهة على مستوى الشبكة؛ يجب مراجعة نموذج التهديد عند تعديل منطق جلب الروابط الخارجية.
  - No implementation can guarantee protection against every DNS or network-level destination change. Reassess the threat model when modifying external-fetch behavior.

للتفاصيل | Read more: [سياسة الخصوصية / Privacy policy](https://vidoza-web.pages.dev/privacy) · [شروط الاستخدام / Terms of use](https://vidoza-web.pages.dev/terms)

## ⚠️ القيود والملاحظات | Limitations and notes

- تغيّر المنصات آليات عرض المحتوى وتقديم الوسائط وسياسات الوصول باستمرار؛ لذلك قد يتوقف استخراج منصة مؤقتًا.
  - Source platforms can change page structures, media delivery mechanisms, and access policies, which may temporarily affect extraction.
- المحتوى الخاص أو المقيد أو المحمي بتسجيل الدخول غير مضمون.
  - Private, restricted, or login-protected content is not guaranteed to work.
- نجاح اكتشاف المنصة لا يضمن نجاح استخراج الوسائط.
  - Successful platform detection does not guarantee successful media extraction.
- روابط CDN المؤقتة قد تنتهي صلاحيتها؛ أعد تحليل الرابط الأصلي إذا فشل التنزيل.
  - Temporary CDN URLs may expire; re-analyze the original URL if a download fails.
- قد يتم إرجاع الصوت والفيديو كملفين منفصلين؛ لا يعد دمجهما تلقائيًا في ملف واحد ميزة مضمونة في الموقع.
  - Audio and video may be returned as separate files; automatic merging into one file is not a guaranteed website feature.
- تعتمد نتائج التنزيل على الوسائط التي يعيدها المصدر وعلى نجاح طلبات التنزيل.
  - Download results depend on the media returned by the source and successful download requests.
- ملفات Supabase اختيارية، ولا ينبغي اعتبار وجودها دليلًا على تفعيل ميزة تعتمد على قاعدة بيانات.
  - Supabase files are optional; their presence alone does not prove that a database-backed feature is active.
- راجع التنفيذ الحالي في الواجهة وWorker قبل اعتبار أي تسمية في الواجهة ضمانًا لدعم صيغة أو منصة.
  - Check the current frontend and Worker implementation before treating any UI label as a guarantee of platform or format support.

## 🗺️ خارطة الطريق | Roadmap

- [ ] تحسين ثبات استخراج الوسائط مع تغيّرات المنصات.
  - [ ] Improve extraction reliability as platforms change.
- [ ] تحسين تجربة تنزيل الملفات الكبيرة.
  - [ ] Improve the large-file download experience.
- [ ] تعميق التكامل بين الموقع وتطبيق Vidoza Android.
  - [ ] Deepen integration between the website and Vidoza Android app.
- [ ] تطوير صفحات الإرشاد والأسئلة الشائعة للمنصات.
  - [ ] Expand platform guides and FAQs.
- [ ] توسيع اختبارات التكامل لمسارات التحليل والتنزيل.
  - [ ] Expand integration tests for analysis and download flows.

## 🤝 المساهمة | Contributing

نرحب بتقارير الأخطاء والتحسينات والمساهمات العملية.

Bug reports, improvements, and practical contributions are welcome.

1. أنشئ Fork للمستودع.
   - Fork the repository.
2. أنشئ فرعًا مستقلًا للتغيير.
   - Create a dedicated branch for your change.
3. حافظ على تجربة العربية واتجاه RTL والتصميم المتجاوب.
   - Preserve the Arabic experience, RTL layout, and responsive design.
4. حافظ على توافق عقد API بين الواجهة وWorker، أو حدّث الطرفين معًا.
   - Keep the frontend and Worker API contracts in sync, or update both sides together.
5. اختبر المسارات المتأثرة محليًا قبل فتح Pull Request.
   - Test affected workflows locally before opening a pull request.
6. وضّح في طلب الدمج ما الذي تغيّر وما الاختبارات التي نفذتها.
   - Describe the changes and the verification steps performed in your pull request.

- [الإبلاغ عن مشكلة | Report a bug](https://github.com/vantom-404/Vidoza-Web/issues)
- [اقتراح ميزة | Request a feature](https://github.com/vantom-404/Vidoza-Web/issues/new)

## 📄 الترخيص | License

لا يوجد ملف ترخيص مستقل مؤكد في المستودع حاليًا. إلى أن تتم إضافة ترخيص صريح، لا تفترض أن الشيفرة متاحة لإعادة التوزيع أو الاستخدام التجاري.

No standalone license has been confirmed in the repository. Until an explicit license is added, do not assume the source code is available for redistribution or commercial use.

---

<div align="center">

<img src="https://vidoza-web.pages.dev/icon.png" alt="Vidoza" width="48" height="48" />

**Vidoza** — الصق الرابط، وخلّي Vidoza يتعرف عليه
**Vidoza** — Paste a link and let Vidoza do the rest.

تطوير / Built by <strong>VANTOM</strong> 🐍

[الموقع / Website](https://vidoza-web.pages.dev) · [المستودع / Repository](https://github.com/vantom-404/Vidoza-Web) · [المشكلات / Issues](https://github.com/vantom-404/Vidoza-Web/issues)

</div>
