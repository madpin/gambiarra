/** "Tell me about new versions" in the pages: its switch and status, and the update waiting, wherever it is shown */
import { useEffect, useState } from 'preact/hooks'
import type { FeatureSettings } from '../core/settings'
import { RELEASES_PAGE, UPDATE_KEY, type UpdateState, availableUpdate, normalizeUpdateState } from '../lib/updates'
import { Icon } from './icons'
import { FeatureRow, Row, Section } from './kit'
import { ask } from './messages'
import type { Toggle } from './toggles'

const version = () => chrome.runtime.getManifest().version

/** What the last check found, kept current while the page is open */
export function useUpdateState() {
  const [state, setState] = useState<UpdateState>()
  useEffect(() => {
    const refresh = () => chrome.storage.local.get(UPDATE_KEY).then(r => setState(normalizeUpdateState(r[UPDATE_KEY])))
    refresh()
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'local' && UPDATE_KEY in changes && refresh()
    chrome.storage.onChanged.addListener(on)
    return () => chrome.storage.onChanged.removeListener(on)
  }, [])
  return { state, update: availableUpdate(state, version()) }
}

const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** On Home, while an update is waiting */
export function UpdateBanner({ update }: { update: NonNullable<UpdateState['latest']> }) {
  return (
    <div class="update-banner" role="status">
      <Icon name="download" size={20} />
      <span class="grow"><b>Version {update.version} is available.</b> You have {version()}.</span>
      <a class="button primary" href={update.download ?? update.url} target="_blank" rel="noreferrer">Download</a>
      <a class="button" href={update.url} target="_blank" rel="noreferrer">Release notes</a>
    </div>
  )
}

/** The switch, what the last check said, and how to install an update (on the What's new page) */
export function UpdateSettings({ settings, toggle }: { settings: FeatureSettings; toggle: Toggle }) {
  const { state, update } = useUpdateState()
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const on = settings.updateCheck.enabled
  const check = async () => {
    setChecking(true)
    setError('')
    try {
      await ask('updateCheck:check')
    } catch (e) {
      setError(String((e as Error).message ?? e))
    }
    setChecking(false)
  }
  return (
    <Section id="updates" title="New versions" description="Gambiarra is installed from a download, so the browser cannot update it by itself.">
      <FeatureRow
        title="Tell me about new versions"
        enabled={on}
        onToggle={toggle('updateCheck')}
        description="Once a day, asks GitHub for the latest release, and shows a notification when there is a newer one. Nothing about you is sent: it is the same request as opening the releases page."
      >
        <Row title={update ? `Version ${update.version} is available` : 'Status'} description={
          state ? (
            <>
              {update ? <>You have {version()}.</> : state.latest ? <>You have the latest version, {version()}.</> : null}
              {state.error && <> Last check: {state.error}.</>} Checked {when(state.checkedAt)}.
            </>
          ) : 'Not checked yet.'
        }>
          <div class="row">
            {update && <a class="button primary" href={update.download ?? update.url} target="_blank" rel="noreferrer"><Icon name="download" size={16} /> Download</a>}
            <button onClick={check} disabled={checking}>{checking ? 'Checking…' : 'Check now'}</button>
          </div>
        </Row>
        {update && (
          <Row stacked title="To install it" description={<>
            Unzip the download over the folder you loaded Gambiarra from, then press the reload arrow on its card in <code>chrome://extensions</code>.
            Your settings stay. Built from source? <code>git pull</code> and <code>make update</code>.
          </>} />
        )}
        <Row stacked title="Never Remove it to update" description={<>Removing Gambiarra on <code>chrome://extensions</code> erases its groups, settings and sessions: the browser deletes an extension's data with it. Replace the files and reload instead. To be safe anyway, switch on <a href="#import">Automatic backup</a>.</>} />
        {error && <div class="err small" role="status">{error}</div>}
      </FeatureRow>
      {!on && <p class="muted small">Or look at the <a href={RELEASES_PAGE} target="_blank" rel="noreferrer">releases page</a> now and then.</p>}
    </Section>
  )
}
