/** Chrome's native messaging framing: a 4-byte little-endian length, then JSON. Nothing else may ever go to stdout. */

/** Chrome refuses messages from a host larger than this */
export const MAX_TO_BROWSER = 1024 * 1024

export function frame(message) {
  const body = Buffer.from(JSON.stringify(message))
  const head = Buffer.alloc(4)
  head.writeUInt32LE(body.length)
  return Buffer.concat([head, body])
}

/** Feeds on chunks of a stream and calls `onMessage` for every complete message */
export class Reader {
  constructor(onMessage) {
    this.onMessage = onMessage
    this.buffer = Buffer.alloc(0)
  }
  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (this.buffer.length >= 4) {
      const length = this.buffer.readUInt32LE(0)
      if (this.buffer.length < 4 + length) return
      const body = this.buffer.subarray(4, 4 + length)
      this.buffer = this.buffer.subarray(4 + length)
      try {
        this.onMessage(JSON.parse(body.toString()))
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error
      }
    }
  }
}
