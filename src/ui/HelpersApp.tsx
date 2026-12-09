import type { CloseRule, FeatureSettings } from '../core/settings'
import { GestureSettings } from './Gestures'
import { linkFormatLabels, linkFormats } from '../lib/links'
import type { Update } from './hooks'
import { Shortcut } from './Keys'
import { Check, Choice, FeatureRow, PageHeader, Row, Section, Switch } from './kit'
import type { Toggle } from './toggles'
import { normalizeHosts } from '../lib/closing'
import { type TabRule, describeTabRule, newTabRule } from '../lib/tab-rules'
import { ask } from './messages'
import { useState } from 'preact/hooks'

const regexValid = (pattern: string) => {
  try {
    new RegExp(pattern)
    return true
  } catch {
    return false
  }
}

function TabRules({ rules, onChange }: { rules: TabRule[]; onChange: (rules: TabRule[]) => void }) {
  const patch = (id: string, p: Partial<TabRule>) => onChange(rules.map(r => (r.id === id ? { ...r, ...p } : r)))
  const [status, setStatus] = useState<{ text: string; error?: boolean }>()
  const applyNow = async () => {
    try {
      const { changed } = await ask<{ changed: number }>('tabRules:applyNow')
      setStatus({ text: changed ? `Changed ${changed} ${changed === 1 ? 'tab' : 'tabs'}.` : 'Every open tab already follows the rules.' })
    } catch (error) {
      setStatus({ text: String((error as Error).message ?? error), error: true })
    }
  }
  return (
    <>
      {rules.map(rule => (
        <div class="card" key={rule.id}>
          <div class="row wrap">
            <Switch checked={rule.enabled} onChange={enabled => patch(rule.id, { enabled })} label={`Rule ${rule.name}`} />
            <input class="grow" type="text" aria-label="Rule name" value={rule.name} onInput={e => patch(rule.id, { name: e.currentTarget.value })} />
            <button class="icon danger" title="Delete rule" aria-label="Delete rule" onClick={() => onChange(rules.filter(r => r.id !== rule.id))}>✕</button>
          </div>
          <div class="sub" style="margin-left:0">
            <label>
              Sites (comma separated, subdomains included)
              <input type="text" aria-label="Sites" value={rule.hosts.join(', ')} onChange={e => {
                const hosts = normalizeHosts(e.currentTarget.value)
                if (hosts.length) patch(rule.id, { hosts })
              }} />
            </label>
            <label>
              Only when the path matches (regular expression, optional; an invalid one matches nothing)
              <input type="text" class={regexValid(rule.pathRegex) ? '' : 'bad'} defaultValue={rule.pathRegex} onChange={e => patch(rule.id, { pathRegex: e.currentTarget.value })} />
            </label>
            <div class="row wrap">
              <Check label="Pin it" checked={rule.pin} onChange={pin => patch(rule.id, { pin })} />
              <Check label="Mute it" checked={rule.mute} onChange={mute => patch(rule.id, { mute })} />
              <Check label="Move it to a window of its own" checked={rule.ownWindow} onChange={ownWindow => patch(rule.id, { ownWindow })} />
            </div>
            <span class="muted small">When a page of {rule.hosts.join(', ')} opens: {describeTabRule(rule)}.</span>
          </div>
        </div>
      ))}
      <div class="row wrap">
        <button onClick={() => onChange([...rules, newTabRule()])}>Add rule</button>
        <button disabled={!rules.length} onClick={applyNow} title="Rules apply to pages that open from now on. This applies them to the tabs that are open too.">Apply to open tabs now</button>
        {status && <span class={`small ${status.error ? 'err' : 'muted'}`} role="status">{status.text}</span>}
      </div>
    </>
  )
}

