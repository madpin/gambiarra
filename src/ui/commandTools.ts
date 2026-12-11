/**
 * What the command center lists before the browser's own things: Gambiarra's apps and pages, actions on the tab you
 * came from, the tidy-up actions of the features that are on, feature switches, and saved sessions. Each one is
 * searched by its title and its keywords.
 */
import type { FeatureId, FeatureSettings } from '../core/settings'
import { loadSettings, saveSettings } from '../core/store'
import { formatLink } from '../lib/links'
import type { Session } from '../lib/sessions'
import { apps, features } from './features'
import type { IconName } from './icons'
import { ask } from './messages'

export type ToolContext = {
  /** The tab that was in front when the command center opened */
  tab?: chrome.tabs.Tab
  windowId?: number
  settings: FeatureSettings
}

export type Tool = {
  id: string
  title: string
  /** Shown after the title, and searched too */
  hint?: string
  keywords?: string
  icon: IconName
  /** What it does; a returned text is shown in the command center, which then stays open */
  run: (ctx: ToolContext) => Promise<string | void> | void
}

const SETTINGS = chrome.runtime.getURL('options.html')

/** Opens a settings page, in the settings tab that is already open if there is one */
export async function openSettings(hash: string, windowId?: number) {
  const url = `${SETTINGS}${hash}`
  const [open] = await chrome.tabs.query({ url: `${SETTINGS}*` })
  if (open?.id !== undefined) {
    await chrome.tabs.update(open.id, { url, active: true })
    await chrome.windows.update(open.windowId, { focused: true })
  } else await chrome.tabs.create({ url, ...(windowId !== undefined ? { windowId } : {}) })
}

const page = (id: string, title: string, hash: string, icon: IconName, keywords = '', hint = 'Gambiarra'): Tool => ({
  id: `page:${id}`, title, hint, icon, keywords, run: ({ windowId }) => openSettings(hash, windowId),
})

/** Features that can be switched from here: those that need no permission and no wizard */
export const switchable: FeatureId[] = ['autoGroup', 'groupsFirst', 'collapse', 'tabSort', 'tabCount', 'autoClose', 'tabRules', 'sessions', 'duplicates', 'groupShare']

const isWeb = (tab?: chrome.tabs.Tab) => !!tab?.url && /^https?:/.test(tab.url)

async function copy(text: string, what: string) {
  await navigator.clipboard.writeText(text)
  return `${what} copied`
}

