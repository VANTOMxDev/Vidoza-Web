import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  noticeDedupeKey,
  noticeMeta,
  noticeRegistry,
  resolveAutoDismissMs,
  type NoticeKind,
} from '../lib/notices'

export type { NoticeKind }

/**
 * Vidoza site notification: the one consistent, dismissible card for
 * every user-facing message (analysis notices, share, MP3/ZIP results,
 * QR, batch summary, dashboard announcement bar).
 *
 * Kinds — success / error / warning / info — each with its own icon,
 * colour and kind label on the dark Vidoza identity surface:
 * - success + info auto-dismiss (paused while hovered/focused);
 * - error + warning stay until the user clears them;
 * - «مسح ✕» on every card, Esc clears the latest, and «مسح الكل»
 *   (NoticeClearAll, mounted once in App) appears when 2+ notices show;
 * - the same kind+message is never duplicated on screen (dedupe);
 * - aria-live is polite for success/info, assertive for warning/error,
 *   and focus is handed to the next notice (or the link field) when
 *   the focused notice is dismissed. Motion respects
 *   prefers-reduced-motion (see .notice-card in index.css).
 */

const DEFAULT_KIND_LABELS: Record<NoticeKind, string> = {
  success: 'نجاح',
  error: 'خطأ',
  warning: 'تحذير',
  info: 'معلومة',
}

