/** Draws the placeholder icons (a rounded square with a spark) without any image dependency. */
import { deflateSync } from 'node:zlib'

function crc32(buf) {
  let c, crc = ~0
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return ~crc >>> 0
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

export function icon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  const r = size * 0.22
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const i = y * (size * 4 + 1) + 1 + x * 4
      // rounded square
      const dx = Math.max(r - x - 0.5, 0, x + 0.5 - (size - r))
      const dy = Math.max(r - y - 0.5, 0, y + 0.5 - (size - r))
      const inside = Math.hypot(dx, dy) <= r
      // a bolt-ish diagonal bar
      const u = x / size, v = y / size
      const bar = Math.abs(u + v - 1) < 0.13 && u > 0.2 && u < 0.8
      const [R, G, B] = bar ? [255, 255, 255] : [59 + 40 * v, 108 - 20 * v, 246]
      raw[i] = R; raw[i + 1] = G; raw[i + 2] = B; raw[i + 3] = inside ? 255 : 0
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8; header[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
