/**
 * Import & export: the one place to bring groups in (from Auto-Group Tabs, or any exported file) and to take a backup.
 * A file dropped anywhere on the settings lands here.
 */
import { useEffect, useRef, useState } from 'preact/hooks'
import { loadSettings, saveSettings } from '../core/store'
import type { FeatureSettings } from '../core/settings'
import { keepBridge, snapshot } from '../lib/config'
import type { Appearance } from '../lib/themes'
import { exportSteps, originalFlavor, pickOriginal } from '../lib/suggest'
import { type ImportMode, exportFileName, planImport } from '../lib/transfer'
import type { GroupConfiguration } from '../lib/types'
import type { SetGroups } from './Groups'
import { saveAppearance } from './appearance'
import { Icon } from './icons'
import { Choice, PageHeader, Row, Section } from './kit'

export const KEEP_MANAGEMENT_KEY = 'keepManagement'

/** A file dropped on another page waits here until the import page is open */
let queued: File | undefined
const FILE_EVENT = 'gambiarra:file'
export function queueImportFile(file: File) {
  queued = file
  dispatchEvent(new Event(FILE_EVENT))
  location.hash = '#import'
}

function DropZone({ onFile }: { onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div
      class={`dropzone ${over ? 'over' : ''}`}
      onDragOver={e => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={e => {
        e.preventDefault()
        e.stopPropagation()
        setOver(false)
        const file = e.dataTransfer?.files[0]
        if (file) onFile(file)
      }}
    >
      <div class="dropzone-icon" aria-hidden="true"><Icon name="download" size={36} /></div>
      <b>Drop a Gambiarra or Auto-Group Tabs file here</b>
      <div class="muted">or</div>
      <button class="primary" onClick={() => input.current?.click()}>Choose a file…</button>
      <input ref={input} type="file" accept="application/json,.json" aria-label="Configuration file" hidden onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) onFile(f) }} />
      <div class="muted small">Full exports from Gambiarra (groups, settings, appearance) or groups files from Auto-Group Tabs (either version). You can also drop a file anywhere in these settings.</div>
    </div>
  )
}

/** Find the other extension, show where its export is, offer to turn it off afterwards */
function Handover() {
  const supported = (chrome.runtime.getManifest().optional_permissions ?? []).includes('management' as never)
  const [searched, setSearched] = useState(false)
  const [original, setOriginal] = useState<chrome.management.ExtensionInfo>()
  const [message, setMessage] = useState('')
  if (!supported) return null

  // The permission prompt needs the user gesture of this click, so it comes first
  const find = async () => {
    if (!(await chrome.permissions.request({ permissions: ['management'] }))) return setMessage('Without that permission the other extension cannot be found. You can still drop its exported file above.')
    // The browser bridge's "Manage extensions" capability shares this permission: it must not take it away
    await chrome.storage.local.set({ [KEEP_MANAGEMENT_KEY]: true })
    const [self, all] = await Promise.all([chrome.management.getSelf(), chrome.management.getAll()])
    setOriginal(pickOriginal(all, self.id))
    setSearched(true)
    setMessage('')
  }
  const open = () => original && chrome.tabs.create({ url: original.optionsUrl || `chrome-extension://${original.id}/index.html?context=options` })
  const setEnabled = async (enabled: boolean) => {
    if (!original) return
    if (!enabled && !confirm(`Turn off “${original.name}”? Its groups stay saved; you can turn it back on from chrome://extensions.`)) return
    await chrome.management.setEnabled(original.id, enabled)
    setOriginal(await chrome.management.get(original.id))
  }
  const flavor = original ? originalFlavor(original) : 'unknown'

  return (
    <Section id="import-original" title="Coming from Auto-Group Tabs?" description="An extension cannot read another extension's data, so the groups travel in a file. This finds it and tells you exactly where its export is.">
      {!searched && (
        <Row title="Find Auto-Group Tabs" description="Asks to see your installed extensions, only to find, open and (if you choose) turn off that one.">
          <button class="primary" onClick={find}>Find it…</button>
        </Row>
      )}
      {message && <p class="err">{message}</p>}
      {searched && !original && (
        <Row title="It does not seem to be installed" description={<>If you have an exported file, drop it above. Otherwise, in Auto-Group Tabs: {exportSteps.unknown}</>} />
      )}
      {original && (
        <ol class="steps">
          <li>
            <b>Export from {original.name}</b> {original.version} <span class="muted">({original.enabled ? 'on' : 'off'})</span>
            <div class="muted">{exportSteps[flavor]}</div>
            <div><button onClick={open}>Open its page</button></div>
          </li>
          <li>
            <b>Drop the file above</b>
            <div class="muted">Groups with the same name and color are merged, the rest are added.</div>
          </li>
          <li>
            <b>Turn the old one off</b>
            <div class="muted">Two extensions grouping the same tabs fight each other. You can turn it back on any time.</div>
            {original.enabled ? <div><button class="danger" onClick={() => setEnabled(false)}>Turn {original.name} off</button></div> : <div><span class="ok">It is off.</span> <button onClick={() => setEnabled(true)}>Turn it back on</button></div>}
          </li>
        </ol>
      )}
    </Section>
  )
}

