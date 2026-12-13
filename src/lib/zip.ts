/** Minimal store-only ZIP writer (no compression): media is already
 *  compressed, so storing keeps memory bounded to one file at a time. */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
export interface ZipEntry { name: string; data: Uint8Array }
export function buildZip(entries: ZipEntry[]): Blob {
  const enc = new TextEncoder()
  const parts: BlobPart[] = []
  const central: BlobPart[] = []
  let offset = 0
  const seen = new Set<string>()
  for (const e of entries) {
    let name = e.name.replace(/[\\/:*?"<>|]/g, '-')
    let n = 2
    while (seen.has(name)) name = e.name.replace(/(\.[^.]+)$/, `-${n++}$1`)
    seen.add(name)
    const nameBytes = enc.encode(name)
    const crc = crc32(e.data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true) // UTF-8 names
    local.setUint32(14, crc, true)
    local.setUint32(18, e.data.length, true); local.setUint32(22, e.data.length, true)
    local.setUint16(26, nameBytes.length, true)
    parts.push(local.buffer as ArrayBuffer, nameBytes, e.data as Uint8Array<ArrayBuffer>)
    const cen = new DataView(new ArrayBuffer(46))
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true)
    cen.setUint16(8, 0x0800, true); cen.setUint32(16, crc, true)
    cen.setUint32(20, e.data.length, true); cen.setUint32(24, e.data.length, true)
    cen.setUint16(28, nameBytes.length, true); cen.setUint32(42, offset, true)
    central.push(cen.buffer as ArrayBuffer, nameBytes)
    offset += 30 + nameBytes.length + e.data.length
  }
  const cenSize = central.reduce((s, p) => s + ((p as ArrayBuffer).byteLength ?? (p as Uint8Array).length), 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true)
  end.setUint32(12, cenSize, true); end.setUint32(16, offset, true)
  return new Blob([...parts, ...central, end.buffer as ArrayBuffer], { type: 'application/zip' })
}
