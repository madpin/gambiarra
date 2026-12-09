/**
 * Asking the user in the browser: a small window of the extension's own shows one question from an assistant, and
 * the answer goes back to it. Used for two things:
 *  - a destructive call (or recipe) the assistant asked to have confirmed there (`--ask`), or that the user wants
 *    confirmed there always (the bridge setting `confirmInBrowser`), instead of trusting the assistant's `--confirm`;
 *  - a plain question (`gambiarra ask`, `ext.ask`, capability `ask`).
 *
 * The question waits in storage.session, which only the extension's own pages and worker can read and write (never
 * a web page, never an assistant: `storage` is not callable over the bridge), and the answer comes back the same way.
 *
 * Pure (no browser APIs), unit tested.
 */

/** The question being shown, for the ask page */
export const ASK_KEY = 'bridge:ask'
/** The answer the ask page writes */
export const ANSWER_KEY = 'bridge:answer'

/** The helper gives a call at most 120 s: a question must give up before the helper does */
export const ASK_MAX_S = 110
export const ASK_MIN_S = 5
/** Seconds kept between the question giving up and the helper giving up on the call */
export const ASK_MARGIN_S = 5

/**
 * After the user turns questions down (No to a confirmation, closed the window, no answer in time) the same assistant
 * waits before it may open another window, longer each time: the first no costs nothing, then 30 s, 60 s, … up to
 * 5 minutes. An answer (a yes, or a choice to a question) clears the count, and so do 10 quiet minutes.
 */
export const COOLDOWN_FORGET_MS = 10 * 60_000
export function cooldownMs(declinesInARow: number) {
  return declinesInARow <= 1 ? 0 : Math.min(300, 30 * 2 ** (declinesInARow - 2)) * 1000
}

export type Strikes = { count: number; last: number }
/** The count after one more decline at `now` */
export const addStrike = (prev: Strikes | undefined, now: number): Strikes => ({ count: prev && now - prev.last < COOLDOWN_FORGET_MS ? prev.count + 1 : 1, last: now })
/** Ms left before this client may ask again (0: it may) */
export const cooldownLeft = (s: Strikes | undefined, now: number) => (s && now - s.last < COOLDOWN_FORGET_MS ? Math.max(0, s.last + cooldownMs(s.count) - now) : 0)

export const MAX_CHOICES = 6
const CHOICE_CHARS = 40
const QUESTION_CHARS = 300
const DETAILS_CHARS = 1500
const DETAIL_LINES = 12

export type AskKind = 'confirm' | 'question'

export type PendingAsk = {
  id: string
  kind: AskKind
  /** Who asks: the assistant's name as it gave it */
  client: string
  question: string
  /** Lines shown under the question: what would be closed or deleted, or the assistant's own details */
  details: string[]
  /** The buttons. For a confirmation the first one is yes. */
  choices: string[]
  /** For a confirmation: the API and its shortened arguments, shown small */
  call?: string
  /** When it gives up (ms since epoch) */
  expires: number
}

export type AskAnswer = { id: string; answer: string }

export const CONFIRM_CHOICES = ['Yes, do it', 'No'] as const

const oneLine = (s: string, max: number) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/** "A, B, C" or a list → at most six distinct, short, non-empty choices; Yes/No when there are none */
export function normalizeChoices(raw: unknown): string[] {
  const list = typeof raw === 'string' ? raw.split(',') : Array.isArray(raw) ? raw : []
  const out: string[] = []
  for (const c of list) {
    if (typeof c !== 'string' && typeof c !== 'number') continue
    const text = oneLine(String(c), CHOICE_CHARS)
    if (text && !out.some(o => o.toLowerCase() === text.toLowerCase())) out.push(text)
    if (out.length === MAX_CHOICES) break
  }
  return out.length ? out : ['Yes', 'No']
}

/**
 * Seconds a question may stay open: what was asked for, within 5–110 s, and always ending 5 s before the helper gives
 * up on the call. Null when the call is too short for that: the question must not be shown at all, or a yes clicked
 * after the caller was told "timed out" would still run the call.
 */
