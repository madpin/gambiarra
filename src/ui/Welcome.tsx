/**
 * The welcome tour, for someone who has just installed Gambiarra: what it offers, how each part works
 * (with an example), and a switch for everything so they can try it right there. Nothing is on until they say so.
 */
import { useState } from 'preact/hooks'
import type { FeatureSettings } from '../core/settings'
import type { GroupConfiguration } from '../lib/types'
import { BridgeSetupEmbedded } from './Bridge'
import { RestoreCard } from './Backup'
import { Icon } from './icons'
import { features } from './features'
import { Shortcut } from './Keys'
import { OpenTabSuggestions, Presets } from './GroupTools'
import type { SetGroups } from './Groups'
import type { Update } from './hooks'
import { FeatureRow, PageHeader, Section } from './kit'
import type { Toggle } from './toggles'

const feature = (id: string) => features.find(f => f.id === id)!

export const WELCOME_KEY = 'welcomeSeen'

export function Welcome({ settings, update, toggle, groups, set }: { settings: FeatureSettings; update: Update; toggle: Toggle; groups: GroupConfiguration[]; set: SetGroups }) {
  const [step, setStep] = useState(0)
  const [bridgeOpen, setBridgeOpen] = useState(false)
  // No groups when the tour opens: probably a reinstall, so offer the backup (decided once, so the result stays in view)
  const [offerRestore] = useState(() => !groups.length)
  const row = (id: Parameters<Toggle>[0]) => {
    const f = feature(id)
    return (
      <FeatureRow title={f.title} enabled={settings[id].enabled} onToggle={toggle(id)} description={<>{f.summary}<div class="example">For example: {f.example}</div></>} />
    )
  }
  const finish = () => {
    void chrome.storage.local.set({ [WELCOME_KEY]: true })
    location.hash = '#home'
  }

  const steps: { title: string; body: preact.ComponentChildren }[] = [
    {
      title: 'Welcome to Gambiarra',
      body: (
        <>
          {offerRestore && <RestoreCard groups={groups} set={set} />}
          <p class="lead">Gambiarra is a small set of tools for your browser. This tour takes about two minutes and explains what each tool does, so you can switch on only what you want.</p>
          <ul class="points">
            <li><b>Everything is off until you switch it on.</b> Nothing happens to your tabs before that.</li>
            <li><b>A tool that is off costs nothing.</b> It does not listen, wake the browser or run in the background.</li>
            <li><b>You are always in control.</b> Every tool has its own settings, and you can come back to this tour from the home page.</li>
          </ul>
          <p class="muted">Each kind of tool has its own page: <b>Tab groups</b> (sort tabs into colored groups), <b>Tabs</b> (fewer open tabs, sessions, rules for sites), <b>Search</b> (one box for tools, tabs, bookmarks and history), <b>Page actions</b> (share links, gestures), <b>Bookmarks</b> (tidy them up) and <b>Assistants</b> (let code assistants like Claude Code work with your browser).</p>
        </>
      ),
    },
    {
      title: 'Tab groups: sort tabs by site',
      body: (
        <>
          <p>A <b>group</b> is a color, a name and a list of <b>patterns</b>: the sites that belong to it. When a tab opens or navigates, it lands in the first group whose pattern matches.</p>
          <div class="demo" aria-hidden="true">
            <div class="gcard demo-card" style={{ '--g': '#1a73e8', '--g-on': '#ffffff' }}><b>Work</b><span class="pill"><span class="pill-icon"><Icon name="globe" size={14} /></span><code>github.com</code></span><span class="pill"><span class="pill-icon"><Icon name="asterisk" size={14} /></span><code>*.example.com</code></span></div>
            <span class="demo-arrow">←</span>
            <span class="muted">a tab on github.com goes here</span>
          </div>
          <p class="muted">Patterns can be a site (<code>github.com</code>), a whole domain (<code>*.example.com</code>), an address range (<code>192.168.*</code>) or a regular expression.</p>
          <Section>{row('autoGroup')}{row('groupsFirst')}</Section>
        </>
      ),
    },
    {
      title: 'Start with a few groups',
      body: (
        <>
          <p>You do not have to type everything. Pick a preset, or turn the sites you already have open into groups with one click. You can change all of it later in <b>Tab groups</b>.</p>
          <OpenTabSuggestions groups={groups} set={set} />
          <Presets groups={groups} set={set} open id="tour-presets" />
          <p class="muted">{groups.length ? `You have ${groups.length} ${groups.length === 1 ? 'group' : 'groups'} so far.` : 'No groups yet. That is fine: you can add them any time.'} Coming from Auto-Group Tabs? There is a step for that in a moment.</p>
        </>
      ),
    },
    {
      title: 'Keep the tab strip tidy',
      body: (
        <>
          <p>Optional touches for groups. Try them: they apply right away, and you can switch them off again.</p>
          <Section>{row('collapse')}{row('tabSort')}{row('tabCount')}</Section>
          <p class="muted">Each has options (how long before folding, the sort order, the style of the number) in <b>Tab groups → Behavior</b>.</p>
        </>
      ),
    },
    {
      title: 'Tabs, search and page actions',
      body: (
        <>
          <p>Rules for what a site's pages do when they open, and a shortcut to share a clean link. More in <b>Tabs</b>, <b>Search</b> (the command center) and <b>Page actions</b>.</p>
          <Section>{row('autoClose')}{row('tabRules')}{row('share')}</Section>
          <p class="muted">Switching on the share shortcut asks the browser for permission to copy to your clipboard; auto-close and tab rules only ever act on the sites you list.</p>
        </>
      ),
    },
    {
      title: 'Bookmarks',
      body: (
        <>
          <p>Years of bookmarks pile up: copies, empty folders, pages that no longer exist. The organizer finds them when you open its page, and changes only what you press.</p>
          <Section>{row('bookmarks')}</Section>
          <p class="muted">Switching it on asks for access to your bookmarks. Everything it removes can be put back from its list of removed bookmarks.</p>
        </>
      ),
    },
    {
      title: 'Bring your groups from Auto-Group Tabs',
      body: (
        <>
          <p>Already use Auto-Group Tabs? Your groups can come along. Gambiarra cannot read another extension&apos;s data, so they travel in a file:</p>
          <ol class="points">
            <li>Export from Auto-Group Tabs (the Import page shows exactly where, for your version).</li>
            <li>Drop the file on the Import page, or <b>anywhere</b> in these settings.</li>
            <li>Turn the old one off, so the two do not fight over your tabs.</li>
          </ol>
          <a class="button primary" href="#import">Open Import &amp; export</a>
          <p class="muted">You can finish the tour first: it will be on the home page whenever you need it.</p>
        </>
      ),
    },
    {
      title: 'Assistants (optional)',
      body: (
        <>
          <p>Code assistants such as <b>Claude Code</b> and <b>Codex</b> can work with your browser through the <b>browser bridge</b>: read the article in your active tab without ads, collect its relevant images, list or organize your tabs.</p>
          <ul class="points">
            <li><b>No password and no server.</b> The browser starts a tiny helper only while the bridge is on.</li>
            <li><b>You choose what they may do</b>, one capability at a time. Everything else is refused.</li>
            <li><b>Every request is listed</b> in Activity, with the page it was about.</li>
          </ul>
          {!bridgeOpen ? (
            <div class="row"><button class="primary" onClick={() => setBridgeOpen(true)}>Set it up now…</button><span class="muted">or skip: it is under Assistants whenever you want it</span></div>
          ) : (
            <BridgeSetupEmbedded update={update} onClose={() => setBridgeOpen(false)} />
          )}
        </>
      ),
    },
    {
      title: 'You are all set',
      body: (
        <>
          <p class="lead">{features.filter(f => settings[f.id].enabled).length ? `You switched on ${features.filter(f => settings[f.id].enabled).map(f => f.title).join(', ')}.` : 'Nothing is switched on yet, and that is fine.'}</p>
          <ul class="points">
            <li>The <b>home page</b> shows every tool and whether it is on.</li>
            <li>The <b>toolbar button</b> adds the site you are on to a group in two clicks.</li>
            <li><Shortcut command="open-settings" /> opens these settings from anywhere.</li>
          </ul>
        </>
      ),
    },
  ]
  const last = step === steps.length - 1
  return (
    <>
      <PageHeader icon="sparkles" title="Welcome tour" summary={`Step ${step + 1} of ${steps.length}`} actions={<button onClick={finish}>Skip the tour</button>} />
      <div class="dots" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1} aria-label="Progress">
        {steps.map((s, i) => <button key={s.title} class={`dot-step ${i === step ? 'on' : i < step ? 'done' : ''}`} aria-label={`Step ${i + 1}: ${s.title}`} onClick={() => setStep(i)} />)}
      </div>
      <article class="tour-card">
        <h2>{steps[step].title}</h2>
        {steps[step].body}
      </article>
      <div class="row tour-nav">
        <button disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
        <span class="grow" />
        {last ? <button class="primary" onClick={finish}>Finish</button> : <button class="primary" onClick={() => setStep(step + 1)}>Next</button>}
      </div>
    </>
  )
}
