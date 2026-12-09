#!/usr/bin/env node
/**
 * The native messaging host: started by the browser when the bridge is switched on, stopped when it is
 * switched off or the browser quits. Nobody starts it by hand, and nothing keeps it running.
 *
 *   assistant ── `gambiarra` CLI ── unix socket (only your user can open it) ── this host ── stdio ── the extension
 *
 * There is no password: the browser only lets the extension whose id is in the host manifest start this,
 * and the socket belongs to you (mode 0600 in a 0700 folder).
 *
 * stdout carries nothing but framed messages for the browser, so console.log goes to a file.
 * If two browsers run a host at once, the one that started last owns the socket.
 */
import { randomUUID } from 'node:crypto'
import { appendFileSync, chmodSync, mkdirSync, unlinkSync } from 'node:fs'
import net from 'node:net'
import { auditLogger, clean, summarizeArgs } from './audit.mjs'
import { ask } from './client.mjs'
import { paths } from './paths.mjs'
import { MAX_TO_BROWSER, Reader, frame } from './protocol.mjs'

// Larger than what the browser accepts (1 MB), so that an oversized request gets a proper answer, not a broken pipe
const MAX_REQUEST = 8 * 1024 * 1024
const MAX_TIMEOUT_S = 120
const p = paths()

mkdirSync(p.state, { recursive: true, mode: 0o700 })
const hostLog = (...parts) => {
  try {
    appendFileSync(p.hostLog, `${new Date().toISOString()} ${parts.join(' ')}\n`, { mode: 0o600 })
  } catch {}
}
// Never let anything reach stdout by accident: it would corrupt the protocol
console.log = console.info = console.warn = console.error = hostLog
process.on('uncaughtException', error => (hostLog('uncaught', error?.stack ?? error), cleanup(1)))

const audit = auditLogger(p.logFile, error => hostLog('audit log:', error.message))
const pending = new Map()

function toBrowser(message) {
  const data = frame(message)
  if (data.length > MAX_TO_BROWSER) throw new Error('request too large for the browser (1 MB)')
  process.stdout.write(data)
}

// The extension answers a command with the command's id
const reader = new Reader(message => {
  if (message && typeof message.id === 'string') pending.get(message.id)?.(message)
})
process.stdin.on('data', chunk => reader.push(chunk))
process.stdin.on('end', () => cleanup(0))

async function rpc(request) {
  const started = Date.now()
  const path = typeof request.path === 'string' ? request.path : ''
  const args = Array.isArray(request.args) ? request.args : []
  const client = clean(request.client)
  const entry = { time: new Date(started).toISOString(), client, path: path.slice(0, 120), args: summarizeArgs(args), confirm: request.confirm === true, ...(request.ask === true ? { ask: true } : {}) }
  const finish = (reply, outcome, error) => {
    // The user said yes in the browser's ask window: that, not the assistant's --confirm, is what let it run
    audit({ ...entry, ...(reply.confirmed === 'browser' ? { confirm: 'browser' } : {}), ...(typeof reply.target === 'string' ? { target: reply.target.slice(0, 300) } : {}), outcome, ...(error ? { error: String(error).slice(0, 200) } : {}), ms: Date.now() - started })
    return reply
  }
  if (!path) return finish({ ok: false, error: 'path is required' }, 'error', 'path is required')

  const timeout = Math.min(MAX_TIMEOUT_S, Math.max(1, Number(request.timeout) || 30))
  // The extension learns the timeout so that a question it shows the user ends before this call does (a late yes must not run)
  const command = { id: randomUUID(), path, args, confirm: request.confirm === true, ask: request.ask === true, timeout, client }
  const reply = await new Promise(resolve => {
    const timer = setTimeout(() => resolve(undefined), timeout * 1000)
    pending.set(command.id, r => (clearTimeout(timer), resolve(r)))
    try {
      toBrowser(command)
    } catch (error) {
      clearTimeout(timer)
      resolve({ id: command.id, ok: false, error: error.message })
    }
  })
  pending.delete(command.id)
  if (!reply) return finish({ ok: false, error: 'timed out waiting for the extension', code: 'timeout' }, 'timeout', 'timed out')
  const outcome = reply.ok ? 'ok' : ['capability-off', 'unknown-api', 'needs-confirm', 'unknown-recipe', 'declined', 'busy', 'not-found'].includes(reply.code) ? 'refused' : 'error'
  return finish(reply, outcome, reply.ok ? undefined : reply.error ?? reply.code)
}

const server = net.createServer(socket => {
  let data = ''
  socket.setEncoding('utf8')
  socket.on('error', () => {})
  socket.on('data', chunk => {
    data += chunk
    if (data.length > MAX_REQUEST) return socket.destroy()
    const end = data.indexOf('\n')
    if (end < 0) return
    let request
    try {
      request = JSON.parse(data.slice(0, end))
    } catch {
      return socket.end(JSON.stringify({ ok: false, error: 'invalid request' }) + '\n')
    }
    data = ''
    const answer = request.op === 'status' ? Promise.resolve({ ok: true, connected: true, pid: process.pid }) : request.op === 'rpc' ? rpc(request) : Promise.resolve({ ok: false, error: 'unknown request' })
    answer.then(reply => socket.end(JSON.stringify(reply) + '\n'), error => socket.end(JSON.stringify({ ok: false, error: String(error?.message ?? error) }) + '\n'))
  })
})

try {
  unlinkSync(p.socket) // a stale socket of a crashed host, or the previous owner: the last host started wins
} catch {}
server.on('error', error => (hostLog('socket:', error.message), cleanup(1)))
server.listen(p.socket, () => {
  chmodSync(p.socket, 0o600)
  hostLog('ready, pid', process.pid)
  toBrowser({ type: 'ready', pid: process.pid })
})

let leaving = false
async function cleanup(code) {
  if (leaving) return
  leaving = true
  // Only remove the socket if it is still ours: a newer host may have replaced it. Ask it who it is
  // (comparing inode numbers is not safe: a filesystem may hand the same one to the replacement).
  try {
    const owner = await ask(p.socket, { op: 'status' }, 500)
    if (owner.pid === process.pid) unlinkSync(p.socket)
  } catch {}
  for (const resolve of pending.values()) resolve(undefined)
  process.exit(code)
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => cleanup(0))
