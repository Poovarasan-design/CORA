/**
 * Minimal, zero-dependency ZIP archive builder (STORE method, UTF-8 filenames, CRC32).
 * Produces standard .zip files readable by Windows Explorer, macOS Finder, VS Code, and unzip.
 */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(now: Date): { time: number; date: number } {
  const year = Math.max(1980, now.getFullYear())
  const date =
    ((year - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const time =
    (now.getHours() << 11) |
    (now.getMinutes() << 5) |
    Math.floor(now.getSeconds() / 2)
  return { time, date }
}

export interface ZipEntry {
  name: string
  content: string
}

export function createZipBlob(entries: ZipEntry[]): Blob {
  const encoder = new TextEncoder()
  const { time, date } = dosDateTime(new Date())

  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^[/\\]+/, '')
    const nameBytes = encoder.encode(cleanName)
    const dataBytes = encoder.encode(entry.content)
    const checksum = crc32(dataBytes)

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length)
    const ldv = new DataView(localHeader.buffer)
    ldv.setUint32(0, 0x04034b50, true) // Local file header signature
    ldv.setUint16(4, 20, true) // Version needed (2.0)
    ldv.setUint16(6, 0x0800, true) // UTF-8 filename flag
    ldv.setUint16(8, 0, true) // Compression method: STORE
    ldv.setUint16(10, time, true)
    ldv.setUint16(12, date, true)
    ldv.setUint32(14, checksum, true)
    ldv.setUint32(18, dataBytes.length, true) // Compressed size
    ldv.setUint32(22, dataBytes.length, true) // Uncompressed size
    ldv.setUint16(26, nameBytes.length, true)
    ldv.setUint16(28, 0, true) // Extra field length
    localHeader.set(nameBytes, 30)

    localParts.push(localHeader, dataBytes)

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length)
    const cdv = new DataView(centralHeader.buffer)
    cdv.setUint32(0, 0x02014b50, true) // Central dir header signature
    cdv.setUint16(4, 20, true) // Version made by
    cdv.setUint16(6, 20, true) // Version needed
    cdv.setUint16(8, 0x0800, true) // UTF-8 flag
    cdv.setUint16(10, 0, true) // STORE
    cdv.setUint16(12, time, true)
    cdv.setUint16(14, date, true)
    cdv.setUint32(16, checksum, true)
    cdv.setUint32(20, dataBytes.length, true)
    cdv.setUint32(24, dataBytes.length, true)
    cdv.setUint16(28, nameBytes.length, true)
    cdv.setUint16(30, 0, true) // Extra length
    cdv.setUint16(32, 0, true) // Comment length
    cdv.setUint16(34, 0, true) // Disk start
    cdv.setUint16(36, 0, true) // Internal attrs
    cdv.setUint32(38, 0, true) // External attrs
    cdv.setUint32(42, offset, true) // Local header offset
    centralHeader.set(nameBytes, 46)

    centralParts.push(centralHeader)
    offset += localHeader.length + dataBytes.length
  }

  let centralSize = 0
  for (const part of centralParts) {
    centralSize += part.length
  }

  // End of central directory record (22 bytes)
  const endRecord = new Uint8Array(22)
  const edv = new DataView(endRecord.buffer)
  edv.setUint32(0, 0x06054b50, true)
  edv.setUint16(4, 0, true)
  edv.setUint16(6, 0, true)
  edv.setUint16(8, entries.length, true)
  edv.setUint16(10, entries.length, true)
  edv.setUint32(12, centralSize, true)
  edv.setUint32(16, offset, true)
  edv.setUint16(20, 0, true)

  const blobParts: BlobPart[] = [
    ...localParts.map((part) => new Uint8Array(part)),
    ...centralParts.map((part) => new Uint8Array(part)),
    new Uint8Array(endRecord),
  ]
  return new Blob(blobParts, { type: 'application/zip' })
}

export function triggerZipDownload(
  zipFilename: string,
  entries: ZipEntry[],
): void {
  const blob = createZipBlob(entries)
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = zipFilename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
