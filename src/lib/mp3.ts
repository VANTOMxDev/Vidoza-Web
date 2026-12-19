/**
 * In-browser MP3 conversion for audio downloads (VANTOM's order: audio
 * downloads are MP3 by default, no format picker). The audio track is
 * fetched through the existing protected download proxy, decoded with
 * WebAudio, and re-encoded as real MP3 (lamejs, lazy-loaded so the main
 * bundle stays lean). Any failure throws and the caller falls back to
 * the original M4A with an honest Arabic notice — never a renamed file.
 */

export type Mp3Progress = (stage: 'fetch' | 'decode' | 'encode', ratio: number) => void

const MAX_AUDIO_BYTES = 120 * 1024 * 1024

type Mp3EncoderCtor = new (ch: number, rate: number, kbps: number) => {
  encodeBuffer: (l: Int16Array, r?: Int16Array) => Int8Array
  flush: () => Int8Array
}

let encoderPromise: Promise<Mp3EncoderCtor> | null = null

/** lamejs ships as a prebuilt same-origin script (public/lame.min.js,
 *  LGPL — see lame-LICENSE.txt); loaded lazily on first audio download
 *  so it never weighs down the main bundle. */
function loadEncoder(): Promise<Mp3EncoderCtor> {
  if (!encoderPromise) {
    encoderPromise = new Promise<Mp3EncoderCtor>((resolve, reject) => {
      const w = window as unknown as { lamejs?: { Mp3Encoder?: Mp3EncoderCtor } }
      if (w.lamejs?.Mp3Encoder) return resolve(w.lamejs.Mp3Encoder)
      const script = document.createElement('script')
      script.src = '/lame.min.js'
      script.onload = () =>
        w.lamejs?.Mp3Encoder ? resolve(w.lamejs.Mp3Encoder) : reject(new Error('MP3 encoder unavailable'))
      script.onerror = () => reject(new Error('MP3 encoder failed to load'))
      document.head.appendChild(script)
    }).catch((e) => { encoderPromise = null; throw e })
  }
  return encoderPromise!
}

function floatTo16Bit(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length)
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]))
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return out
}

export async function convertAudioToMp3(
  proxyUrl: string,
  onProgress?: Mp3Progress,
  signal?: AbortSignal,
): Promise<Blob> {
  onProgress?.('fetch', 0)
  const res = await fetch(proxyUrl, { signal })
  if (!res.ok) throw new Error(`audio fetch ${res.status}`)
  const buf = await res.arrayBuffer()
  if (buf.byteLength > MAX_AUDIO_BYTES) throw new Error('audio too large to convert')
  onProgress?.('fetch', 1)

  onProgress?.('decode', 0)
  const Ctx: typeof AudioContext =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  if (!Ctx) throw new Error('WebAudio unavailable')
  const ctx = new Ctx()
  let audio: AudioBuffer
  try {
    audio = await ctx.decodeAudioData(buf)
  } finally {
    void ctx.close().catch(() => undefined)
  }
  onProgress?.('decode', 1)

  const channels = Math.min(2, audio.numberOfChannels)
  const sampleRate = audio.sampleRate
  const kbps = channels === 2 ? 192 : 128
  const left = floatTo16Bit(audio.getChannelData(0))
  const right = channels === 2 ? floatTo16Bit(audio.getChannelData(1)) : null

  const Mp3Encoder = await loadEncoder()
  const encoder = new Mp3Encoder(channels, sampleRate, kbps)

  const parts: Uint8Array[] = []
  const BLOCK = 1152 * 64
  for (let i = 0; i < left.length; i += BLOCK) {
    const l = left.subarray(i, i + BLOCK)
    const data = right ? encoder.encodeBuffer(l, right.subarray(i, i + BLOCK)) : encoder.encodeBuffer(l)
    if (data.length) parts.push(new Uint8Array(data))
    onProgress?.('encode', Math.min(1, (i + BLOCK) / left.length))
    // Yield so the progress UI paints during long conversions.
    await new Promise((r) => setTimeout(r, 0))
    if (signal?.aborted) throw new Error('aborted')
  }
  const tail = encoder.flush()
  if (tail.length) parts.push(new Uint8Array(tail))
  onProgress?.('encode', 1)

  const blob = new Blob(parts as BlobPart[], { type: 'audio/mpeg' })
  // Integrity gate: a real MP3 starts with an ID3 tag or an MPEG frame
  // sync (0xFF 0xFB/F3/F2). Anything else is not shipped as MP3.
  const head = new Uint8Array(await blob.slice(0, 3).arrayBuffer())
  const isId3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33
  const isFrame = head[0] === 0xff && (head[1] & 0xe0) === 0xe0
  if (blob.size < 1024 || (!isId3 && !isFrame)) throw new Error('MP3 encode produced invalid output')
  return blob
}

export function saveBlob(blob: Blob, filename: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
