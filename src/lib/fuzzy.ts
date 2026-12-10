/**
 * Fuzzy matching and ranking for the command center. Pure (no browser APIs), unit tested.
 *
 * A query is split into words; every word must match some field of an item, in any order. A word matches, from the
 * best to the weakest: at the start of the text, at the start of a word, by the initials of the words ("tg" → "Tab
 * groups"), anywhere inside, as letters in order with gaps ("gthb" → "github"), and, once it is long enough
 * (`SIMILAR_MIN` letters), by similarity: a word that differs by a typo or two ("gihtub", "bookmakrs").
 */

/** Words shorter than this only match exactly or by their letters in order: similarity would match almost anything */
export const SIMILAR_MIN = 4

/** Lowercase, accents removed, so "Café" matches "cafe" */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** What is worth matching in an address: the host without `www.` and the path, never the scheme or the query */
export function urlText(url: string | undefined): { host: string; path: string } {
  if (!url) return { host: '', path: '' }
  try {
    const u = new URL(url)
    return { host: u.hostname.replace(/^www\./, ''), path: decodeURIComponent(u.pathname === '/' ? '' : u.pathname) }
  } catch {
    return { host: '', path: url }
  }
}

export const queryWords = (query: string) => normalize(query).split(/\s+/).filter(Boolean)

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c)
const splitWords = (text: string) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** Edits (insert, delete, change, swap two neighbours) to turn `a` into `b`, giving up past `max` */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev2: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1)
      row.push(v)
      best = Math.min(best, v)
    }
    if (best > max) return max + 1
    prev2 = prev
    prev = row
  }
  return prev[b.length]
}

/** How many typos a word of this length may have and still count as similar */
export const allowedEdits = (length: number) => (length < SIMILAR_MIN ? 0 : length < 8 ? 1 : 2)

/** Letters of `word` in order inside `text`, as tight as possible: the score falls with the gaps (0 when absent or too loose) */
function inOrder(word: string, text: string): number {
  let best = 0
  for (let start = text.indexOf(word[0]); start !== -1; start = text.indexOf(word[0], start + 1)) {
    let at = start
    let ok = true
    for (let k = 1; k < word.length; k++) {
      at = text.indexOf(word[k], at + 1)
      if (at === -1) {
        ok = false
        break
      }
    }
    if (!ok) break
    const span = at - start + 1
    best = Math.max(best, word.length / span)
  }
  // Letters scattered over more than twice the word's length are a coincidence, not a match
  return best >= 0.5 ? 0.25 + 0.3 * best : 0
}

/**
 * How well one query word matches a text (both normalized): 1 at the start, down to about 0.3 for a similar word, 0 for
 * no match. `loose` allows letters with gaps and similar words; addresses use it for their host only, because a long
 * path contains the letters of almost anything.
 */
export function wordScore(word: string, text: string, loose = true, words = loose ? splitWords(text) : [], initials = words.map(w => w[0]).join('')): number {
  if (!word || !text) return 0
  const at = text.indexOf(word)
  if (at === 0) return 1
  if (at > 0) {
    // At the start of a word somewhere in the text, else inside a word
    for (let i = at; i !== -1; i = text.indexOf(word, i + 1)) if (!isWordChar(text[i - 1])) return 0.9
    return 0.7
  }
  if (!loose) return 0
  if (word.length >= 2 && initials.length >= word.length && initials.startsWith(word)) return 0.8
  if (word.length >= 2 && initials.length >= 2 && initials.includes(word)) return 0.65
  let best = word.length >= 2 ? inOrder(word, text) : 0
  const edits = allowedEdits(word.length)
  if (edits) {
    for (const w of words) {
      // The whole word, or its start (what is typed so far): "githbu" is "github" with two letters swapped
      const d = Math.min(editDistance(word, w, edits), w.length > word.length ? editDistance(word, w.slice(0, word.length), edits) : edits + 1)
      if (d <= edits) best = Math.max(best, 0.5 - 0.1 * d)
    }
  }
  return best
}

