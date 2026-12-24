import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { PLATFORMS, detectPlatform, extractUrls, normaliseUrl, type Platform } from './lib/platforms'
import { analyse, downloadProxyUrl, formatDiagnostic, previewProxyUrl, readDownloadDiagnostic, type AnalysisResult, type MediaItem } from './lib/extraction'
import PlatformIcon from './components/PlatformIcon'
import SocialIcon, { SOCIAL_META, type SocialId } from './components/SocialIcon'
import { DEFAULT_CONTENT, fetchContent, type SiteContent } from './lib/content'
import { EN_HOME, LANG_KEY, PLATFORM_HINT_EN, STRINGS, initialLang, type Lang, type Strings } from './lib/i18n'
import { registerServiceWorker, useInstallPrompt } from './lib/pwa'
import { buildAppHandoffHref, shouldOfferAppHandoff } from './lib/handoff'
// Batch panel + QR share only appear on demand — keep them (and the
// MP3/ZIP helpers below) out of the initial bundle.
const BatchPanel = lazy(() => import('./components/BatchPanel'))
const QrShare = lazy(() => import('./components/QrShare'))
import Notice, { NoticeClearAll } from './components/Notice'
import { notice as makeNotice, noticeDedupeKey, type NoticeState } from './lib/notices'
import { radioGroupKeyDown } from './lib/radioGroup'

const HISTORY_KEY = 'vidoza-session-history'
const QUALITY_KEY = 'vidoza-last-quality'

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

type Mode = 'video' | 'audio' | 'both'



function SantaHat() {
  // Worn on the logo like a real hat (owner refinement 2026-12-22):
  // bigger, brim sits low across the logo's top edge at a tilt,
  // floppy folded velvet body, fluffy fur brim + hanging pompom,
  // contact shadow under the brim so it merges with the logo.
  return (
    <svg aria-hidden viewBox="0 0 84 64" className="santa-hat">
      <defs>
        <linearGradient id="hat-red" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F2544A" />
          <stop offset=".45" stopColor="#C51D24" />
          <stop offset=".8" stopColor="#9C141B" />
          <stop offset="1" stopColor="#7A0E14" />
        </linearGradient>
        <radialGradient id="hat-fur" cx=".38" cy=".28" r=".9">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset=".65" stopColor="#eef3f8" />
          <stop offset="1" stopColor="#bccddd" />
        </radialGradient>
        <radialGradient id="hat-shadow" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#000000" stopOpacity=".55" />
          <stop offset=".7" stopColor="#000000" stopOpacity=".28" />
          <stop offset="1" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="34" cy="58" rx="30" ry="5.5" fill="url(#hat-shadow)" />
      <path d="M10 50 Q10 24 30 12 Q48 2 62 8 Q74 13 72 24 Q60 20 52 30 Q45 39 46 50 Z" fill="url(#hat-red)" />
      <path d="M10 50 Q10 24 30 12 Q36 8.6 43 7.4 Q26 18 21 50 Z" fill="#ff7a68" opacity=".5" />
      <path d="M46 50 Q45 39 52 30 Q60 20 72 24 Q62 30 57 50 Z" fill="#6d0b11" opacity=".55" />
      <path d="M28 14 Q24 30 25 48" stroke="#8E1218" strokeWidth="2.4" fill="none" opacity=".45" strokeLinecap="round" />
      <path d="M42 9 Q38 26 39 48" stroke="#7d0e14" strokeWidth="2" fill="none" opacity=".35" strokeLinecap="round" />
      <circle cx="71" cy="27" r="9" fill="url(#hat-fur)" />
      <circle cx="65" cy="21" r="5" fill="url(#hat-fur)" />
      <circle cx="77" cy="32" r="4.6" fill="url(#hat-fur)" />
      <circle cx="68" cy="33" r="4.4" fill="#dfe9f2" />
      <g fill="url(#hat-fur)">
        <path d="M4 47 Q28 40 54 45 Q58 46 57 51 Q56 57 50 57.6 Q26 54 8 56.4 Q2 56 2.6 51.4 Q3 48 4 47 Z" />
        <circle cx="9" cy="51" r="5.6" /><circle cx="19" cy="49.4" r="6" />
        <circle cx="30" cy="48.6" r="6.1" /><circle cx="41" cy="49" r="5.8" />
        <circle cx="51" cy="50.4" r="5.2" />
      </g>
      <path d="M6 55 Q28 51 54 54" stroke="#b9cbdd" strokeWidth="1.6" fill="none" opacity=".7" strokeLinecap="round" />
    </svg>
  )
}

function Logo({ float = true, alt = 'أيقونة Vidoza', tagline, winter = false }: { float?: boolean; alt?: string; tagline?: string; winter?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <span className={`relative inline-block${float ? ' btn-float float-delay' : ''}`}>
        <img src="/icon-88.webp" srcSet="/icon-88.webp 88w, /icon-224.webp 224w" sizes="44px" alt={alt} width={88} height={88} fetchPriority="high" decoding="async" className="block aspect-square h-11 w-auto rounded-2xl object-cover shadow-raise" />
        {winter && <SantaHat />}
      </span>
      <span className="flex flex-col">
        <span dir="ltr" className="text-2xl font-black tracking-tight">
          <span className="v-glitch" data-text="V">V</span>ido<span className="text-brandlight">za</span>
        </span>
        {tagline && <span className="text-xs font-bold text-faint">{tagline}</span>}
      </span>
    </span>
  )
}

function PlatformMark({ p, active, t, lang, onShortcut }: { p: Platform; active: boolean; t: Strings; lang: Lang; onShortcut: (p: Platform) => void }) {
  const name = lang === 'en' ? p.nameEn : p.nameAr
  return (
    <div
      className={`chip neu-card flex h-full min-h-[176px] flex-col items-center gap-2 rounded-[28px] border px-2 py-5 text-center transition hover:border-brand/60 ${
        active ? 'border-brand bg-card shadow-glow' : 'border-line/60 bg-card/70 shadow-raise'
      }`}
    >
      <button
        type="button"
        onClick={() => onShortcut(p)}
        aria-label={t.shortcutAria(name)}
        className="flex flex-col items-center gap-2"
      >
        <span
          className={`neu-circle flex h-16 w-16 items-center justify-center rounded-full ${
            active ? 'btn-brand text-white' : 'bg-ink2 text-muted shadow-sink'
          }`}
          aria-hidden
        >
          <PlatformIcon id={p.id} className="h-8 w-8" />
        </span>
        <span className="flex min-h-6 items-center text-sm font-bold leading-6">{name}</span>
        <span className="flex min-h-5 items-center text-xs leading-5 text-faint">{lang === 'en' ? PLATFORM_HINT_EN[p.id] : p.hint}</span>
      </button>
      <a href={`/${p.id}`} aria-label={t.guideAria(name)} className="flex min-h-6 items-center text-xs font-bold leading-5 text-brandtext hover:underline">
        {t.guideLink}
      </a>
    </div>
  )
}


