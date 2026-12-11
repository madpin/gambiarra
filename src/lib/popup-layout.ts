/**
 * What the toolbar popup shows, and in which order: a list of sections the user switches on and orders, plus the
 * quick actions (command center tools, by id) shown as buttons. Kept per computer in storage.local, like the appearance.
 */

/** Where it is kept, in storage.local */
export const POPUP_LAYOUT_KEY = 'popupLayout'

export const popupSectionIds = ['search', 'page', 'groups', 'actions', 'link', 'assistants', 'tidy', 'sessions', 'switches'] as const
export type PopupSectionId = (typeof popupSectionIds)[number]

export const popupSections: Record<PopupSectionId, { title: string; description: string }> = {
  search: { title: 'Search', description: 'The command center’s search box: tools, open tabs, bookmarks and history, as you type.' },
  page: { title: 'This page', description: 'The page you are on, its group, and adding it to a group.' },
  groups: { title: 'Your tab groups', description: 'Your groups with how many open tabs each holds, auto-group on or off, and Regroup.' },
  actions: { title: 'Quick actions', description: 'Buttons for the actions you pick below: pin, duplicate, copy the link, save the window…' },
  link: { title: 'Copy a link', description: 'The link to the page in four formats. Needs Share page shortcut on.' },
  assistants: { title: 'Assistants', description: 'Send the page to assistants, and what they did lately. Needs the browser bridge on.' },
  tidy: { title: 'Tidy up', description: 'Close duplicate tabs and put unused ones away, when those features are on.' },
  sessions: { title: 'Sessions', description: 'Save the window, and your latest saved sessions. Needs Sessions on.' },
  switches: { title: 'Feature switches', description: 'Turn features on and off without opening the settings.' },
}

export type PopupLayout = {
  sections: { id: PopupSectionId; on: boolean }[]
  /** Command center tool ids, in the order they are shown */
  actions: string[]
}

/** Actions that make sense as buttons (tools that depend on the tab or on a feature only show when they can run) */
export const popupActionChoices: readonly { id: string; title: string }[] = [
  { id: 'copy:url', title: 'Copy link' },
  { id: 'copy:markdown', title: 'Copy Markdown link' },
  { id: 'copy:title', title: 'Copy page title' },
  { id: 'tab:duplicate', title: 'Duplicate tab' },
  { id: 'tab:pin', title: 'Pin or unpin tab' },
  { id: 'tab:mute', title: 'Mute or unmute tab' },
  { id: 'tab:window', title: 'Move tab to a new window' },
  { id: 'tab:ungroup', title: 'Take tab out of its group' },
  { id: 'tab:close', title: 'Close tab' },
  { id: 'tab:new', title: 'New tab' },
  { id: 'do:regroup', title: 'Regroup all tabs' },
  { id: 'do:duplicates', title: 'Close duplicate tabs' },
  { id: 'do:stale', title: 'Put unused tabs away' },
  { id: 'do:save', title: 'Save window as a session' },
  { id: 'do:inbox', title: 'Send page to assistants' },
  { id: 'do:share-group', title: 'Share this tab group' },
  { id: 'page:shortcuts', title: 'Keyboard shortcuts' },
]
const MAX_ACTIONS = popupActionChoices.length

const section = (id: PopupSectionId, on: boolean) => ({ id, on })

/** The popup as it always was: this page first, then the tools of the features that are on */
export const defaultPopupLayout: PopupLayout = {
  sections: [
    section('page', true), section('link', true), section('assistants', true), section('tidy', true), section('sessions', true),
    section('search', false), section('groups', false), section('actions', false), section('switches', false),
  ],
  actions: ['copy:url', 'tab:duplicate', 'tab:pin', 'do:save'],
}

export const popupPresets: readonly { id: string; title: string; description: string; on: PopupSectionId[] }[] = [
  { id: 'classic', title: 'This page', description: 'Add the page to a group, then the tools of the features that are on', on: ['page', 'link', 'assistants', 'tidy', 'sessions'] },
  { id: 'search', title: 'Search first', description: 'A search box, quick actions, then this page', on: ['search', 'actions', 'page'] },
  { id: 'groups', title: 'Tab groups', description: 'This page, your groups and the feature switches', on: ['page', 'groups', 'switches'] },
  { id: 'minimal', title: 'Minimal', description: 'Just search and quick actions', on: ['search', 'actions'] },
]

/** A preset's layout: its sections first, in its order and on, then the rest off in their current order */
export function applyPreset(layout: PopupLayout, presetId: string): PopupLayout {
  const preset = popupPresets.find(p => p.id === presetId)
  if (!preset) return layout
  const rest = layout.sections.filter(s => !preset.on.includes(s.id)).map(s => section(s.id, false))
  return { ...layout, sections: [...preset.on.map(id => section(id, true)), ...rest] }
}

/** Which preset the layout is, if it is one: the same sections on, in the same order */
export function currentPreset(layout: PopupLayout): string | undefined {
  const on = layout.sections.filter(s => s.on).map(s => s.id).join()
  return popupPresets.find(p => p.on.join() === on)?.id
}

export function moveSection(layout: PopupLayout, id: PopupSectionId, by: -1 | 1): PopupLayout {
  const sections = [...layout.sections]
  const from = sections.findIndex(s => s.id === id)
  const to = from + by
  if (from < 0 || to < 0 || to >= sections.length) return layout
  ;[sections[from], sections[to]] = [sections[to], sections[from]]
  return { ...layout, sections }
}

export function toggleSection(layout: PopupLayout, id: PopupSectionId, on: boolean): PopupLayout {
  return { ...layout, sections: layout.sections.map(s => (s.id === id ? { ...s, on } : s)) }
}

const isSectionId = (v: unknown): v is PopupSectionId => typeof v === 'string' && (popupSectionIds as readonly string[]).includes(v)

/**
 * Hand-validated: anything unknown is dropped, and sections a newer version added are appended as their default says
 */
export function normalizePopupLayout(raw: unknown): PopupLayout {
  if (!raw || typeof raw !== 'object') return defaultPopupLayout
  const value = raw as { sections?: unknown; actions?: unknown }
  const seen = new Set<PopupSectionId>()
  const sections: PopupLayout['sections'] = []
  for (const s of Array.isArray(value.sections) ? value.sections : []) {
    const id = (s as { id?: unknown })?.id
    if (!isSectionId(id) || seen.has(id)) continue
    seen.add(id)
    sections.push(section(id, (s as { on?: unknown }).on === true))
  }
  for (const s of defaultPopupLayout.sections) if (!seen.has(s.id)) sections.push(s)
  const actions = Array.isArray(value.actions)
    ? [...new Set(value.actions.filter((a): a is string => typeof a === 'string' && a.length > 0 && a.length < 100))].slice(0, MAX_ACTIONS)
    : defaultPopupLayout.actions
  return { sections, actions }
}
