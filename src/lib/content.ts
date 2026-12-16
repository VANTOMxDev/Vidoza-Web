import defaultsJson from './content-defaults.json'

/** Editable site content (admin dashboard). The built-in defaults below are
 *  the exact texts the site shipped with; the dashboard stores overrides in
 *  Cloudflare KV and the site merges them over the defaults at load. If KV
 *  is empty or unreachable, the site renders the defaults unchanged. */

export interface CardText { title: string; body: string }
export interface WhatsNewEntry { version: string; date: string; body: string }
export interface FaqItem { q: string; a: string }

export interface SiteContent {
  announcement: { enabled: boolean; text: string; url: string; startAt: number | null; endAt: number | null }
  home: {
    heroTitle: string
    heroDesc: string
    platformsTitle: string
    platformsDesc: string
    featuresTitle: string
    features: CardText[]
    howTitle: string
    steps: CardText[]
    appTitle: string
    appDesc: string
    faqTitle: string
    faq: FaqItem[]
    footerTagline: string
  }
  links: {
    facebook: string
    instagram: string
    x: string
    youtube: string
    tiktok: string
    telegram: string
    whatsapp: string
  }
  /** Footer icon visibility per platform (dashboard eye toggle).
   *  Missing key = visible; hiding never deletes the stored URL. */
  linksVisibility: Record<string, boolean>
  /** «ما الجديد» page, editable from the dashboard. */
  whatsNew: { title: string; intro: string; entries: WhatsNewEntry[] }
  pages: Record<string, unknown>
}

export const DEFAULT_CONTENT = defaultsJson as unknown as SiteContent

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Merge stored overrides over defaults. Only known keys with the right
 *  primitive shape are accepted; anything else keeps the default, so a
 *  corrupt content document can never break the page. */
export function mergeContent(overrides: unknown): SiteContent {
  const out: SiteContent = JSON.parse(JSON.stringify(DEFAULT_CONTENT)) as SiteContent
  if (!isObj(overrides)) return out

  const str = (v: unknown, fallback: string) =>
    typeof v === 'string' && v.trim() ? v : fallback
  const cards = (v: unknown, fallback: CardText[]): CardText[] => {
    if (!Array.isArray(v)) return fallback
    const clean = v
      .filter(isObj)
      .map((c) => ({
        title: typeof c.title === 'string' ? c.title : '',
        body: typeof c.body === 'string' ? c.body : '',
      }))
      .filter((c) => c.title.trim() || c.body.trim())
    return clean.length ? clean : fallback
  }

  if (isObj(overrides.announcement)) {
    const a = overrides.announcement
    out.announcement = {
      // /api/content already evaluates the schedule server-side, so
      // `enabled` here is the effective state for right now.
      enabled: a.enabled === true,
      text: typeof a.text === 'string' ? a.text : '',
      url: typeof a.url === 'string' && a.url.startsWith('https://') ? a.url : '',
      startAt: typeof a.startAt === 'number' ? a.startAt : null,
      endAt: typeof a.endAt === 'number' ? a.endAt : null,
    }
  }
  if (isObj(overrides.home)) {
    const h = overrides.home
    const d = DEFAULT_CONTENT.home
    out.home = {
      heroTitle: str(h.heroTitle, d.heroTitle),
      heroDesc: str(h.heroDesc, d.heroDesc),
      platformsTitle: str(h.platformsTitle, d.platformsTitle),
      platformsDesc: str(h.platformsDesc, d.platformsDesc),
      featuresTitle: str(h.featuresTitle, d.featuresTitle),
      features: cards(h.features, d.features),
      howTitle: str(h.howTitle, d.howTitle),
      steps: cards(h.steps, d.steps),
      appTitle: str(h.appTitle, d.appTitle),
      appDesc: str(h.appDesc, d.appDesc),
      faqTitle: str(h.faqTitle, d.faqTitle),
      faq: Array.isArray(h.faq)
        ? (h.faq.filter(isObj)
            .map((f) => ({
              q: typeof f.q === 'string' ? f.q : '',
              a: typeof f.a === 'string' ? f.a : '',
            }))
            .filter((f) => f.q.trim() && f.a.trim()) as FaqItem[])
        : d.faq,
      footerTagline: str(h.footerTagline, d.footerTagline),
    }
    if (!out.home.faq.length) out.home.faq = d.faq
  }
  if (isObj(overrides.links)) {
    const l = overrides.links
    const link = (v: unknown, fallback: string) =>
      typeof v === 'string' && (v === '' || v.startsWith('https://')) ? v : fallback
    out.links = {
      facebook: link(l.facebook, DEFAULT_CONTENT.links.facebook),
      instagram: link(l.instagram, ''),
      x: link(l.x, ''),
      youtube: link(l.youtube, ''),
      tiktok: link(l.tiktok, ''),
      telegram: link(l.telegram, ''),
      whatsapp: link(l.whatsapp, ''),
    }
  }
  if (isObj(overrides.whatsNew)) {
    const w = overrides.whatsNew
    const entries = Array.isArray(w.entries)
      ? w.entries.filter(isObj).map((e) => ({
          version: typeof e.version === 'string' ? e.version.slice(0, 80) : '',
          date: typeof e.date === 'string' ? e.date.slice(0, 40) : '',
          body: typeof e.body === 'string' ? e.body.slice(0, 2000) : '',
        })).filter((e) => e.version.trim() || e.body.trim())
      : []
    out.whatsNew = {
      title: str(w.title, DEFAULT_CONTENT.whatsNew.title),
      intro: typeof w.intro === 'string' ? w.intro.slice(0, 500) : DEFAULT_CONTENT.whatsNew.intro,
      entries: entries.length ? entries : DEFAULT_CONTENT.whatsNew.entries,
    }
  }
  if (isObj(overrides.linksVisibility)) {
    const v = overrides.linksVisibility
    for (const k of Object.keys(out.linksVisibility)) {
      out.linksVisibility[k] = v[k] !== false
    }
  }
  return out
}

/** Fetch dashboard overrides; any failure silently keeps the defaults. */
export async function fetchContent(): Promise<SiteContent> {
  try {
    const res = await fetch('/api/content', { headers: { Accept: 'application/json' } })
    if (!res.ok) return DEFAULT_CONTENT
    return mergeContent(await res.json())
  } catch {
    return DEFAULT_CONTENT
  }
}
