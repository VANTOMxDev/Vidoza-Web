import type { PlatformId } from '../lib/platforms'

/**
 * Drawn platform icons (same approach as the Android app): consistent
 * 24x24 grid, 1.8 stroke, round caps/joins, currentColor so the circle
 * controls the colour (white on the red active state, muted otherwise).
 */
const PATHS: Record<PlatformId, React.ReactNode> = {
  instagram: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.1" cy="6.9" r="0.7" fill="currentColor" stroke="none" />
    </>
  ),
  facebook: (
    <path
      fill="currentColor"
      stroke="none"
      d="M13.6 21v-6.9h2.3l.4-2.9h-2.7V9.3c0-.8.3-1.4 1.5-1.4h1.3V5.3c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5v2.5H8.6v2.9H11V21h2.6z"
    />
  ),
  x: <path d="M4.5 4.5l15 15M19.5 4.5l-15 15" strokeWidth="2.1" />,
  pinterest: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M10.2 20.2c.3-1.6.9-4.2 1.2-5.6M11.4 14.6c.3.8 1.1 1.3 2.1 1.3 1.9 0 3.3-1.8 3.3-4 0-2.2-1.7-3.9-4.2-3.9-2.7 0-4.6 2-4.6 4.4 0 1.2.5 2.2 1.4 2.6" />
    </>
  ),
  threads: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M15.2 12v1.7a2.3 2.3 0 0 0 4.6 0V12a7.8 7.8 0 1 0-2.3 5.6" />
    </>
  ),
  tiktok: (
    <>
      <path d="M14.5 4v10.8" />
      <path d="M14.5 4c.4 2.3 1.9 3.9 4.3 4.3" />
      <circle cx="11.2" cy="17.6" r="3.3" />
    </>
  ),
  youtube: (
    <>
      <rect x="2.8" y="6" width="18.4" height="12" rx="3.6" />
      <path d="M10.4 9.6v4.8l4.4-2.4z" fill="currentColor" stroke="none" />
    </>
  ),
  snapchat: (
    <>
      <path d="M12 3.6c2.9 0 4.9 2.1 4.9 5.1 0 1.5.2 2.5.9 3.5.4.6.9 1 1.6 1.2-.3.9-1.1 1.4-2.1 1.6-.2.8-.5 1.5-1 2.1-.9-.4-1.9-.6-3-.6h-2.6c-1.1 0-2.1.2-3 .6-.5-.6-.8-1.3-1-2.1-1-.2-1.8-.7-2.1-1.6.7-.2 1.2-.6 1.6-1.2.7-1 .9-2 .9-3.5 0-3 2-5.1 4.9-5.1z" />
      <circle cx="9.6" cy="10.6" r="0.7" fill="currentColor" stroke="none" />
      <circle cx="14.4" cy="10.6" r="0.7" fill="currentColor" stroke="none" />
    </>
  ),
}

export default function PlatformIcon({ id, className = 'h-6 w-6' }: { id: PlatformId; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[id]}
    </svg>
  )
}
