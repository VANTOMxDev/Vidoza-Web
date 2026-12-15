import { useEffect, useMemo, useRef, useState } from 'react'
import { PLATFORMS, detectPlatform, extractUrls, normaliseUrl, type Platform } from './lib/platforms'
import { analyse, downloadProxyUrl, extractionBackendConfigured, type AnalysisResult } from './lib/extraction'
import PlatformIcon from './components/PlatformIcon'
import { buildZip } from './lib/zip'

const HISTORY_KEY = 'vidoza-session-history'
const APP_DOWNLOAD_URL = 'https://github.com/VANTOMxDev/Vidoza-Web/releases/download/v1.0-vc26/Vidoza-v1.0-vc26.apk'
const APP_RELEASE_URL = 'https://github.com/VANTOMxDev/Vidoza-Web/releases/tag/v1.0-vc26'

interface SessionEntry { url: string; platform: string }

/** Temporary session-only history: sessionStorage, auto-deleted when the tab
 *  closes. Nothing is stored permanently, to save storage space. */
function loadSessionHistory(): SessionEntry[] {
  try {
    const raw = sessionStorage.getItem(HISTORY_KEY)
    const parsed = raw ? (JSON.parse(raw) as SessionEntry[]) : []
    return Array.isArray(parsed) ? parsed.slice(0, 10) : []
  } catch {
    return []
  }
}

function pushSessionHistory(entry: SessionEntry): SessionEntry[] {
  const next = [entry, ...loadSessionHistory().filter((e) => e.url !== entry.url)].slice(0, 10)
  try {
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  } catch {
    /* storage unavailable: history simply is not kept */
  }
  return next
}

const STAGES = ['فحص الرابط', 'التعرف على المحتوى', 'استخراج الوسائط', 'تجهيز خيارات التنزيل']
type Mode = 'video' | 'audio' | 'both'

function Logo({ float = true }: { float?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <img src="/icon-88.webp" srcSet="/icon-88.webp 88w, /icon-224.webp 224w" sizes="44px" alt="أيقونة Vidoza" width={88} height={88} className={`aspect-square h-11 w-auto rounded-2xl object-cover shadow-raise${float ? ' btn-float float-delay' : ''}`} />
      <span dir="ltr" className="text-2xl font-black tracking-tight">
        Vido<span className="text-brandlight">za</span>
      </span>
    </span>
  )
}

function PlatformMark({ p, active }: { p: Platform; active: boolean }) {
  return (
    <a
      href={`/${p.id}`}
      aria-label={`تنزيل ${p.nameAr} - دليل وخطوات`}
      className={`chip flex flex-col items-center gap-2 rounded-3xl border px-2 py-4 text-center transition hover:border-brand/60 ${
        active ? 'border-brand bg-card shadow-glow' : 'border-line/60 bg-card/70 shadow-raise'
      }`}
    >
      <span
        className={`flex h-12 w-12 items-center justify-center rounded-full ${
          active ? 'btn-brand text-white' : 'bg-ink2 text-muted shadow-sink'
        }`}
        aria-hidden
      >
        <PlatformIcon id={p.id} className="h-6 w-6" />
      </span>
      <span className="text-sm font-bold">{p.nameAr}</span>
      <span className="text-xs text-faint">{p.hint}</span>
    </a>
  )
}


/** Fixed scroll arrows, bottom-right corner: up arrow (to the very top)
 *  above a down arrow (scrolls down). Always visible (VANTOM's order,
 *  even at the very top of the page); the pressed arrow lights up with
 *  a red glow in the site's brand colour. Compact on mobile, honours
 *  prefers-reduced-motion. */