export function ImportApp({ groups, set, settings, appearance }: { groups: GroupConfiguration[]; set: SetGroups; settings: FeatureSettings; appearance: Appearance }) {
  const [mode, setMode] = useState<ImportMode>('merge')
  const [result, setResult] = useState<{ ok: boolean; text: string }>()

  const importFile = async (file: File) => {
    const plan = planImport(await file.text(), groups, mode)
    if (!plan.ok) return setResult({ ok: false, text: plan.error })
    set(plan.groups, { immediate: true })
    // The bridge switch stays as it is here: a file must never turn assistants on or off
    if (plan.settings) await saveSettings(keepBridge(plan.settings, await loadSettings()))
    if (plan.appearance) await saveAppearance(plan.appearance)
    const groupsText = mode === 'replace' ? `Replaced your groups with the ${plan.total} from “${file.name}”.` : `Imported ${plan.total} groups from “${file.name}”: ${plan.added} added, ${plan.merged} merged into existing ones.`
    const rest = [plan.settings && 'feature settings', plan.appearance && 'appearance'].filter(Boolean).join(' and ')
    setResult({ ok: true, text: rest ? `${groupsText} Also applied the ${rest}. The browser bridge was left as it is, and features that need a permission may still ask for it.` : groupsText })
  }
  // A file dropped on another page
  useEffect(() => {
    const take = () => {
      const file = queued
      queued = undefined
      if (file) void importFile(file)
    }
    take()
    addEventListener(FILE_EVENT, take)
    return () => removeEventListener(FILE_EVENT, take)
  })

  const exportFile = () => {
    const file = snapshot(chrome.runtime.getManifest().version, settings, groups, appearance)
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }))
    Object.assign(document.createElement('a'), { href: url, download: exportFileName() }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <>
      <PageHeader icon="download" title="Import & export" summary="Bring your groups over, or take a backup of everything: groups, feature settings and appearance." />
      <Section id="import-files" title="Import">
        <Row title="When a group already exists" description={mode === 'merge' ? 'Groups with the same name and color are combined; the rest are added to yours.' : 'Your current groups are removed and replaced by the file.'}>
          <Choice label="Import mode" value={mode} onChange={setMode} options={[{ value: 'merge', label: 'Merge' }, { value: 'replace', label: 'Replace' }]} />
        </Row>
        <DropZone onFile={importFile} />
        <div class={`status ${result?.ok ? 'ok' : 'err'}`} role="status">{result?.text}</div>
        {result?.ok && <a class="button" href="#groups">See your groups →</a>}
      </Section>
      <Handover />
      <Section id="import-export" title="Export" description="Everything you configured, in one file: the groups, every feature's settings and the appearance. Not included: what assistants may do (the browser bridge), which stays on each computer.">
        <Row title={`${groups.length} ${groups.length === 1 ? 'group' : 'groups'}, all settings`} description="Importing the file back, here or on another computer, restores it. Tools that only read a list of groups (Auto-Group Tabs) need the groups alone: import its file, not this one."><button onClick={exportFile}>Download .json</button></Row>
      </Section>
    </>
  )
}
