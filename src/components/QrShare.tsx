import { useEffect, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import type { Strings } from '../lib/i18n'
import Notice from './Notice'
import { notice as makeNotice, type NoticeState } from '../lib/notices'

/**
 * QR share dialog («مشاركة QR»). The QR is generated entirely in the
 * browser (qrcode-generator, bundled — no external service, nothing
 * leaves the device) and encodes only the stable site/tool page URL,
 * never a temporary download link, so a printed/saved QR keeps working.
 * The PNG download is drawn locally on a canvas with a proper quiet
 * zone so it stays scannable.
 */
export default function QrShare({ url, t, onClose }: {
  url: string
  t: Strings
  onClose: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const [notice, setNotice] = useState<NoticeState | null>(null)
  const [failed, setFailed] = useState(false)

  // Modal focus management (Phase 10): move focus into the dialog on
  // open, trap Tab inside it, and restore focus to the opener on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return }
      if (e.key !== 'Tab' || !dialogRef.current) return
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'),
      )
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus?.({ preventScroll: true })
    }
  }, [onClose])

  useEffect(() => {
    try {
      const qr = qrcode(0, 'M')
      qr.addData(url)
      qr.make()
      const canvas = canvasRef.current
      if (!canvas) return
      const modules = qr.getModuleCount()
      const quiet = 4
      const size = 768
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('no-2d-context')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, size, size)
      const cell = size / (modules + quiet * 2)
      ctx.fillStyle = '#151619'
      for (let row = 0; row < modules; row++) {
        for (let col = 0; col < modules; col++) {
          if (qr.isDark(row, col)) {
            ctx.fillRect(
              Math.floor((col + quiet) * cell),
              Math.floor((row + quiet) * cell),
              Math.ceil(cell),
              Math.ceil(cell),
            )
          }
        }
      }
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [url])

  function downloadPng() {
    const canvas = canvasRef.current
    if (!canvas || failed) return
    // Compose a shareable card: QR + Vidoza name + the stable URL.
    const out = document.createElement('canvas')
    out.width = 1024
    out.height = 1220
    const ctx = out.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#191B1F'
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.drawImage(canvas, 128, 90, 768, 768)
    ctx.textAlign = 'center'
    ctx.fillStyle = '#ffffff'
    ctx.font = '900 64px Tajawal, system-ui, sans-serif'
    ctx.fillText('Vidoza', 512, 955)
    ctx.fillStyle = '#C9C9CE'
    ctx.font = '700 34px Tajawal, system-ui, sans-serif'
    ctx.fillText(url.replace(/^https:\/\//, ''), 512, 1025)
    out.toBlob((blob) => {
      if (!blob) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'vidoza-qr.png'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      setNotice(makeNotice('success', t.qrDownloaded))
    }, 'image/png')
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setNotice(makeNotice('success', t.qrCopied))
    } catch {
      setNotice(makeNotice('error', t.shareFailed))
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.qrTitle}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-sm rounded-[28px] border border-line/70 bg-card p-6 text-center shadow-raise"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-black">{t.qrTitle}</h2>
          <button
            ref={closeRef}
            type="button"
            aria-label={t.qrClose}
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-ink2 text-muted hover:text-white"
          >
            ✕
          </button>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t.qrHint}</p>
        {failed ? (
          <Notice kind="error" clearLabel={t.clearNotice} kindLabels={t.noticeKinds} className="mt-5 text-start text-sm font-bold">
            {t.qrFailed}
          </Notice>
        ) : (
          <canvas
            ref={canvasRef}
            width={768}
            height={768}
            role="img"
            aria-label={`${t.qrTitle}: ${url}`}
            className="mx-auto mt-5 aspect-square w-full max-w-[264px] rounded-2xl bg-white"
          />
        )}
        <p dir="ltr" className="mt-4 break-all text-sm font-bold text-brandtext">{url}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={downloadPng}
            disabled={failed}
            className="btn-brand rounded-full px-5 py-2.5 text-sm font-bold text-white shadow-glow disabled:opacity-60"
          >
            {t.qrDownload}
          </button>
          <button
            type="button"
            data-winter-burst="copy-link"
            onClick={() => void copyLink()}
            className="winter-btn-snow rounded-full border border-line bg-ink2 px-5 py-2.5 text-sm font-bold text-white shadow-raise"
          >
            {t.qrCopy}
          </button>
        </div>
        {notice && <Notice kind={notice.kind} onClear={() => setNotice(null)} clearLabel={t.clearNotice} kindLabels={t.noticeKinds} className="mt-3 text-start text-sm font-bold">{notice.text}</Notice>}
      </div>
    </div>
  )
}