function ScrollArrows() {
  const [lit, setLit] = useState<'up' | 'down' | null>(null)
  const litTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(litTimer.current), [])
  const behavior = (): ScrollBehavior =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
  const light = (which: 'up' | 'down') => {
    setLit(which)
    window.clearTimeout(litTimer.current)
    litTimer.current = window.setTimeout(() => setLit(null), 700)
  }
  const btn = (which: 'up' | 'down') =>
    `btn-brand scroll-arrow flex h-11 w-11 items-center justify-center rounded-full text-white shadow-glow sm:h-12 sm:w-12${
      lit === which ? ' is-lit' : ''
    }`
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 sm:bottom-6 sm:right-6">
      <button
        type="button"
        aria-label="الطلوع لأول الصفحة"
        className={btn('up')}
        onClick={() => {
          light('up')
          window.scrollTo({ top: 0, behavior: behavior() })
        }}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 19V5" />
          <path d="m5 12 7-7 7 7" />
        </svg>
      </button>
      <button
        type="button"
        aria-label="النزول بالصفحة"
        className={btn('down')}
        onClick={() => {
          light('down')
          window.scrollBy({ top: window.innerHeight * 0.85, behavior: behavior() })
        }}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 5v14" />
          <path d="m19 12-7 7-7-7" />
        </svg>
      </button>
    </div>
  )
}

