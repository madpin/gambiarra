#!/usr/bin/env node
/**
 * The backup helper: a native messaging host of its own (not the bridge's host.mjs, which owns the assistants' socket
 * while it runs). The browser starts it for one message and stops it after the answer (`runtime.sendNativeMessage`).
 * Only the extension can start it (allowed_origins); assistants cannot reach it, there is no socket.
 *
 *   { op: 'write', data }  keeps the backup as latest.json, plus one dated copy per day (the last KEEP days)
 *   { op: 'read', part }   sends latest.json back in parts, as the browser takes at most 1 MB per message
 *   { op: 'info' }         where the backups are, and when the latest was written
 *
 * The folder: paths().backups (~/.local/share/gambiarra/backups), mode 0700, files 0600.
 */
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { paths } from './paths.mjs'
import { Reader, frame } from './protocol.mjs'

/** Dated copies kept besides latest.json */
export const KEEP = 14
/** Characters per part when reading: escaped inside JSON a part stays well under the browser's 1 MB */
export const PART = 256 * 1024
const MAX_WRITE = 64 * 1024 * 1024

const day = (date = new Date()) => date.toISOString().slice(0, 10)

/** Handles one request; pure apart from the folder, so it is tested directly */
export function handle(request, { dir = paths().backups, now = new Date() } = {}) {
  const latest = join(dir, 'latest.json')
  if (request?.op === 'write') {
    const data = request.data
    if (typeof data !== 'string' || !data.length) return { ok: false, error: 'nothing to write' }
    if (data.length > MAX_WRITE) return { ok: false, error: 'backup too large' }
    let parsed
    try {
      parsed = JSON.parse(data)
    } catch {
      return { ok: false, error: 'not JSON' }
    }
    if (parsed?.format !== 'gambiarra-config') return { ok: false, error: 'not a Gambiarra backup' }
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    // Written next to it, then renamed: a crash never leaves half a backup as the latest
    const tmp = join(dir, `.latest-${process.pid}.tmp`)
    writeFileSync(tmp, data, { mode: 0o600 })
    renameSync(tmp, latest)
    writeFileSync(join(dir, `gambiarra-${day(now)}.json`), data, { mode: 0o600 })
    const dated = readdirSync(dir).filter(f => /^gambiarra-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
    for (const old of dated.slice(0, Math.max(0, dated.length - KEEP))) rmSync(join(dir, old), { force: true })
    return { ok: true, file: latest, bytes: Buffer.byteLength(data) }
  }
  if (request?.op === 'read') {
    let text
    try {
      text = readFileSync(latest, 'utf8')
    } catch {
      return { ok: false, error: 'no backup yet', code: 'none' }
    }
    const parts = Math.max(1, Math.ceil(text.length / PART))
    const part = Number.isInteger(request.part) && request.part >= 0 && request.part < parts ? request.part : 0
    return { ok: true, part, parts, chunk: text.slice(part * PART, (part + 1) * PART), savedAt: statSync(latest).mtimeMs }
  }
  if (request?.op === 'info') {
    try {
      return { ok: true, dir, savedAt: statSync(latest).mtimeMs }
    } catch {
      return { ok: true, dir }
    }
  }
  return { ok: false, error: 'unknown request' }
}

// Started by the browser (not imported by a test): answer the one message, then leave
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const reader = new Reader(message => {
    let reply
    try {
      reply = handle(message)
    } catch (error) {
      reply = { ok: false, error: String(error?.message ?? error) }
    }
    process.stdout.write(frame(reply), () => process.exit(0))
  })
  process.stdin.on('data', chunk => reader.push(chunk))
  process.stdin.on('end', () => process.exit(0))
}
