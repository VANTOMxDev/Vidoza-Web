# Vidoza Web — موقع Vidoza

موقع عربي (RTL) لتطبيق **Vidoza**، أداة تنزيل الفيديو والصوت من 8 منصات:
Instagram وFacebook وX وPinterest وThreads وTikTok وYouTube وSnapchat.
نفس هوية التطبيق: خلفية داكنة `#191B1F`، أحمر `#C51D24 / #951519 / #E52A30`،
خط Tajawal، وأشكال دائرية زخرفية في الخلفية.

**الرابط الحي:** https://vidoza-web.pages.dev

صفحات منصات مستقلة بمحتوى فريد لكل منصة: `/instagram` `/facebook` `/x`
`/pinterest` `/threads` `/tiktok` `/youtube` `/snapchat`، مع عنوان SEO
«Vidoza - Online Video Downloader for 8 Platforms»، وصف ثنائي اللغة، FAQ
حقيقي، WebApplication Schema، وsitemap شامل لكل الصفحات. ملف ARD
(`/.well-known/ard.json`) بصيغة صالحة: identifier وdisplayName ونوع IANA
وrepresentativeQueries لكل مورد.

## ما الذي يفعله الموقع اليوم — بصدق

- يتعرف تلقائيًا على منصة الرابط الملصق (اكتشاف محلي من اسم المضيف، من غير
  ما المتصفح يفتح الرابط نفسه)، ويعرض بطاقة نتيجة بخيارات الجودة ونوع التنزيل.
- **التنزيل الفعلي من الموقع**: تحليل تلقائي عند لصق الرابط، جودات فعلية،
  وتنزيل فيديو/صوت/الاثنين عبر بروكسي الخادم. اتختبر حيًا على المنصات
  الثمانية (2026-12-13). الجودات العالية المنفصلة الصوت بتنزل كملفين،
  والتطبيق بيدمجها تلقائيًا.

## التقنيات

- React 18 + TypeScript + Vite 5
- Tailwind CSS 3 + PostCSS/Autoprefixer
- الاستضافة: Cloudflare Pages (موقع ثابت + `_worker.js` للهيدرز الأمنية)
- محرك استخراج حقيقي داخل Cloudflare Worker (`public/_worker.js` + `worker-api.js`): تحليل وتنزيل من المنصات الثمانية، مع allowlist وrate limiting وحمايات SSRF موثقة في SECURITY.md؛ السجل مؤقت داخل الجلسة فقط

## التشغيل المحلي

```bash
npm install
npm run dev        # خادم تطوير Vite
```

متغيرات البيئة اختيارية كلها (انظر `.env.example`): الموقع يعمل من غيرها.
لا تضع أي مفتاح سري في الواجهة أبدًا — المفاتيح العامة فقط إن لزم.

## البناء والنشر على Cloudflare Pages

```bash
npm run build      # tsc + vite build → dist/
```

النشر الحالي يتم بسكربت `deploy.mjs` الموجود في المشروع، الذي يرفع `dist/`
إلى مشروع Cloudflare Pages باسم `vidoza-web` عبر واجهة الرفع الرسمية:

```bash
npm run build
node deploy.mjs <public-url-of-dist-js-bundle>
```

(يمرَّر رابط عام لحزمة JS لأن وسيطًا واحدًا في سطر الأوامر لا يحمل base64
الحزمة كاملة؛ السكربت يجلبها من الرابط أثناء الرفع.)

**درس مهم (2026-12-13):** ملفا `_worker.js` و`_headers` يجب أن يُرسلا كأجزاء
منفصلة (separate form parts) في طلب النشر، وإلا يبقى `uses_functions` بقيمة
false وتختفي الهيدرز الأمنية من الموقع الحي. السكربت يفعل ذلك بالفعل — لا
تغيّر هذه الخطوة.

بديل قياسي: ربط المشروع بـ Cloudflare Pages من لوحة التحكم (أمر البناء
`npm run build` ومجلد الإخراج `dist`) يعمل أيضًا لأي نسخة من المصدر.

## بنية الملفات

