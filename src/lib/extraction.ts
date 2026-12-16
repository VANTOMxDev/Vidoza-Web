import type { PlatformId } from './platforms'

/**
 * Typed client for the future backend extraction API.
 *
 * Why a backend is required: most platforms block browser-side extraction
 * (CORS, login walls, signed CDN URLs). The Android app runs its own
 * per-platform engines on-device; the website needs the same engines behind
 * an API. Until VITE_EXTRACTION_API_URL is set, analyse() reports that
 * honestly instead of simulating a result.
 */

export interface MediaVariant {
  label: string
  width?: number
  height?: number
  codec?: string
  sizeBytes?: number
  sizeEstimated?: boolean
  url: string
  audioUrl?: string
  /** SEC-W01 short-lived server signature binding url+platform. */
  sig?: string
  audioSig?: string
}

export interface MediaItem {
  id: string
  position: number
  isVideo: boolean
  thumbnailUrl?: string
  variants: MediaVariant[]
}

export interface AnalysisResult {
  platform: PlatformId
  title?: string
  account?: string
  durationSeconds?: number
  items: MediaItem[]
}

/** Phase 5A Smart Download Diagnostics: structured error cause +
 *  suggested next step from the server (Arabic, user-facing). */
export interface Diagnostic {
  code: string
  labelAr: string
  suggestionAr: string
  retryable: boolean
}

export type AnalyseOutcome =
  | { status: 'ok'; result: AnalysisResult }
  | { status: 'backend-required' }
  | { status: 'error'; messageAr: string; diagnostic?: Diagnostic }

function sanitiseDiagnostic(raw: unknown): Diagnostic | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const d = raw as Record<string, unknown>
  if (typeof d.code !== 'string' || !/^[a-z_]{3,40}$/.test(d.code)) return undefined
  if (typeof d.labelAr !== 'string' || typeof d.suggestionAr !== 'string') return undefined
  return {
    code: d.code,
    labelAr: d.labelAr.slice(0, 120),
    suggestionAr: d.suggestionAr.slice(0, 300),
    retryable: d.retryable === true,
  }
}

/** Message + suggested fix, without repeating the suggestion when the
 *  server message already ends with the same advice. */
export function formatDiagnostic(messageAr: string, diagnostic?: Diagnostic): string {
  if (!diagnostic?.suggestionAr) return messageAr
  if (messageAr.includes(diagnostic.suggestionAr)) return messageAr
  return `${messageAr} الحل المقترح: ${diagnostic.suggestionAr}`
}

/** Read a download-proxy error body ({errorAr, diagnostic}) if present. */
export async function readDownloadDiagnostic(
  res: Response,
): Promise<{ messageAr?: string; diagnostic?: Diagnostic }> {
  const body = (await res.json().catch(() => null)) as
    { errorAr?: string; diagnostic?: unknown } | null
  return {
    messageAr: typeof body?.errorAr === 'string' ? body.errorAr : undefined,
    diagnostic: sanitiseDiagnostic(body?.diagnostic),
  }
}

