/**
 * Browser bridge: the card in the feature list, its set-up wizard, the
 * capability editor and the activity log.
 *
 * The wizard runs on demand, the first time the bridge is switched on (or when
 * the user pairs again). Nothing is requested at install time.
 */
import { useEffect, useState } from 'preact/hooks'
import { KEEP_MANAGEMENT_KEY } from './ImportApp'
import { Check, Choice, Notice, Row, Switch } from './kit'
import { RecipesCard } from './Recipes'
import type { FeatureSettings } from '../core/settings'
import { loadSettings } from '../core/store'
import { BRIDGE_KEY, BRIDGE_LINK_KEY, BRIDGE_LOG_KEY, clearBridgeLog, loadBridgeConfig, loadBridgeLink, loadBridgeLog, saveBridgeConfig } from '../features/bridge/store'
import {
  type BridgeConfig,
  type BridgeLink,
  type CapabilityId,
  type LogEntry,
  NATIVE_PERMISSION,
  availableCapabilities,
  capabilities,
  capabilityById,
  clientKey,
  defaultBridgeConfig,
  explainLinkError,
  MAX_CLIENT_RULES,
  knownClients,
  ownRule,
  ruleName,
  permissionsFor,
} from '../lib/bridge'

type Update = <K extends keyof FeatureSettings>(key: K, patch: Partial<FeatureSettings[K]>) => Promise<void>

function useLocal<T>(load: () => Promise<T>, keys: string[]) {
  const [value, setValue] = useState<T>()
  useEffect(() => {
    const refresh = () => load().then(setValue)
    refresh()
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && keys.some(k => k in changes)) refresh()
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])
  return value
}

const manifestPermissions = () => chrome.runtime.getManifest().permissions ?? []
const riskLabel = { low: 'low risk', medium: 'sees personal data', high: 'sensitive' } as const

/** Asks for what the chosen capabilities need. Must be the first thing a click handler does (user gesture). */
function requestAccess(ids: CapabilityId[]) {
  const { permissions, origins } = permissionsFor(ids)
  // The helper itself needs nativeMessaging, whatever the capabilities
  return chrome.permissions.request({ permissions: [...permissions, NATIVE_PERMISSION] as chrome.runtime.ManifestPermission[], origins })
}

async function releaseAccess(removed: CapabilityId[], kept: CapabilityId[]) {
  const keep = permissionsFor(kept)
  const drop = permissionsFor(removed)
  // The hand-over from Auto-Group Tabs asked for `management` too: it keeps needing it
  if ((await chrome.storage.local.get(KEEP_MANAGEMENT_KEY))[KEEP_MANAGEMENT_KEY]) keep.permissions.push('management')
  const permissions = [...drop.permissions, ...(kept.length ? [] : [NATIVE_PERMISSION])].filter(p => !keep.permissions.includes(p))
  const settings = await loadSettings()
  // The compass gestures keep needing access to all sites, and the bookmarks organizer the bookmarks
  if (settings.gestures.enabled) keep.origins.push('<all_urls>')
  if (settings.bookmarks.enabled) keep.permissions.push('bookmarks')
  // The command center searches bookmarks and history, and the web
  if (settings.commandCenter.enabled) keep.permissions.push('bookmarks', 'history', 'search')
  // The automatic backup writes a file, and talks to its own helper
  if (settings.backup.enabled && settings.backup.toDownloads) keep.permissions.push('downloads')
  if (settings.backup.enabled && settings.backup.toHelper) keep.permissions.push(NATIVE_PERMISSION)
  const origins = drop.origins.filter(o => !keep.origins.includes(o))
  if (permissions.length || origins.length) await chrome.permissions.remove({ permissions: permissions as chrome.runtime.ManifestPermission[], origins }).catch(() => {})
}

