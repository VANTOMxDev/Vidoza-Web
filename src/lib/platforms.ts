export type PlatformId =
  | 'instagram' | 'facebook' | 'x' | 'pinterest'
  | 'threads' | 'tiktok' | 'youtube' | 'snapchat'

export interface Platform {
  id: PlatformId
  nameAr: string
  nameEn: string
  hosts: string[]
  /** short path hint shown in the UI */
  hint: string
}

export const PLATFORMS: Platform[] = [
  { id: 'instagram', nameAr: 'إنستجرام', nameEn: 'Instagram', hosts: ['instagram.com'], hint: 'ريلز ومنشورات وصور' },
  { id: 'facebook', nameAr: 'فيسبوك', nameEn: 'Facebook', hosts: ['facebook.com', 'fb.watch', 'fb.com'], hint: 'فيديو وريلز وألبومات' },
  { id: 'x', nameAr: 'إكس', nameEn: 'X', hosts: ['x.com', 'twitter.com', 't.co'], hint: 'فيديو وصور' },
  { id: 'pinterest', nameAr: 'بينترست', nameEn: 'Pinterest', hosts: ['pinterest.com', 'pin.it'], hint: 'صور وفيديو' },
  { id: 'threads', nameAr: 'ثريدز', nameEn: 'Threads', hosts: ['threads.com', 'threads.net'], hint: 'منشورات وفيديو' },
  { id: 'tiktok', nameAr: 'تيك توك', nameEn: 'TikTok', hosts: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'], hint: 'فيديو وسلايدشو' },
  { id: 'youtube', nameAr: 'يوتيوب', nameEn: 'YouTube', hosts: ['youtube.com', 'youtu.be', 'm.youtube.com'], hint: 'فيديو وShorts' },
  { id: 'snapchat', nameAr: 'سناب شات', nameEn: 'Snapchat', hosts: ['snapchat.com'], hint: 'Spotlight وبروفايلات عامة' },
]

const URL_RE = /https?:\/\/[^\s<>"']+/gi

/** Extract every URL found inside pasted text (long text with links included). */
export function extractUrls(text: string): string[] {
  const found = text.match(URL_RE) ?? []
  return [...new Set(found.map((u) => u.replace(/[),.،؛]+$/, '')))]
}

export function detectPlatform(rawUrl: string): Platform | null {
  let host: string
  try {
    host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
  for (const p of PLATFORMS) {
    if (p.hosts.some((h) => host === h || host.endsWith('.' + h))) return p
  }
  return null
}

/** Normalise share/short forms to a canonical URL where that is safe client-side. */
export function normaliseUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl)
    u.hash = ''
    // Strip common tracking params; keep ids that identify the media.
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|si$|igsh|feature$|fbclid$|_r$|_t$)/.test(k)) u.searchParams.delete(k)
    }
    return u.toString()
  } catch {
    return rawUrl
  }
}
