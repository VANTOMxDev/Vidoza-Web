import { useMemo, useRef, useState } from 'react'
import { detectPlatform, normaliseUrl } from '../lib/platforms'
import { analyse, downloadProxyUrl, formatDiagnostic, type AnalysisResult } from '../lib/extraction'
import { convertAudioToMp3, saveBlob } from '../lib/mp3'
import type { Lang, Strings } from '../lib/i18n'
import PlatformIcon from './PlatformIcon'
import Notice from './Notice'
import { radioGroupKeyDown } from '../lib/radioGroup'

export type BatchMode = 'video' | 'audio' | 'both'
type ItemState = 'waiting' | 'analysing' | 'downloading' | 'done' | 'failed' | 'cancelled'

interface BatchItem {
  url: string
  state: ItemState
  pct: number | null
  error: string | null
  title: string | null
}

const MAX_BATCH = 20

/** Multi-link batch (like app vc37): paste several mixed links and they
 *  analyse → download strictly one after another, in paste order, so the
 *  server rate limits are respected. Per-item status/progress and honest
 *  Arabic failure reasons; pause (takes effect between items), cancel,
 *  and retry-failed. Duplicates removed, hard cap 20 stated in the UI. */
export default function BatchPanel({
  rawUrls,
  lang,
  t,
  rememberedQuality,
}: {
  rawUrls: string[]
  lang: Lang
  t: Strings
  rememberedQuality: string | null
}) {
  const urls = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const u of rawUrls) {
      const n = normaliseUrl(u)
      if (!seen.has(n)) {
        seen.add(n)
        out.push(n)
      }
    }
    return out
  }, [rawUrls])
  const totalFound = urls.length
  const capped = useMemo(() => urls.slice(0, MAX_BATCH), [urls])

  const [items, setItems] = useState<BatchItem[]>(() =>
    capped.map((url) => ({ url, state: 'waiting', pct: null, error: null, title: null })),
  )
  const [mode, setMode] = useState<BatchMode>('video')
  const [running, setRunning] = useState(false)
  const [paused, setPaused] = useState(false)
  const [clearedSummary, setClearedSummary] = useState<string | null>(null)
  const [pausedNoteCleared, setPausedNoteCleared] = useState(false)
  const pausedRef = useRef(false)
  const cancelRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items

  // Reset the queue when the pasted set changes (and nothing is running).
  const key = capped.join('\n')
  const lastKey = useRef(key)
  if (lastKey.current !== key && !running) {
    lastKey.current = key
    setItems(capped.map((url) => ({ url, state: 'waiting', pct: null, error: null, title: null })))
  }

  function patch(index: number, part: Partial<BatchItem>) {
    setItems((prev) => prev.map((it, i) => (i === index ? { ...it, ...part } : it)))
  }

  async function waitWhilePaused() {
    while (pausedRef.current && !cancelRef.current) {
      await new Promise((r) => setTimeout(r, 300))
    }
  }

  /** Fetch through the protected proxy with real byte progress. */
  async function fetchWithProgress(
    href: string,
    index: number,
    signal: AbortSignal,
  ): Promise<Blob> {
    const res = await fetch(href, { signal })
    if (!res.ok || !res.body) throw new Error(String(res.status))
    const total = Number(res.headers.get('content-length') || 0)
    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let received = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        chunks.push(value)
        received += value.length
        patch(index, { pct: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null })
      }
    }
    return new Blob(chunks as BlobPart[])
  }

  async function downloadResult(index: number, url: string, result: AnalysisResult) {
    const ctrl = new AbortController()
    abortRef.current = ctrl
    let saved = 0
    for (const item of result.items) {
      if (cancelRef.current) throw new Error('cancelled')
      await waitWhilePaused()
      if (cancelRef.current) throw new Error('cancelled')
      if (!item.variants.length) continue
      // Remembered quality wins when this item offers it; else best first.
      const variant =
        item.variants.find((v) => rememberedQuality && v.label === rememberedQuality) ??
        item.variants[0]
      const base = `vidoza-${result.platform}-${index + 1}-${item.position + 1}-${variant.label.replace(/[^\w]+/g, '-')}`
      patch(index, { state: 'downloading', pct: null })
      if (!item.isVideo || mode !== 'audio') {
        const ext = item.isVideo ? 'mp4' : 'jpg'
        const blob = await fetchWithProgress(
          downloadProxyUrl(variant.url, result.platform, `${base}.${ext}`, url, variant.sig),
          index,
          ctrl.signal,
        )
        saveBlob(blob, `${base}.${ext}`)
        saved++
      }
      if (item.isVideo && mode !== 'video') {
        if (!variant.audioUrl) {
          if (mode === 'audio') throw new Error(t.noSeparateAudio)
        } else {
          patch(index, { state: 'downloading', pct: null })
          try {
            const mp3 = await convertAudioToMp3(
              downloadProxyUrl(variant.audioUrl, result.platform, `${base}.m4a`, url, variant.audioSig),
              (_stage, ratio) => patch(index, { pct: Math.round(ratio * 100) }),
              ctrl.signal,
            )
            saveBlob(mp3, `${base}.mp3`)
          } catch (e) {
            if (cancelRef.current || ctrl.signal.aborted) throw e
            const blob = await fetchWithProgress(
              downloadProxyUrl(variant.audioUrl, result.platform, `${base}.m4a`, url, variant.audioSig),
              index,
              ctrl.signal,
            )
            saveBlob(blob, `${base}.m4a`)
          }
          saved++
        }
      }
    }
    if (!saved) throw new Error(t.noQualities)
  }

  async function run(onlyFailed: boolean) {
    if (running) return
    cancelRef.current = false
    pausedRef.current = false
    setPaused(false)
    setRunning(true)
    const queue = itemsRef.current
      .map((it, i) => ({ it, i }))
      .filter(({ it }) => (onlyFailed ? it.state === 'failed' : it.state !== 'done'))
    for (const { i } of queue) {
      if (cancelRef.current) break
      await waitWhilePaused()
      if (cancelRef.current) break
      const url = itemsRef.current[i].url
      const platform = detectPlatform(url)
      if (!platform) {
        patch(i, { state: 'failed', error: t.batchUnsupported, pct: null })
        continue
      }
      patch(i, { state: 'analysing', error: null, pct: null })
      const outcome = await analyse(url)
      if (cancelRef.current) break
      if (outcome.status !== 'ok') {
        patch(i, {
          state: 'failed',
          pct: null,
          error:
            outcome.status === 'backend-required'
              ? t.backendRequired(lang === 'en' ? platform.nameEn : platform.nameAr)
              : t.serverError(formatDiagnostic(outcome.messageAr, outcome.diagnostic)),
        })
        continue
      }
      patch(i, { title: outcome.result.title ?? null })
      try {
        await downloadResult(i, url, outcome.result)
        patch(i, { state: 'done', pct: 100, error: null })
      } catch (e) {
        if (cancelRef.current) {
          patch(i, { state: 'cancelled', pct: null })
          break
        }
        patch(i, {
          state: 'failed',
          pct: null,
          error: e instanceof Error && e.message && !/^\d+$/.test(e.message)
            ? e.message
            : t.serverError(lang === 'en' ? 'Download failed. Try again or use the app.' : 'فشل التنزيل. جرّب تاني أو استخدم التطبيق.'),
        })
      }
    }
    if (cancelRef.current) {
      setItems((prev) =>
        prev.map((it) =>
          it.state === 'waiting' || it.state === 'analysing' || it.state === 'downloading'
            ? { ...it, state: 'cancelled', pct: null }
            : it,
        ),
      )
    }
    abortRef.current = null
    setRunning(false)
    setPaused(false)
    pausedRef.current = false
  }

  const done = items.filter((i) => i.state === 'done').length
  const failed = items.filter((i) => i.state === 'failed').length
  const stateLabel = (it: BatchItem) =>
    it.state === 'waiting'
      ? t.batchWaiting
      : it.state === 'analysing'
        ? t.batchAnalysing
        : it.state === 'downloading'
          ? t.batchDownloading(it.pct)
          : it.state === 'done'
            ? t.batchDone
            : it.state === 'cancelled'
              ? t.batchCancelled
              : t.batchFailed

  return (
    <div className="mt-6 rounded-3xl bg-ink2 p-5 text-start shadow-sink">
      <h2 className="font-black">{t.batchTitle(items.length)}</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted">{t.batchHint}</p>
      {totalFound > MAX_BATCH && (
        <p className="mt-1 text-sm font-bold text-brandtext">{t.batchOver(totalFound)}</p>
      )}

      <p className="mt-4 text-sm font-bold text-muted">{t.batchType}</p>
      <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label={t.batchType} onKeyDown={radioGroupKeyDown}>
        {([['video', t.modeVideo], ['audio', t.modeAudio], ['both', t.modeBoth]] as [BatchMode, string][]).map(
          ([m, label]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              tabIndex={mode === m ? 0 : -1}
              disabled={running}
              onClick={() => setMode(m)}
              className={`rounded-2xl px-3 py-3 font-bold disabled:opacity-60 ${
                mode === m ? 'btn-brand text-white shadow-glow' : 'bg-field text-muted shadow-sink'
              }`}
            >
              {label}
            </button>
          ),
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {!running && (
          <button
            type="button"
            onClick={() => void run(false)}
            className="btn-brand rounded-2xl px-5 py-3 font-black text-white shadow-glow"
          >
            {t.batchStart}
          </button>
        )}
        {running && !paused && (
          <button
            type="button"
            onClick={() => { pausedRef.current = true; setPaused(true); setPausedNoteCleared(false) }}
            className="rounded-2xl border border-line bg-field px-5 py-3 font-bold text-white shadow-sink"
          >
            {t.batchPause}
          </button>
        )}
        {running && paused && (
          <button
            type="button"
            onClick={() => { pausedRef.current = false; setPaused(false) }}
            className="btn-brand rounded-2xl px-5 py-3 font-black text-white shadow-glow"
          >
            {t.batchResume}
          </button>
        )}
        {running && (
          <button
            type="button"
            onClick={() => { cancelRef.current = true; abortRef.current?.abort() }}
            className="rounded-2xl border border-line bg-field px-5 py-3 font-bold text-white shadow-sink"
          >
            {t.batchCancel}
          </button>
        )}
        {!running && failed > 0 && (
          <button
            type="button"
            onClick={() => void run(true)}
            className="rounded-2xl border border-line bg-field px-5 py-3 font-bold text-white shadow-sink"
          >
            {t.batchRetry}
          </button>
        )}
      </div>
      {paused && !pausedNoteCleared && (
        <Notice kind="info" onClear={() => setPausedNoteCleared(true)} clearLabel={t.clearNotice} kindLabels={t.noticeKinds} className="mt-3 text-sm">
          {t.batchPausedNote}
        </Notice>
      )}
      {(done > 0 || failed > 0) && clearedSummary !== t.batchSummary(done, failed, items.length) && (
        <Notice
          kind={failed === 0 ? 'success' : done > 0 ? 'warning' : 'error'}
          onClear={() => setClearedSummary(t.batchSummary(done, failed, items.length))}
          clearLabel={t.clearNotice}
          kindLabels={t.noticeKinds}
          className="mt-3 text-sm font-bold"
        >
          {t.batchSummary(done, failed, items.length)}
        </Notice>
      )}

      <ol className="mt-4 space-y-2">
        {items.map((it, i) => {
          const platform = detectPlatform(it.url)
          return (
            <li key={it.url} className="rounded-2xl bg-field px-4 py-3 shadow-sink">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-black text-brandtext">{i + 1}.</span>
                {platform && <PlatformIcon id={platform.id} className="h-5 w-5 shrink-0 text-brandtext" />}
                <span className="min-w-0 flex-1 truncate font-bold">
                  {it.title ?? (platform ? (lang === 'en' ? platform.nameEn : platform.nameAr) : '—')}
                </span>
                <span
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-black ${
                    it.state === 'done'
                      ? 'bg-brand text-white'
                      : it.state === 'failed'
                        ? 'bg-ink2 text-brandtext'
                        : 'bg-ink2 text-muted'
                  }`}
                >
                  {stateLabel(it)}
                </span>
              </div>
              <p dir="ltr" className="mt-1 truncate text-start text-xs text-faint">{it.url}</p>
              {(it.state === 'downloading' || it.state === 'analysing') && (
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink2" aria-hidden>
                  <div
                    className="h-full rounded-full bg-brand transition-all"
                    style={{ width: `${it.pct ?? 15}%` }}
                  />
                </div>
              )}
              {it.state === 'failed' && it.error && (
                <p className="mt-1 text-sm leading-relaxed text-muted">{it.error}</p>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