export function clampAskSeconds(asked: unknown, callTimeoutS?: unknown): number | null {
  const wanted = Number(asked)
  let s = Math.min(ASK_MAX_S, Number.isFinite(wanted) && wanted > 0 ? wanted : ASK_MAX_S)
  const call = Number(callTimeoutS)
  if (Number.isFinite(call) && call > 0) {
    if (call - ASK_MARGIN_S < ASK_MIN_S) return null
    s = Math.min(s, call - ASK_MARGIN_S)
  }
  return Math.max(ASK_MIN_S, Math.floor(s))
}

/** Seconds kept after a yes for a recipe to run (save a session, close tabs) before the helper gives up on the call */
export const RECIPE_RUN_S = 15

/**
 * What is left of the helper's timeout for a question: it started counting when it sent the call, and the checks
 * before the question (a recipe's dry run, looking up tabs) took some of it. Undefined when the call has no timeout.
 */
export function callSecondsLeft(callTimeoutS: unknown, elapsedMs: number, reserveS = 0): number | undefined {
  const t = Number(callTimeoutS)
  if (!Number.isFinite(t) || t <= 0) return undefined
  // Never 0 or less: clampAskSeconds reads that as "no timeout"
  return Math.max(0.001, t - elapsedMs / 1000 - reserveS)
}

/** Why a question was not shown, when clampAskSeconds says there is no time for one */
export const TOO_SHORT = `A question in the browser needs the call to wait at least ${ASK_MIN_S + ASK_MARGIN_S} s: use --timeout ${ASK_MIN_S + ASK_MARGIN_S} or more (or leave it out)`

export const cleanQuestion = (raw: unknown) => (typeof raw === 'string' ? oneLine(raw, QUESTION_CHARS) : '')

/** The assistant's own details: kept as lines, shortened */
export function cleanDetails(raw: unknown): string[] {
  if (typeof raw !== 'string') return []
  const text = raw.length > DETAILS_CHARS ? `${raw.slice(0, DETAILS_CHARS - 1)}…` : raw
  return capLines(text.split('\n').map(l => l.trimEnd()).filter(l => l.trim()))
}

/** At most a dozen lines; the rest is counted */
export function capLines(lines: string[]) {
  return lines.length > DETAIL_LINES ? [...lines.slice(0, DETAIL_LINES - 1), `… and ${lines.length - DETAIL_LINES + 1} more`] : lines
}

/** Is this a real answer to that question? Only one of the buttons it showed counts. */
export const isAnswer = (ask: Pick<PendingAsk, 'id' | 'choices'> | undefined, value: unknown): value is AskAnswer =>
  !!ask && typeof value === 'object' && value !== null && (value as AskAnswer).id === ask.id && ask.choices.includes((value as AskAnswer).answer)

