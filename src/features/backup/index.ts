/**
 * Automatic backup. Removing an extension makes the browser erase its storage, so the only copy that survives is one
 * outside the browser. While on, a daily alarm writes the full export plus the saved sessions (lib/backup) when it
 * changed since the last time:
 *
 * - to Downloads/Gambiarra/gambiarra-backup.json (the downloads permission), overwriting the previous one, and
 * - to the backup helper (bridge/backup-host.mjs, the nativeMessaging permission), which keeps dated copies.
 *
 * Nothing is written while there is nothing to keep (a fresh install): that would overwrite the one good copy.
 * Both permissions are optional and asked for when a target is chosen (src/ui/toggles.ts, ui/BackupSettings). A restore
 * can bring the settings back without them, so a missing API is reported in the state, never thrown.
 * While off: no alarm, nothing written, the state removed.
 */
import type { Feature } from '../../core/runtime'
import { loadGroups, loadSettings } from '../../core/store'
import { BACKUP_FILE, BACKUP_HOST_NAME, BACKUP_STATE_KEY, type BackupState, type BackupTarget, MAX_DATA_URL, backupFingerprint, base64Utf8, buildBackup, explainHelperError, normalizeBackupState, worthBackingUp } from '../../lib/backup'
import { POPUP_LAYOUT_KEY, normalizePopupLayout } from '../../lib/popup-layout'
import { APPEARANCE_KEY, normalizeAppearance } from '../../lib/themes'
import { loadSessions } from '../sessions/store'

const ALARM = 'gambiarra:backup'
const DAY_MINUTES = 24 * 60

const loadState = async () => normalizeBackupState((await chrome.storage.local.get(BACKUP_STATE_KEY))[BACKUP_STATE_KEY])

async function toDownloads(json: string): Promise<string> {
  if (!chrome.downloads) throw new Error('Needs the permission to save files: switch “A file in Downloads” off and on again.')
  const url = `data:application/json;base64,${base64Utf8(json)}`
  if (url.length > MAX_DATA_URL) throw new Error('Too large for a file from the browser (over about 1.5 MB, mostly sessions). The backup helper has no such limit.')
  const id = await chrome.downloads.download({ url, filename: BACKUP_FILE, conflictAction: 'overwrite', saveAs: false })
  // Wait for it to finish (a few hundred ms), then take it out of the downloads list: the file stays
  for (let i = 0; i < 25; i++) {
    const [item] = await chrome.downloads.search({ id })
    if (item?.state === 'complete') {
      await chrome.downloads.erase({ id }).catch(() => {})
      return `Saved to your Downloads folder, ${BACKUP_FILE}`
    }
    if (item?.state === 'interrupted') throw new Error(`The browser did not save it (${item.error ?? 'interrupted'})`)
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  return `Saving to ${BACKUP_FILE}…`
}

async function toHelper(json: string): Promise<string> {
  if (!chrome.runtime.sendNativeMessage) throw new Error('Needs the permission to talk to the helper: switch “The backup helper” off and on again.')
  let reply: { ok?: boolean; file?: string; error?: string } | undefined
  try {
    reply = await chrome.runtime.sendNativeMessage(BACKUP_HOST_NAME, { op: 'write', data: json })
  } catch (error) {
    throw new Error(explainHelperError(String((error as Error).message ?? error)))
  }
  if (!reply?.ok) throw new Error(reply?.error ?? 'The helper did not answer')
  return `Saved to ${reply.file}`
}

/** One backup: gather, skip when empty or unchanged (unless forced), write to each chosen place, remember the outcome */
export async function runBackup(force = false): Promise<BackupState> {
  const settings = await loadSettings()
  const [groups, sessions, local] = await Promise.all([loadGroups(), loadSessions(), chrome.storage.local.get([APPEARANCE_KEY, POPUP_LAYOUT_KEY])])
  const previous = await loadState()
  if (!worthBackingUp({ settings, groups, sessions })) {
    if (!force) return previous
    // Asked for by hand: say why nothing was written
    const results = { ...previous.results }
    const note = { at: Date.now(), ok: true, message: 'Nothing to keep yet (no groups, sessions or changed settings), so nothing was written' }
    if (settings.backup.toDownloads) results.downloads = note
    if (settings.backup.toHelper) results.helper = note
    const state = { ...previous, results }
    await chrome.storage.local.set({ [BACKUP_STATE_KEY]: state })
    return state
  }
  const backup = buildBackup({ version: chrome.runtime.getManifest().version, settings, groups, sessions, appearance: normalizeAppearance(local[APPEARANCE_KEY]), popup: normalizePopupLayout(local[POPUP_LAYOUT_KEY]) })
  const fingerprint = backupFingerprint(backup)
  const targets: [BackupTarget, (json: string) => Promise<string>][] = []
  if (settings.backup.toDownloads) targets.push(['downloads', toDownloads])
  if (settings.backup.toHelper) targets.push(['helper', toHelper])
  // Unchanged, and every place has it already
  if (!force && fingerprint === previous.fingerprint && targets.every(([t]) => previous.results[t]?.ok)) return previous

  const json = JSON.stringify(backup, null, 1)
  const results = { ...previous.results }
  for (const [target, write] of targets) {
    try {
      results[target] = { at: Date.now(), ok: true, message: await write(json) }
    } catch (error) {
      results[target] = { at: Date.now(), ok: false, message: String((error as Error).message ?? error) }
    }
  }
  const allOk = targets.length > 0 && targets.every(([t]) => results[t]?.ok)
  const state: BackupState = { ...(allOk ? { fingerprint, at: Date.now() } : { fingerprint: previous.fingerprint, at: previous.at }), results }
  await chrome.storage.local.set({ [BACKUP_STATE_KEY]: state })
  return state
}

export const backup: Feature<'backup'> = {
  id: 'backup',
  listen({ on, onMessage }) {
    on(chrome.alarms.onAlarm, alarm => {
      if (alarm.name === ALARM) return runBackup()
    })
    // "Back up now" in the settings
    onMessage('now', () => runBackup(true))
  },
  async activate() {
    // Creating an alarm that exists restarts its timer: a worker that restarts more often than daily would never see it fire
    if (!(await chrome.alarms.get(ALARM))) await chrome.alarms.create(ALARM, { delayInMinutes: 5, periodInMinutes: DAY_MINUTES })
  },
  async turnedOn() {
    await runBackup(true)
  },
  // A target was added: write there now rather than tomorrow
  async changed() {
    await runBackup()
  },
  async deactivate() {
    await chrome.alarms.clear(ALARM)
    await chrome.storage.local.remove(BACKUP_STATE_KEY)
  },
}