/** Fixed scroll arrows, bottom-right corner: up arrow (to the very top)
 *  above a down arrow (scrolls down). Always visible (VANTOM's order,
 *  even at the very top of the page); the pressed arrow lights up with
 *  a red glow in the site's brand colour. Compact on mobile, honours
 *  prefers-reduced-motion. */
function ScrollArrows({ t }: { t: Strings }) {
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
        aria-label={t.scrollUp}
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
        aria-label={t.scrollDown}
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


/** In-page preview player: streams through the same protected proxy
 *  (inline + Range), true aspect ratio, never squashed. Combined
 *  (video+sound) variant preferred; separate-audio qualities preview
 *  muted with an honest note plus a separate audio preview. */
function PreviewPlayer({ item, platform, sourceUrl, t }: { item: MediaItem; platform: string; sourceUrl?: string; t: Strings }) {
  const [failed, setFailed] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  // Separate-audio qualities (Facebook DASH) preview picture + sound
  // together: the audio element follows the video's play/pause/seek.
  const syncAudio = (action: 'play' | 'pause' | 'seek') => {
    const v = videoRef.current; const a = audioRef.current
    if (!v || !a) return
    if (action === 'seek') { a.currentTime = v.currentTime; return }
    if (action === 'pause') { a.pause(); return }
    if (Math.abs(a.currentTime - v.currentTime) > 0.35) a.currentTime = v.currentTime
    void a.play().catch(() => { /* audio preview stays manual */ })
  }
  const combined = item.variants.find((v) => !v.audioUrl)
  const variant = combined ?? item.variants[0]
  if (!variant) return null
  const separateAudio = !combined && !!variant.audioUrl
  const ratio = variant.width && variant.height ? `${variant.width} / ${variant.height}` : undefined
  return (
    <div className="overflow-hidden rounded-3xl bg-black shadow-raise">
      {failed ? (
        <div className="flex aspect-video w-full items-center justify-center px-6 text-center text-sm leading-relaxed text-muted">
          {t.previewUnavailable}
        </div>
      ) : (
        <video
          ref={videoRef}
          controls
          playsInline
          onPlay={() => syncAudio('play')}
          onPause={() => syncAudio('pause')}
          onSeeked={() => syncAudio('seek')}
          preload="metadata"
          poster={item.thumbnailUrl}
          src={previewProxyUrl(variant.url, platform, sourceUrl, variant.sig)}
          onError={() => setFailed(true)}
          aria-label={t.previewOf(item.position + 1, variant.label, separateAudio)}
          className="mx-auto block max-h-[70vh] w-full bg-black object-contain"
          style={ratio ? { aspectRatio: ratio } : undefined}
        />
      )}
      <div className="space-y-2 bg-ink2 px-4 py-3">
        <p className="text-sm font-bold text-muted">
          {t.previewOf(item.position + 1, variant.label, separateAudio)}
        </p>
        {variant.audioUrl && (
          <audio
            ref={audioRef}
            controls
            preload="none"
            src={previewProxyUrl(variant.audioUrl, platform, sourceUrl, variant.audioSig)}
            className="w-full"
            aria-label={t.audioPreview}
          />
        )}
      </div>
    </div>
  )
}


type AdSlot = { source: string; publisherId?: string; slotId?: string;
  code?: string; imageUrl?: string; linkUrl?: string; alt?: string }
/** One shared /api/ads fetch for both slots (was: one per slot).
 *  Cached for the API's own 60s cache window; the 800ms delay keeps
 *  it off the critical path exactly as before. */
let adsCache: { at: number; promise: Promise<Record<string, AdSlot>> } | null = null
function loadAdsOnce(): Promise<Record<string, AdSlot>> {
  const now = Date.now()
  if (adsCache && now - adsCache.at < 60_000) return adsCache.promise
  const promise = new Promise<Record<string, AdSlot>>((resolve) => {
    setTimeout(() => {
      fetch('/api/ads').then((r) => r.json())
        .then((d) => resolve((d?.slots || {}) as Record<string, AdSlot>))
        .catch(() => resolve({}))
    }, 800)
  })
  adsCache = { at: now, promise }
  return promise
}
function initialAds(): Record<string, AdSlot> | null {
  try {
    const el = document.getElementById('vidoza-ads')
    if (!el?.textContent) return null
    const parsed = JSON.parse(el.textContent)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch { return null }
}
/** Winter effects (snow, Santa hat, header lights, snow on cards):
 *  one dashboard switch, injected by the Worker like the ad state.
 *  Default ON when there is no injection (dev/static serving). */
function initialWinter(): boolean {
  try {
    const el = document.getElementById('vidoza-winter')
    if (!el?.textContent) return true
    const parsed = JSON.parse(el.textContent)
    return parsed?.enabled !== false
  } catch { return true }
}

const LIGHT_COLORS = ['#FFD166', '#E52A30', '#2FBF71', '#4EA8DE', '#FF8FAB']
function WinterLights() {
  return (
    <div aria-hidden className="winter-lights">
      {Array.from({ length: 28 }, (_, i) => (
        <span key={i} className="winter-bulb"
          style={{ background: LIGHT_COLORS[i % LIGHT_COLORS.length],
            boxShadow: `0 0 10px 2px ${LIGHT_COLORS[i % LIGHT_COLORS.length]}66`,
            animationDelay: `${i * 0.12}s` }} />
      ))}
    </div>
  )
}

function AdSpace({ id, label, testLabel }: { id: string; label: string; testLabel: string }) {
  // The Worker injects the public ad state into the homepage HTML, so
  // an off slot is known on first render and never reserves-then-
  // collapses space above #platforms (desktop CLS). undefined only
  // remains for static/dev serving without that injection.
  const [slot, setSlot] = useState<AdSlot | null | undefined>(() => {
    const initial = initialAds()
    return initial ? (initial[id] || null) : undefined
  })
  useEffect(() => {
    if (slot !== undefined) return
    let live = true
    void loadAdsOnce().then((slots) => { if (live) setSlot(slots[id] || null) })
    return () => { live = false }
  }, [id, slot])
  useEffect(() => {
    if (slot?.source !== 'adsense') return
    const src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + slot.publisherId
    if (!document.querySelector(`script[src="${src}"]`)) {
      const sc = document.createElement('script')
      sc.async = true; sc.src = src; sc.crossOrigin = 'anonymous'
      document.head.appendChild(sc)
    }
    try { ((window as any).adsbygoogle = (window as any).adsbygoogle || []).push({}) } catch { /* ad blocked */ }
  }, [slot])
  if (slot === null) return null
  const shownLabel = slot?.source === 'test' ? testLabel : label
  return (
    <section aria-label={shownLabel} className="pb-10">
      {/* Reserved box: identical outer size before and after /api/ads
          answers, so the ad never pushes the page down (CLS). The
          creative area below is height-capped to fit this box. */}
      <div aria-hidden={slot === undefined || undefined} className="mx-auto min-h-[280px] max-w-3xl overflow-hidden rounded-[26px] border border-line/60 bg-card/85 p-3 text-center shadow-raise">
        {slot === undefined ? null : (<>
        <p className="mb-2 text-xs text-muted">{shownLabel}</p>
        {slot.source === 'test' && (
          <div aria-hidden="true" className="flex h-[220px] flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl px-6 py-6 text-white"
            style={{ background: 'linear-gradient(135deg,#E1282E,#C51D24 55%,#951519)' }}>
            <span className="rounded-full border border-white/50 px-4 py-1 text-sm font-black">إعلان تجريبي</span>
            <p className="text-3xl font-black leading-snug">مساحتك الإعلانية في Vidoza</p>
            <p className="max-w-md text-sm leading-relaxed text-white/85">
              دي مساحة تجريبية لعرض شكل الإعلان ومكانه بس، من غير شبكة إعلانات خارجية أو تتبع.
            </p>
          </div>
        )}
        {slot.source === 'adsense' && (
          <ins className="adsbygoogle" style={{ display: 'block', minHeight: 220 }}
            data-ad-client={slot.publisherId} data-ad-slot={slot.slotId}
            data-ad-format="auto" data-full-width-responsive="true" />
        )}
        {slot.source === 'image' && (
          <a href={slot.linkUrl} target="_blank" rel="noopener noreferrer sponsored">
            <img src={slot.imageUrl} alt={slot.alt || label} loading="lazy"
              className="mx-auto h-[220px] w-auto rounded-2xl object-contain" />
          </a>
        )}
        {slot.source === 'custom' && (
          <iframe title={label} sandbox="allow-scripts allow-popups"
            srcDoc={slot.code} loading="lazy"
            className="h-[220px] w-full border-0" />
        )}
        </>)}
      </div>
    </section>
  )
}

export default function App() {
  // A link shared into the page address (?url=…) is analysed automatically,
  // exactly like pasting it: same validation, dedupe and stale guards apply.
  const [input, setInput] = useState(() => {
    try {
      const shared = new URLSearchParams(window.location.search).get('url')
      if (shared) return shared.slice(0, 4096)
      // Preserve a link typed into the static shell before JS mounted.
      return (document.getElementById('link') as HTMLTextAreaElement | null)?.value ?? ''
    } catch {
      return ''
    }
  })
  const [winter] = useState<boolean>(() => initialWinter())
  const [stage, setStage] = useState(-1)
  const [notice, setNotice] = useState<NoticeState | null>(null)
  // Phase 04: optional app handoff for confirmed server-side limits
  // only (see lib/handoff). Stores the exact analysed URL + code so
  // the CTA preserves the original link and disappears if it changes.
  const [handoff, setHandoff] = useState<{ url: string; code: string } | null>(null)
  const [result, setResult] = useState<AnalysisResult | null>(null)
  const [mode, setMode] = useState<Mode>('video')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<SessionEntry[]>(() => loadSessionHistory())
  // Platform shortcut (?platform=instagram or a homepage card tap): the
  // tool opens ready for that platform; detection stays automatic.
  const [shortcut, setShortcut] = useState<Platform | null>(() => {
    try {
      const id = new URLSearchParams(window.location.search).get('platform')
      return PLATFORMS.find((p) => p.id === id) ?? null
    } catch { return null }
  })
  const [shareNotice, setShareNotice] = useState<NoticeState | null>(null)
  const [qrOpen, setQrOpen] = useState(false)
  // Last chosen quality, remembered on this device only (localStorage).
  const [rememberedQuality, setRememberedQuality] = useState<string | null>(() => {
    try { return localStorage.getItem(QUALITY_KEY) } catch { return null }
  })
  function rememberQuality(label: string) {
    setRememberedQuality(label)
    try { localStorage.setItem(QUALITY_KEY, label) } catch { /* ignore */ }
  }
  // Editable content from the admin dashboard (KV overrides over built-in
  // defaults). Starts as defaults so first paint is unchanged; overrides
  // swap in when /api/content answers. Any failure keeps the defaults.
  const [content, setContent] = useState<SiteContent>(DEFAULT_CONTENT)
  // Announcement bar: no «مسح» button — it stays until the visitor
  // clicks it (e.g. to download the app), then hides for that exact
  // announcement text on this device. A new announcement shows again.
  const [announcementClicked, setAnnouncementClicked] = useState(false)
  useEffect(() => {
    try {
      if (localStorage.getItem('vidoza-announcement-clicked') === content.announcement.text) {
        setAnnouncementClicked(true)
      }
    } catch { /* ignore */ }
  }, [content.announcement.text])
  function hideAnnouncementAfterClick() {
    setAnnouncementClicked(true)
    try { localStorage.setItem('vidoza-announcement-clicked', content.announcement.text) } catch { /* ignore */ }
  }
  useEffect(() => {
    // Defaults render immediately; dashboard overrides are fetched off
    // the critical path (idle, after load) so /api/content can never
    // delay the hero/LCP (Lighthouse critical path, 2026-12-17).
    let live = true
    let idleId = 0
    let timer = 0
    const run = () => { void fetchContent().then((c) => { if (live) setContent(c) }) }
    const schedule = () => {
      const ric = (window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      }).requestIdleCallback
      if (ric) idleId = ric(run, { timeout: 2500 })
      else timer = window.setTimeout(run, 800)
    }
    if (document.readyState === 'complete') schedule()
    else window.addEventListener('load', schedule, { once: true })
    return () => {
      live = false
      window.removeEventListener('load', schedule)
      if (idleId && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleId)
      if (timer) window.clearTimeout(timer)
    }
  }, [])
  const [lang, setLang] = useState<Lang>(() => initialLang())
  const t = STRINGS[lang]
  const installPrompt = useInstallPrompt()
  useEffect(() => { registerServiceWorker() }, [])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl'
    document.title =
      lang === 'en'
        ? 'Vidoza | Online Video Downloader for 8 Platforms'
        : 'Vidoza | تنزيل فيديو وصوت من 8 منصات — Online Video Downloader'
    try { localStorage.setItem(LANG_KEY, lang) } catch { /* ignore */ }
    // Keep an existing ?lang= in sync with the chosen language so a
    // refresh (or a copied link) cannot flip it back.
    try {
      const url = new URL(window.location.href)
      if (url.searchParams.has('lang') && url.searchParams.get('lang') !== lang) {
        url.searchParams.set('lang', lang)
        window.history.replaceState(null, '', url.toString())
      }
    } catch { /* ignore */ }
  }, [lang])
  // Dashboard-edited Arabic content applies in AR; EN uses built-in English.
  const home = lang === 'en' ? EN_HOME : content.home

  const urls = useMemo(() => extractUrls(input), [input])
  const detected = useMemo(() => (urls[0] ? detectPlatform(urls[0]) : null), [urls])

  // "افتح الرابط في تطبيق Vidoza": on Android an intent URL opens the app
  // with the entered link automatically; if the app is not installed the
  // browser fallback lands on /install, which asks the user to install
  // first (never a silent APK dump). Non-Android goes straight to the
  // same install prompt with an honest note.
  const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
  const openInAppHref = urls[0]
    ? buildAppHandoffHref(urls[0], isAndroid, window.location.origin)
    : '/install'

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText()
      if (text) setInput(text)
      else setNotice(makeNotice('warning', t.clipboardEmpty))
    } catch {
      setNotice(makeNotice('error', t.clipboardBlocked))
    }
  }

  /** Share the tool ready with its platform (Web Share API, copy
   *  fallback). The shared link carries the analysed URL when there is
   *  one, so it opens analysed on the other side. */
  async function shareTool() {
    const platform = detected ?? shortcut
    const params = new URLSearchParams()
    if (urls[0]) params.set('url', normaliseUrl(urls[0]))
    if (platform) params.set('platform', platform.id)
    const shareUrl = `${window.location.origin}/${params.toString() ? `?${params.toString()}` : ''}`
    const name = platform ? (lang === 'en' ? platform.nameEn : platform.nameAr) : 'Vidoza'
    const text = t.shareText(name)
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Vidoza', text, url: shareUrl })
        return
      }
      throw new Error('no-web-share')
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      try {
        await navigator.clipboard.writeText(`${text} ${shareUrl}`)
        setShareNotice(makeNotice('success', t.shareCopied))
      } catch {
        setShareNotice(makeNotice('error', t.shareFailed))
      }
    }
  }

  /** Stable page URL for the QR code: homepage, or the tool ready for
   *  the detected/shortcut platform. Deliberately never carries the
   *  analysed source link or any temporary download URL. */
  const qrUrl = (() => {
    const platform = detected ?? shortcut
    return platform
      ? `${window.location.origin}/?platform=${platform.id}`
      : `${window.location.origin}/`
  })()

  function openShortcut(p: Platform) {
    setShortcut(p)
    document.getElementById('tool')?.scrollIntoView({ behavior: 'smooth' })
    window.setTimeout(() => document.getElementById('link')?.focus(), 350)
  }

  const lastAutoUrl = useRef<string | null>(null)
  const analyseSeq = useRef(0)
  // URL currently being analysed: auto-analyse (paste/type) plus a
  // manual button press for the same link must not run two analyses
  // (and surface the same error notice twice) for one attempt.
  const analysingUrl = useRef<string | null>(null)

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
        if (text.length >= 8) setNotice(makeNotice('info', t.noticePasteFirst))
        return
      }
      if (urls.length > 1) return // batch panel handles multi-link paste
      if (!detected) {
        setNotice(makeNotice('error', t.noticeUnsupported))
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
    setHandoff(null)
    setResult(null)
    if (!urls.length) {
      setNotice(makeNotice('info', t.noticePasteFirst))
      return
    }
    if (!detected) {
      setNotice(makeNotice('error', t.noticeUnsupported))
      return
    }
    const url = normaliseUrl(urls[0])
    if (analysingUrl.current === url) return // same attempt already running
    analysingUrl.current = url
    const seq = ++analyseSeq.current
    setStage(0)
    setBusy(true)
    setHistory(pushSessionHistory({ url, platform: detected.nameAr }))
    const outcome = await analyse(url)
    if (analysingUrl.current === url) analysingUrl.current = null
    if (seq !== analyseSeq.current) return // stale response, a newer analysis owns the UI
    setBusy(false)
    if (outcome.status === 'ok') {
      setStage(3)
      setResult(outcome.result)
      setSelected(new Set(outcome.result.items.map((i) => i.id)))
    } else if (outcome.status === 'backend-required') {
      setStage(1)
      setNotice(makeNotice('warning', t.backendRequired(lang === 'en' ? detected.nameEn : detected.nameAr)))
    } else {
      setStage(-1)
      if (shouldOfferAppHandoff(outcome.diagnostic?.code)) {
        setHandoff({ url, code: outcome.diagnostic!.code })
      }
      setNotice(makeNotice('error', t.serverError(formatDiagnostic(outcome.messageAr, outcome.diagnostic))))
    }
  }

  const [zipState, setZipState] = useState<NoticeState | null>(null)
  const [mp3State, setMp3State] = useState<NoticeState | null>(null)
  const [mp3Busy, setMp3Busy] = useState(false)
  const [mergeBusy, setMergeBusy] = useState(false)

  /** Audio downloads are MP3 by default: convert in the browser with
   *  progress; on any failure save the original M4A with a clear note. */
  async function downloadAudioMp3(audioUrl: string, base: string, audioSig?: string) {
    if (!result || mp3Busy) return
    setMp3Busy(true)
    try {
      const { convertAudioToMp3, saveBlob } = await import('./lib/mp3')
      const blob = await convertAudioToMp3(
        downloadProxyUrl(audioUrl, result.platform, `${base}.m4a`, urls[0], audioSig),
        (stage, ratio) => {
          const label = stage === 'fetch' ? t.mp3Fetch : stage === 'decode' ? t.mp3Decode : t.mp3Convert
          setMp3State(makeNotice('info', `${label}… ${Math.round(ratio * 100)}${lang === 'en' ? '%' : '٪'}`))
        },
      )
      saveBlob(blob, `${base}.mp3`)
      setMp3State(makeNotice('success', t.mp3Done))
    } catch {
      const a = document.createElement('a')
      a.href = downloadProxyUrl(audioUrl, result.platform, `${base}.m4a`, urls[0], audioSig)
      a.download = `${base}.m4a`
      a.click()
      setMp3State(makeNotice('warning', t.mp3Fallback))
    } finally {
      setMp3Busy(false)
    }
  }
  /** Facebook DASH qualities are video-only with a separate audio
   *  track; merge both in the browser so the download has sound in
   *  one file. Any failure falls back to the plain video link. */
  async function downloadMerged(v: { url: string; sig?: string; audioUrl?: string; audioSig?: string }, base: string) {
    if (!result || mergeBusy || !v.audioUrl) return
    setMergeBusy(true)
    setMp3State(makeNotice('info', t.mergeBusy))
    try {
      const fetchTrack = async (href: string) => {
        const res = await fetch(href)
        if (!res.ok) throw new Error(String(res.status))
        return new Uint8Array(await res.arrayBuffer())
      }
      const [video, audio] = await Promise.all([
        fetchTrack(downloadProxyUrl(v.url, result.platform, `${base}.mp4`, urls[0], v.sig)),
        fetchTrack(downloadProxyUrl(v.audioUrl, result.platform, `${base}.m4a`, urls[0], v.audioSig)),
      ])
      const { mergeFragmentedMp4 } = await import('./lib/mp4merge')
      const merged = mergeFragmentedMp4(video, audio)
      const { saveBlob } = await import('./lib/mp3')
      saveBlob(new Blob([merged.buffer as ArrayBuffer], { type: 'video/mp4' }), `${base}.mp4`)
      setMp3State(makeNotice('success', t.mergeDone))
    } catch {
      const a = document.createElement('a')
      a.href = downloadProxyUrl(v.url, result.platform, `${base}.mp4`, urls[0], v.sig)
      a.download = `${base}.mp4`
      a.click()
      setMp3State(makeNotice('warning', t.mergeFallback))
    } finally {
      setMergeBusy(false)
    }
  }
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
        setZipState(makeNotice('info', t.zipPreparing(idx + 1, items.length)))
        const ext = item.isVideo ? 'mp4' : 'jpg'
        try {
          const res = await fetch(downloadProxyUrl(v.url, result.platform, `item.${ext}`, urls[0], v.sig), { signal: ctrl.signal })
          if (!res.ok) {
            const d = await readDownloadDiagnostic(res)
            throw new Error(d.diagnostic
              ? formatDiagnostic(d.messageAr ?? 'تعذر تنزيل العنصر.', d.diagnostic)
              : String(res.status))
          }
          entries.push({ name: `${String(item.position + 1).padStart(2, '0')}-vidoza-${result.platform}.${ext}`, data: new Uint8Array(await res.arrayBuffer()) })
          if (mode !== 'video' && v.audioUrl) {
            try {
              const { convertAudioToMp3 } = await import('./lib/mp3')
              const mp3 = await convertAudioToMp3(
                downloadProxyUrl(v.audioUrl, result.platform, 'audio.m4a', urls[0], v.audioSig),
                (_stage, ratio) => setZipState(makeNotice('info', t.zipAudio(idx + 1, Math.round(ratio * 100)))),
                ctrl.signal,
              )
              entries.push({ name: `${String(item.position + 1).padStart(2, '0')}-vidoza-${result.platform}.mp3`, data: new Uint8Array(await mp3.arrayBuffer()) })
            } catch {
              if (ctrl.signal.aborted) throw new Error('aborted')
              const ar = await fetch(downloadProxyUrl(v.audioUrl, result.platform, 'audio.m4a', urls[0], v.audioSig), { signal: ctrl.signal })
              if (ar.ok) entries.push({ name: `${String(item.position + 1).padStart(2, '0')}-vidoza-${result.platform}.m4a`, data: new Uint8Array(await ar.arrayBuffer()) })
            }
          }
        } catch (e) {
          if (ctrl.signal.aborted) throw new Error('aborted')
          const detail = e instanceof Error && /[\u0600-\u06FF]/.test(e.message)
            ? ` (${e.message})` : ''
          failures.push(t.zipItem(item.position + 1) + detail)
        }
      }
      if (!entries.length) { setZipState(makeNotice('error', t.zipNone)); return }
      const { buildZip } = await import('./lib/zip')
      const blob = buildZip(entries)
      const aEl = document.createElement('a')
      aEl.href = URL.createObjectURL(blob)
      aEl.download = `vidoza-${result.platform}.zip`
      aEl.click()
      setTimeout(() => URL.revokeObjectURL(aEl.href), 4000)
      setZipState(failures.length ? makeNotice('warning', t.zipPartial(failures.join(lang === 'en' ? ', ' : '، '))) : makeNotice('success', t.zipDone))
    } catch {
      setZipState(makeNotice('info', t.zipCancelled))
    } finally {
      zipAbort.current = null
    }
  }

  return (
    <div className={`neu-page relative min-h-screen overflow-hidden bg-ink font-tajawal${winter ? ' winter-on' : ''}`}>
      {/* Falling snow is the JS canvas engine in /winter.js */}
      <div className="disc" style={{ width: '52vw', height: '52vw', top: '-22vw', insetInlineStart: '-18vw' }} />
      <div className="disc" style={{ width: '20vw', height: '20vw', top: '16%', insetInlineEnd: '-9vw' }} />
      <div className="disc" style={{ width: '42vw', height: '42vw', bottom: '-24vw', insetInlineStart: '-16vw' }} />
      <div className="disc" style={{ width: '62vw', height: '62vw', bottom: '-38vw', insetInlineEnd: '-24vw' }} />
      <div className="neu-glow" aria-hidden style={{ top: '6%', insetInlineStart: '50%', transform: 'translateX(-50%)' }} />
      <div className="neu-glow neu-glow-soft" aria-hidden style={{ bottom: '8%', insetInlineEnd: '-10%' }} />

      {content.announcement.enabled && content.announcement.text.trim() && !announcementClicked && (
        <Notice
          variant="bar"
          kind="info"
          autoDismissMs={null}
          dedupeKey={noticeDedupeKey('info', content.announcement.text)}
          clearLabel={t.clearNotice}
          kindLabels={t.noticeKinds}
          className="announce-bar relative overflow-hidden bg-brand px-5 py-2.5 text-center text-sm font-bold text-white"
        >
          {content.announcement.url ? (
            <a href={content.announcement.url} target="_blank" rel="noopener noreferrer" className="hover:underline" onClick={hideAnnouncementAfterClick}>
              {content.announcement.text}
            </a>
          ) : (
            content.announcement.text
          )}
        </Notice>
      )}

      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-[70] focus:rounded-full focus:bg-ink2 focus:px-5 focus:py-2.5 focus:font-bold focus:text-white">
        {t.skipToContent}
      </a>
      <div className="relative mx-auto w-full max-w-6xl px-5">
        <header className="neu-header relative flex flex-wrap items-center justify-between gap-y-3 py-6">
          {winter && <WinterLights />}
          <Logo winter={winter} alt={t.logoAlt} tagline={lang === 'en' ? 'Download from anywhere' : 'حمّل من أي مكان'} />
          <nav className="order-3 flex w-full flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm font-bold text-muted md:order-none md:w-auto md:gap-7 md:font-medium" aria-label={t.navLabel}>
            <a className="neu-nav-active hover:text-white" href="/" aria-current="page">{t.home}</a>
            <a className="hover:text-white" href="#tool">{t.tool}</a>
            <a className="hover:text-white" href="#platforms">{t.platforms}</a>
            <a className="hover:text-white" href="#features">{t.features}</a>
            <a className="hover:text-white" href="#faq">{t.faq}</a>
            <a className="hover:text-white" href="/status">{t.statusPage}</a>
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
              aria-label={lang === 'en' ? 'التبديل للعربية' : 'Switch to English'}
              className="rounded-full border border-line bg-ink2 px-4 py-2.5 text-sm font-bold text-white shadow-raise"
            >
              {t.langToggle}
            </button>
            {installPrompt.canInstall && (
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void installPrompt.install()}
                  className="rounded-full border border-brand/60 bg-ink2 px-4 py-2.5 text-sm font-bold text-white shadow-raise"
                >
                  {t.installPwa}
                </button>
                <button
                  type="button"
                  aria-label={t.installDismiss}
                  onClick={installPrompt.dismiss}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-ink2 text-muted hover:text-white"
                >
                  ✕
                </button>
              </span>
            )}
            <a href="/api/latest-app" className="btn-brand btn-float winter-btn-snow rounded-full px-5 py-2.5 text-sm font-bold text-white shadow-glow">
              {t.downloadApp}
            </a>
          </div>
        </header>

        <main id="main" tabIndex={-1}>
          <section id="tool" className="pb-16 pt-10 text-center md:pt-16">
            <h1 className="hero-title mx-auto max-w-3xl font-black">
              {lang === 'en' || home.heroTitle === DEFAULT_CONTENT.home.heroTitle ? (
                <>{t.heroPre}<span dir="ltr"><span className="v-glitch" data-text="V">V</span>ido<span className="text-brandlight">za</span></span>{t.heroPost}</>
              ) : (
                home.heroTitle
              )}
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-muted">
              {home.heroDesc}
            </p>

            <div className="neu-download mx-auto mt-10 max-w-3xl rounded-[32px] border border-line/70 bg-card/90 p-5 shadow-raise backdrop-blur md:p-8">
              <div className="mb-6 flex flex-col items-center gap-2">
                <span className="neu-circle flex h-16 w-16 items-center justify-center rounded-full text-brandtext" aria-hidden>
                  <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>
                </span>
                <p className="text-2xl font-black">{lang === 'en' ? 'Paste your link here' : 'الصق الرابط هنا'}</p>
                <p dir="ltr" className="text-xs font-black tracking-[.3em] text-faint">PASTE YOUR LINK</p>
                <span className="neu-sep" aria-hidden />
              </div>
              <label htmlFor="link" className="sr-only">
                {t.linkLabel}
              </label>
              <div className="flex flex-col gap-3 md:flex-row">
                <div className="relative flex-1">
                  <textarea
                    id="link"
                    dir="ltr"
                    value={input}
                    rows={urls.length > 1 ? 3 : 1}
                    maxLength={16384}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder={lang === 'en' ? 'Paste the link…' : 'الصق الرابط...'}
                    className="w-full resize-none rounded-2xl bg-field px-4 py-4 text-left text-base text-white shadow-sink placeholder:text-faint"
                  />
                  {input && (
                    <button
                      type="button"
                      aria-label={t.clearLink}
                      onClick={() => { setInput(''); setNotice(null); setResult(null); setStage(-1); lastAutoUrl.current = null }}
                      className="absolute end-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-ink2 text-muted hover:text-white"
                    >
                      ✕
                    </button>
                  )}
                </div>
                <button type="button" onClick={pasteFromClipboard} className="rounded-2xl border border-line bg-ink2 px-6 py-4 font-bold text-white shadow-raise">
                  {t.paste}
                </button>
                <button type="button" data-winter-burst="analyse" onClick={() => { lastAutoUrl.current = null; void onAnalyse() }} disabled={busy} className="btn-brand winter-btn-snow rounded-2xl px-8 py-4 text-lg font-black text-white shadow-glow disabled:opacity-60">
                  {busy ? t.analysing : t.analyse}
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-3 text-start text-sm">
                {detected ? (
                  <span className="flex items-center gap-2 rounded-full border border-brand/60 bg-ink2 px-4 py-1.5 font-bold">
                    <PlatformIcon id={detected.id} className="h-5 w-5 text-brandtext" />
                    {t.detected}<span className="text-brandtext">{lang === 'en' ? detected.nameEn : detected.nameAr}</span>
                  </span>
                ) : (
                  <span className="text-faint">{t.autoDetect}</span>
                )}
                {urls.length > 1 && <span className="text-muted">{t.foundLinks(urls.length)}</span>}
                <span className="text-faint">{t.tempHistory}</span>
              </div>

              {shortcut && !detected && (
                <p role="status" className="mt-3 flex items-center gap-2 text-start text-sm font-bold text-brandtext">
                  <PlatformIcon id={shortcut.id} className="h-5 w-5" />
                  {t.shortcutReady(lang === 'en' ? shortcut.nameEn : shortcut.nameAr)}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-3 text-start">
                <button type="button" onClick={() => void shareTool()} className="rounded-full border border-line bg-ink2 px-4 py-2 text-sm font-bold text-white shadow-raise">
                  {result ? t.shareResult : t.shareTool}
                </button>
                <button type="button" onClick={() => setQrOpen(true)} className="rounded-full border border-line bg-ink2 px-4 py-2 text-sm font-bold text-white shadow-raise">
                  {t.qrBtn}
                </button>
                {rememberedQuality && (
                  <span className="text-sm text-faint">{t.rememberedQuality(rememberedQuality)}</span>
                )}
                {shareNotice && <Notice kind={shareNotice.kind} onClear={() => setShareNotice(null)} clearLabel={t.clearNotice} kindLabels={t.noticeKinds} className="w-full text-sm font-bold">{shareNotice.text}</Notice>}
              </div>

              <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm font-bold text-muted" aria-label={lang === 'en' ? 'Benefits' : 'المزايا'}>
                {(lang === 'en' ? ['Fast and safe', 'No sign-up', 'Real qualities'] : ['سريع وآمن', 'بدون تسجيل', 'جودات حقيقية']).map((b) => (
                  <li key={b} className="flex items-center gap-2"><span className="neu-dot" aria-hidden />{b}</li>
                ))}
              </ul>

              {urls.length > 1 && (
                <Suspense fallback={null}>
                  <BatchPanel rawUrls={urls} lang={lang} t={t} rememberedQuality={rememberedQuality} />
                </Suspense>
              )}

              {history.length > 0 && (
                <div className="mt-4 text-start">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-muted">
                    {t.recentLinks}
                    <span className="text-xs font-medium text-faint">{t.recentNote}</span>
                    <button
                      type="button"
                      onClick={() => {
                        try { sessionStorage.removeItem(HISTORY_KEY) } catch { /* ignore */ }
                        setHistory([])
                      }}
                      className="rounded-full border border-line px-3 py-1 text-xs font-bold text-muted hover:text-white"
                    >
                      {t.clearHistory}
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
                <ol className="mt-6 grid grid-cols-2 gap-2 text-start md:grid-cols-4" aria-label={t.stagesLabel}>
                  {t.stages.map((s, i) => (
                    <li
                      key={s}
                      aria-current={i === stage ? 'step' : undefined}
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
                <Notice kind={notice.kind} dedupeKey={noticeDedupeKey(notice.kind, notice.text)} onClear={() => { setNotice(null); setHandoff(null) }} clearLabel={t.clearNotice} kindLabels={t.noticeKinds} className="mt-5">
                  <p>{notice.text}</p>
                  {detected && !busy && (
                    <button type="button" onClick={() => { lastAutoUrl.current = null; void onAnalyse() }} className="mt-2 font-black text-brandtext hover:underline">
                      {t.retry}
                    </button>
                  )}
                  {handoff && !busy && urls[0] && normaliseUrl(urls[0]) === handoff.url && (
                    <div className="mt-3">
                      <a
                        href={buildAppHandoffHref(handoff.url, isAndroid, window.location.origin)}
                        className="btn-brand inline-block rounded-full px-5 py-2.5 font-black text-white shadow-glow"
                      >
                        {t.continueInApp}
                      </a>
                      <p className="mt-2 text-sm text-muted">{t.continueInAppHint}</p>
                    </div>
                  )}
                </Notice>
              )}

              {result && (
                <div className="mt-6 space-y-5 text-start">
                  <div className="rounded-3xl bg-ink2 p-5 shadow-sink">
                    <h2 className="font-black">{t.source}</h2>
                    <p className="mt-1 text-muted">
                      {result.account ?? t.unknownAccount} — {lang === 'en' ? PLATFORMS.find((p) => p.id === result.platform)?.nameEn : PLATFORMS.find((p) => p.id === result.platform)?.nameAr}
                    </p>
                    <h2 className="mt-4 font-black">{t.content}</h2>
                    <p className="mt-1 text-muted">
                      {result.title ?? t.noTitle} — {t.items(result.items.length)}
                    </p>
                  </div>

                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="font-black">{t.itemsTitle}</h2>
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
                        {selected.size === result.items.length ? t.deselectAll : t.selectAll}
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
                            {item.isVideo ? t.video : t.photo} {item.position + 1}
                          </span>
                          {item.variants.length > 0 && (
                            <span className="mt-1 block text-xs text-faint">
                              {t.qualities}{item.variants.map((v) => v.label).join(lang === 'en' ? ', ' : '، ')}
                            </span>
                          )}
                        </label>
                      ))}
                    </div>
                  </div>

                  {result.items.filter((i) => selected.has(i.id) && i.isVideo && i.variants.length).slice(0, 1).map((item) => (
                    <PreviewPlayer key={item.id} item={item} platform={result.platform} sourceUrl={urls[0]} t={t} />
                  ))}

                  <div className="rounded-3xl bg-ink2 p-5 shadow-sink">
                    <h2 className="font-black">{t.download}</h2>
                    <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label={t.downloadType} onKeyDown={radioGroupKeyDown}>
                      {([['video', t.modeVideo], ['audio', t.modeAudio], ['both', t.modeBoth]] as [Mode, string][]).map(
                        ([m, label]) => (
                          <button
                            key={m}
                            type="button"
                            role="radio"
                            aria-checked={mode === m}
                            tabIndex={mode === m ? 0 : -1}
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
                              {t.pickQuality(item.isVideo ? t.video : t.photo, item.position + 1)}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {item.variants.map((v, vi) => {
                                const ext = item.isVideo ? 'mp4' : 'jpg'
                                const base = `vidoza-${result.platform}-${item.position + 1}-${v.label.replace(/[^\w]+/g, '-')}`
                                const links: { label: string; href?: string; audioUrl?: string; audioSig?: string; base?: string; merge?: typeof v }[] = []
                                if (!item.isVideo) {
                                  links.push({ label: v.label, href: downloadProxyUrl(v.url, result.platform, `${base}.${ext}`, urls[0], v.sig) })
                                } else if (mode === 'audio') {
                                  if (v.audioUrl) links.push({ label: t.audioMp3(v.label), audioUrl: v.audioUrl, audioSig: v.audioSig, base })
                                } else if (result.platform === 'facebook' && v.audioUrl) {
                                  // Merged with sound in one file (see downloadMerged).
                                  links.push({ label: v.label, merge: v, base })
                                  if (mode === 'both')
                                    links.push({ label: t.audioMp3(v.label), audioUrl: v.audioUrl, audioSig: v.audioSig, base })
                                } else {
                                  links.push({ label: v.label, href: downloadProxyUrl(v.url, result.platform, `${base}.mp4`, urls[0], v.sig) })
                                  if (mode === 'both' && v.audioUrl)
                                    links.push({ label: t.audioMp3(v.label), audioUrl: v.audioUrl, audioSig: v.audioSig, base })
                                }
                                return links.map((l) =>
                                  l.merge ? (
                                    <button
                                      key={`${vi}-${l.label}-merge`}
                                      type="button"
                                      disabled={mergeBusy}
                                      onClick={() => { rememberQuality(v.label); void downloadMerged(l.merge!, l.base!) }}
                                      className="btn-brand rounded-2xl px-4 py-2.5 text-sm font-black text-white shadow-glow disabled:opacity-60"
                                    >
                                      {t.downloadBtn(l.label)}{rememberedQuality === v.label ? ` · ${t.lastQualityBadge}` : ''}
                                      {v.sizeBytes ? ` (${(v.sizeBytes / 1048576).toFixed(1)} MB${v.sizeEstimated ? t.approx : ''})` : ''}
                                    </button>
                                  ) : l.audioUrl ? (
                                    <button
                                      key={`${vi}-${l.label}`}
                                      type="button"
                                      disabled={mp3Busy}
                                      onClick={() => { rememberQuality(v.label); void downloadAudioMp3(l.audioUrl!, l.base!, l.audioSig) }}
                                      className="btn-brand rounded-2xl px-4 py-2.5 text-sm font-black text-white shadow-glow disabled:opacity-60"
                                    >
                                      {t.downloadBtn(l.label)}{rememberedQuality === v.label ? ` · ${t.lastQualityBadge}` : ''}
                                    </button>
                                  ) : (
                                    <a
                                      key={`${vi}-${l.label}`}
                                      href={l.href}
                                      download
                                      onClick={() => rememberQuality(v.label)}
                                      className="btn-brand rounded-2xl px-4 py-2.5 text-sm font-black text-white shadow-glow"
                                    >
                                      {t.downloadBtn(l.label)}{rememberedQuality === v.label ? ` · ${t.lastQualityBadge}` : ''}
                                      {v.sizeBytes ? ` (${(v.sizeBytes / 1048576).toFixed(1)} MB${v.sizeEstimated ? t.approx : ''})` : ''}
                                    </a>
                                  ),
                                )
                              })}
                              {item.variants.length === 0 && (
                                <span className="text-sm text-faint">{t.noQualities}</span>
                              )}
                              {item.isVideo && mode === 'audio' && item.variants.every((v) => !v.audioUrl) && (
                                <span className="text-sm text-faint">{t.noSeparateAudio}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      {selected.size === 0 && <p className="text-sm text-faint">{t.selectOne}</p>}
                    </div>
                    <p className="mt-3 text-sm text-faint">
                      {t.silentNote}
                    </p>
                    {mp3State && <Notice kind={mp3State.kind} autoDismissMs={mp3Busy ? null : undefined} onClear={() => setMp3State(null)} clearLabel={t.clearNotice} kindLabels={t.noticeKinds} className="mt-3 text-sm font-bold">{mp3State.text}</Notice>}
                    {result.items.length > 1 && (
                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        <button type="button" onClick={() => void downloadZip()} className="rounded-2xl border border-line bg-field px-5 py-3 font-black text-white shadow-sink">
                          {t.zipBtn}
                        </button>
                        {zipState && (
                          <Notice kind={zipState.kind} dedupeKey={noticeDedupeKey(zipState.kind, zipState.text)} autoDismissMs={zipAbort.current ? null : undefined} onClear={() => setZipState(null)} clearLabel={t.clearNotice} kindLabels={t.noticeKinds} className="w-full text-sm">
                            <span>{zipState.text}</span>
                            {zipAbort.current && (
                              <button type="button" onClick={() => zipAbort.current?.abort()} className="ms-3 font-bold text-brandtext hover:underline">{t.cancel}</button>
                            )}
                          </Notice>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          <AdSpace id="below-tool" label={t.adLabel} testLabel={t.adTestLabel} />

          <section id="platforms" className="pb-16 md:min-h-[560px]">
            <h2 className="neu-title flex min-h-12 items-center justify-center text-center text-3xl font-black leading-[1.4]">{home.platformsTitle}</h2>
            <p className="mx-auto mt-3 flex min-h-14 max-w-2xl items-start justify-center text-center leading-7 text-muted">
              {home.platformsDesc}
            </p>
            <div className="mt-8 grid auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
              {PLATFORMS.map((p) => (
                <PlatformMark key={p.id} p={p} active={detected?.id === p.id || shortcut?.id === p.id} t={t} lang={lang} onShortcut={openShortcut} />
              ))}
            </div>
          </section>

          <section id="features" className="pb-16">
            <h2 className="neu-title text-center text-3xl font-black">{home.featuresTitle}</h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {home.features.map(({ title, body }) => (
                <article key={title} className="chip neu-card rounded-[28px] border border-line/60 bg-card/85 p-6 shadow-raise">
                  <h3 className="text-lg font-black">{title}</h3>
                  <p className="mt-2 leading-relaxed text-muted">{body}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="pb-16">
            <h2 className="neu-title text-center text-3xl font-black">{home.howTitle}</h2>
            <ol className="mx-auto mt-8 grid max-w-4xl gap-4 md:grid-cols-3">
              {home.steps.map(({ title, body }, i) => (
                <li key={title} className="neu-card rounded-[28px] bg-card/85 p-6 shadow-raise">
                  <span className="btn-brand flex h-10 w-10 items-center justify-center rounded-full font-black text-white">{i + 1}</span>
                  <h3 className="mt-4 font-black">{title}</h3>
                  <p className="mt-1 leading-relaxed text-muted">{body}</p>
                </li>
              ))}
            </ol>
          </section>


          <AdSpace id="between-sections" label={t.adLabel} testLabel={t.adTestLabel} />

          <section id="faq" className="pb-20">
            <h2 className="neu-title text-center text-3xl font-black">{home.faqTitle}</h2>
            <div className="mx-auto mt-8 max-w-3xl space-y-3">
              {home.faq.map(({ q, a }) => (
                <details key={q} className="neu-faq rounded-3xl bg-card/85 p-5 shadow-raise">
                  <summary className="cursor-pointer font-black">{q}</summary>
                  <p className="mt-2 leading-relaxed text-muted">{a}</p>
                </details>
              ))}
            </div>
          </section>

          <section id="app" className="pb-16">
            <div className="neu-app-banner flex flex-col items-center gap-6 rounded-[32px] border border-line/70 bg-card/90 p-8 text-center shadow-raise md:flex-row md:text-start">
              <span className="btn-float float-delay relative inline-block shrink-0"><img src="/icon-224.webp" srcSet="/icon-112.webp 112w, /icon-224.webp 224w" sizes="112px" alt={t.appIconAlt} width={224} height={224} loading="lazy" decoding="async" fetchPriority="low" className="block aspect-square h-28 w-auto rounded-[28px] object-cover shadow-raise" /></span>
              <div className="flex-1">
                <h2 className="text-3xl font-black">{home.appTitle}</h2>
                <p className="mt-2 leading-relaxed text-muted">
                  {home.appDesc}
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <a
                    href={openInAppHref}
                    className="btn-brand rounded-full px-6 py-3 font-black text-white shadow-glow"
                  >
                    {t.openInApp}
                  </a>
                  <a href="#tool" className="rounded-full border border-line bg-ink2 px-6 py-3 font-bold text-white shadow-raise">
                    {t.trySite}
                  </a>
                </div>
              </div>
            </div>
          </section>
        </main>

        <footer className="neu-footer border-t border-line/60 py-12 text-center">
          <div className="flex justify-center"><Logo winter={winter} float alt={t.logoAlt} /></div>
          <p className="mt-4 text-sm text-faint">{home.footerTagline}</p>
          {(['facebook', 'instagram', 'x', 'youtube', 'tiktok', 'telegram', 'whatsapp'] as const).some(
            (k) =>
              content.linksVisibility?.[k] !== false &&
              (k === 'facebook' ? content.links.facebook || DEFAULT_CONTENT.links.facebook : content.links[k]),
          ) && (
            <nav aria-label={t.socialLabel} className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {(['facebook', 'instagram', 'x', 'youtube', 'tiktok', 'telegram', 'whatsapp'] as const)
                .map((k) => [k, k === 'facebook' ? content.links.facebook || DEFAULT_CONTENT.links.facebook : content.links[k]] as [SocialId, string])
                .filter(([k, href]) => href && content.linksVisibility?.[k] !== false)
                .map(([k, href]) => (
                  <a
                    key={k}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={SOCIAL_META[k].label}
                    title={SOCIAL_META[k].label}
                    className="group flex h-11 w-11 items-center justify-center rounded-full transition duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#191B1F] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                  >
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 transition duration-150 group-hover:brightness-110 motion-reduce:transition-none"
                      style={{ background: SOCIAL_META[k].bg, boxShadow: `0 6px 18px ${SOCIAL_META[k].shadow}` }}
                    >
                      <SocialIcon id={k} className="h-5 w-5" />
                    </span>
                  </a>
                ))}
            </nav>
          )}
          <nav aria-label={t.platforms} className="mx-auto mt-6 grid w-fit grid-cols-4 items-center justify-items-center gap-2 md:flex md:flex-nowrap md:justify-center">
            {PLATFORMS.map((p) => {
              const name = lang === 'en' ? p.nameEn : p.nameAr
              return (
                <a
                  key={p.id}
                  href={`/${p.id}`}
                  aria-label={name}
                  title={name}
                  className="group flex h-11 w-11 items-center justify-center rounded-full transition duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#191B1F] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                >
                  <span className="neu-circle flex h-10 w-10 items-center justify-center rounded-full bg-ink2 text-muted shadow-sink transition duration-150 group-hover:text-white motion-reduce:transition-none">
                    <PlatformIcon id={p.id} className="h-5 w-5" />
                  </span>
                </a>
              )
            })}
          </nav>
          <p className="mt-4 flex items-center justify-center gap-5 text-sm font-bold">
            <a href="/privacy" className="text-muted hover:text-white hover:underline">{t.privacy}</a>
            <a href="/terms" className="text-muted hover:text-white hover:underline">{t.terms}</a>
            <a href="/status" className="text-muted hover:text-white hover:underline">{t.statusPage}</a>
          </p>
          {t.guidesNote && <p className="mt-3 text-xs text-faint">{t.guidesNote}</p>}
          <p className="mt-6 text-xs text-faint">{t.developedBy}</p>
          <a
            href={content.links.facebook || DEFAULT_CONTENT.links.facebook}
            target="_blank"
            rel="noopener noreferrer"
            dir="ltr"
            className="text-xl font-black text-brandlight hover:underline"
          >
            VANTOM
          </a>
        </footer>
        <ScrollArrows t={t} />
      </div>
      <NoticeClearAll label={t.clearAllNotices} />
      {qrOpen && (<Suspense fallback={null}><QrShare url={qrUrl} t={t} onClose={() => setQrOpen(false)} /></Suspense>)}
    </div>
  )
}
