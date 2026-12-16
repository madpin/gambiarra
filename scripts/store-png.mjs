/** Checks dimensions and color format for Chrome Web Store PNGs. */
export function checkPng(png, width, height, { transparent = false } = {}) {
  const format = transparent ? 6 : 2
  if (png.length < 33 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      png.toString('ascii', 12, 16) !== 'IHDR' ||
      png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height ||
      png[24] !== 8 || png[25] !== format) {
    throw new Error(`Expected a ${width}×${height} ${transparent ? 'RGBA' : '24-bit RGB'} PNG`)
  }
  for (let offset = 8; offset + 12 <= png.length; offset += png.readUInt32BE(offset) + 12) {
    if (!transparent && png.toString('ascii', offset + 4, offset + 8) === 'tRNS') {
      throw new Error('Expected a PNG without transparency')
    }
  }
}
