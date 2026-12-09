/**
 * Compass gestures: double-click an empty part of a page, move the mouse toward one of eight
 * directions, and the action set for that direction runs. Pure logic (no browser APIs), unit tested.
 */

export const directions = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const
export type Direction = (typeof directions)[number]

export const directionNames: Record<Direction, string> = {
  n: 'Up', ne: 'Up right', e: 'Right', se: 'Down right', s: 'Down', sw: 'Down left', w: 'Left', nw: 'Up left',
}

export const actionIds = [
  'none', 'back', 'forward', 'reload', 'newTab', 'closeTab', 'duplicateTab', 'nextTab', 'previousTab', 'scrollTop', 'scrollBottom', 'copyLink',
  'copyMarkdown', 'copyRich', 'copyTitle', 'muteTab', 'pinTab', 'nextGroup', 'ungroupTab', 'tabToNewWindow', 'saveSession', 'closeDuplicates',
  'sendToInbox',
] as const
export type ActionId = (typeof actionIds)[number]

/** `label` fits a narrow menu; `hint` says the rest */
export const actions: Record<ActionId, { label: string; icon: string; hint?: string }> = {
  none: { label: 'Nothing', icon: '' },
  back: { label: 'Back', icon: '←' },
  forward: { label: 'Forward', icon: '→' },
  reload: { label: 'Reload', icon: '⟳' },
  newTab: { label: 'New tab', icon: '+' },
  closeTab: { label: 'Close tab', icon: '✕' },
  duplicateTab: { label: 'Duplicate tab', icon: '⧉' },
  nextTab: { label: 'Next tab', icon: '⇥' },
  previousTab: { label: 'Previous tab', icon: '⇤' },
  scrollTop: { label: 'Scroll to top', icon: '⤒' },
  scrollBottom: { label: 'Scroll to bottom', icon: '⤓' },
  copyLink: { label: 'Copy link', icon: '🔗', hint: 'In the format and cleaning set for sharing' },
  copyMarkdown: { label: 'Copy Markdown link', icon: 'MD', hint: '[Title](link)' },
  copyRich: { label: 'Copy titled link', icon: '🔖', hint: 'Pastes as the title, linked, in docs, mail and chat' },
  copyTitle: { label: 'Copy page title', icon: 'Aa' },
  muteTab: { label: 'Mute or unmute', icon: '🔇' },
  pinTab: { label: 'Pin or unpin', icon: '📌' },
  nextGroup: { label: 'Move to next group', icon: '▦', hint: 'Out of its group again after the last one' },
  ungroupTab: { label: 'Take out of group', icon: '▢' },
  tabToNewWindow: { label: 'Move to new window', icon: '⧉' },
  saveSession: { label: 'Save window', icon: '💾', hint: 'As a session you can open again later' },
  closeDuplicates: { label: 'Close copies of page', icon: '⧈', hint: 'Other tabs showing this same page' },
  sendToInbox: { label: 'Send to assistants', icon: '📥', hint: 'The page, and the text you selected on it, to the Assistants inbox (needs the browser bridge on)' },
}

/** The actions as the picker shows them: by what they act on */
export const actionGroups: { label: string; ids: ActionId[] }[] = [
  { label: 'Page', ids: ['back', 'forward', 'reload', 'scrollTop', 'scrollBottom'] },
  { label: 'Copy', ids: ['copyLink', 'copyMarkdown', 'copyRich', 'copyTitle'] },
  { label: 'Tab', ids: ['newTab', 'closeTab', 'duplicateTab', 'nextTab', 'previousTab', 'muteTab', 'pinTab', 'tabToNewWindow'] },
  { label: 'Groups, sessions and tidying', ids: ['nextGroup', 'ungroupTab', 'saveSession', 'closeDuplicates'] },
  { label: 'Assistants', ids: ['sendToInbox'] },
]

export type GestureActions = Record<Direction, ActionId>

export const defaultGestureActions = (): GestureActions => ({
  n: 'scrollTop', ne: 'newTab', e: 'forward', se: 'duplicateTab', s: 'scrollBottom', sw: 'copyLink', w: 'back', nw: 'reload',
})

/** The actions the page runs itself (scrolling, copying); the rest are sent to the worker, where the tab APIs are */
export const pageActions: readonly ActionId[] = ['scrollTop', 'scrollBottom', 'copyLink', 'copyMarkdown', 'copyRich', 'copyTitle']

/**
 * What a double-click must not open the compass on: things that do something on a click (fields, links, buttons,
 * media) and apps that use double-click themselves (editors, grids, maps). Images and icons are fine: an icon inside
 * a button is caught by the button.
 */