export function buildTools(ctx: ToolContext, sessions: readonly Session[] = []): Tool[] {
  const { tab, settings: s } = ctx
  const tools: Tool[] = []
  const id = tab?.id

  // Apps and pages of Gambiarra
  const appKeywords: Record<string, string> = {
    groups: 'auto group patterns colors collapse sort count', tabs: 'duplicates unused sessions tidy rules pin mute auto close',
    search: 'command center find', actions: 'share link gestures compass',
    bookmarks: 'organizer duplicates folders dead links', assistants: 'bridge claude codex agents inbox recipes activity', import: 'export backup file',
  }
  for (const a of apps) tools.push(page(a.id, a.title, `#${a.id}`, a.icon, appKeywords[a.id], 'App'))
  tools.push(
    page('home', 'Settings', '#', 'home', 'options preferences home features'),
    page('appearance', 'Appearance', '#appearance', 'palette', 'theme dark light accent colors notifications'),
    page('popup', 'Customize the toolbar popup', '#appearance?popup', 'palette', 'popup toolbar button layout sections quick actions'),
    page('changelog', "What's new", '#changelog', 'sparkles', 'changelog version updates release'),
    page('welcome', 'Tour', '#welcome', 'sparkles', 'welcome help introduction'),
    page('sessions', 'Saved sessions', '#tabs/sessions', 'history', 'sessions windows saved'),
    page('tidy', 'Tidy up', '#tabs/tidy', 'layers', 'duplicates unused stale tabs clean'),
    page('activity', 'Assistant activity', '#assistants/activity', 'activity', 'log bridge calls audit'),
    { id: 'page:shortcuts', title: 'Keyboard shortcuts', hint: 'Browser', icon: 'sliders', keywords: 'keys bindings hotkeys', run: () => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }) },
  )

  // The tab you came from
  if (id !== undefined && tab) {
    const short = (tab.title || tab.url || '').slice(0, 60)
    tools.push(
      { id: 'tab:reload', title: 'Reload tab', hint: short, icon: 'undo', keywords: 'refresh', run: () => chrome.tabs.reload(id) },
      { id: 'tab:duplicate', title: 'Duplicate tab', hint: short, icon: 'copy', keywords: 'copy clone', run: () => void chrome.tabs.duplicate(id) },
      { id: 'tab:pin', title: tab.pinned ? 'Unpin tab' : 'Pin tab', hint: short, icon: 'tabs', run: () => void chrome.tabs.update(id, { pinned: !tab.pinned }) },
      { id: 'tab:mute', title: tab.mutedInfo?.muted ? 'Unmute tab' : 'Mute tab', hint: short, icon: 'tabs', keywords: 'sound audio silence', run: () => void chrome.tabs.update(id, { muted: !tab.mutedInfo?.muted }) },
      { id: 'tab:close', title: 'Close tab', hint: short, icon: 'x', run: () => chrome.tabs.remove(id) },
      { id: 'tab:window', title: 'Move tab to a new window', hint: short, icon: 'tabs', keywords: 'detach pop out', run: () => void chrome.windows.create({ tabId: id }) },
      { id: 'tab:new', title: 'New tab', icon: 'plus', keywords: 'open blank', run: () => void chrome.tabs.create({ windowId: tab.windowId }) },
    )
    if (tab.groupId !== undefined && tab.groupId !== -1) tools.push({ id: 'tab:ungroup', title: 'Take tab out of its group', hint: short, icon: 'layers', keywords: 'ungroup remove', run: () => chrome.tabs.ungroup(id) })
    if (isWeb(tab)) {
      const linkOptions = { stripTracking: s.share.stripTracking }
      tools.push(
        { id: 'copy:url', title: 'Copy link', hint: short, icon: 'link', keywords: 'url address share clipboard', run: () => copy(formatLink({ title: tab.title, url: tab.url! }, { ...linkOptions, format: 'url' }), 'Link') },
        { id: 'copy:markdown', title: 'Copy Markdown link', hint: short, icon: 'link', keywords: 'md share clipboard', run: () => copy(formatLink({ title: tab.title, url: tab.url! }, { ...linkOptions, format: 'markdown' }), 'Markdown link') },
        { id: 'copy:title', title: 'Copy page title', hint: short, icon: 'copy', keywords: 'name clipboard', run: () => copy(tab.title ?? '', 'Title') },
      )
    }
  }

  // Tidy-up actions of the features that are on (the worker answers only for those)
  if (s.autoGroup.enabled) tools.push({ id: 'do:regroup', title: 'Regroup all tabs', hint: 'Auto-group', icon: 'layers', keywords: 'sort organize groups', run: async () => void (await ask('autoGroup:regroup')) })
  if (s.duplicates.enabled) tools.push({ id: 'do:duplicates', title: 'Close duplicate tabs', hint: 'Duplicate tabs', icon: 'x', keywords: 'copies dedupe tidy', run: async () => {
    const { closed: n } = await ask<{ closed: number }>('duplicates:close', { windowId: ctx.windowId })
    return n ? `Closed ${n} duplicate ${n === 1 ? 'tab' : 'tabs'}` : 'No duplicate tabs'
  } })
  if (s.sessions.enabled && ctx.windowId !== undefined) tools.push({ id: 'do:save', title: 'Save window as a session', hint: 'Sessions', icon: 'download', keywords: 'store snapshot', run: async () => {
    const r = await ask<{ name: string; tabs: number }>('sessions:save', { windowId: ctx.windowId })
    return `Saved ${r.tabs} ${r.tabs === 1 ? 'tab' : 'tabs'} as “${r.name}”`
  } })
  if (s.staleTabs.enabled) tools.push({ id: 'do:stale', title: 'Put unused tabs away', hint: 'Unused tabs', icon: 'history', keywords: 'stale old close archive tidy', run: async () => {
    const r = await ask<{ closed: number; session?: string }>('staleTabs:sweep')
    return r.closed ? `Put ${r.closed} ${r.closed === 1 ? 'tab' : 'tabs'} away${r.session ? ` in “${r.session}”` : ''}` : 'No unused tabs'
  } })
  if (s.groupShare.enabled && tab?.groupId !== undefined && tab.groupId !== -1) tools.push({ id: 'do:share-group', title: 'Share this tab group', hint: 'Share tab groups', icon: 'link', keywords: 'send email link group friends team', run: ({ windowId }) => openSettings(`#groups/share?group=${tab.groupId}`, windowId) })
  if (s.bridge.enabled && id !== undefined && isWeb(tab)) tools.push({ id: 'do:inbox', title: 'Send page to assistants', hint: 'Browser bridge', icon: 'bot', keywords: 'inbox claude codex share', run: async () => void (await ask('bridge:inboxAdd', { tabId: id, note: '', text: '' })) })
  if (s.sessions.enabled) {
    for (const session of sessions) tools.push({ id: `session:${session.id}`, title: `Open session “${session.name}”`, hint: `${session.tabs.length} ${session.tabs.length === 1 ? 'tab' : 'tabs'}`, icon: 'history', keywords: 'restore saved window', run: async () => void (await ask('sessions:restore', { id: session.id, where: 'new' })) })
  }

  // Switches, and the settings of every feature
  for (const f of features) {
    const on = s[f.id].enabled
    if (switchable.includes(f.id)) {
      tools.push({ id: `switch:${f.id}`, title: `${on ? 'Turn off' : 'Turn on'} ${f.title.toLowerCase()}`, hint: f.summary, icon: 'sliders', keywords: `switch toggle enable disable feature ${f.title}`, run: async () => {
        const current = await loadSettings()
        await saveSettings({ ...current, [f.id]: { ...current[f.id], enabled: !on } })
        return `${f.title}: ${on ? 'off' : 'on'}`
      } })
    }
    tools.push({ id: `settings:${f.id}`, title: `${f.title} settings`, hint: on ? 'On' : 'Off', icon: 'sliders', keywords: `${f.summary} feature`, run: ({ windowId }) => openSettings(f.href, windowId) })
  }
  return tools
}

/** What the empty command center offers before anything is typed */
export const startTools = ['tab:duplicate', 'copy:url', 'do:regroup', 'do:duplicates', 'do:save', 'page:home']