export default function App() {
  // A link shared into the page address (?url=…) is analysed automatically,
  // exactly like pasting it: same validation, dedupe and stale guards apply.
  const [input, setInput] = useState(() => {
    try {
      const shared = new URLSearchParams(window.location.search).get('url')
      return shared ? shared.slice(0, 4096) : ''
    } catch {
      return ''
    }
  })
  const [stage, setStage] = useState(-1)
  const [notice, setNotice] = useState<string | null>(null)
  const [result, setResult] = useState<AnalysisResult | null>(null)
  const [mode, setMode] = useState<Mode>('video')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<SessionEntry[]>(() => loadSessionHistory())

  const urls = useMemo(() => extractUrls(input), [input])
  const detected = useMemo(() => (urls[0] ? detectPlatform(urls[0]) : null), [urls])

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText()
      if (text) setInput(text)
      else setNotice('الحافظة فاضية. انسخ رابط الأول وبعدين الصقه هنا.')
    } catch {
      setNotice('المتصفح منع قراءة الحافظة. الصق الرابط يدويًا في الحقل.')
    }
  }

  const lastAutoUrl = useRef<string | null>(null)
  const analyseSeq = useRef(0)

  /** Automatic analysis: pasting or typing a supported link starts analysis
   *  on its own (debounced), no button press needed. Same link never runs
   *  twice in a row; invalid/unsupported input gets a clear Arabic notice. */
  useEffect(() => {
    const text = input.trim()
    if (!text) {
      lastAutoUrl.current = null
      return
    }
    const timer = setTimeout(() => {
      if (!urls.length) {
        if (text.length >= 8) setNotice('الصق رابط فيديو أو صورة من أي منصة مدعومة الأول.')
        return
      }
      if (!detected) {
        setNotice('الرابط ده مش من المنصات الثمانية المدعومة. تأكد من الرابط وجرّب تاني.')
        return
      }
      const url = normaliseUrl(urls[0])
      if (lastAutoUrl.current === url) return
      lastAutoUrl.current = url
      void onAnalyse()
    }, 600)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input])

  async function onAnalyse() {
    setNotice(null)
    setResult(null)
    if (!urls.length) {
      setNotice('الصق رابط فيديو أو صورة من أي منصة مدعومة الأول.')
      return
    }
    if (!detected) {
      setNotice('الرابط ده مش من المنصات الثمانية المدعومة. تأكد من الرابط وجرّب تاني.')
      return
    }
    const url = normaliseUrl(urls[0])
    const seq = ++analyseSeq.current
    setStage(0)
    setBusy(true)
    setHistory(pushSessionHistory({ url, platform: detected.nameAr }))
    const outcome = await analyse(url)
    if (seq !== analyseSeq.current) return // stale response, a newer analysis owns the UI
    setBusy(false)
    if (outcome.status === 'ok') {
      setStage(3)
      setResult(outcome.result)
      setSelected(new Set(outcome.result.items.map((i) => i.id)))
    } else if (outcome.status === 'backend-required') {
      setStage(1)
      setNotice(
        `اتعرفنا على الرابط: ${detected.nameAr}. استخراج الوسائط من المتصفح مباشرة مش متاح لأن المنصات بتمنعه، ` +
          'فالتنزيل الفعلي بيتم من تطبيق Vidoza على أندرويد، أو من خادم الاستخراج لما يتربط بالموقع. ' +
          'مفيش تنزيل وهمي هنا.',
      )
    } else {
      setStage(-1)
      setNotice(outcome.messageAr)
    }
  }

  const [zipState, setZipState] = useState<string | null>(null)
  const zipAbort = useRef<AbortController | null>(null)

  async function downloadZip() {
    if (!result) return
    const items = result.items.filter((i) => selected.has(i.id) && i.variants.length)
    if (!items.length) return
    const ctrl = new AbortController()
    zipAbort.current = ctrl
    const entries: { name: string; data: Uint8Array }[] = []
    const failures: string[] = []
    try {
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx]
        const v = item.variants[0]
        setZipState(`جاري تجهيز ZIP: عنصر ${idx + 1} من ${items.length}…`)
        const ext = item.isVideo ? 'mp4' : 'jpg'
        try {
          const res = await fetch(downloadProxyUrl(v.url, result.platform, `item.${ext}`, urls[0]), { signal: ctrl.signal })
          if (!res.ok) throw new Error(String(res.status))
          entries.push({ name: `${String(item.position + 1).padStart(2, '0')}-vidoza-${result.platform}.${ext}`, data: new Uint8Array(await res.arrayBuffer()) })
          if (mode !== 'video' && v.audioUrl) {
            const ar = await fetch(downloadProxyUrl(v.audioUrl, result.platform, 'audio.m4a', urls[0]), { signal: ctrl.signal })
            if (ar.ok) entries.push({ name: `${String(item.position + 1).padStart(2, '0')}-vidoza-${result.platform}.m4a`, data: new Uint8Array(await ar.arrayBuffer()) })
          }
        } catch {
          if (ctrl.signal.aborted) throw new Error('aborted')
          failures.push(`عنصر ${item.position + 1}`)
        }
      }
      if (!entries.length) { setZipState('تعذر تجهيز أي عنصر في ZIP. جرّب التنزيل الفردي أو التطبيق.'); return }
      const blob = buildZip(entries)
      const aEl = document.createElement('a')
      aEl.href = URL.createObjectURL(blob)
      aEl.download = `vidoza-${result.platform}.zip`
      aEl.click()
      setTimeout(() => URL.revokeObjectURL(aEl.href), 4000)
      setZipState(failures.length ? `تم تنزيل ZIP، وفشل: ${failures.join('، ')}` : 'تم تنزيل ZIP بنجاح.')
    } catch {
      setZipState('اتلغى تجهيز ZIP.')
    } finally {
      zipAbort.current = null
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-ink font-tajawal">
      <div className="disc" style={{ width: '52vw', height: '52vw', top: '-22vw', insetInlineStart: '-18vw' }} />
      <div className="disc" style={{ width: '20vw', height: '20vw', top: '16%', insetInlineEnd: '-9vw' }} />
      <div className="disc" style={{ width: '42vw', height: '42vw', bottom: '-24vw', insetInlineStart: '-16vw' }} />
      <div className="disc" style={{ width: '62vw', height: '62vw', bottom: '-38vw', insetInlineEnd: '-24vw' }} />

      <div className="relative mx-auto w-full max-w-6xl px-5">
        <header className="flex items-center justify-between py-6">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm font-medium text-muted md:flex" aria-label="أقسام الموقع">
            <a className="hover:text-white" href="#tool">الأداة</a>
            <a className="hover:text-white" href="#platforms">المنصات</a>
            <a className="hover:text-white" href="#features">المميزات</a>
            <a className="hover:text-white" href="#faq">الأسئلة</a>
          </nav>
          <a href={APP_DOWNLOAD_URL} className="btn-brand btn-float rounded-full px-5 py-2.5 text-sm font-bold text-white shadow-glow">
            حمّل التطبيق
          </a>
        </header>

        <main>
          <section id="tool" className="rise pb-16 pt-10 text-center md:pt-16">
            <h1 className="mx-auto max-w-3xl text-4xl font-black leading-snug md:text-6xl md:leading-tight">
              الصق الرابط، وخلّي <span dir="ltr">Vido<span className="text-brandlight">za</span></span> يتعرف عليه
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-muted">
              فيديو وصور وصوت من 8 منصات، باكتشاف تلقائي للمنصة وجودات حقيقية
              واختيار فيديو أو صوت أو الاثنين، من غير تسجيل دخول.
            </p>

            <div className="mx-auto mt-10 max-w-3xl rounded-[28px] border border-line/70 bg-card/90 p-4 shadow-raise backdrop-blur md:p-6">
              <label htmlFor="link" className="mb-3 block text-start text-sm font-bold text-muted">
                رابط الفيديو أو الصورة
              </label>
              <div className="flex flex-col gap-3 md:flex-row">
                <div className="relative flex-1">
                  <input
                    id="link"
                    dir="ltr"
                    value={input}
                    maxLength={4096}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="https://…"
                    className="w-full rounded-2xl bg-field px-4 py-4 text-left text-base text-white shadow-sink placeholder:text-faint"
                  />
                  {input && (
                    <button
                      type="button"
                      aria-label="مسح الرابط"
                      onClick={() => { setInput(''); setNotice(null); setResult(null); setStage(-1); lastAutoUrl.current = null }}
                      className="absolute end-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-ink2 text-muted hover:text-white"
                    >
                      ✕
                    </button>
                  )}
                </div>
                <button type="button" onClick={pasteFromClipboard} className="rounded-2xl border border-line bg-ink2 px-6 py-4 font-bold text-white shadow-raise">
                  الصق الرابط
                </button>
                <button type="button" onClick={() => { lastAutoUrl.current = null; void onAnalyse() }} disabled={busy} className="btn-brand rounded-2xl px-8 py-4 text-lg font-black text-white shadow-glow disabled:opacity-60">
                  {busy ? 'جاري التحليل…' : 'تحليل الرابط'}
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-3 text-start text-sm">
                {detected ? (
                  <span className="flex items-center gap-2 rounded-full border border-brand/60 bg-ink2 px-4 py-1.5 font-bold">
                    <PlatformIcon id={detected.id} className="h-5 w-5 text-brandtext" />
                    المنصة المكتشفة: <span className="text-brandtext">{detected.nameAr}</span>
                  </span>
                ) : (
                  <span className="text-faint">المنصة هتتكتشف تلقائيًا أول ما تلصق الرابط.</span>
                )}
                {urls.length > 1 && <span className="text-muted">لقينا {urls.length} روابط، هنحلل الأول.</span>}
                <span className="text-faint">السجل مؤقت ويتم حذفه تلقائيًا توفيرًا للمساحة.</span>
              </div>

              {history.length > 0 && (
                <div className="mt-4 text-start">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-muted">
                    آخر روابط في الجلسة دي
                    <span className="text-xs font-medium text-faint">مؤقت، بيتمسح تلقائيًا عند قفل الصفحة توفيرًا للمساحة</span>
                    <button
                      type="button"
                      onClick={() => {
                        try { sessionStorage.removeItem(HISTORY_KEY) } catch { /* ignore */ }
                        setHistory([])
                      }}
                      className="rounded-full border border-line px-3 py-1 text-xs font-bold text-muted hover:text-white"
                    >
                      مسح السجل
                    </button>
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {history.map((h) => (
                      <li key={h.url}>
                        <button
                          type="button"
                          onClick={() => { lastAutoUrl.current = null; if (input === h.url) void onAnalyse(); else setInput(h.url) }}
                          className="w-full truncate rounded-xl bg-field px-3 py-2 text-start text-sm text-muted shadow-sink hover:text-white"
                        >
                          <span className="font-bold text-brandtext">{h.platform}</span>
                          <span dir="ltr" className="ms-2">{h.url}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {stage >= 0 && (
                <ol className="mt-6 grid grid-cols-2 gap-2 text-start md:grid-cols-4" aria-label="مراحل التحليل">
                  {STAGES.map((s, i) => (
                    <li
                      key={s}
                      className={`rounded-2xl px-3 py-2.5 text-sm font-bold ${
                        i <= stage ? 'bg-ink2 text-white shadow-sink' : 'bg-field/60 text-faint'
                      }`}
                    >
                      <span className={i <= stage ? 'text-brandtext' : ''}>{i + 1}. </span>
                      {s}
                    </li>
                  ))}
                </ol>
              )}

              {notice && (
                <div role="status" className="mt-5 rounded-2xl border border-brand/50 bg-field px-4 py-3 text-start leading-relaxed text-muted">
                  <p>{notice}</p>
                  {detected && !busy && (
                    <button type="button" onClick={() => { lastAutoUrl.current = null; void onAnalyse() }} className="mt-2 font-black text-brandtext hover:underline">
                      إعادة المحاولة
                    </button>
                  )}
                </div>
              )}

              {result && (
                <div className="mt-6 space-y-5 text-start">
                  <div className="rounded-3xl bg-ink2 p-5 shadow-sink">
                    <h2 className="font-black">المصدر</h2>
                    <p className="mt-1 text-muted">
                      {result.account ?? 'حساب غير معروف'} — {PLATFORMS.find((p) => p.id === result.platform)?.nameAr}
                    </p>
                    <h2 className="mt-4 font-black">المحتوى</h2>
                    <p className="mt-1 text-muted">
                      {result.title ?? 'من غير عنوان'} — {result.items.length} عنصر
                    </p>
                  </div>

                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="font-black">العناصر</h2>
                      <button
                        type="button"
                        className="text-sm font-bold text-brandtext"
                        onClick={() =>
                          setSelected(
                            selected.size === result.items.length
                              ? new Set()
                              : new Set(result.items.map((i) => i.id)),
                          )
                        }
                      >
                        {selected.size === result.items.length ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-3 md:grid-cols-4">
                      {result.items.map((item) => (
                        <label key={item.id} className="cursor-pointer rounded-3xl bg-ink2 p-3 shadow-raise">
                          {item.thumbnailUrl ? (
                            <img src={item.thumbnailUrl} alt="" width={600} height={600} loading="lazy" className="aspect-square w-full rounded-2xl object-cover" />
                          ) : (
                            <span className="flex aspect-square w-full items-center justify-center rounded-2xl bg-field font-black text-faint">
                              {item.position + 1}
                            </span>
                          )}
                          <span className="mt-2 flex items-center gap-2 text-sm font-bold">
                            <input
                              type="checkbox"
                              checked={selected.has(item.id)}
                              onChange={() => {
                                const next = new Set(selected)
                                if (next.has(item.id)) next.delete(item.id)
                                else next.add(item.id)
                                setSelected(next)
                              }}
                            />
                            {item.isVideo ? 'فيديو' : 'صورة'} {item.position + 1}
                          </span>
                          {item.variants.length > 0 && (
                            <span className="mt-1 block text-xs text-faint">
                              الجودات: {item.variants.map((v) => v.label).join('، ')}
                            </span>
                          )}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-3xl bg-ink2 p-5 shadow-sink">
                    <h2 className="font-black">التنزيل</h2>
                    <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="نوع التنزيل">
                      {([['video', 'فيديو فقط'], ['audio', 'صوت فقط'], ['both', 'الاثنان معًا']] as [Mode, string][]).map(
                        ([m, label]) => (
                          <button
                            key={m}
                            type="button"
                            role="radio"
                            aria-checked={mode === m}
                            onClick={() => setMode(m)}
                            className={`rounded-2xl px-3 py-3 font-bold ${
                              mode === m ? 'btn-brand text-white shadow-glow' : 'bg-field text-muted shadow-sink'
                            }`}
                          >
                            {label}
                          </button>
                        ),
                      )}
                    </div>
                    <div className="mt-4 space-y-3">
                      {result.items
                        .filter((i) => selected.has(i.id))
                        .map((item) => (
                          <div key={item.id}>
                            <p className="mb-2 text-sm font-bold text-muted">
                              {item.isVideo ? 'فيديو' : 'صورة'} {item.position + 1} — اختر الجودة للتنزيل:
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {item.variants.map((v, vi) => {
                                const ext = item.isVideo ? 'mp4' : 'jpg'
                                const base = `vidoza-${result.platform}-${item.position + 1}-${v.label.replace(/[^\w]+/g, '-')}`
                                const links: { label: string; href: string }[] = []
                                if (!item.isVideo) {
                                  links.push({ label: v.label, href: downloadProxyUrl(v.url, result.platform, `${base}.${ext}`, urls[0]) })
                                } else if (mode === 'audio') {
                                  if (v.audioUrl) links.push({ label: `صوت ${v.label}`, href: downloadProxyUrl(v.audioUrl, result.platform, `${base}.m4a`, urls[0]) })
                                } else {
                                  links.push({ label: v.label, href: downloadProxyUrl(v.url, result.platform, `${base}.mp4`, urls[0]) })
                                  if (mode === 'both' && v.audioUrl)
                                    links.push({ label: `صوت ${v.label}`, href: downloadProxyUrl(v.audioUrl, result.platform, `${base}.m4a`, urls[0]) })
                                }
                                return links.map((l) => (
                                  <a
                                    key={`${vi}-${l.label}`}
                                    href={l.href}
                                    download
                                    className="btn-brand rounded-2xl px-4 py-2.5 text-sm font-black text-white shadow-glow"
                                  >
                                    تنزيل {l.label}
                                    {v.sizeBytes ? ` (${(v.sizeBytes / 1048576).toFixed(1)} MB${v.sizeEstimated ? ' تقريبي' : ''})` : ''}
                                  </a>
                                ))
                              })}
                              {item.variants.length === 0 && (
                                <span className="text-sm text-faint">مفيش جودات متاحة للعنصر ده من الموقع، جرّب التطبيق.</span>
                              )}
                              {item.isVideo && mode === 'audio' && item.variants.every((v) => !v.audioUrl) && (
                                <span className="text-sm text-faint">الصوت المنفصل مش متاح للعنصر ده من الموقع، نزّل الفيديو أو استخدم التطبيق لاستخراج الصوت.</span>
                              )}
                            </div>
                          </div>
                        ))}
                      {selected.size === 0 && <p className="text-sm text-faint">حدد عنصر واحد على الأقل للتنزيل.</p>}
                    </div>
                    <p className="mt-3 text-sm text-faint">
                      لو الجودة العالية جت من غير صوت، نزّل الصوت معاها، أو استخدم التطبيق للدمج التلقائي في ملف واحد.
                    </p>
                    {result.items.length > 1 && (
                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        <button type="button" onClick={() => void downloadZip()} className="rounded-2xl border border-line bg-field px-5 py-3 font-black text-white shadow-sink">
                          تنزيل المحدد ZIP
                        </button>
                        {zipState && (
                          <>
                            <span role="status" className="text-sm text-muted">{zipState}</span>
                            {zipAbort.current && (
                              <button type="button" onClick={() => zipAbort.current?.abort()} className="text-sm font-bold text-brandtext">إلغاء</button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          <section id="platforms" className="pb-16">
            <h2 className="text-center text-3xl font-black">8 منصات، محرك مستقل لكل منصة</h2>
            <p className="mx-auto mt-3 max-w-2xl text-center leading-relaxed text-muted">
              إصلاح أي منصة ما بيأثرش على الباقي، وده نفس مبدأ Platform Engine في التطبيق.
            </p>
            <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
              {PLATFORMS.map((p) => (
                <PlatformMark key={p.id} p={p} active={detected?.id === p.id} />
              ))}
            </div>
          </section>

          <section id="features" className="pb-16">
            <h2 className="text-center text-3xl font-black">ليه Vidoza؟</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {[
                ['اكتشاف تلقائي', 'الصق أو شارك الرابط، والبرنامج يتعرف على المنصة ويبدأ لوحده من غير ما تختار تبويب.'],
                ['جودات حقيقية', 'الدقة والحجم والترميز زي ما المصدر بيقدمهم فعلًا، والحجم التقديري مكتوب عليه تقديري.'],
                ['منشورات متعددة', 'كل الصور والفيديوهات في المنشور الواحد بترتيبها الأصلي، حدد اللي عايزه أو نزّل الكل.'],
                ['فيديو وصوت', 'نزّل الفيديو بصوته، أو الصوت لوحده M4A، أو الاثنين معًا، حتى من منشور متعدد.'],
                ['من غير تسجيل دخول', 'المحتوى العام بس، من غير ما تدي البرنامج حسابك أو كلمة سرك أبدًا.'],
                ['تشخيص واضح', 'لو رابط وقف، هتعرف السبب بالعربي والخطوة الجاية، مش رسالة فشل عامة.'],
              ].map(([title, body]) => (
                <article key={title} className="chip rounded-[26px] border border-line/60 bg-card/85 p-6 shadow-raise">
                  <h3 className="text-lg font-black">{title}</h3>
                  <p className="mt-2 leading-relaxed text-muted">{body}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="pb-16">
            <h2 className="text-center text-3xl font-black">بيشتغل إزاي؟</h2>
            <ol className="mx-auto mt-8 grid max-w-4xl gap-4 md:grid-cols-3">
              {[
                ['انسخ الرابط', 'من أي منصة من الثمانية، أو حتى من نص طويل فيه الرابط.'],
                ['الصقه هنا', 'المنصة بتتكتشف تلقائيًا ومراحل التحليل باينة قدامك.'],
                ['اختر ونزّل', 'الجودة ونوع التنزيل والعناصر، ونزّل من الموقع مباشرة أو افتح الرابط في التطبيق.'],
              ].map(([title, body], i) => (
                <li key={title} className="rounded-[26px] bg-card/85 p-6 shadow-raise">
                  <span className="btn-brand flex h-10 w-10 items-center justify-center rounded-full font-black text-white">{i + 1}</span>
                  <h3 className="mt-4 font-black">{title}</h3>
                  <p className="mt-1 leading-relaxed text-muted">{body}</p>
                </li>
              ))}
            </ol>
          </section>

          <section id="app" className="pb-16">
            <div className="flex flex-col items-center gap-6 rounded-[32px] border border-line/70 bg-card/90 p-8 text-center shadow-raise md:flex-row md:text-start">
              <img src="/icon-224.webp" srcSet="/icon-112.webp 112w, /icon-224.webp 224w" sizes="112px" alt="أيقونة تطبيق Vidoza" width={224} height={224} className="btn-float float-delay aspect-square h-28 w-auto rounded-[28px] object-cover shadow-raise" />
              <div className="flex-1">
                <h2 className="text-3xl font-black">التجربة الكاملة في تطبيق أندرويد</h2>
                <p className="mt-2 leading-relaxed text-muted">
                  الزر العائم، التقاط الحافظة، مدير تنزيلات بيستعيد مهامه، معاينة بصوت،
                  وتنزيل فعلي من المنصات الثمانية. الموقع بيحلل وبينزّل من المتصفح، والتطبيق بيضيف الزر العائم ومدير التنزيلات ودمج الصوت تلقائيًا.
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <a href={APP_DOWNLOAD_URL} className="btn-brand btn-float rounded-full px-6 py-3 font-black text-white shadow-glow">
                    حمّل أحدث إصدار v1.0-vc26
                  </a>
                  <a
                    href={urls[0] ? `intent://${urls[0].replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.vidoza.app;end` : '#tool'}
                    className="btn-brand rounded-full px-6 py-3 font-black text-white shadow-glow"
                  >
                    افتح الرابط في تطبيق Vidoza
                  </a>
                  <a href="#tool" className="rounded-full border border-line bg-ink2 px-6 py-3 font-bold text-white shadow-raise">
                    جرّب من الموقع
                  </a>
                </div>
                <p className="mt-3 text-sm font-bold text-faint">
                  <a href={APP_RELEASE_URL} target="_blank" rel="noopener noreferrer" className="hover:text-white hover:underline">تفاصيل إصدار v1.0-vc26 على GitHub</a>
                </p>
                <p className="mt-3 text-sm font-bold text-faint">
                  حالة خادم استخراج الموقع: {extractionBackendConfigured ? 'مربوط وشغال' : 'لسه مش مربوط'}
                </p>
              </div>
            </div>
          </section>

          <section id="faq" className="pb-20">
            <h2 className="text-center text-3xl font-black">أسئلة سريعة</h2>
            <div className="mx-auto mt-8 max-w-3xl space-y-3">
              {[
                ['الموقع بينزّل فعلًا؟', 'أيوه، الموقع مربوط بمحرك استخراج: الصق الرابط، اختر الجودة ونوع التنزيل، ونزّل. بعض المنصات ممكن تحجب خادم الموقع أحيانًا، وساعتها التطبيق هو البديل الأقوى.'],
                ['محتاج أسجل دخول؟', 'لا. المحتوى العام بس، ومفيش طلب كلمة سر أو حساب في أي خطوة.'],
                ['إيه المنصات المدعومة؟', 'إنستجرام، فيسبوك، إكس، بينترست، ثريدز، تيك توك، يوتيوب، وسناب شات.'],
                ['بياناتي بتتخزن فين؟', 'مفيش تخزين دائم عندنا لا لسجل ولا لملفات، توفيرًا للمساحة. سجل الروابط مؤقت في جلستك بس وبيتمسح تلقائيًا أول ما تقفل الصفحة.'],
                ['أقدر أنزّل الصوت بس؟', 'أيوه، اختر «صوت فقط» وهينزل ملف M4A بجودته الأصلية من غير إعادة ترميز، أو اختر «الاثنان معًا» للفيديو والصوت.'],
                ['المنشور اللي فيه صور وفيديوهات كتير بينزل كله؟', 'بتشوف كل العناصر بترتيبها الأصلي، تحدد اللي عايزه أو تنزّل الكل مرة واحدة ZIP.'],
                ['ليه الجودة العالية أحيانًا بتنزل ملفين؟', 'لأن يوتيوب وفيسبوك بيفصلوا الصوت عن الفيديو في الجودات العالية. من الموقع بينزلوا ملفين موسومين بوضوح، وتطبيق Vidoza بيدمجهم تلقائيًا في ملف واحد.'],
                ['الموقع مجاني؟ وفيه حد لحجم التنزيل؟', 'الموقع مجاني ومن غير حساب. حد حجم الملف الواحد من الموقع 500MB، والملفات الأكبر أنسب لها التطبيق.'],
              ].map(([q, a]) => (
                <details key={q} className="rounded-3xl bg-card/85 p-5 shadow-raise">
                  <summary className="cursor-pointer font-black">{q}</summary>
                  <p className="mt-2 leading-relaxed text-muted">{a}</p>
                </details>
              ))}
            </div>
          </section>
        </main>

        <footer className="border-t border-line/60 py-10 text-center">
          <div className="flex justify-center"><Logo float /></div>
          <p className="mt-4 text-sm text-faint">نزّل المحتوى العام اللي ليك حق تنزيله، واحترم حقوق أصحابه.</p>
          <p className="mt-4 flex items-center justify-center gap-5 text-sm font-bold">
            <a href="/privacy" className="text-muted hover:text-white hover:underline">سياسة الخصوصية</a>
            <a href="/terms" className="text-muted hover:text-white hover:underline">شروط الاستخدام</a>
          </p>
          <p className="mt-6 text-xs text-faint">تطوير</p>
          <a
            href="https://www.facebook.com/share/1DmMKQmwLF/"
            target="_blank"
            rel="noopener noreferrer"
            dir="ltr"
            className="text-xl font-black text-brandlight hover:underline"
          >
            VANTOM
          </a>
        </footer>
        <ScrollArrows />
      </div>
    </div>
  )
}