function CapabilityList({ chosen, onChange, disabled }: { chosen: CapabilityId[]; onChange: (id: CapabilityId, on: boolean, input: HTMLInputElement) => void; disabled?: boolean }) {
  const available = availableCapabilities(manifestPermissions()).map(c => c.id)
  return (
    <div style="display:grid;gap:6px">
      {capabilities.map(c => {
        const unavailable = !available.includes(c.id)
        return (
          <label class="check" style="align-items:flex-start" key={c.id}>
            <input type="checkbox" disabled={disabled || unavailable} checked={chosen.includes(c.id)} onChange={e => onChange(c.id, e.currentTarget.checked, e.currentTarget)} />
            <span>
              <strong>{c.title}</strong> <span class={c.risk === 'low' ? 'muted' : 'err'}>({riskLabel[c.risk]})</span>
              <br />
              <span class="muted">{c.description}</span>
              {unavailable && <><br /><span class="err">Not in this build. Build with <code>make build-full</code> and load that one.</span></>}
            </span>
          </label>
        )
      })}
    </div>
  )
}

function Code({ children }: { children: string }) {
  return (
    <div class="row">
      <code class="grow codeblock">{children}</code>
      <button onClick={() => navigator.clipboard.writeText(children)}>Copy</button>
    </div>
  )
}

function useLink() {
  const link = useSession<BridgeLink | undefined>(loadBridgeLink, BRIDGE_LINK_KEY)
  return link
}

function useSession<T>(load: () => Promise<T>, key: string) {
  const [value, setValue] = useState<T>()
  useEffect(() => {
    const refresh = () => load().then(setValue)
    refresh()
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && key in changes) refresh()
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])
  return value
}

/** Is the helper reachable? Shows what to do when it is not. */
export function LinkStatus({ enabled }: { enabled: boolean }) {
  const link = useLink()
  if (!enabled) return <span class="muted">Off</span>
  if (!link) return <span class="muted">Connecting…</span>
  if (link.state === 'connected') return <span class="ok">Connected: assistants can reach this browser</span>
  return (
    <span class="err">
      Not connected. {explainLinkError(link.error)}
    </span>
  )
}

/** The wizard for connecting assistants: what it is, install the helper once, choose capabilities, allow */
export function BridgeSetup({ onClose, update, initial, embedded }: { onClose: () => void; update: Update; initial: BridgeConfig; embedded?: boolean }) {
  const [step, setStep] = useState(0)
  const [chosen, setChosen] = useState<CapabilityId[]>(initial.capabilities)
  const [message, setMessage] = useState('')
  const [finished, setFinished] = useState(false)
  const link = useLink()

  // Runs on click: the permission prompt needs the user gesture, so it comes first
  const finish = async () => {
    const granted = await requestAccess(chosen)
    if (!granted) return setMessage('The browser did not grant the permissions, so nothing was turned on. Untick what you do not need, or try again.')
    await saveBridgeConfig({ ...initial, setUp: true, capabilities: chosen })
    await update('bridge', { enabled: true })
    setFinished(true)
  }

  const steps = ['What it is', 'Install the helper', 'Capabilities', 'Turn on']
  return (
    <section class="card wizard" aria-label="Browser bridge set-up">
      <div class="row">
        <div class="grow feature-title">Connect assistants · step {step + 1} of {steps.length}: {steps[step]}</div>
        <button onClick={onClose}>{finished ? 'Close' : 'Cancel'}</button>
      </div>
      <div class="sub" style="margin-left:0">
        {step === 0 && (
          <>
            <p>
              The bridge lets a code assistant on this computer (Claude Code, Codex, …) work with this browser: list and open tabs, read a page without
              its ads, find a page&apos;s images, and more, depending on what you allow.
            </p>
            <ul>
              <li><strong>No password and no server.</strong> The browser starts a tiny helper while the bridge is on and stops it when you switch it off. Nothing runs when it is off, and you never start anything yourself.</li>
              <li><strong>You choose what it may do.</strong> Anything else is refused, and every request is logged in <em>Activity</em>.</li>
              <li>Only this extension can start the helper, and only your own user can talk to it.</li>
            </ul>
            <div><button class="primary" onClick={() => setStep(1)}>Next</button></div>
          </>
        )}
        {step === 1 && (
          <>
            <p>One time only, in a terminal in the Gambiarra folder, let your browser know about the helper:</p>
            <Code>make install-host</Code>
            <p class="muted">It writes a small file for each Chromium browser it finds (Chrome, Brave, Edge, …). You can remove it again with <code>gambiarra uninstall-host</code>.</p>
            <div class="row"><button onClick={() => setStep(0)}>Back</button><button class="primary" onClick={() => setStep(2)}>Done, next</button></div>
          </>
        )}
        {step === 2 && (
          <>
            <p>What may an assistant do? Start small; you can change this any time. Anything else is refused.</p>
            <CapabilityList chosen={chosen} onChange={(id, on) => setChosen(on ? [...chosen, id] : chosen.filter(c => c !== id))} />
            <div class="row"><button onClick={() => setStep(1)}>Back</button><button class="primary" onClick={() => setStep(3)}>Next</button></div>
          </>
        )}
        {step === 3 && (
          <>
            {!finished ? (
              <>
                <p>
                  Ready: {chosen.length ? chosen.map(id => capabilityById(id)?.title).join(', ') : 'no capability (it will only answer pings)'}.
                  The browser will ask you to allow the helper{chosen.length ? ' and the extra permissions' : ''}.
                </p>
                <div class="row"><button onClick={() => setStep(2)}>Back</button><button class="primary" onClick={finish}>Allow and turn on</button></div>
                {message && <div class="err">{message}</div>}
              </>
            ) : (
              <>
                <p class="status" role="status"><LinkStatus enabled /></p>
                <p>Last step: teach your assistants how to use it.</p>
                <Code>make skills</Code>
                <p class="muted">That installs the <code>gambiarra-browser</code> skill for Claude Code and Codex. Then ask one of them to “list my open tabs”.</p>
                {embedded && <div><button class="primary" onClick={onClose}>Continue</button></div>}
              </>
            )}
          </>
        )}
      </div>
    </section>
  )
}

