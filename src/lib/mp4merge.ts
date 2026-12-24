/**
 * Client-side merge of a fragmented-MP4 video track with its separate
 * fragmented-MP4 audio track (Facebook DASH: /m366/ video + /m412/
 * audio) into one playable MP4, without re-encoding.
 *
 * Both files are fMP4: ftyp + moov (one trak + mvex/trex) + a series
 * of moof/mdat fragment pairs whose trun data-offsets are relative to
 * their own moof (default-base-is-moof). So the merge is structural:
 * one moov carrying both traks (audio renumbered to track 2), then
 * every fragment pair interleaved by decode time. Proven 2026-12-23
 * on share/v/1bzjgrUHLR (VP9 480x360 + AAC): ffprobe shows both
 * streams, full decode and seek pass.
 */

interface Box { start: number; size: number; type: string; header: number }

function boxes(d: Uint8Array, start: number, end: number): Box[] {
  const out: Box[] = []
  const view = new DataView(d.buffer, d.byteOffset, d.byteLength)
  let i = start
  while (i + 8 <= end) {
    let size = view.getUint32(i)
    const type = String.fromCharCode(d[i + 4], d[i + 5], d[i + 6], d[i + 7])
    let header = 8
    if (size === 1) { size = Number(view.getBigUint64(i + 8)); header = 16 }
    if (size === 0) size = end - i
    if (size < header || i + size > end) break
    out.push({ start: i, size, type, header })
    i += size
  }
  return out
}

function find(d: Uint8Array, path: string[], start = 0, end = d.length): Box | null {
  let cur: Box = { start, size: end - start, type: '', header: 0 }
  for (const name of path) {
    const next = boxes(d, cur.start + cur.header, cur.start + cur.size)
      .find((b) => b.type === name)
    if (!next) return null
    cur = next
  }
  return cur
}

function raw(d: Uint8Array, b: Box): Uint8Array {
  return d.subarray(b.start, b.start + b.size)
}

function timescale(d: Uint8Array): number {
  const mdhd = find(d, ['moov', 'trak', 'mdia', 'mdhd'])
  if (!mdhd) return 0
  const view = new DataView(d.buffer, d.byteOffset, d.byteLength)
  const version = d[mdhd.start + mdhd.header]
  return view.getUint32(mdhd.start + mdhd.header + (version === 1 ? 20 : 12))
}

function fragments(d: Uint8Array, scale: number): { time: number; bytes: Uint8Array }[] {
  const list = boxes(d, 0, d.length)
  const out: { time: number; bytes: Uint8Array }[] = []
  const view = new DataView(d.buffer, d.byteOffset, d.byteLength)
  list.forEach((b, idx) => {
    if (b.type !== 'moof') return
    const mdat = list[idx + 1]
    if (!mdat || mdat.type !== 'mdat') return
    const tfdt = find(d, ['traf', 'tfdt'], b.start + b.header, b.start + b.size)
    let time = out.length
    if (tfdt && scale > 0) {
      const version = d[tfdt.start + tfdt.header]
      const value = version === 1
        ? Number(view.getBigUint64(tfdt.start + tfdt.header + 4))
        : view.getUint32(tfdt.start + tfdt.header + 4)
      time = value / scale
    }
    const bytes = new Uint8Array(b.size + mdat.size)
    bytes.set(raw(d, b), 0)
    bytes.set(raw(d, mdat), b.size)
    out.push({ time, bytes })
  })
  return out
}

function boxOf(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length)
  new DataView(out.buffer).setUint32(0, out.length)
  out.set([type.charCodeAt(0), type.charCodeAt(1), type.charCodeAt(2), type.charCodeAt(3)], 4)
  out.set(body, 8)
  return out
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** Merge video+audio fMP4 tracks; throws when either is not fMP4. */
export function mergeFragmentedMp4(video: Uint8Array, audioIn: Uint8Array): Uint8Array {
  const audio = new Uint8Array(audioIn) // copy: track id is patched
  const need = (d: Uint8Array, path: string[]) => {
    const b = find(d, path)
    if (!b) throw new Error(`missing ${path.join('/')}`)
    return b
  }
  // Renumber the audio track 1 -> 2 (tkhd, trex, every tfhd).
  const view = new DataView(audio.buffer, audio.byteOffset, audio.byteLength)
  const tkhd = need(audio, ['moov', 'trak', 'tkhd'])
  view.setUint32(tkhd.start + tkhd.header + 12, 2)
  const trexA = need(audio, ['moov', 'mvex', 'trex'])
  view.setUint32(trexA.start + trexA.header + 4, 2)
  for (const b of boxes(audio, 0, audio.length)) {
    if (b.type !== 'moof') continue
    const tfhd = find(audio, ['traf', 'tfhd'], b.start + b.header, b.start + b.size)
    if (tfhd) view.setUint32(tfhd.start + tfhd.header + 4, 2)
  }
  const mvex = boxOf('mvex', concat([
    raw(video, need(video, ['moov', 'mvex', 'mehd'])),
    raw(video, need(video, ['moov', 'mvex', 'trex'])),
    raw(audio, trexA),
  ]))
  const moov = boxOf('moov', concat([
    raw(video, need(video, ['moov', 'mvhd'])),
    raw(video, need(video, ['moov', 'trak'])),
    raw(audio, need(audio, ['moov', 'trak'])),
    mvex,
  ]))
  const ftyp = boxes(video, 0, video.length)[0]
  if (!ftyp || ftyp.type !== 'ftyp') throw new Error('missing ftyp')
  const frags = [
    ...fragments(video, timescale(video)),
    ...fragments(audio, timescale(audio)),
  ].sort((a, b) => a.time - b.time)
  if (!frags.length) throw new Error('no fragments')
  return concat([raw(video, ftyp), moov, ...frags.map((f) => f.bytes)])
}
