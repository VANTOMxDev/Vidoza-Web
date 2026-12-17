/**
 * Vidoza notification rules — the single source of truth behind the
 * existing Notice card (src/components/Notice.tsx). Pure logic only, so
 * it is unit-tested directly (tests/notifications.test.mjs).
 *
 * Kinds: success / error / warning / info.
 * - success + info dismiss themselves after a few seconds;
 * - error + warning stay until the user clears them («مسح ✕», Esc,
 *   or «مسح الكل» when more than one notice is visible);
 * - the same kind+message is never shown twice at the same time
 *   (dedupe via the registry below).
 */

export type NoticeKind = 'success' | 'error' | 'warning' | 'info'

export interface NoticeState {
  kind: NoticeKind
  text: string
}

/** Convenience constructor so call sites state the kind explicitly. */
export function notice(kind: NoticeKind, text: string): NoticeState {
  return { kind, text }
}

export interface NoticeKindMeta {
  /** ARIA role announced to assistive tech. */
  role: 'status' | 'alert'
  /** How assertively the notice interrupts a screen reader. */
  ariaLive: 'polite' | 'assertive'
  /** Auto-dismiss delay in ms, or null = stays until the user clears it. */
  autoDismissMs: number | null
}

export const NOTICE_META: Record<NoticeKind, NoticeKindMeta> = {
  // Polite + self-dismissing: good news / neutral status.
  success: { role: 'status', ariaLive: 'polite', autoDismissMs: 6000 },
  info: { role: 'status', ariaLive: 'polite', autoDismissMs: 8000 },
  // Assertive + persistent: the user must see and clear these.
  warning: { role: 'alert', ariaLive: 'assertive', autoDismissMs: null },
  error: { role: 'alert', ariaLive: 'assertive', autoDismissMs: null },
}

export function noticeMeta(kind: NoticeKind): NoticeKindMeta {
  return NOTICE_META[kind]
}

/**
 * Resolve the effective auto-dismiss delay: an explicit override wins
 * (e.g. progress notices pass null so they live while work runs, and
 * the dashboard announcement bar passes null so it only clears by
 * hand); otherwise the kind's default applies.
 */
export function resolveAutoDismissMs(
  kind: NoticeKind,
  override?: number | null,
): number | null {
  return override !== undefined ? override : NOTICE_META[kind].autoDismissMs
}

/** Normalised identity of a notice for dedupe: same kind + same text. */
export function noticeDedupeKey(kind: NoticeKind, text: string): string {
  return `${kind}:${text.replace(/\s+/g, ' ').trim().toLowerCase()}`
}

export interface NoticeRegistryEntry {
  id: string
  key: string
  /** Removes the notice; absent for non-dismissible notices. */
  clear?: () => void
}

/**
 * Registry of the notices currently mounted on the page. It powers
 * dedupe (only the first notice with a given key is visible), the
 * «مسح الكل» button (shown when 2+ dismissible notices are visible)
 * and Esc (clears the most recent dismissible notice).
 */
export function createNoticeRegistry() {
  const entries: NoticeRegistryEntry[] = []
  const listeners = new Set<() => void>()
  let version = 0

  const emit = () => {
    version += 1
    for (const fn of [...listeners]) fn()
  }

  const visible = () => {
    const seen = new Set<string>()
    return entries.filter((e) => {
      if (seen.has(e.key)) return false
      seen.add(e.key)
      return true
    })
  }

  return {
    /** Register (or refresh) a mounted notice. Returns an unregister fn. */
    register(entry: NoticeRegistryEntry): () => void {
      const existing = entries.findIndex((e) => e.id === entry.id)
      if (existing >= 0) entries[existing] = entry
      else entries.push(entry)
      emit()
      return () => {
        const i = entries.findIndex((e) => e.id === entry.id)
        if (i >= 0) {
          entries.splice(i, 1)
          emit()
        }
      }
    },
    subscribe(fn: () => void): () => void {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    getVersion(): number {
      return version
    },
    /** True when this notice is the first (visible) one for its key. */
    isVisible(id: string): boolean {
      return visible().some((e) => e.id === id)
    },
    /** How many visible notices the user can dismiss. */
    dismissibleCount(): number {
      return visible().filter((e) => e.clear).length
    },
    /**
     * Clear hidden duplicates of a notice being dismissed, so the same
     * message never pops back up from another component after the user
     * cleared it.
     */
    clearDuplicates(key: string, exceptId: string): number {
      const targets = entries.filter((e) => e.key === key && e.id !== exceptId && e.clear)
      for (const e of targets) e.clear?.()
      return targets.length
    },
    /**
     * «مسح الكل»: clear every dismissible notice at once — including
     * hidden duplicates, which would otherwise surface afterwards.
     */
    clearAll(): number {
      const targets = entries.filter((e) => e.clear)
      for (const e of targets) e.clear?.()
      return targets.length
    },
    /** Esc: clear the most recently shown dismissible notice. */
    clearLatest(): boolean {
      const targets = visible().filter((e) => e.clear)
      const latest = targets[targets.length - 1]
      if (!latest?.clear) return false
      latest.clear()
      return true
    },
  }
}

export type NoticeRegistry = ReturnType<typeof createNoticeRegistry>

/** The one page-wide registry every Notice card shares. */
export const noticeRegistry = createNoticeRegistry()