const outcomeLabel = { ok: 'done', error: 'failed', refused: 'refused' } as const

/** What assistants did. Always available, also while the bridge is off: the history stays. */
export function ActivityPanel() {
  const log = useLocal<LogEntry[]>(loadBridgeLog, [BRIDGE_LOG_KEY])
  const [only, setOnly] = useState<'all' | 'refused'>('all')
  if (!log) return null
  const shown = [...log].reverse().filter(e => only === 'all' || e.outcome !== 'ok')
  return (
    <>
      <div class="toolbar">
        <label class="check">
          Show
          <select value={only} onChange={e => setOnly(e.currentTarget.value as 'all' | 'refused')}>
            <option value="all">everything</option>
            <option value="refused">refusals and failures only</option>
          </select>
        </label>
        <span class="grow" />
        <button onClick={() => clearBridgeLog()} disabled={!log.length}>Clear</button>
      </div>
      {shown.length ? (
        <div class="card logwrap">
          <table class="log">
            <thead>
              <tr><th>When</th><th>Who</th><th>What</th><th>Result</th></tr>
            </thead>
            <tbody>
              {shown.map(e => (
                <tr class={e.outcome === 'ok' ? '' : 'err'}>
                  <td class="nowrap">{new Date(e.time).toLocaleString([], { dateStyle: 'short', timeStyle: 'medium' })}</td>
                  <td>{e.client}</td>
                  <td>
                    <code>{e.path}</code>
                    {e.target && <div class="target">on {e.target}</div>}
                    <div class="muted args">{e.args}{e.confirm === 'browser' ? ' · you confirmed it in the browser' : e.confirm ? ' · confirmed' : ''}</div>
                  </td>
                  <td>{outcomeLabel[e.outcome]}{e.error ? `: ${e.error}` : ''} <span class="muted">{e.ms} ms</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div class="card empty">
          <b>{log.length ? 'Nothing matches.' : 'No assistant has done anything yet.'}</b>
          <div class="muted">The last 300 calls are kept on this device. A full log is in <code>~/.local/state/gambiarra/bridge.log</code> (<code>make bridge-log</code>).</div>
        </div>
      )}
    </>
  )
}

/** Checkboxes for the capabilities ticked globally: a rule can only narrow them */
function RuleChecks({ ticked, rule, onChange }: { ticked: CapabilityId[]; rule: CapabilityId[]; onChange: (rule: CapabilityId[]) => void }) {
  return (
    <div class="row wrap" style="margin-top:6px">
      {ticked.map(id => (
        <Check key={id} label={capabilityById(id)?.title ?? id} checked={rule.includes(id)} onChange={on => onChange(on ? [...rule, id] : rule.filter(c => c !== id))} />
      ))}
    </div>
  )
}

/**
 * Limits per assistant: each client name can be kept to some of the capabilities ticked above, and so can every
 * client without a rule of its own. Names are what the programs say they are, so this guards against mistakes only.
 */
function PerAssistantCard({ config }: { config: BridgeConfig }) {
  const log = useLocal<LogEntry[]>(loadBridgeLog, [BRIDGE_LOG_KEY])
  const [name, setName] = useState('')
  const ticked = config.capabilities
  const names = knownClients(config, log ?? [])
  const setRule = (client: string, rule: CapabilityId[] | undefined) => {
    const clients = { ...config.clients }
    if (rule) clients[client] = rule
    else delete clients[client]
    return saveBridgeConfig({ ...config, clients })
  }
  const add = () => {
    const key = clientKey(name.trim())
    if (!ruleName(key)) return
    setName('')
    // A new rule starts with everything ticked above, so adding it changes nothing until something is unticked
    if (!ownRule(config.clients, key) && Object.keys(config.clients).length < MAX_CLIENT_RULES) void setRule(key, [...ticked])
  }
  const others = config.otherClients
  return (
    <div class="card">
      <b>Per assistant</b>
      <div class="muted" style="margin-bottom:8px">
        Keep an assistant to what it needs: each one can use only some of what is ticked above, never more. Assistants are known by the name they send with{' '}
        <code>--client</code> (or <code>GAMBIARRA_CLIENT</code>); the ones that already did something are listed here. A refusal tells the assistant you limited it.
      </div>
      <Notice kind="warn">
        Names are chosen by the programs themselves, so these limits guard against mistakes and keep each assistant to what it needs. They are not a lock
        against a program that lies about its name: the ticks above are.
      </Notice>
      {!ticked.length ? (
        <p class="muted">Tick something above first.</p>
      ) : (
        <div style="display:grid;gap:12px;margin-top:10px">
          {names.map(client => {
            const rule = ownRule(config.clients, client)
            return (
              <div role="group" aria-label={`Limits for ${client}`} key={client}>
                <div class="row wrap">
                  <strong class="grow">{client}</strong>
                  <Choice
                    label={`What ${client} may do`}
                    value={rule ? 'only' : 'default'}
                    options={[{ value: 'default', label: 'Same as other assistants' }, { value: 'only', label: 'Only these' }]}
                    onChange={v => void setRule(client, v === 'only' ? rule ?? [...ticked] : undefined)}
                  />
                </div>
                {rule && <RuleChecks ticked={ticked} rule={rule} onChange={next => void setRule(client, next)} />}
              </div>
            )
          })}
          <div role="group" aria-label="Limits for other assistants">
            <div class="row wrap">
              <strong class="grow">Other assistants</strong>
              <Choice
                label="What other assistants may do"
                value={others === 'all' ? 'all' : 'only'}
                options={[{ value: 'all', label: 'Everything ticked above' }, { value: 'only', label: 'Only these' }]}
                onChange={v => void saveBridgeConfig({ ...config, otherClients: v === 'all' ? 'all' : others === 'all' ? [...ticked] : others })}
              />
            </div>
            <div class="muted">
              {others === 'all' ? 'Every assistant without a rule of its own gets what is ticked above, including what you tick later.' : 'A capability you tick above later is not added here by itself.'}
            </div>
            {others !== 'all' && <RuleChecks ticked={ticked} rule={others} onChange={next => void saveBridgeConfig({ ...config, otherClients: next })} />}
          </div>
          <form class="row" onSubmit={e => (e.preventDefault(), add())}>
            <input type="text" aria-label="Assistant name" placeholder="claude-code" value={name} onInput={e => setName(e.currentTarget.value)} />
            <button type="submit" disabled={!ruleName(clientKey(name.trim()))}>Add a rule</button>
          </form>
        </div>
      )}
    </div>
  )
}

/** The on/off switch of the bridge: turning it on for the first time starts the wizard instead */
export function useBridgeToggle(update: Update) {
  const config = useLocal(loadBridgeConfig, [BRIDGE_KEY])
  return (on: boolean, input: HTMLInputElement) => {
    if (on && !config?.setUp) {
      input.checked = false
      location.hash = '#bridge?setup'
    } else void update('bridge', { enabled: on })
  }
}

/** The wizard on its own, for the welcome tour */
export function BridgeSetupEmbedded({ update, onClose }: { update: Update; onClose: () => void }) {
  const config = useLocal(loadBridgeConfig, [BRIDGE_KEY])
  return config ? <BridgeSetup initial={config} update={update} onClose={onClose} embedded /> : null
}

export function BridgePanel({ settings, update, setup }: { settings: FeatureSettings; update: Update; setup: boolean }) {
  const config = useLocal(loadBridgeConfig, [BRIDGE_KEY])
  const [wizard, setWizard] = useState(setup)
  useEffect(() => void (setup && setWizard(true)), [setup])
  const enabled = settings.bridge.enabled
  if (!config) return null

  const close = () => {
    setWizard(false)
    if (location.hash.includes('?setup')) location.hash = '#bridge'
  }
  const setCapability = async (id: CapabilityId, on: boolean, input: HTMLInputElement) => {
    // The prompt comes first: it needs the user gesture of this click
    if (on && !(await requestAccess([id]))) {
      input.checked = false
      return
    }
    const next = on ? [...config.capabilities, id] : config.capabilities.filter(c => c !== id)
    await saveBridgeConfig({ ...config, capabilities: next })
    if (!on) await releaseAccess([id], next)
  }
  const forget = async () => {
    await update('bridge', { enabled: false })
    await releaseAccess(config.capabilities, [])
    await saveBridgeConfig(defaultBridgeConfig())
  }

  return (
    <>
      {wizard && <BridgeSetup initial={config} update={update} onClose={close} />}
      {!config.setUp && !wizard && (
        <div class="card empty">
          <b>Not set up on this computer.</b>
          <div class="muted">A short wizard installs a small helper (one command, no password) and lets you choose what assistants may do.</div>
          <div><button class="primary" onClick={() => setWizard(true)}>Set up…</button></div>
        </div>
      )}
      {config.setUp && !wizard && (
        <>
          <div class="card">
            <b>Connection</b>
            <div class="status"><LinkStatus enabled={enabled} /></div>
            <div class="row" style="margin-top:8px">
              <button onClick={() => setWizard(true)}>Run the set-up again…</button>
              <button class="danger" onClick={forget}>Turn off and forget</button>
            </div>
          </div>
          <div class="card">
            <b>What assistants may do</b>
            <div class="muted" style="margin-bottom:10px">Anything not ticked is refused. Changes apply at once.</div>
            <CapabilityList chosen={config.capabilities} onChange={setCapability} />
          </div>
          <PerAssistantCard config={config} />
          <div class="card">
            <Row
              title="Confirm destructive calls in the browser, not in the terminal"
              description={
                <>
                  Closing tabs, deleting bookmarks or history, recipes that close tabs: instead of trusting the assistant to have asked you, a small Gambiarra window
                  asks you, and shows what would be closed or deleted. Closing it, or not answering in time, is a no. An assistant can always ask for this
                  window itself (<code>--ask</code>); with this on, its <code>--confirm</code> is not enough. Closing only tabs an assistant opened itself never
                  asks. Assistants cannot change this setting.
                </>
              }
            >
              <Switch label="Confirm destructive calls in the browser" checked={config.confirmInBrowser} onChange={on => void saveBridgeConfig({ ...config, confirmInBrowser: on })} />
            </Row>
          </div>
          <div class="card">
            <Row
              title="Put tabs opened by assistants in an “Assistant” group"
              description={
                <>
                  Tabs an assistant opens and leaves open go into a grey tab group called Assistant in their window, so you can tell them apart and close them
                  together. Auto-group may still move one into a group of yours when its address matches. Whether this is on or off, an assistant may close
                  the tabs it opened itself without asking you; closing any tab you opened still needs your yes. Assistants cannot change this setting.
                </>
              }
            >
              <Switch label="Put tabs opened by assistants in an Assistant group" checked={config.groupAssistantTabs} onChange={on => void saveBridgeConfig({ ...config, groupAssistantTabs: on })} />
            </Row>
          </div>
          <RecipesCard config={config} running={config.capabilities.includes('recipes')} />
        </>
      )}
    </>
  )
}