/** What the browser found out about the things a destructive call acts on, so the question can name them */
export type Targets = {
  /** tabs.remove, windows.remove: the tabs that would close */
  tabs?: { title?: string; url?: string }[]
  /** bookmarks.remove/removeTree: the bookmarks or folders, and how many bookmarks are inside */
  bookmarks?: { title?: string; url?: string; inside?: number }[]
  /** How many of the ids the call names do not exist (yet): such a call is not asked about, see execute() */
  missing?: number
  /** A recipe: its steps and what each would do now */
  recipe?: { name: string; steps: { step: string; plan: Record<string, unknown> }[] }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const host = (url: string | undefined) => {
  try {
    return url ? new URL(url).host : ''
  } catch {
    return ''
  }
}

const tabLine = (t: { title?: string; url?: string }) => {
  const h = host(t.url)
  return oneLine(`${t.title || t.url || '(untitled)'}${h && t.title ? ` — ${h}` : ''}`, 120)
}

const planWords: Record<string, (v: unknown) => string> = {
  wouldClose: v => `would close ${plural(Number(v), 'tab')}`,
  wouldSave: v => `would save ${plural(Number(v), 'tab')}`,
  wouldRegroup: () => 'would regroup the open tabs',
  savedToSessionFirst: () => 'saved to a session first',
  skipped: v => `skipped: ${v}`,
}

/** The question, in plain words, for a destructive call the user is asked to confirm */
export function describeConfirm(path: string, argsSummary: string, t: Targets = {}): { question: string; details: string[] } {
  if (t.recipe) {
    return {
      question: `Run the recipe “${t.recipe.name}”? It closes tabs (saved to a session first).`,
      details: capLines(t.recipe.steps.map(s => `${s.step}: ${Object.entries(s.plan).map(([k, v]) => (planWords[k] ? planWords[k](v) : `${k} ${v}`)).join(', ')}`)),
    }
  }
  if (t.tabs?.length && (path === 'tabs.remove' || path === 'windows.remove')) {
    const what = path === 'windows.remove' ? `a window with ${plural(t.tabs.length, 'tab')}` : plural(t.tabs.length, 'tab')
    return { question: `Close ${what}?`, details: capLines(t.tabs.map(tabLine)) }
  }
  if (t.bookmarks?.length && path === 'ext.bookmarksRemove') {
    return { question: `Remove ${plural(t.bookmarks.length, 'bookmark')}? They can be put back later (Bookmarks page, Removed, while the organizer is on).`, details: capLines(t.bookmarks.map(b => oneLine(`${b.title || b.url} — ${host(b.url ?? '') || b.url}`, 120))) }
  }
  if (t.bookmarks?.length && path === 'ext.bookmarksRemoveEmptyFolders') {
    return { question: `Remove ${plural(t.bookmarks.length, 'empty bookmark folder')}?`, details: capLines(t.bookmarks.map(b => oneLine(`${b.title || '(unnamed folder)'} (folder)`, 120))) }
  }
  if (t.bookmarks?.length && /^bookmarks\.remove(Tree)?$/.test(path)) {
    const inside = t.bookmarks.reduce((n, b) => n + (b.inside ?? 0), 0)
    const folders = t.bookmarks.filter(b => !b.url).length
    const what = folders ? `${plural(t.bookmarks.length, 'bookmark folder')}${inside ? ` with ${plural(inside, 'bookmark')} inside` : ''}` : plural(t.bookmarks.length, 'bookmark')
    return { question: `Delete ${what}?`, details: capLines(t.bookmarks.map(b => oneLine(b.url ? `${b.title || b.url} — ${host(b.url) || b.url}` : `${b.title || '(unnamed folder)'} (folder)`, 120))) }
  }
  const verbs: [RegExp, string][] = [
    [/^tabs\.remove$/, 'Close tabs?'],
    [/^windows\.remove$/, 'Close a window?'],
    [/^bookmarks\./, 'Delete bookmarks?'],
    [/^ext\.bookmarksRemoveEmptyFolders$/, 'Remove empty bookmark folders?'],
    [/^ext\.bookmarksRemove$/, 'Remove bookmarks? You can put them back.'],
    [/^history\.deleteAll$/, 'Delete your whole browsing history?'],
    [/^history\./, 'Delete from your browsing history?'],
    [/^browsingData\./, 'Clear browsing data?'],
    [/^cookies\.remove$/, 'Delete a cookie?'],
    [/^management\.setEnabled$/, 'Switch an extension on or off?'],
    [/^management\.uninstall/, 'Uninstall an extension?'],
    [/^downloads\./, 'Delete a download?'],
    [/^readingList\./, 'Remove a page from your reading list?'],
    [/^ext\.groupsSet$/, 'Replace all your Gambiarra groups?'],
    [/^(privacy|proxy|contentSettings)\./, 'Change a browser setting?'],
  ]
  const question = verbs.find(([re]) => re.test(path))?.[1] ?? `Allow ${path}?`
  return { question, details: argsSummary && argsSummary !== '[]' ? [oneLine(argsSummary, 300)] : [] }
}

/**
 * Whether a call the policy marks destructive runs, is asked about in the browser, or is refused: `--ask` asks; with
 * `confirmInBrowser` on every such call asks, `--confirm` or not; otherwise `--confirm` runs it and nothing refuses it.
 */
export function confirmRoute(needs: boolean, o: { confirm: boolean; ask: boolean; confirmInBrowser: boolean }): 'run' | 'ask' | 'refuse' {
  if (!needs) return 'run'
  // With the setting on, the assistant's own `confirm` counts for nothing: the user answers in the browser
  if (o.ask || o.confirmInBrowser) return 'ask'
  return o.confirm ? 'run' : 'refuse'
}
