import type { SiteContent } from './content'

/** Website-4: Arabic/English UI. Arabic is the original; dashboard-edited
 *  Arabic content applies in AR mode. EN mode uses the built-in English
 *  texts below. Static pages (guides/privacy/terms/status/what's new)
 *  switch via public/lang-pages.js with the same preference. */

export type Lang = 'ar' | 'en'
export const LANG_KEY = 'vidoza-lang'

export function initialLang(): Lang {
  try {
    // The visitor's saved choice wins over ?lang= so a refresh never
    // flips the language back (VANTOM, 2026-12-16). ?lang= only seeds
    // the first visit, before any choice is saved.
    const saved = localStorage.getItem(LANG_KEY)
    if (saved === 'en' || saved === 'ar') return saved
    const q = new URLSearchParams(window.location.search).get('lang')
    if (q === 'en' || q === 'ar') return q
    return 'ar'
  } catch {
    return 'ar'
  }
}

export const PLATFORM_HINT_EN: Record<string, string> = {
  instagram: 'Reels, posts and photos',
  facebook: 'Video, reels and albums',
  x: 'Video and photos',
  pinterest: 'Photos and video',
  threads: 'Posts and video',
  tiktok: 'Video and slideshows',
  youtube: 'Video and Shorts',
  snapchat: 'Spotlight and public profiles',
}

export const EN_HOME: SiteContent['home'] = {
  heroTitle: 'Paste the link, let Vidoza recognize it',
  heroDesc:
    'Video, photos and audio from 8 platforms, with automatic platform detection, real qualities, and video / audio / both download modes — no sign-in.',
  platformsTitle: '8 platforms, an independent engine for each',
  platformsDesc:
    'Fixing one platform never breaks the others — the same Platform Engine principle as the app.',
  featuresTitle: 'Why Vidoza?',
  features: [
    { title: 'Automatic detection', body: 'Paste or share the link and Vidoza recognises the platform and starts on its own — no tab to pick.' },
    { title: 'Real qualities', body: 'Resolution, size and codec exactly as the source offers them; estimated sizes are labelled estimated.' },
    { title: 'Multi-item posts', body: 'Every photo and video in a post, in original order — pick what you want or download all.' },
    { title: 'Video and audio', body: 'Download the video with sound, the audio alone as MP3, or both together — even from multi-item posts.' },
    { title: 'No sign-in', body: 'Public content only. You never give Vidoza your account or password.' },
    { title: 'Clear diagnosis', body: 'If a link fails, you get the reason and the next step — not a generic failure message.' },
  ],
  howTitle: 'How it works',
  steps: [
    { title: 'Copy the link', body: 'From any of the 8 platforms, or even from a long text containing the link.' },
    { title: 'Paste it here', body: 'The platform is detected automatically and analysis stages are shown as they run.' },
    { title: 'Pick and download', body: 'Quality, download type and items — download right from the site, or open the link in the app.' },
  ],
  appTitle: 'The full experience in the Android app',
  appDesc:
    'Floating button, clipboard capture, a download manager that restores its tasks, preview with sound, and real downloads from all 8 platforms. The website analyses and downloads in your browser; the app adds the floating button, the download manager and automatic audio merging.',
  faqTitle: 'Quick questions',
  faq: [
    { q: 'Does the site really download?', a: 'Yes — it is connected to an extraction engine: paste the link, pick quality and type, and download. Some platforms may occasionally block the site server; then the app is the stronger route.' },
    { q: 'Do I need to sign in?', a: 'No. Public content only, and no step ever asks for a password or account.' },
    { q: 'Which platforms are supported?', a: 'Instagram, Facebook, X, Pinterest, Threads, TikTok, YouTube and Snapchat.' },
    { q: 'Where is my data stored?', a: 'Nothing is stored permanently — no history, no files. Link history is temporary in your session only and is deleted automatically when you close the page.' },
    { q: 'Can I download audio only?', a: 'Yes — pick "Audio only" and you get an MP3 converted in your browser, or "Both" for video and audio. If conversion fails for any reason, the original M4A downloads with a clear note.' },
    { q: 'Does a post with many photos and videos download fully?', a: 'You see every item in its original order, select what you want, or download everything at once as ZIP.' },
    { q: 'Why do high qualities sometimes download as two files?', a: 'YouTube and Facebook separate audio from video at high qualities. On the site they download as two clearly labelled files; the Vidoza app merges them automatically into one.' },
    { q: 'Is it free? Is there a size limit?', a: 'The site is free with no account. The single-file limit on the site is 500MB; larger files suit the app better.' },
  ],
  footerTagline: 'Download public content you have the right to download, and respect its owners’ rights.',
}

