/**
 * Keeping data safe from a removal: applying an import or a backup (shared with Import & export), the restore card
 * (the welcome tour and Import & export), and the automatic backup's settings. The browser erases an extension's
 * storage when it is removed, so a restore always comes from outside: a file, or the backup helper.
 */
import { useEffect, useRef, useState } from 'preact/hooks'
import type { FeatureSettings } from '../core/settings'
import { loadSettings, saveSettings } from '../core/store'
import { SESSIONS_KEY, loadSessions } from '../features/sessions/store'
import { BACKUP_FILE, BACKUP_HOST_NAME, BACKUP_STATE_KEY, type BackupState, explainHelperError, joinParts, normalizeBackupState } from '../lib/backup'
import { NATIVE_PERMISSION } from '../lib/bridge'
import { keepBridge } from '../lib/config'
import { mergeSessions } from '../lib/sessions'
import { type ImportMode, type ImportPlan, planImport } from '../lib/transfer'
import type { GroupConfiguration } from '../lib/types'
import { saveAppearance } from './appearance'
import type { SetGroups } from './Groups'
import type { Update } from './hooks'
import { Icon } from './icons'
import { FeatureRow, Notice, Row, Section, Switch } from './kit'
import { ask } from './messages'
import { savePopupLayout } from './popupLayout'
import { type Toggle, backupPermissions, releaseBackupPermissions } from './toggles'

/** The one sentence about removing, said wherever someone might be about to update */
export const KEEP_DATA_NOTE = 'To update, replace the files in Gambiarra’s folder and press reload on chrome://extensions. Never Remove it: removing erases its groups, settings and sessions.'

type ApplyResult = { ok: boolean; text: string }

/** Applies a planned import: groups, then what a full export or backup carries. The bridge is never changed. */
export async function applyImportPlan(plan: ImportPlan, set: SetGroups, mode: ImportMode, source: string): Promise<ApplyResult> {
  if (!plan.ok) return { ok: false, text: plan.error }
  set(plan.groups, { immediate: true })
  // The bridge switch stays as it is here: a file must never turn assistants on or off
  if (plan.settings) await saveSettings(keepBridge(plan.settings, await loadSettings()))
  if (plan.appearance) await saveAppearance(plan.appearance)
  if (plan.popup) await savePopupLayout(plan.popup)
  if (plan.sessions?.length) await chrome.storage.local.set({ [SESSIONS_KEY]: mergeSessions(await loadSessions(), plan.sessions) })
  const groupsText = mode === 'replace' ? `Replaced your groups with the ${plan.total} from ${source}.` : `Imported ${plan.total} groups from ${source}: ${plan.added} added, ${plan.merged} merged into existing ones.`
  const rest = [plan.settings && 'feature settings', plan.appearance && 'appearance', plan.popup && 'toolbar popup', plan.sessions?.length && `${plan.sessions.length} saved ${plan.sessions.length === 1 ? 'session' : 'sessions'}`]
    .filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1')
  return { ok: true, text: rest ? `${groupsText} Also restored the ${rest}. The browser bridge was left as it is, and features that need a permission may still ask for it.` : groupsText }
}

/** Reads the helper's latest backup, part by part (the browser takes at most 1 MB per message) */
async function readFromHelper(): Promise<string> {
  const parts: { part: number; parts: number; chunk: string }[] = []
  for (let part = 0; ; part++) {
    let reply: { ok?: boolean; part: number; parts: number; chunk: string; error?: string; code?: string }
    try {
      reply = await chrome.runtime.sendNativeMessage(BACKUP_HOST_NAME, { op: 'read', part })
    } catch (error) {
      throw new Error(explainHelperError(String((error as Error).message ?? error)))
    }
    if (!reply?.ok) throw new Error(reply?.code === 'none' ? 'The helper has no backup yet.' : reply?.error ?? 'The helper did not answer')
    parts.push(reply)
    if (part + 1 >= reply.parts) break
  }
  const text = joinParts(parts)
  if (!text) throw new Error('The backup came back incomplete. Try again.')
  return text
}

/** "Coming back?": restore from the backup file, or from the backup helper */
export function RestoreCard({ groups, set, title = 'Coming back? Restore a backup' }: { groups: GroupConfiguration[]; set: SetGroups; title?: string }) {
  const file = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<ApplyResult>()
  const [busy, setBusy] = useState(false)

  const fromFile = async (f: File) => setResult(await applyImportPlan(planImport(await f.text(), groups, 'merge'), set, 'merge', `“${f.name}”`))
  const fromHelper = async () => {
    setResult(undefined)
    // Asked for on this click; given back afterwards unless the restored settings (or the bridge) use it
    const had = await chrome.permissions.contains({ permissions: [NATIVE_PERMISSION] })
    if (!had && !(await chrome.permissions.request({ permissions: [NATIVE_PERMISSION] }))) return
    setBusy(true)
    try {
      setResult(await applyImportPlan(planImport(await readFromHelper(), groups, 'merge'), set, 'merge', 'the backup helper'))
    } catch (error) {
      setResult({ ok: false, text: String((error as Error).message ?? error) })
    } finally {
      setBusy(false)
      const s = await loadSettings()
      if (!had && !(s.backup.enabled && s.backup.toHelper)) await releaseBackupPermissions([NATIVE_PERMISSION])
    }
  }

  return (
    <div class="card restore">
      <b>{title}</b>
      <div class="muted">Removing Gambiarra erases what it keeps in the browser. If you had <b>Automatic backup</b> on, your groups, settings and sessions are in a copy outside it: in your Downloads folder (<code>{BACKUP_FILE}</code>), or kept by the backup helper. A file from Export works too.</div>
      <div class="row wrap">
        <button class="primary" onClick={() => file.current?.click()}><Icon name="download" size={16} /> Choose the backup file</button>
        <button disabled={busy} onClick={() => void fromHelper()}>{busy ? 'Reading…' : 'Restore from the backup helper'}</button>
        <input ref={file} type="file" accept=".json,application/json" hidden aria-label="Backup file" onChange={e => { const f = e.currentTarget.files?.[0]; if (f) void fromFile(f); e.currentTarget.value = '' }} />
      </div>
      {result && <div class={`status ${result.ok ? 'ok' : 'err'}`} role="status">{result.text}</div>}
    </div>
  )
}