function NoticeIcon({ kind }: { kind: NoticeKind }) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2.2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
    className: 'notice-icon',
  }
  if (kind === 'success') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="m8.5 12.5 2.5 2.5 4.5-5" />
      </svg>
    )
  }
  if (kind === 'error') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="m9 9 6 6M15 9l-6 6" />
      </svg>
    )
  }
  if (kind === 'warning') {
    return (
      <svg {...common}>
        <path d="M12 4 21 20H3Z" />
        <path d="M12 10v4.5" />
        <path d="M12 17.4h.01" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 7.6h.01" />
    </svg>
  )
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/** After a focused notice goes away, land focus somewhere sensible. */
function refocusAfterDismiss() {
  window.requestAnimationFrame(() => {
    const next = document.querySelector<HTMLElement>('.notice-card .notice-clear, .notice-bar .notice-clear')
    const fallback =
      document.querySelector<HTMLElement>('[data-notice-focus-fallback]') ??
      document.getElementById('link')
    ;(next ?? fallback)?.focus({ preventScroll: true })
  })
}

export default function Notice({
  kind = 'info',
  children,
  onClear,
  clearLabel,
  kindLabels,
  className = '',
  dedupeKey,
  autoDismissMs,
  variant = 'card',
}: {
  kind?: NoticeKind
  children: ReactNode
  /** Omit for a notice the user cannot dismiss (no «مسح» button). */
  onClear?: () => void
  clearLabel: string
  kindLabels?: Record<NoticeKind, string>
  className?: string
  /** Dedupe identity; defaults to kind + text when children is a string. */
  dedupeKey?: string
  /**
   * Override the kind's auto-dismiss delay: a number of ms, or null to
   * keep the notice until cleared (progress, announcement bar).
   */
  autoDismissMs?: number | null
  /** 'bar' = the full-width dashboard announcement bar. */
  variant?: 'card' | 'bar'
}) {
  const id = useId()
  const meta = noticeMeta(kind)
  const autoMs = resolveAutoDismissMs(kind, autoDismissMs)
  const key =
    dedupeKey ??
    (typeof children === 'string' ? noticeDedupeKey(kind, children) : `${kind}:${id}`)

  const [leaving, setLeaving] = useState(false)
  const [paused, setPaused] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const leavingRef = useRef(false)
  const onClearRef = useRef(onClear)
  onClearRef.current = onClear
  const dismissible = Boolean(onClear)

  // Subscribe to registry changes (dedupe visibility / clear-all count).
  useSyncExternalStore(
    (fn) => noticeRegistry.subscribe(fn),
    () => noticeRegistry.getVersion(),
    () => 0,
  )
  const visible = noticeRegistry.isVisible(id) || leaving

  const dismiss = () => {
    if (leavingRef.current || !onClearRef.current) return
    leavingRef.current = true
    const hadFocus = Boolean(rootRef.current?.contains(document.activeElement))
    // Same message mounted elsewhere must not pop back after clearing.
    noticeRegistry.clearDuplicates(key, id)
    setLeaving(true)
    const exitMs = prefersReducedMotion() ? 0 : 240
    window.setTimeout(() => {
      onClearRef.current?.()
      if (hadFocus) refocusAfterDismiss()
    }, exitMs)
  }
  const dismissRef = useRef(dismiss)
  dismissRef.current = dismiss

  // Register for dedupe / clear-all / Esc. The clear wrapper is stable
  // and reads the latest dismiss via ref, so registration never loops.
  useLayoutEffect(() => {
    if (!dismissible) return noticeRegistry.register({ id, key })
    return noticeRegistry.register({ id, key, clear: () => dismissRef.current() })
  }, [id, key, dismissible])

  // Auto-dismiss success/info; the countdown pauses while the user is
  // hovering or has keyboard focus inside the card.
  const remainingRef = useRef<number | null>(autoMs)
  const timerKeyRef = useRef(key)
  if (timerKeyRef.current !== key) {
    timerKeyRef.current = key
    remainingRef.current = autoMs
  }
  useEffect(() => {
    if (autoMs == null || paused || leaving || !visible || !dismissible) return
    if (remainingRef.current == null) remainingRef.current = autoMs
    const started = Date.now()
    const timer = window.setTimeout(() => dismissRef.current(), remainingRef.current)
    return () => {
      window.clearTimeout(timer)
      if (remainingRef.current != null) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - started))
      }
    }
  }, [autoMs, paused, leaving, visible, dismissible, key])

  if (!visible) return null

  const label = (kindLabels ?? DEFAULT_KIND_LABELS)[kind]
  const clearButton = onClear ? (
    <button
      type="button"
      onClick={() => dismissRef.current()}
      aria-label={`${clearLabel} — ${label}`}
      className={variant === 'bar' ? 'notice-clear ms-3 align-middle' : 'notice-clear'}
    >
      {clearLabel} ✕
    </button>
  ) : null

  const shared = {
    ref: rootRef,
    role: meta.role,
    'aria-live': meta.ariaLive,
    'aria-atomic': true as const,
    'data-kind': kind,
    onMouseEnter: () => setPaused(true),
    onMouseLeave: () => setPaused(false),
    onFocus: () => setPaused(true),
    onBlur: () => setPaused(false),
  }

  if (variant === 'bar') {
    return (
      <div
        {...shared}
        className={`notice-bar ${leaving ? 'notice-leaving ' : ''}${className}`}
      >
        <NoticeIcon kind={kind} />
        <span className="sr-only">{label}: </span>
        <span className="announce-text">{children}</span>
        {clearButton}
      </div>
    )
  }

  return (
    <div
      {...shared}
      className={`notice-card ${leaving ? 'notice-leaving ' : ''}${className}`}
    >
      <NoticeIcon kind={kind} />
      <div className="min-w-0 flex-1 leading-relaxed">
        <span className="notice-kind">{label}</span>
        {children}
      </div>
      {clearButton}
      {autoMs != null && dismissible && (
        <span
          aria-hidden="true"
          className={`notice-countdown${paused ? ' is-paused' : ''}`}
          style={{ animationDuration: `${autoMs}ms` }}
        />
      )}
    </div>
  )
}

/**
 * «مسح الكل» — mounted once in App. Renders only when 2+ dismissible
 * notices are visible; also owns the global Esc handler (clears the
 * most recent notice, layered above dialogs via capture + stop).
 */
export function NoticeClearAll({ label }: { label: string }) {
  useSyncExternalStore(
    (fn) => noticeRegistry.subscribe(fn),
    () => noticeRegistry.getVersion(),
    () => 0,
  )
  const count = noticeRegistry.dismissibleCount()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      // Typing in a field: Esc belongs to the field, not the notices.
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (noticeRegistry.dismissibleCount() === 0) return
      e.preventDefault()
      e.stopPropagation()
      noticeRegistry.clearLatest()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  if (count < 2) return null
  return (
    <button
      type="button"
      className="notice-clear-all"
      aria-label={`${label} (${count})`}
      onClick={() => {
        noticeRegistry.clearAll()
        refocusAfterDismiss()
      }}
    >
      {label} ✕
      <span aria-hidden="true" className="notice-clear-all-count">{count}</span>
    </button>
  )
}