const ar = {
  navLabel: 'أقسام الموقع', home: 'الرئيسية', tool: 'الأداة', platforms: 'المنصات',
  features: 'المميزات', faq: 'الأسئلة', downloadApp: 'حمّل التطبيق',
  installPwa: 'تثبيت Vidoza', installDismiss: 'إخفاء زر التثبيت',
  heroPre: 'الصق الرابط، وخلّي ', heroPost: ' يتعرف عليه',
  linkLabel: 'رابط الفيديو أو الصورة', clearLink: 'مسح الرابط',
  paste: 'الصق الرابط', analyse: 'تحليل الرابط', analysing: 'جاري التحليل…',
  detected: 'المنصة المكتشفة: ', autoDetect: 'المنصة هتتكتشف تلقائيًا أول ما تلصق الرابط.',
  foundLinks: (n: number) => `لقينا ${n} روابط — تقدر تنزّلهم كلهم بالترتيب من تحت.`,
  tempHistory: 'السجل مؤقت ويتم حذفه تلقائيًا توفيرًا للمساحة.',
  recentLinks: 'آخر روابط في الجلسة دي',
  recentNote: 'مؤقت، بيتمسح تلقائيًا عند قفل الصفحة توفيرًا للمساحة',
  clearHistory: 'مسح السجل', stagesLabel: 'مراحل التحليل',
  stages: ['فحص الرابط', 'التعرف على المحتوى', 'استخراج الوسائط', 'تجهيز خيارات التنزيل'],
  retry: 'إعادة المحاولة',
  noticePasteFirst: 'الصق رابط فيديو أو صورة من أي منصة مدعومة الأول.',
  noticeUnsupported: 'الرابط ده مش من المنصات الثمانية المدعومة. تأكد من الرابط وجرّب تاني.',
  clipboardEmpty: 'الحافظة فاضية. انسخ رابط الأول وبعدين الصقه هنا.',
  clipboardBlocked: 'المتصفح منع قراءة الحافظة. الصق الرابط يدويًا في الحقل.',
  backendRequired: (name: string) =>
    `اتعرفنا على الرابط: ${name}. استخراج الوسائط من المتصفح مباشرة مش متاح لأن المنصات بتمنعه، فالتنزيل الفعلي بيتم من تطبيق Vidoza على أندرويد، أو من خادم الاستخراج لما يتربط بالموقع. مفيش تنزيل وهمي هنا.`,
  serverError: (msg: string) => msg,
  source: 'المصدر', unknownAccount: 'حساب غير معروف', content: 'المحتوى',
  noTitle: 'من غير عنوان', items: (n: number) => `${n} عنصر`,
  itemsTitle: 'العناصر', selectAll: 'تحديد الكل', deselectAll: 'إلغاء تحديد الكل',
  video: 'فيديو', photo: 'صورة', qualities: 'الجودات: ',
  previewUnavailable: 'المعاينة مش متاحة للرابط ده من المتصفح، لكن التنزيل شغال عادي من الأزرار تحت.',
  previewOf: (n: number, label: string, sep: boolean) =>
    `معاينة الفيديو ${n} — جودة ${label}${sep ? ' (الجودة دي صوتها منفصل، فالمعاينة من غير صوت)' : ''}`,
  audioPreview: 'معاينة الصوت',
  download: 'التنزيل', downloadType: 'نوع التنزيل',
  modeVideo: 'فيديو فقط', modeAudio: 'صوت فقط MP3', modeBoth: 'الاثنان معًا',
  pickQuality: (kind: string, n: number) => `${kind} ${n} — اختر الجودة للتنزيل:`,
  audioMp3: (label: string) => `صوت MP3 ${label}`,
  downloadBtn: (label: string) => `تنزيل ${label}`,
  approx: ' تقريبي',
  noQualities: 'مفيش جودات متاحة للعنصر ده من الموقع، جرّب التطبيق.',
  noSeparateAudio: 'الصوت المنفصل مش متاح للعنصر ده من الموقع، نزّل الفيديو أو استخدم التطبيق لاستخراج الصوت.',
  selectOne: 'حدد عنصر واحد على الأقل للتنزيل.',
  silentNote: 'لو الجودة العالية جت من غير صوت، نزّل الصوت معاها، أو استخدم التطبيق للدمج التلقائي في ملف واحد.',
  mp3Fetch: 'جاري جلب الصوت', mp3Decode: 'جاري فك الصوت', mp3Convert: 'جاري التحويل إلى MP3',
  mp3Done: 'اتنزّل الصوت MP3 بنجاح.',
  mp3Fallback: 'تعذر تحويل الصوت إلى MP3، فاتنزّل بالصيغة الأصلية M4A.',
  zipBtn: 'تنزيل المحدد ZIP', cancel: 'إلغاء',
  zipPreparing: (i: number, n: number) => `جاري تجهيز ZIP: عنصر ${i} من ${n}…`,
  zipAudio: (i: number, pct: number) => `جاري تجهيز ZIP: تحويل صوت عنصر ${i} إلى MP3… ${pct}٪`,
  zipItem: (n: number) => `عنصر ${n}`,
  zipNone: 'تعذر تجهيز أي عنصر في ZIP. جرّب التنزيل الفردي أو التطبيق.',
  zipDone: 'تم تنزيل ZIP بنجاح.',
  zipPartial: (f: string) => `تم تنزيل ZIP، وفشل: ${f}`,
  zipCancelled: 'اتلغى تجهيز ZIP.',
  openInApp: 'افتح الرابط في تطبيق Vidoza', trySite: 'جرّب من الموقع',
  socialLabel: 'روابط التواصل', privacy: 'سياسة الخصوصية', terms: 'شروط الاستخدام',
  developedBy: 'تطوير', guidesNote: '',
  guideAria: (name: string) => `تنزيل ${name} - دليل وخطوات`,
  logoAlt: 'أيقونة Vidoza', appIconAlt: 'أيقونة تطبيق Vidoza',
  scrollUp: 'الطلوع لأول الصفحة', scrollDown: 'النزول بالصفحة',
  langToggle: 'English',
  statusPage: 'حالة المنصات', whatsNew: 'ما الجديد',
  shareTool: 'مشاركة الأداة', shareResult: 'مشاركة النتيجة',
  shareText: (name: string) => `نزّل فيديو وصوت ${name} بسهولة من Vidoza:`,
  shareCopied: 'اتنسخ رابط المشاركة. الصقه في أي مكان.',
  shareFailed: 'تعذر النسخ. انسخ رابط الصفحة من شريط العنوان.',
  qrBtn: 'مشاركة QR', qrTitle: 'رمز QR للموقع',
  qrHint: 'امسح الرمز بكاميرا أي تليفون عشان تفتح Vidoza على طول. الرمز بيودي لصفحة الموقع الثابتة، مش لرابط تنزيل مؤقت.',
  qrDownload: 'تنزيل صورة QR', qrCopy: 'نسخ الرابط', qrClose: 'إغلاق',
  qrCopied: 'اتنسخ رابط الموقع.', qrDownloaded: 'اتنزّلت صورة QR.',
  qrFailed: 'تعذر إنشاء رمز QR دلوقتي. انسخ الرابط اللي تحت وشاركه.',
  shortcutReady: (name: string) => `أداة ${name} جاهزة — الصق الرابط وهيتحلل تلقائيًا.`,
  shortcutAria: (name: string) => `فتح أداة تنزيل ${name}`,
  guideLink: 'الدليل',
  batchTitle: (n: number) => `روابط متعددة: ${n} رابط`,
  batchHint: 'هيتنزلوا واحد ورا التاني بالترتيب اللي لصقته، بحد أقصى 20 رابط. التكرارات بتتشال تلقائيًا.',
  batchOver: (n: number) => `لقيت ${n} رابط، هننزّل أول 20 بس.`,
  batchStart: 'تنزيل الكل بالترتيب', batchPause: 'إيقاف مؤقت', batchResume: 'استكمال',
  batchCancel: 'إلغاء الكل', batchRetry: 'إعادة محاولة الفاشل',
  batchType: 'نوع التنزيل للكل',
  batchWaiting: 'في الانتظار', batchAnalysing: 'جاري التحليل…',
  batchDownloading: (pct: number | null) => pct == null ? 'جاري التنزيل…' : `جاري التنزيل… ${pct}٪`,
  batchDone: 'تم التنزيل', batchFailed: 'فشل', batchCancelled: 'اتلغى',
  batchUnsupported: 'رابط مش من المنصات الثمانية المدعومة.',
  batchSummary: (done: number, failed: number, total: number) => `خلص ${done} من ${total}${failed ? `، وفشل ${failed}` : ''}.`,
  batchPausedNote: 'موقوف مؤقتًا — التنزيل الحالي هيكمل، واللي بعده هيستنى لحد ما تدوس استكمال.',
  rememberedQuality: (label: string) => `آخر جودة اخترتها: ${label} — هنستخدمها تلقائيًا لو متاحة.`,
  lastQualityBadge: 'آخر اختيار',
}

