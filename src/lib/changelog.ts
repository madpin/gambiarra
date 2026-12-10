/**
 * The changelog as data, so the settings can show "What's new" from the same CHANGELOG.md that lives in the repo
 * (Keep a Changelog format). Pure and dependency-free.
 */
export type ReleaseSection = { title: string; items: string[] }
export type Release = {
  version: string
  date?: string
  unreleased: boolean
  /** Text directly under the version heading, before the first section */
  intro: string[]
  sections: ReleaseSection[]
}

export function parseChangelog(markdown: string): Release[] {
  const releases: Release[] = []
  let release: Release | undefined
  let section: ReleaseSection | undefined
  let item: string[] | undefined
  const closeItem = () => {
    if (item && section) section.items.push(item.join(' ').trim())
    item = undefined
  }

  for (const raw of markdown.split('\n')) {
    const heading = /^## \[([^\]]+)\](?: - (\S+))?/.exec(raw)
    if (heading) {
      closeItem()
      section = undefined
      release = { version: heading[1], date: heading[2], unreleased: /^unreleased$/i.test(heading[1]), intro: [], sections: [] }
      releases.push(release)
      continue
    }
    if (!release) continue
    const sub = /^### (.+)/.exec(raw)
    if (sub) {
      closeItem()
      section = { title: sub[1].trim(), items: [] }
      release.sections.push(section)
      continue
    }
    const bullet = /^(?:[-*]|\d+\.) (.+)/.exec(raw)
    if (bullet && section) {
      closeItem()
      item = [bullet[1]]
    } else if (item && /^\s+\S/.test(raw)) item.push(raw.trim()) // a wrapped line of the item above
    else if (!raw.trim()) closeItem()
    else if (!section) release.intro.push(raw.trim())
  }
  closeItem()
  return releases
}

/** What the user is shown: released versions only, newest first as written in the file */
export const publishedReleases = (markdown: string) => parseChangelog(markdown).filter(r => !r.unreleased && (r.sections.length || r.intro.length))

export type Inline = { type: 'text' | 'bold' | 'code' | 'link' | 'key'; text: string; href?: string; local?: true }

/**
 * `**bold**`, `` `code` ``, `[text](https://…)` and `<kbd>K</kbd>` (a key, as GitHub shows it): all the markdown the changelog
 * uses inside a line. No other HTML is understood, and none is ever produced: a key becomes a `key` token, not markup.
 * A link to a relative `.md` file (`[x](reference/a.md)`, the skill's reference files) is a link too, with `local: true`:
 * it is not an address the page can open, so the viewer decides what to do with it.
 */
export function inlineTokens(text: string): Inline[] {
  const out: Inline[] = []
  const re = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+|(?:\.{1,2}\/)?[\w-]+(?:\/[\w-]+)*\.md(?:#[\w-]+)?)\)|<kbd>([^<]{1,20})<\/kbd>/g
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ type: 'text', text: text.slice(last, m.index) })
    if (m[1] !== undefined) out.push({ type: 'bold', text: m[1] })
    else if (m[2] !== undefined) out.push({ type: 'code', text: m[2] })
    else if (m[5] !== undefined) out.push({ type: 'key', text: m[5] })
    else out.push({ type: 'link', text: m[3], href: m[4], ...(/^https?:/.test(m[4]) ? {} : { local: true }) })
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}