function useBackupState() {
  const [state, setState] = useState<BackupState>({ results: {} })
  useEffect(() => {
    const refresh = () => chrome.storage.local.get(BACKUP_STATE_KEY).then(r => setState(normalizeBackupState(r[BACKUP_STATE_KEY])))
    refresh()
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'local' && BACKUP_STATE_KEY in changes && refresh()
    chrome.storage.onChanged.addListener(on)
    return () => chrome.storage.onChanged.removeListener(on)
  }, [])
  return state
}

const when = (at: number) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

/** The automatic backup: on/off, where it writes, what happened last, and "Back up now" */
export function BackupSettings({ settings, update, toggle }: { settings: FeatureSettings; update: Update; toggle: Toggle }) {
  const b = settings.backup
  const state = useBackupState()
  const [missing, setMissing] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const wanted = backupPermissions(b)
    Promise.all(wanted.map(async p => ((await chrome.permissions.contains({ permissions: [p] })) ? [] : [p]))).then(r => setMissing(r.flat()))
  }, [b.enabled, b.toDownloads, b.toHelper, state.at])

  /** A place switched on asks for its permission on this click; switched off, gives it back if nothing else uses it */
  const setTarget = async (key: 'toDownloads' | 'toHelper', on: boolean, input: HTMLInputElement) => {
    const permission = key === 'toDownloads' ? 'downloads' : NATIVE_PERMISSION
    if (on && !(await chrome.permissions.request({ permissions: [permission as chrome.runtime.ManifestPermission] }))) {
      input.checked = false
      return
    }
    await update('backup', { [key]: on })
    if (!on) await releaseBackupPermissions([permission])
  }
  const grant = async () => {
    if (await chrome.permissions.request({ permissions: missing as chrome.runtime.ManifestPermission[] })) setMissing([])
  }
  const now = async () => {
    setBusy(true)
    await ask('backup:now').catch(() => {})
    setBusy(false)
  }
  const result = (target: 'downloads' | 'helper') => {
    const r = state.results[target]
    if (!r) return undefined
    return <span class={r.ok ? 'ok' : 'err'}>{r.ok ? '✓' : '✗'} {when(r.at)}: {r.message}</span>
  }

  return (
    <Section id="import-backup" title="Automatic backup" description="Removing Gambiarra (instead of reloading it) erases everything it keeps in the browser. A copy outside the browser survives that.">
      <Notice kind="warn">{KEEP_DATA_NOTE}</Notice>
      <FeatureRow title="Back up automatically" description="Once a day, when something changed: your groups, every feature's settings, the appearance, the toolbar popup and your saved sessions. Not what assistants may do. Nothing is written while there is nothing to keep, so a fresh install never overwrites a good copy." enabled={b.enabled} onToggle={toggle('backup')}>
        {missing.length > 0 && (
          <Row title="Needs a permission" description="The backup was restored or switched on without the permission to write where you chose.">
            <button class="primary" onClick={() => void grant()}>Allow</button>
          </Row>
        )}
        <Row title="A file in Downloads" description={result('downloads') ?? <>Overwrites <code>{BACKUP_FILE}</code> in your downloads folder. The browser may show it in its downloads for a moment.</>}>
          <Switch label="Back up to a file in Downloads" checked={b.toDownloads} onChange={(on, input) => void setTarget('toDownloads', on, input)} />
        </Row>
        <Row title="The backup helper" description={result('helper') ?? <>Keeps the latest backup and one a day for two weeks in <code>~/.local/share/gambiarra/backups</code>. Needs the helper: <code>make install-host</code> in the Gambiarra folder, once.</>}>
          <Switch label="Back up through the backup helper" checked={b.toHelper} onChange={(on, input) => void setTarget('toHelper', on, input)} />
        </Row>
        <Row title="Back up now" description={state.at ? `Last complete backup: ${when(state.at)}.` : 'No complete backup yet.'}>
          <button disabled={busy || (!b.toDownloads && !b.toHelper)} onClick={() => void now()}>{busy ? 'Backing up…' : 'Back up now'}</button>
        </Row>
      </FeatureRow>
    </Section>
  )
}