export type Field = { text: string; weight?: number; loose?: boolean; /** Filled in by `fields` */ words?: string[]; initials?: string }

/** Prepares fields once (normalized, split into words), so a keystroke only compares */
export function fields(...list: (Field | undefined | false)[]): Field[] {
  return list.flatMap(f => {
    if (!f || !f.text) return []
    const text = normalize(f.text)
    const words = splitWords(text)
    return [{ text, weight: f.weight ?? 1, loose: f.loose ?? true, words, initials: words.map(w => w[0]).join('') }]
  })
}

/** Every word must match some field; the score is their average, with a bonus when the whole query appears as typed */
export function itemScore(words: readonly string[], prepared: readonly Field[], phrase = words.join(' ')): number {
  if (!words.length) return 0
  let sum = 0
  for (const w of words) {
    let best = 0
    for (const f of prepared) best = Math.max(best, (f.weight ?? 1) * wordScore(w, f.text, f.loose, f.words, f.initials))
    if (!best) return 0
    sum += best
  }
  const whole = words.length > 1 && prepared.some(f => f.text.includes(phrase)) ? 0.15 : 0
  return sum / words.length + whole
}

export const sectionIds = ['tools', 'tabs', 'bookmarks', 'history'] as const
export type SectionId = (typeof sectionIds)[number]

export type Candidate<T> = {
  item: T
  fields: Field[]
  /** Items with the same key are one thing: only the first section's is listed (an open tab beats its bookmark) */
  key?: string
  /** Breaks ties within a section: higher first (last used, visits) */
  boost?: number
}

export type Ranked<T> = { section: SectionId; items: T[] }

export const defaultLimits: Record<SectionId, number> = { tools: 6, tabs: 8, bookmarks: 6, history: 8 }

/**
 * The results, by section in a fixed order: tools and apps, open tabs, bookmarks, history. Within a section by score,
 * then `boost`. An empty query lists each section's first items as given (the caller orders them).
 */
export function rank<T>(query: string, sources: Partial<Record<SectionId, readonly Candidate<T>[]>>, limits: Partial<Record<SectionId, number>> = {}): Ranked<T>[] {
  const words = queryWords(query)
  const phrase = words.join(' ')
  const seen = new Set<string>()
  const out: Ranked<T>[] = []
  for (const section of sectionIds) {
    const limit = limits[section] ?? defaultLimits[section]
    const scored: { c: Candidate<T>; score: number; order: number }[] = []
    ;(sources[section] ?? []).forEach((c, order) => {
      if (c.key && seen.has(c.key)) return
      const score = words.length ? itemScore(words, c.fields, phrase) : 1
      if (score > 0) scored.push({ c, score, order })
    })
    if (words.length) scored.sort((a, b) => b.score - a.score || (b.c.boost ?? 0) - (a.c.boost ?? 0) || a.order - b.order)
    const kept = scored.slice(0, limit)
    for (const { c } of kept) if (c.key) seen.add(c.key)
    if (kept.length) out.push({ section, items: kept.map(k => k.c.item) })
  }
  return out
}

/**
 * Does the query look like an address to open as it is? Returns it with a scheme, and whether that is beyond doubt
 * (a scheme, a path, localhost or an IP address). A bare `name.ext` may be a file name ("package.json") as well as a
 * site, so it should not jump ahead of what was found.
 */
export function asAddress(query: string): { url: string; sure: boolean } | undefined {
  const q = query.trim()
  if (!q || /\s/.test(q)) return undefined
  if (/^https?:\/\/\S+$/i.test(q)) return { url: q, sure: true }
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/\S*)?$/i.test(q)) return { url: `http://${q}`, sure: true }
  if (/^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.[\p{L}]{2,}(:\d+)?(\/\S*)?$/u.test(q)) return { url: `https://${q}`, sure: /[/:]/.test(q) }
  return undefined
}
