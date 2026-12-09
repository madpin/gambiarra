import type { FeatureSettings } from '../core/settings'
import { apps, extension, features } from './features'
import { Icon } from './icons'
import { Shortcut } from './Keys'
import { FeatureRow, Section } from './kit'
import type { Toggle } from './toggles'
import { UpdateBanner } from './updates'
import type { UpdateState } from '../lib/updates'

/** The portal: what Gambiarra offers, and every feature in expandable groups with its own switch */
export function Home({ settings, toured, toggle, whatsNew, update }: { settings: FeatureSettings; toured: boolean; toggle: Toggle; whatsNew: boolean; update?: UpdateState['latest'] }) {
  const version = chrome.runtime.getManifest().version
  const on = features.filter(f => settings[f.id].enabled).length
  return (
    <>
      {update && <UpdateBanner update={update} />}
      {whatsNew && (
        <div class="update-banner" role="status">
          <Icon name="history" size={20} />
          <span class="grow"><b>Updated to version {version}.</b> See what changed.</span>
          <a class="button primary" href="#changelog">What's new</a>
        </div>
      )}
      <section class="hero">
        <div class="hero-text">
          <h1>Gambiarra</h1>
          <p class="lead">Small tools for your browser, in one place. Every tool is off until you switch it on, and one that is off costs nothing: no listeners, no timers, no background work.</p>
          <div class="row wrap">
            <a class={`button ${toured ? '' : 'primary'}`} href="#welcome"><Icon name="sparkles" size={18} /> {toured ? 'Take the tour again' : 'Take the welcome tour'}</a>
            <span class="muted">{on} of {features.length} features on · version {version}</span>
          </div>
        </div>
      </section>

      <div class="apps">
        {apps.map(app => (
          <a class="app-card" key={app.id} href={`#${app.id}`}>
            <span class="icon-big" aria-hidden="true"><Icon name={app.icon} size={24} /></span>
            <div class="app-card-title">{app.title}</div>
            <div class="muted">{app.summary}</div>
            <span class="more">Open <Icon name="chevron-right" size={16} /></span>
          </a>
        ))}
      </div>

      <h2 class="home-h">All features</h2>
      {[...apps, extension].filter(app => features.some(f => f.app === app.id)).map(app => {
        const mine = features.filter(f => f.app === app.id)
        return (
          <Section key={app.id} id={`home-${app.id}`} title={app.title} description={`${mine.filter(f => settings[f.id].enabled).length} of ${mine.length} on`}>
            {mine.map(f => (
              <FeatureRow key={f.id} title={f.title} enabled={settings[f.id].enabled} onToggle={toggle(f.id)} description={<>{f.summary} <a href={f.href}>Settings</a></>} />
            ))}
          </Section>
        )
      })}
      <p class="muted small tips">Tip: <Shortcut command="open-settings" /> opens these settings from anywhere. The toolbar button adds the current site to a group in two clicks.</p>
    </>
  )
}
