/**
 * Addresses of the settings pages: `#groups`, `#groups/behavior`, `#assistants?setup`.
 * The old per-feature addresses keep working (they are in links, notes and muscle memory).
 */
export const appIds = ['groups', 'tabs', 'search', 'actions', 'bookmarks', 'assistants', 'import'] as const
export type AppId = (typeof appIds)[number]
export type Route = { page: 'home' | 'welcome' | 'appearance' | 'changelog' | AppId; tab: string; setup: boolean }

const alias: Record<string, string> = {
  overview: 'home',
  autoGroup: 'groups',
  groupsFirst: 'groups/behavior',
  collapse: 'groups/behavior',
  tabSort: 'groups/behavior',
  tabCount: 'groups/behavior',
  // Page helpers was split into Tabs (rules), Page actions and Search; sessions and tidying moved from Tab groups to Tabs
  helpers: 'actions',
  autoClose: 'tabs/rules',
  tabRules: 'tabs/rules',
  share: 'actions',
  groupShare: 'groups/share',
  gestures: 'actions',
  commandCenter: 'search',
  addressBar: 'search',
  sessions: 'tabs/sessions',
  'groups/sessions': 'tabs/sessions',
  duplicates: 'tabs/tidy',
  staleTabs: 'tabs/tidy',
  'groups/tidy': 'tabs/tidy',
  bridge: 'assistants',
  activity: 'assistants/activity',
}

export function parseRoute(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#/, '').split('?')
  const [first = '', tab = ''] = (alias[path] ?? path).split('/')
  const page = first === 'welcome' ? 'welcome' : first === 'appearance' ? 'appearance' : first === 'changelog' ? 'changelog' : (appIds as readonly string[]).includes(first) ? (first as AppId) : 'home'
  return { page, tab: page === 'home' || page === 'welcome' || page === 'appearance' || page === 'changelog' ? '' : tab, setup: query.includes('setup') }
}