```text
vidoza-web/
├── index.html              # العنوان والوصف وبيانات SEO والمشاركة وJSON-LD
├── deploy.mjs              # نشر dist/ إلى Cloudflare Pages
├── SECURITY.md             # ملاحظات الأمان وقواعد الخادم المستقبلي
├── .env.example            # متغيرات اختيارية (عامة فقط)
├── public/
│   ├── _worker.js          # الهيدرز الأمنية على كل رد
│   ├── _headers            # نفس الهيدرز + كاش الأصول
│   ├── robots.txt          # توجيهات الزحف + رابط sitemap
│   ├── sitemap.xml
│   ├── llms.txt            # وصف الموقع لنماذج اللغة (Markdown)
│   ├── .well-known/ard.json
│   ├── site.webmanifest
│   ├── humans.txt
│   ├── 404.html
│   ├── privacy.html        # سياسة الخصوصية
│   ├── terms.html          # شروط الاستخدام
│   └── icon.png            # أيقونة Vidoza
├── src/
│   ├── App.tsx             # الواجهة كاملة: حقل الرابط، النتيجة، السجل المؤقت
│   ├── main.tsx
│   ├── index.css
│   └── lib/
│       ├── platforms.ts    # تعريف المنصات الثماني واكتشافها من الرابط
│       ├── extraction.ts   # عقد واجهة خادم الاستخراج المستقبلي + تحقق من الرد
│       └── supabase.ts     # عميل اختياري غير مفعّل (انظر الحالة بالأسفل)
└── supabase/migrations/    # مخطط اختياري محفوظ للمستقبل، غير مستخدم حاليًا
```

## الأمان والخصوصية

- **السجل مؤقت ويتم حذفه تلقائيًا توفيرًا للمساحة:** روابط التحليل تُحفظ في
  `sessionStorage` فقط (بحد أقصى 10 عناصر) وتختفي عند إغلاق التبويب. لا يوجد
  تخزين دائم للسجل أو للملفات، ولا تُرسل الروابط إلى أي خادم.
- لا حسابات، لا تتبع، لا كوكيز تسويقية. لا يُطلب أي كلمة مرور أبدًا، ولا يتم
  تجاوز قيود تسجيل الدخول أو DRM أو شروط المنصات.
- هيدرز أمنية على كل رد عبر `_worker.js` و`_headers`: CSP، وHSTS (مع
  `preload`)، و`X-Frame-Options: DENY`، و`nosniff`، وReferrer-Policy،
  وPermissions-Policy، وCOOP. قياس 2026-12-13: Mozilla Observatory درجة A+
  ‏(130، ‏12/12) وsecurityheaders.com درجة A+.
- لا أسرار في المصدر أو الحزمة، ولا خرائط مصدر (source maps) في الإنتاج.
- قبل تشغيل أي خادم استخراج مستقبلًا، قواعد الحماية من SSRF وCORS وتحديد
  المعدل موثقة كمتطلبات إلزامية في [`SECURITY.md`](SECURITY.md) — قائمة
  مضيفين للمنصات الثماني فقط، وحظر العناوين الخاصة/الداخلية مع إعادة الفحص
  عند كل إعادة توجيه، وحدود زمن وحجم، وCORS لأصل الموقع فقط.

## حالة GitHub وSupabase — بصدق

- **GitHub:** هذا المصدر يُرفع إلى مستودع المالك `Vidoza-Web` عند توفره؛
  إن كنت تقرأ هذا الملف داخل المستودع فالرفع تم. لا أسرار في المستودع —
  `.env` و`node_modules` و`dist` مستبعدة دائمًا.
- **Supabase:** غير مربوط حاليًا، وهو اختياري أصلًا لأن السجل مؤقت داخل
  الجلسة ولا يحتاج قاعدة بيانات. ملفات `src/lib/supabase.ts` و
  `supabase/migrations/` محفوظة كخيار مستقبلي فقط، واسم Supabase لا يظهر في
  واجهة الموقع. إن رُبط يومًا، تُستخدم المفاتيح العامة فقط في الواجهة،
  ومفتاح `service_role` لا يخرج من الخادم أبدًا.

## التطوير

تطوير **VANTOM**.
