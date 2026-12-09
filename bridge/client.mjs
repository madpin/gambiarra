/** Talking to the host over its socket: one JSON line out, one JSON line back. */
import net from 'node:net'

export function ask(socketPath, request, timeoutMs = 35_000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath)
    let data = ''
    const timer = setTimeout(() => (socket.destroy(), reject(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }))), timeoutMs)
    socket.setEncoding('utf8')
    socket.on('connect', () => socket.write(JSON.stringify(request) + '\n'))
    socket.on('data', chunk => (data += chunk))
    socket.on('error', error => (clearTimeout(timer), reject(error)))
    socket.on('close', () => {
      clearTimeout(timer)
      try {
        resolve(JSON.parse(data))
      } catch {
        reject(new Error('the host closed the connection without an answer'))
      }
    })
  })
}