const API_URL =
  (import.meta.env.VITE_EXTRACTION_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''

export const extractionBackendConfigured =
  API_URL === '' || /^https:\/\/[^\s]+$/.test(API_URL)

/** Same-origin download proxy URL (adds platform headers server-side). */
export function downloadProxyUrl(mediaUrl: string, platform: string, filename: string, sourceUrl?: string, sig?: string): string {
  const q = new URLSearchParams({ u: mediaUrl, platform, name: filename })
  if (sig) q.set('sig', sig)
  if (sourceUrl) q.set('src', sourceUrl)
  return `${API_URL}/api/download?${q.toString()}`
}

/** Same protected proxy, inline disposition: streams into the preview
 *  player (Range passthrough) instead of downloading. */
export function previewProxyUrl(mediaUrl: string, platform: string, sourceUrl?: string, sig?: string): string {
  const q = new URLSearchParams({ u: mediaUrl, platform, name: 'preview', inline: '1' })
  if (sig) q.set('sig', sig)
  if (sourceUrl) q.set('src', sourceUrl)
  return `${API_URL}/api/download?${q.toString()}`
}

export async function analyse(url: string): Promise<AnalyseOutcome> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30_000)
  try {
    const res = await fetch(`${API_URL}/api/analyse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as
        { errorAr?: string; diagnostic?: unknown } | null
      return {
        status: 'error',
        messageAr: body?.errorAr ?? 'تعذر تحليل الرابط من الخادم. جرّب مرة تانية أو استخدم التطبيق.',
        diagnostic: sanitiseDiagnostic(body?.diagnostic),
      }
    }
    const result = sanitiseResult(await res.json())
    if (!result) {
      return { status: 'error', messageAr: 'رد خادم التحليل مش سليم. جرّب مرة تانية أو استخدم التطبيق.' }
    }
    return { status: 'ok', result }
  } catch {
    return {
      status: 'error',
      messageAr: 'تعذر الاتصال بخادم التحليل. تأكد من اتصالك وجرّب تاني.',
      diagnostic: {
        code: 'timeout', labelAr: 'مهلة الاتصال انتهت', retryable: true,
        suggestionAr: 'استنى شوية وجرّب تاني، وتأكد من اتصالك بالإنترنت.',
      },
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Only https media URLs from the backend are ever rendered or linked. */
function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 4096) return undefined
  try {
    const u = new URL(value)
    // Return the exact string: the server signature binds it byte-for-byte.
    return u.protocol === 'https:' ? value : undefined
  } catch {
    return undefined
  }
}

function sanitiseResult(raw: unknown): AnalysisResult | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const PLATFORM_IDS = ['instagram','facebook','x','pinterest','threads','tiktok','youtube','snapchat']
  if (typeof r.platform !== 'string' || !PLATFORM_IDS.includes(r.platform) || !Array.isArray(r.items)) return null
  if (r.items.length === 0) return null
  const items: MediaItem[] = []
  for (const entry of r.items.slice(0, 100)) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as Record<string, unknown>
    const variants: MediaVariant[] = []
    if (Array.isArray(item.variants)) {
      for (const v of item.variants.slice(0, 50)) {
        if (!v || typeof v !== 'object') continue
        const variant = v as Record<string, unknown>
        const url = httpsUrl(variant.url)
        if (!url || typeof variant.label !== 'string') continue
        const posNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined)
        variants.push({
          label: variant.label.slice(0, 64),
          width: posNum(variant.width),
          height: posNum(variant.height),
          codec: typeof variant.codec === 'string' ? variant.codec.slice(0, 32) : undefined,
          sizeBytes: posNum(variant.sizeBytes),
          sizeEstimated: variant.sizeEstimated === true,
          url,
          audioUrl: httpsUrl(variant.audioUrl),
          sig: typeof variant.sig === 'string' && /^\d{10}\.[0-9a-f]{64}$/.test(variant.sig) ? variant.sig : undefined,
          audioSig: typeof variant.audioSig === 'string' && /^\d{10}\.[0-9a-f]{64}$/.test(variant.audioSig) ? variant.audioSig : undefined,
        })
      }
    }
    const rawId = typeof item.id === 'string' && item.id ? item.id.slice(0, 128) : String(items.length)
    items.push({
      id: items.some((i) => i.id === rawId) ? `${rawId}-${items.length}` : rawId,
      position: typeof item.position === 'number' ? item.position : items.length,
      isVideo: item.isVideo === true,
      thumbnailUrl: httpsUrl(item.thumbnailUrl),
      variants,
    })
  }
  return {
    platform: r.platform as PlatformId,
    title: typeof r.title === 'string' ? r.title.slice(0, 300) : undefined,
    account: typeof r.account === 'string' ? r.account.slice(0, 128) : undefined,
    durationSeconds: typeof r.durationSeconds === 'number' ? r.durationSeconds : undefined,
    items,
  }
}