export type Strings = typeof ar

const en: Strings = {
  navLabel: 'Site sections', home: 'Home', tool: 'Tool', platforms: 'Platforms',
  features: 'Features', faq: 'FAQ', downloadApp: 'Download the app',
  installPwa: 'Install Vidoza', installDismiss: 'Hide install button',
  heroPre: 'Paste the link, let ', heroPost: ' recognize it',
  linkLabel: 'Video or photo link', clearLink: 'Clear link',
  paste: 'Paste link', analyse: 'Analyse link', analysing: 'Analysing…',
  detected: 'Detected platform: ', autoDetect: 'The platform is detected automatically as soon as you paste the link.',
  foundLinks: (n) => `Found ${n} links — download them all in order below.`,
  tempHistory: 'History is temporary and auto-deleted to save space.',
  recentLinks: 'Recent links this session',
  recentNote: 'Temporary — deleted automatically when the page closes',
  clearHistory: 'Clear history', stagesLabel: 'Analysis stages',
  stages: ['Checking the link', 'Identifying content', 'Extracting media', 'Preparing download options'],
  retry: 'Retry',
  noticePasteFirst: 'Paste a video or photo link from a supported platform first.',
  noticeUnsupported: 'That link is not from the 8 supported platforms. Check it and try again.',
  clipboardEmpty: 'Clipboard is empty. Copy a link first, then paste it here.',
  clipboardBlocked: 'The browser blocked clipboard reading. Paste the link manually.',
  backendRequired: (name) =>
    `Recognised: ${name}. Extracting media directly in the browser is blocked by the platforms, so the actual download happens in the Vidoza Android app. No fake downloads here.`,
  serverError: (msg) => `Analysis failed: ${msg}`,
  source: 'Source', unknownAccount: 'Unknown account', content: 'Content',
  noTitle: 'Untitled', items: (n) => `${n} item${n === 1 ? '' : 's'}`,
  itemsTitle: 'Items', selectAll: 'Select all', deselectAll: 'Deselect all',
  video: 'Video', photo: 'Photo', qualities: 'Qualities: ',
  previewUnavailable: 'Preview is not available for this link in the browser, but downloading works normally below.',
  previewOf: (n, label, sep) =>
    `Preview of video ${n} — ${label} quality${sep ? ' (audio is separate at this quality, so preview is silent)' : ''}`,
  audioPreview: 'Audio preview',
  download: 'Download', downloadType: 'Download type',
  modeVideo: 'Video only', modeAudio: 'Audio only MP3', modeBoth: 'Both together',
  pickQuality: (kind, n) => `${kind} ${n} — pick a quality to download:`,
  audioMp3: (label) => `MP3 audio ${label}`,
  downloadBtn: (label) => `Download ${label}`,
  approx: ' approx.',
  noQualities: 'No qualities available for this item on the site — try the app.',
  noSeparateAudio: 'Separate audio is not available for this item on the site — download the video, or use the app to extract audio.',
  selectOne: 'Select at least one item to download.',
  silentNote: 'If a high quality arrives without sound, download the audio with it — or use the app for automatic merging into one file.',
  mp3Fetch: 'Fetching audio', mp3Decode: 'Decoding audio', mp3Convert: 'Converting to MP3',
  mp3Done: 'Audio downloaded as MP3.',
  mp3Fallback: 'MP3 conversion failed, so the original M4A was downloaded instead.',
  zipBtn: 'Download selected as ZIP', cancel: 'Cancel',
  zipPreparing: (i, n) => `Preparing ZIP: item ${i} of ${n}…`,
  zipAudio: (i, pct) => `Preparing ZIP: converting item ${i} audio to MP3… ${pct}%`,
  zipItem: (n) => `item ${n}`,
  zipNone: 'Could not prepare any item for ZIP. Try individual downloads or the app.',
  zipDone: 'ZIP downloaded successfully.',
  zipPartial: (f) => `ZIP downloaded; failed: ${f}`,
  zipCancelled: 'ZIP preparation cancelled.',
  openInApp: 'Open this link in the Vidoza app', trySite: 'Try it on the site',
  socialLabel: 'Social links', privacy: 'Privacy policy', terms: 'Terms of use',
  developedBy: 'Developed by',
  guidesNote: '',
  guideAria: (name) => `Download ${name} — guide and steps`,
  logoAlt: 'Vidoza icon', appIconAlt: 'Vidoza app icon',
  scrollUp: 'Back to top', scrollDown: 'Scroll down',
  langToggle: 'العربية',
  statusPage: 'Platform status', whatsNew: "What's new",
  shareTool: 'Share the tool', shareResult: 'Share result',
  shareText: (name) => `Download ${name} video and audio easily with Vidoza:`,
  shareCopied: 'Share link copied. Paste it anywhere.',
  shareFailed: 'Copy failed. Copy the page link from the address bar.',
  qrBtn: 'QR share', qrTitle: 'Vidoza QR code',
  qrHint: 'Scan with any phone camera to open Vidoza right away. The code points to the stable site page, never a temporary download link.',
  qrDownload: 'Download QR image', qrCopy: 'Copy link', qrClose: 'Close',
  qrCopied: 'Site link copied.', qrDownloaded: 'QR image downloaded.',
  qrFailed: 'Could not create the QR code right now. Copy the link below instead.',
  shortcutReady: (name) => `${name} tool is ready — paste the link and it analyses automatically.`,
  shortcutAria: (name) => `Open the ${name} download tool`,
  guideLink: 'Guide',
  batchTitle: (n) => `Multiple links: ${n}`,
  batchHint: 'They download one after another in paste order, up to 20 links. Duplicates are removed automatically.',
  batchOver: (n) => `Found ${n} links — only the first 20 will download.`,
  batchStart: 'Download all in order', batchPause: 'Pause', batchResume: 'Resume',
  batchCancel: 'Cancel all', batchRetry: 'Retry failed',
  batchType: 'Download type for all',
  batchWaiting: 'Waiting', batchAnalysing: 'Analysing…',
  batchDownloading: (pct) => pct == null ? 'Downloading…' : `Downloading… ${pct}%`,
  batchDone: 'Downloaded', batchFailed: 'Failed', batchCancelled: 'Cancelled',
  batchUnsupported: 'Not a link from the 8 supported platforms.',
  batchSummary: (done, failed, total) => `Finished ${done} of ${total}${failed ? `, ${failed} failed` : ''}.`,
  batchPausedNote: 'Paused — the current download finishes, the rest wait until you resume.',
  rememberedQuality: (label) => `Last quality you chose: ${label} — used automatically when available.`,
  lastQualityBadge: 'Last choice',
}

export const STRINGS: Record<Lang, Strings> = { ar, en }
