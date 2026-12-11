/** Search: the command center, what it searches and where it opens */
import { type FeatureSettings, historyDayChoices } from '../core/settings'
import type { Update } from './hooks'
import { Icon } from './icons'
import { Shortcut } from './Keys'
import { Choice, CopyCode, FeatureRow, PageHeader, Row, Section, Switch } from './kit'
import { ask } from './messages'
import type { Toggle } from './toggles'

export function SearchApp({ settings: s, update, toggle }: { settings: FeatureSettings; update: Update; toggle: Toggle }) {
  const cc = s.commandCenter
  const set = (patch: Partial<FeatureSettings['commandCenter']>) => update('commandCenter', patch)
  const source = (key: 'tools' | 'tabs' | 'bookmarks' | 'history', title: string, description: string) => (
    <Row title={title} description={description}><Switch label={`Search ${title.toLowerCase()}`} checked={cc[key]} onChange={on => set({ [key]: on })} /></Row>
  )
  return (
    <>
      <PageHeader icon="search" title="Search" summary="One box for everything: Gambiarra's tools, your open tabs, bookmarks and history. On a shortcut, or in the address bar." />
      <Section id="search-command-center" title="Command center" description="Press the shortcut, type a few letters, press Enter.">
        <FeatureRow title="Command center" description={<>A search box on a shortcut: <Shortcut command="open-command-center" /> <span class="muted">(change it in the browser’s shortcut settings)</span>. It asks to read your bookmarks and history, which never leave this computer, and gives that back when you switch it off.</>} enabled={cc.enabled} onToggle={toggle('commandCenter')}>
          <Row title="Where it opens" description={cc.inPage ? 'Over the page you are on. On pages no extension may draw on (browser pages, the new tab page, the Web Store) it opens in a small window instead.' : 'In a small window of its own, over the browser window.'}>
            <Choice label="Where it opens" value={cc.inPage ? 'page' : 'window'} onChange={v => set({ inPage: v === 'page' })} options={[{ value: 'page', label: 'Over the page' }, { value: 'window', label: 'In a window' }]} />
          </Row>
          <Row title="Try it" description="Opens it now, in a window (this is one of Gambiarra's own pages, where it cannot draw)">
            <button onClick={() => void ask('commandCenter:open')}><Icon name="search" size={16} /> Open the command center</button>
          </Row>
        </FeatureRow>
      </Section>
      {cc.enabled && (
        <>
          <Section id="search-sources" title="What it searches" description="Results always come in this order. Switch off what you never look for there.">
            {source('tools', 'Tools and apps', "Gambiarra's pages, switches and actions: regroup, close duplicates, save the window, copy the link, open a saved session")}
            {source('tabs', 'Open tabs', 'Enter shows the tab instead of opening the page again')}
            {source('bookmarks', 'Bookmarks', 'Found by title, address and folder')}
            {source('history', 'History', 'Pages you visit often and lately come first')}
            {cc.history && (
              <Row title="History goes back" description="Longer finds more, and takes a little longer to open">
                <Choice label="History goes back" value={String(cc.historyDays)} onChange={v => set({ historyDays: Number(v) })} options={historyDayChoices.map(d => ({ value: String(d), label: d === 365 ? 'A year' : `${d} days` }))} />
              </Row>
            )}
            <Row title="Search the web" description="Offers to send what you typed to your default search engine, after the results"><Switch label="Search the web" checked={cc.web} onChange={web => set({ web })} /></Row>
          </Section>
          <Section id="search-how" title="How it finds things">
            <p class="muted feature-note">↑ ↓ choose, Enter opens, Escape closes. Words can be in any order, initials work (“tg” for Tab groups), and so do letters with gaps (“gthb” finds GitHub). Words of four letters or more are found with a typo (“gihtub”). A page appears once: as its open tab if it has one, else as a bookmark, else from history. Something that is clearly an address (with https://, a / or localhost) opens as one.</p>
          </Section>
        </>
      )}
      <AddressBar s={s} update={update} toggle={toggle} />
    </>
  )
}

/** The keyword this copy was built with (Chrome reads it from the manifest only) */
const keyword = () => (chrome.runtime.getManifest() as { omnibox?: { keyword?: string } }).omnibox?.keyword ?? 'g'

function AddressBar({ s, update, toggle }: { s: FeatureSettings; update: Update; toggle: Toggle }) {
  const ab = s.addressBar
  const k = keyword()
  const set = (patch: Partial<FeatureSettings['addressBar']>) => update('addressBar', patch)
  const siteSearch = chrome.runtime.getURL('command.html?q=%s')
  return (
    <>
      <Section id="search-address-bar" title="Address bar" description={<>Type <kbd>{k}</kbd>, then a space, then a few letters, right in the browser’s address bar.</>}>
        <FeatureRow title="Address bar search" description={<>Suggests your open tabs, bookmarks and history as you type, found the way the command center finds them. Enter on an open tab switches to it. Uses the same permissions as the command center; while this is off, typing <kbd>{k}</kbd> does nothing.</>} enabled={ab.enabled} onToggle={toggle('addressBar')}>
          <Row title="Open tabs" description="Enter shows the tab instead of opening the page again"><Switch label="Address bar: open tabs" checked={ab.tabs} onChange={tabs => set({ tabs })} /></Row>
          <Row title="Bookmarks" description="Found by title, address and folder"><Switch label="Address bar: bookmarks" checked={ab.bookmarks} onChange={bookmarks => set({ bookmarks })} /></Row>
          <Row title="History" description="The last 90 days; pages you visit often and lately come first"><Switch label="Address bar: history" checked={ab.history} onChange={history => set({ history })} /></Row>
          <Row title="Search the web" description="When nothing is found, Enter sends what you typed to your default search engine"><Switch label="Address bar: search the web" checked={ab.web} onChange={web => set({ web })} /></Row>
        </FeatureRow>
      </Section>
      <Section id="search-keyword" title="Your own keyword" description="Two ways, with different strengths." defaultOpen={false}>
        <Row stacked title={<>Suggestions as you type: <kbd>{k}</kbd></>} description={<>The browser reads this keyword when the extension is built, not from these settings. To use another one, in the Gambiarra folder run <code>make keyword K=gg</code> and then <code>make update</code>, and reload the extension.</>} />
        <Row stacked title="Any keyword, changed whenever you like" description={<>Add a site search in the browser: Settings › Search engine › Manage search engines and site search › Site search › Add. Name it Gambiarra, give it the shortcut you want, and this address. Typing the shortcut, a space and some words then opens the command center already searching for them: results after Enter, not as you type. It works whether or not these switches are on.</>}>
          <CopyCode>{siteSearch}</CopyCode>
          <div class="row"><button onClick={() => void chrome.tabs.create({ url: 'chrome://settings/searchEngines' })}>Open the browser’s search settings</button></div>
        </Row>
      </Section>
    </>
  )
}