function CloseRules({ rules, onChange }: { rules: CloseRule[]; onChange: (rules: CloseRule[]) => void }) {
  const patch = (id: string, p: Partial<CloseRule>) => onChange(rules.map(r => (r.id === id ? { ...r, ...p } : r)))
  return (
    <>
      {rules.map(rule => {
        let regexOk = true
        try {
          new RegExp(rule.pathRegex)
        } catch {
          regexOk = false
        }
        return (
          <div class="card" key={rule.id}>
            <div class="row wrap">
              <Switch checked={rule.enabled} onChange={enabled => patch(rule.id, { enabled })} label={`Rule ${rule.name}`} />
              <input class="grow" type="text" aria-label="Rule name" value={rule.name} onInput={e => patch(rule.id, { name: e.currentTarget.value })} />
              <button class="icon danger" title="Delete rule" aria-label="Delete rule" onClick={() => onChange(rules.filter(r => r.id !== rule.id))}>
                ✕
              </button>
            </div>
            <div class="sub" style="margin-left:0">
              <label>
                Sites (comma separated, subdomains included)
                <input type="text" value={rule.hosts.join(', ')} onChange={e => {
                  const hosts = e.currentTarget.value.split(/[\s,]+/).map(h => h.trim().toLowerCase().replace(/^\*?\./, '')).filter(Boolean)
                  if (hosts.length) patch(rule.id, { hosts })
                }} />
              </label>
              <label>
                Only when the path matches (regular expression, optional; an invalid one matches nothing)
                <input type="text" class={regexOk ? '' : 'bad'} defaultValue={rule.pathRegex} onChange={e => patch(rule.id, { pathRegex: e.currentTarget.value })} />
              </label>
              <label class="check">
                Close after
                <input type="number" min="0" max="3600" style="width:5em" value={rule.delaySeconds}
                  onChange={e => patch(rule.id, { delaySeconds: Math.min(3600, Math.max(0, Number(e.currentTarget.value) || 0)) })} />
                seconds
              </label>
            </div>
          </div>
        )
      })}
      <div>
        <button onClick={() => onChange([...rules, { id: crypto.randomUUID(), name: 'New rule', enabled: true, hosts: ['example.com'], pathRegex: '', delaySeconds: 10 }])}>
          Add rule
        </button>
      </div>
    </>
  )
}



/** Needs a content script on every page: Firefox builds do not offer optional host access */
const gesturesSupported = !!chrome.runtime.getManifest().optional_host_permissions?.length

export function HelpersApp({ settings: s, update, toggle }: { settings: FeatureSettings; update: Update; toggle: Toggle }) {
  return (
    <>
      <PageHeader icon="sliders" title="Page helpers" summary="Small helpers for single pages. Each one is off until you switch it on." />
      <Section id="helpers-pages" title="Pages" description="Things that happen to pages by themselves.">
        <FeatureRow title="Auto-close pages" description="Closes pages that have done their job, like the “Launching Zoom…” tab, after a delay you choose." enabled={s.autoClose.enabled} onToggle={toggle('autoClose')}>
          <CloseRules rules={s.autoClose.rules} onChange={rules => update('autoClose', { rules })} />
        </FeatureRow>
        <FeatureRow title="Tab rules" description="When a page of a site opens: pin it, mute it, or move it to a window of its own. Each rule acts once per tab, so a tab you unpin stays unpinned. Only pages that open from now on, unless you press “Apply to open tabs now”. If auto-group also sends the site to its own window, the two will disagree: use one of them." enabled={s.tabRules.enabled} onToggle={toggle('tabRules')}>
          <TabRules rules={s.tabRules.rules} onChange={rules => update('tabRules', { rules })} />
        </FeatureRow>
      </Section>
      <Section id="helpers-sharing" title="Sharing" description="Getting a page to someone else.">
        <FeatureRow title="Share page shortcut" description={<>Copies a clean link to the current page: <Shortcut command="share-page" /> <span class="muted">(change it in the browser’s shortcut settings)</span></>} enabled={s.share.enabled} onToggle={toggle('share')}>
          <Row title="Remove tracking parameters" description="utm_*, fbclid, gclid and friends"><Switch label="Remove tracking parameters" checked={s.share.stripTracking} onChange={stripTracking => update('share', { stripTracking })} /></Row>
          <Row title="Copy as" description="What lands in your clipboard, from the shortcut, the popup and the “Copy link” gestures">
            <Choice label="Copy as" value={s.share.format} onChange={format => update('share', { format })} options={linkFormats.map(value => ({ value, label: linkFormatLabels[value] }))} />
          </Row>
        </FeatureRow>
      </Section>
      {gesturesSupported && (
        <Section id="helpers-gestures" title="Gestures" description="Act on a page without reaching for the toolbar.">
          <FeatureRow title="Compass gestures" description="Double-click an empty part of a page and a compass appears. Move the mouse toward a direction to run its action. Escape or a click closes it. Hold ⌥ Option while double-clicking to open it over text or a picture too. Asks for access to all sites, to show the compass on any page." enabled={s.gestures.enabled} onToggle={toggle('gestures')}>
            <p class="muted small gesture-note">It stays away from fields, links and buttons, and from apps that use double-click themselves (documents, spreadsheets, maps). The browser lets no extension run on its own pages, the Chrome Web Store, the PDF viewer or the new tab page, so it never appears there. Pages that were open before an update get it again by themselves.</p>
            <GestureSettings value={s.gestures.actions} onChange={actions => update('gestures', { actions })} />
          </FeatureRow>
        </Section>
      )}
    </>
  )
}
