/**
 * The settings of Duplicate tabs: what counts as the same page (built-in site rules and the user's own), and whether
 * opening a page that is already open switches to it, with what each choice does and costs spelled out.
 */
import { useState } from 'preact/hooks'
import type { FeatureSettings } from '../core/settings'
import { normalizeHosts } from '../lib/closing'
import { type PageRule, type PreventScope, type SameTabChoice, compilePattern, duplicateKey, siteRuleIds, siteRuleInfo } from '../lib/duplicates'
import { Check, Choice, Notice, Row, Switch } from './kit'

type Settings = FeatureSettings['duplicates']
type Patch = (p: Partial<Settings>) => void

const scopeHelp: Record<PreventScope, string> = {
  sites:
    'Only pages of the sites ticked above, your own rules’ sites and the sites you list here. Gambiarra hears only about navigations on those sites (and, for Jira and GitLab, about addresses shaped like theirs on any site, since they can be hosted anywhere), so it costs next to nothing elsewhere. A copy of any other page still opens; the button above still finds it.',
  all:
    'Every web page. Opening anything that is already open in another tab switches to that tab. Gambiarra is woken by every page you open (it looks, decides in a moment and sleeps again): a little more work for the browser. Pages that are meant to be open twice (a search page, a chat, a dashboard per screen) need to be in the exceptions.',
}

const sameTabHelp: Record<SameTabChoice, string> = {
  back:
    'You switch to the open tab, and the tab you were in goes back to the page it showed before, so nothing is lost (its back history stays). A new tab, which has nothing to go back to, is closed.',
  leave:
    'Only new tabs are switched (a link opened in a new tab or window, an address typed into a new tab). A tab that already showed something keeps the second copy, as without this switch. Gambiarra also hears about new tabs being opened, to tell them apart.',
  close:
    'You switch to the open tab and the tab you were in is closed, whatever it showed before. Simplest, but its back history is gone (Reopen closed tab, ⌘⇧T, brings it back).',
}

function PageRules({ rules, onChange }: { rules: PageRule[]; onChange: (rules: PageRule[]) => void }) {
  const patch = (id: string, p: Partial<PageRule>) => onChange(rules.map(r => (r.id === id ? { ...r, ...p } : r)))
  return (
    <>
      {rules.map(rule => (
        <div class="card" key={rule.id}>
          <div class="row wrap">
            <Switch checked={rule.enabled} onChange={enabled => patch(rule.id, { enabled })} label={`Rule for ${rule.host || 'a site'}`} />
            <label class="grow">
              Site (subdomains included)
              <input type="text" aria-label="Site" placeholder="example.com" value={rule.host} onChange={e => patch(rule.id, { host: normalizeHosts(e.currentTarget.value)[0] ?? '' })} />
            </label>
            <button class="icon danger" title="Delete rule" aria-label="Delete rule" onClick={() => onChange(rules.filter(r => r.id !== rule.id))}>✕</button>
          </div>
          <label>
            Address pattern (regular expression; what its ( ) groups capture names the page; an invalid one matches nothing)
            <input type="text" class={compilePattern(rule.pattern) ? '' : 'bad'} placeholder="/tickets/(\d+)" defaultValue={rule.pattern} onChange={e => patch(rule.id, { pattern: e.currentTarget.value })} />
          </label>
        </div>
      ))}
      <div>
        <button onClick={() => onChange([...rules, { id: crypto.randomUUID(), enabled: true, host: '', pattern: '' }])}>Add a rule</button>
      </div>
    </>
  )
}

/** Type an address, see what page it counts as: the quickest way to check a rule */
function KeyTester({ s }: { s: Settings }) {
  const [address, setAddress] = useState('')
  const key = address.trim() ? duplicateKey(address.trim(), s.ignoreHash, s) : undefined
  return (
    <label>
      Try an address
      <input type="url" placeholder="https://docs.google.com/document/d/…/edit?tab=t.0" value={address} onInput={e => setAddress(e.currentTarget.value)} />
      {address.trim() && <span class="muted small">{key ? <>Counts as the page <code>{key}</code></> : 'Not compared (only web pages are).'}</span>}
    </label>
  )
}