export const SKIP_SELECTOR = [
  'input', 'textarea', 'select', 'button', 'a[href]', 'summary', 'label', 'video', 'audio', 'canvas', 'iframe', 'embed', 'object',
  '[contenteditable]:not([contenteditable="false"])', '[role=button]', '[role=link]', '[role=textbox]', '[role=slider]', '[role=tab]',
  '[role=menuitem]', '[role=option]', '[role=gridcell]', '[role=application]', '[draggable=true]',
].join(',')

/** Holding Option forces the compass over text and images, never over these (a click there would still act) */
export const FORCE_SKIP_SELECTOR = 'input,textarea,select,a[href],[contenteditable]:not([contenteditable="false"]),[role=textbox],iframe,embed,object'

type Rect = { left: number; top: number; right: number; bottom: number }

/**
 * Did the double-click land on the word it selected? Browsers select the nearest word even when the double-click
 * is in the empty space beside a paragraph; only a click on the word itself means "I am selecting text".
 */
export function onSelectedText(x: number, y: number, rects: readonly Rect[], slack = 2): boolean {
  return rects.some(r => r.right - r.left > 0 && x >= r.left - slack && x <= r.right + slack && y >= r.top - slack && y <= r.bottom + slack)
}

/** Ready-made sets of actions, so nobody has to fill in eight directions to start */
export const gesturePresets: { id: string; label: string; summary: string; actions: GestureActions }[] = [
  { id: 'browse', label: 'Browse', summary: 'Back and forward, scroll, new and duplicate tab, copy the link (the default)', actions: defaultGestureActions() },
  { id: 'tabs', label: 'Tabs', summary: 'Previous and next tab, new and close, reload, duplicate, move to a window, next group', actions: { n: 'newTab', ne: 'tabToNewWindow', e: 'nextTab', se: 'duplicateTab', s: 'closeTab', sw: 'nextGroup', w: 'previousTab', nw: 'reload' } },
  { id: 'copy', label: 'Read and copy', summary: 'Back and forward, scroll, and the four ways to copy a link or title', actions: { n: 'scrollTop', ne: 'copyRich', e: 'forward', se: 'copyMarkdown', s: 'scrollBottom', sw: 'copyLink', w: 'back', nw: 'copyTitle' } },
  { id: 'organize', label: 'Organize', summary: 'Back and forward, save the window, close copies, groups, pin and mute', actions: { n: 'saveSession', ne: 'ungroupTab', e: 'forward', se: 'pinTab', s: 'closeDuplicates', sw: 'muteTab', w: 'back', nw: 'nextGroup' } },
]

/** The preset these actions are exactly, if any */
export const matchingPreset = (current: GestureActions) => gesturePresets.find(p => directions.every(d => p.actions[d] === current[d]))?.id

/** Directions whose action is also on another direction (allowed, but usually a slip) */
export function repeatedDirections(current: GestureActions): Direction[] {
  return directions.filter(d => current[d] !== 'none' && directions.some(o => o !== d && current[o] === current[d]))
}

/** The 3×3 layout of the compass, as it appears on screen (the middle is where you double-click) */
export const compassLayout: (Direction | 'center')[] = ['nw', 'n', 'ne', 'w', 'center', 'e', 'sw', 's', 'se']

/** Pointer distance (px) from the compass center below which nothing is chosen */
export const DEAD_ZONE = 36

/** The direction of a move (screen coordinates: y grows downward), or undefined inside the dead zone */
export function directionOf(dx: number, dy: number, deadZone = DEAD_ZONE): Direction | undefined {
  if (Math.hypot(dx, dy) < deadZone) return undefined
  // 0° is up, clockwise; each direction owns a 45° sector centered on its axis
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI
  return directions[Math.round(((angle + 360) % 360) / 45) % 8]
}

export function normalizeGestureActions(raw: unknown): GestureActions {
  const d = defaultGestureActions()
  if (typeof raw !== 'object' || raw === null) return d
  const r = raw as Record<string, unknown>
  for (const dir of directions) if ((actionIds as readonly unknown[]).includes(r[dir])) d[dir] = r[dir] as ActionId
  return d
}

/**
 * Where "move to the next group" sends a tab: from no group to the first, from a group to the one after it,
 * and from the last one out of its group again (so repeating the gesture cycles). `groups` are in tab order.
 */
export function nextGroup(current: number, groups: readonly number[], none = -1): number | undefined {
  if (!groups.length) return undefined
  if (current === none) return groups[0]
  const at = groups.indexOf(current)
  return at < 0 ? groups[0] : groups[at + 1]
}
