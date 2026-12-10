import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import './styles.css'
import { AppearanceApp } from './AppearanceApp'
import { AssistantsApp } from './AssistantsApp'
import { BookmarksApp } from './BookmarksApp'
import { ChangelogApp } from './ChangelogApp'
import { useUpdateState } from './updates'
import { PageActionsApp } from './PageActionsApp'
import { SearchApp } from './SearchApp'
import { TabsApp } from './TabsApp'
import { Home } from './Home'
import { ImportApp, queueImportFile } from './ImportApp'
import { TabGroupsApp } from './TabGroupsApp'
import { WELCOME_KEY, Welcome } from './Welcome'
import { useAppearance } from './appearance'
import { Icon } from './icons'
import { apps } from './features'
import { useGroups, useSettings } from './hooks'
import { parseRoute } from './route'
import { useToggles } from './toggles'
import { BRIDGE_LOG_KEY, loadBridgeLog } from '../features/bridge/store'

function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(location.hash))
  useEffect(() => {
    const on = () => (setRoute(parseRoute(location.hash)), scrollTo(0, 0))
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return route
}

function useStored<T>(read: () => Promise<T>, key: string, initial: T) {
  const [value, setValue] = useState(initial)
  useEffect(() => {
    const refresh = () => read().then(setValue)
    refresh()
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'local' && key in changes && refresh()
    chrome.storage.onChanged.addListener(on)
    return () => chrome.storage.onChanged.removeListener(on)
  }, [])
  return value
}

const SEEN_KEY = 'lastSeenVersion'

/** Has the user seen what changed in the installed version? A first install has nothing to catch up on: the tour is for that. */
function useWhatsNew(onPage: boolean) {
  const version = chrome.runtime.getManifest().version
  const [seen, setSeen] = useState<string | null>()
  useEffect(() => {
    chrome.storage.local.get(SEEN_KEY).then(r => {
      const value = (r[SEEN_KEY] as string | undefined) ?? null
      if (value === null) void chrome.storage.local.set({ [SEEN_KEY]: version })
      setSeen(value ?? version)
    })
  }, [])
  useEffect(() => {
    if (onPage && seen !== undefined && seen !== version) {
      void chrome.storage.local.set({ [SEEN_KEY]: version })
      setSeen(version)
    }
  }, [onPage, seen])
  return { version, unseen: seen !== undefined && seen !== version }
}

function App() {
  const { settings, ready, update } = useSettings()
  const { groups, ready: groupsReady, set } = useGroups()
  const route = useRoute()
  const { appearance, set: setAppearance } = useAppearance()
  const toggle = useToggles(settings, update)
  const news = useWhatsNew(route.page === 'changelog')
  const { update: available } = useUpdateState()
  const logCount = useStored(async () => (await loadBridgeLog()).length, BRIDGE_LOG_KEY, 0)
  const toured = useStored(async () => !!(await chrome.storage.local.get(WELCOME_KEY))[WELCOME_KEY], WELCOME_KEY, true)
  const [dragging, setDragging] = useState(false)
  if (!ready || !groupsReady) return null

  // A groups file dropped anywhere in the settings goes to the importer
  const isFile = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  const page = route.page

  return (
    <div
      class="shell"
      onDragOver={e => isFile(e) && (e.preventDefault(), setDragging(true))}
      onDragLeave={e => e.currentTarget === e.target && setDragging(false)}
      onDrop={e => {
        setDragging(false)
        const file = e.dataTransfer?.files[0]
        if (isFile(e) && file) (e.preventDefault(), queueImportFile(file))
      }}
    >
      <header class="topbar">
        <a class="brand" href="#home" aria-label="Gambiarra home"><span class="brand-mark" aria-hidden="true">G</span>Gambiarra</a>
        <nav aria-label="Apps">
          <a href="#home" class={page === 'home' ? 'active' : ''} aria-current={page === 'home' ? 'page' : undefined}>Home</a>
          {apps.map(a => (
            <a key={a.id} href={`#${a.id}`} class={page === a.id ? 'active' : ''} aria-current={page === a.id ? 'page' : undefined}>{a.title}</a>
          ))}
        </nav>
        <a class={`tour-link version-link ${page === 'changelog' ? 'active' : ''}`} href="#changelog" title="What's new">v{news.version}{news.unseen && <span class="new-dot" aria-label="New" />}</a>
        {settings.updateCheck.enabled && available && <a class="update-pill" href={available.download ?? available.url} target="_blank" rel="noreferrer" title={`Version ${available.version} is available: download it`}><Icon name="download" size={14} /> {available.version}</a>}
        <a class={`tour-link ${page === 'appearance' ? 'active' : ''}`} href="#appearance"><Icon name="palette" size={16} /> Appearance</a>
        <a class={`tour-link ${page === 'welcome' ? 'active' : ''}`} href="#welcome"><Icon name="sparkles" size={16} /> Tour</a>
      </header>
      <main>
        {page === 'home' && <Home settings={settings} toured={toured} toggle={toggle} whatsNew={news.unseen} update={settings.updateCheck.enabled ? available : undefined} />}
        {page === 'appearance' && <AppearanceApp appearance={appearance} set={setAppearance} />}
        {page === 'changelog' && <ChangelogApp version={news.version} settings={settings} toggle={toggle} />}
        {page === 'welcome' && <Welcome settings={settings} update={update} toggle={toggle} groups={groups} set={set} />}
        {page === 'groups' && <TabGroupsApp settings={settings} update={update} toggle={toggle} tab={route.tab} groups={groups} set={set} />}
        {page === 'tabs' && <TabsApp settings={settings} update={update} toggle={toggle} tab={route.tab} />}
        {page === 'search' && <SearchApp settings={settings} update={update} toggle={toggle} />}
        {page === 'actions' && <PageActionsApp settings={settings} update={update} toggle={toggle} />}
        {page === 'bookmarks' && <BookmarksApp settings={settings} toggle={toggle} groups={groups} />}
        {page === 'assistants' && <AssistantsApp settings={settings} update={update} toggle={toggle} tab={route.tab} setup={route.setup} logCount={logCount} />}
        {page === 'import' && <ImportApp groups={groups} set={set} settings={settings} appearance={appearance} update={update} toggle={toggle} />}
      </main>
      {dragging && <div class="drop-overlay" aria-hidden="true">Drop the groups file to import it</div>}
    </div>
  )
}

render(<App />, document.getElementById('app')!)
