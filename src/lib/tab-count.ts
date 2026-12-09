export type TabCountStyle = 'parentheses' | 'brackets' | 'dot'

export const tabCountStyles: readonly TabCountStyle[] = [
  'parentheses',
  'brackets',
  'dot',
]

const formats: Record<TabCountStyle, (count: number) => string> = {
  parentheses: count => `(${count})`,
  brackets: count => `[${count}]`,
  dot: count => `· ${count}`,
}

/** Matches a trailing count in any style, so switching styles never stacks suffixes */
const tabCountRegex = /(?:^|\s)(?:\(\d+\)|\[\d+\]|·\s\d+)$/

export function stripTabCount(title: string) {
  return title.replace(tabCountRegex, '')
}

export function withTabCount(
  title: string,
  count: number,
  style: TabCountStyle = 'parentheses',
) {
  const base = stripTabCount(title)
  const suffix = formats[style](count)
  return base ? `${base} ${suffix}` : suffix
}
