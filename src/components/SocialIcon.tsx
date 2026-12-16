export type SocialId =
  | 'facebook'
  | 'instagram'
  | 'x'
  | 'youtube'
  | 'tiktok'
  | 'telegram'
  | 'whatsapp'

/** Brand identity per platform: official colour (gradient for Instagram,
 *  cyan/magenta accent for TikTok) with a white glyph on top. */
export const SOCIAL_META: Record<
  SocialId,
  { label: string; bg: string; shadow: string }
> = {
  facebook: { label: 'فيسبوك', bg: '#1877F2', shadow: 'rgba(24,119,242,.45)' },
  instagram: {
    label: 'إنستجرام',
    bg: 'linear-gradient(45deg,#FEDA75 0%,#FA7E1E 28%,#D62976 55%,#962FBF 80%,#4F5BD5 100%)',
    shadow: 'rgba(214,41,118,.45)',
  },
  x: { label: 'إكس', bg: '#000000', shadow: 'rgba(255,255,255,.22)' },
  youtube: { label: 'يوتيوب', bg: '#FF0000', shadow: 'rgba(255,0,0,.45)' },
  tiktok: { label: 'تيك توك', bg: '#000000', shadow: 'rgba(37,244,238,.35)' },
  telegram: { label: 'تيليجرام', bg: '#229ED9', shadow: 'rgba(34,158,217,.45)' },
  whatsapp: { label: 'واتساب', bg: '#25D366', shadow: 'rgba(37,211,102,.45)' },
}

function Glyph({ id }: { id: SocialId }) {
  const stroke = {
    fill: 'none',
    stroke: '#fff',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  switch (id) {
    case 'facebook':
      return (
        <path
          fill="#fff"
          d="M13.6 21v-6.9h2.3l.4-2.9h-2.7V9.3c0-.8.3-1.4 1.5-1.4h1.3V5.3c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5v2.5H8.6v2.9H11V21h2.6z"
        />
      )
    case 'instagram':
      return (
        <g {...stroke}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.1" cy="6.9" r="0.9" fill="#fff" stroke="none" />
        </g>
      )
    case 'x':
      return (
        <path
          fill="#fff"
          d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.451-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117l11.966 15.644Z"
        />
      )
    case 'youtube':
      return <path fill="#fff" d="M10 8.2v7.6L16.4 12 10 8.2Z" />
    case 'tiktok': {
      const note = (
        <>
          <path d="M14.5 4v10.8" />
          <path d="M14.5 4c.4 2.3 1.9 3.9 4.3 4.3" />
          <circle cx="11.2" cy="17.6" r="3.3" />
        </>
      )
      return (
        <>
          <g {...stroke} stroke="#25F4EE" transform="translate(-.9,.7)">{note}</g>
          <g {...stroke} stroke="#FE2C55" transform="translate(.9,-.7)">{note}</g>
          <g {...stroke}>{note}</g>
        </>
      )
    }
    case 'telegram':
      return (
        <g {...stroke}>
          <path d="M21.5 3.5 10.8 14.2" />
          <path d="M21.5 3.5 14.6 20.8l-3.8-6.6-6.9-2.6 17.6-8.1Z" />
        </g>
      )
    case 'whatsapp':
      return (
        <g {...stroke}>
          <path d="M20.5 11.6a8.4 8.4 0 0 1-12.4 7.4L3.6 20.4l1.5-4.3a8.4 8.4 0 1 1 15.4-4.5Z" />
          <path
            fill="#fff"
            stroke="none"
            d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2Z"
            transform="translate(4.6 4.4) scale(.62)"
          />
        </g>
      )
  }
}

export default function SocialIcon({
  id,
  className = 'h-6 w-6',
}: {
  id: SocialId
  className?: string
}) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <Glyph id={id} />
    </svg>
  )
}
