/** The audit log: one JSON line per call an assistant makes, whatever the outcome. */
import { appendFileSync, chmodSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

const LOG_ROTATE_BYTES = 5 * 1024 * 1024
const ARG_LIMIT = 300

export const clean = v => (typeof v === 'string' ? v.replace(/[^\w .:@/-]/g, '').slice(0, 40) || 'unknown' : 'unknown')

export function summarizeArgs(args) {
  let text
  try {
    text = JSON.stringify(args) ?? ''
  } catch {
    text = '[unserializable]'
  }
  return text.length > ARG_LIMIT ? `${text.slice(0, ARG_LIMIT)}… (${text.length} chars)` : text
}

/** Append one line; rotate once the file is large. Never throws: a full disk must not break the bridge. */
export function auditLogger(file, onError = () => {}) {
  if (!file) return () => {}
  return entry => {
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      if (existsSync(file) && statSync(file).size > LOG_ROTATE_BYTES) renameSync(file, `${file}.1`)
      appendFileSync(file, JSON.stringify(entry) + '\n', { mode: 0o600 })
      chmodSync(file, 0o600)
    } catch (error) {
      onError(error)
    }
  }
}
