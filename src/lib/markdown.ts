/**
 * Just enough markdown to show the assistant skill (SKILL.md) as a page: front matter, headings, paragraphs, lists,
 * tables and fenced code. Inline formatting is src/lib/changelog.ts's `inlineTokens`. No HTML is ever produced.
 */
export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'code'; text: string; lang: string }
  | { type: 'table'; header: string[]; rows: string[][] }

export function frontMatter(markdown: string): { data: Record<string, string>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(markdown)
  if (!m) return { data: {}, body: markdown }
  const data: Record<string, string> = {}
  for (const line of m[1].split('\n')) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line)
    if (kv) data[kv[1]] = kv[2]
  }
  return { data, body: markdown.slice(m[0].length) }
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())

export function parseBlocks(markdown: string): Block[] {
  const lines = markdown.split('\n')
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const fence = /^```(\w*)/.exec(line)
    if (fence) {
      const code: string[] = []
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i])
      i++
      blocks.push({ type: 'code', lang: fence[1], text: code.join('\n') })
      continue
    }
    const heading = /^(#{1,3}) (.+)/.exec(line)
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length as 1 | 2 | 3, text: heading[2].trim() })
      i++
      continue
    }
    if (line.startsWith('|') && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1] ?? '')) {
      const header = cells(line)
      const rows: string[][] = []
      for (i += 2; i < lines.length && lines[i].startsWith('|'); i++) rows.push(cells(lines[i]))
      blocks.push({ type: 'table', header, rows })
      continue
    }
    const bullet = /^([-*]|\d+\.) (.+)/.exec(line)
    if (bullet) {
      const ordered = /\d/.test(bullet[1])
      const items: string[] = []
      while (i < lines.length) {
        const m = /^([-*]|\d+\.) (.+)/.exec(lines[i])
        if (m && /\d/.test(m[1]) === ordered) items.push(m[2])
        else if (items.length && /^\s+\S/.test(lines[i])) items[items.length - 1] += ' ' + lines[i].trim()
        else break
        i++
      }
      blocks.push({ type: 'list', ordered, items })
      continue
    }
    if (!line.trim() || /^---+$/.test(line.trim())) {
      i++
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,3} |```|\||([-*]|\d+\.) )/.test(lines[i])) para.push(lines[i++].trim())
    blocks.push({ type: 'paragraph', text: para.join(' ') })
  }
  return blocks
}