export function DuplicateSettings({ s, patch }: { s: Settings; patch: Patch }) {
  const toggleSite = (id: (typeof siteRuleIds)[number], on: boolean) => patch({ sites: siteRuleIds.filter(x => (x === id ? on : s.sites.includes(x))) })
  return (
    <>
      <Row title="Treat #sections of a page as the same page" description="Off is safer: web apps like mail use the part after # for different screens."><Switch label="Ignore the part after #" checked={s.ignoreHash} onChange={ignoreHash => patch({ ignoreHash })} /></Row>
      <Row title="Compare tabs of every window" description="Off: only tabs that share a window."><Switch label="Compare tabs of every window" checked={s.allWindows} onChange={allWindows => patch({ allWindows })} /></Row>

      <Row stacked title="One page, many addresses" description="Some sites show the same thing under different addresses. With these on, those count as one page: for the button, and for switching to the open tab below.">
        {siteRuleIds.map(id => (
          <div key={id}>
            <Check label={siteRuleInfo[id].label} checked={s.sites.includes(id)} onChange={on => toggleSite(id, on)} />
            <div class="muted small" style="margin-left:1.8em">{siteRuleInfo[id].description}</div>
          </div>
        ))}
      </Row>
      <Row stacked title="Your own rules" description="For other sites: on this site, the part of the address the pattern's ( ) groups capture says which page it is. E.g. site tracker.example.com, pattern /tickets/(\d+) makes /tickets/42, /tickets/42/edit and /tickets/42?tab=log one page.">
        <PageRules rules={s.rules} onChange={rules => patch({ rules })} />
        <KeyTester s={s} />
      </Row>

      <Row title="Switch to the tab that is already open" description="When a page opens that another tab already shows, you are taken to that tab instead, so a page is never open twice. Off: copies open as usual and the button closes them. Pinned tabs, tabs an assistant opened, reloads, back and forward, restored windows and “Duplicate tab” are left alone.">
        <Switch label="Switch to the tab that is already open" checked={s.prevent} onChange={prevent => patch({ prevent })} />
      </Row>
      {s.prevent && (
        <>
          <Row stacked title="Which pages">
            <Choice<PreventScope> label="Which pages" value={s.scope} onChange={scope => patch({ scope })} options={[{ value: 'sites', label: 'Sites with a rule, and these' }, { value: 'all', label: 'Every site' }]} />
            <Notice>{scopeHelp[s.scope]}</Notice>
            {s.scope === 'sites' ? (
              <label>
                More sites, compared by their exact address (comma separated, subdomains included)
                <input type="text" aria-label="More sites" placeholder="notion.so, figma.com" value={s.hosts.join(', ')} onChange={e => patch({ hosts: normalizeHosts(e.currentTarget.value) })} />
              </label>
            ) : (
              <label>
                Never on these sites (comma separated, subdomains included)
                <input type="text" aria-label="Exceptions" placeholder="google.com, mail.google.com" value={s.exceptHosts.join(', ')} onChange={e => patch({ exceptHosts: normalizeHosts(e.currentTarget.value) })} />
              </label>
            )}
          </Row>
          <Row stacked title="When the tab you are in goes to a page that is already open" description="A link followed in the same tab, or an address typed in a tab that already showed something.">
            <Choice<SameTabChoice> label="When the tab you are in goes to an open page" value={s.sameTab} onChange={sameTab => patch({ sameTab })} options={[{ value: 'back', label: 'Switch, and send it back' }, { value: 'leave', label: 'Leave it alone' }, { value: 'close', label: 'Switch, and close it' }]} />
            <Notice>{sameTabHelp[s.sameTab]}</Notice>
          </Row>
        </>
      )}
    </>
  )
}
