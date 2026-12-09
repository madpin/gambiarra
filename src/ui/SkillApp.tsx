/**
 * The skill the assistants read, shown as it is: the files Claude Code and Codex load (skills/gambiarra-browser/SKILL.md
 * and the reference files it links to). Each file is its own import, so any bundler can inline it; skill.test.ts checks
 * that every file in reference/ is listed here.
 */
import { useState } from 'preact/hooks'
import skill from '../../skills/gambiarra-browser/SKILL.md?raw'
import asking from '../../skills/gambiarra-browser/reference/asking-and-handoffs.md?raw'
import commands from '../../skills/gambiarra-browser/reference/commands.md?raw'
import config from '../../skills/gambiarra-browser/reference/config-and-groups.md?raw'
import pageAccess from '../../skills/gambiarra-browser/reference/page-access.md?raw'
import pageApis from '../../skills/gambiarra-browser/reference/page-apis.md?raw'
import reading from '../../skills/gambiarra-browser/reference/reading-pages.md?raw'
import recipes from '../../skills/gambiarra-browser/reference/recipes-and-tidying.md?raw'
import { type Block, frontMatter, parseBlocks } from '../lib/markdown'
import { Icon } from './icons'
import { Choice, CopyCode, Inline, Row, Section } from './kit'

/** Paths relative to the skill folder, as the files link to each other */
export const SKILL_FILES: { path: string; label: string; text: string }[] = [
  { path: 'SKILL.md', label: 'Skill', text: skill },
  { path: 'reference/commands.md', label: 'Commands', text: commands },
  { path: 'reference/reading-pages.md', label: 'Reading pages', text: reading },
  { path: 'reference/page-apis.md', label: 'Page APIs', text: pageApis },
  { path: 'reference/asking-and-handoffs.md', label: 'Asking', text: asking },
  { path: 'reference/recipes-and-tidying.md', label: 'Recipes, bookmarks', text: recipes },
  { path: 'reference/config-and-groups.md', label: 'Settings', text: config },
  { path: 'reference/page-access.md', label: 'Page access', text: pageAccess },
]

const { data } = frontMatter(skill)
const parsed = new Map(SKILL_FILES.map(f => [f.path, parseBlocks(frontMatter(f.text).body)]))

/** `href` as written in the file at `from`, as a path relative to the skill folder (no anchor) */
function resolveLink(from: string, href: string): string {
  const parts = from.split('/').slice(0, -1)
  for (const p of href.replace(/#.*/, '').split('/')) {
    if (p === '..') parts.pop()
    else if (p !== '.') parts.push(p)
  }
  return parts.join('/')
}

function Doc({ blocks, onLink }: { blocks: Block[]; onLink: (href: string) => void }) {
  const L = (text: string) => <Inline text={text} onLocalLink={onLink} />
  return (
    <div class="doc">
      {blocks.map((b, i) =>
        b.type === 'heading' ? (b.level === 1 ? <h2 key={i}>{L(b.text)}</h2> : <h3 key={i}>{L(b.text)}</h3>)
        : b.type === 'paragraph' ? <p key={i}>{L(b.text)}</p>
        : b.type === 'list' ? (b.ordered ? <ol key={i}>{b.items.map(t => <li key={t}>{L(t)}</li>)}</ol> : <ul key={i}>{b.items.map(t => <li key={t}>{L(t)}</li>)}</ul>)
        : b.type === 'code' ? <pre key={i}><code>{b.text}</code></pre>
        : (
          <table key={i} class="doc-table">
            <thead><tr>{b.header.map(h => <th key={h}>{L(h)}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{L(c)}</td>)}</tr>)}</tbody>
          </table>
        ),
      )}
    </div>
  )
}

export function SkillApp() {
  const [view, setView] = useState<'formatted' | 'raw'>('formatted')
  const [path, setPath] = useState('SKILL.md')
  const [copied, setCopied] = useState(false)
  const file = SKILL_FILES.find(f => f.path === path) ?? SKILL_FILES[0]
  const follow = (href: string) => {
    const target = resolveLink(file.path, href)
    if (parsed.has(target)) (setPath(target), scrollTo({ top: 0 }))
  }
  const copy = async () => {
    await navigator.clipboard.writeText(skill)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }
  return (
    <>
      <Section title="What your assistants are taught" description="A skill is a short instruction file that Claude Code and Codex load when a task matches. This is the whole of it: how to call the browser, what is allowed, and when to ask you first.">
        <Row title={<>Skill <code>{data.name}</code></>} description="Installed as a link into this checkout, so it is always the text below.">
          <button onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={16} /> {copied ? 'Copied' : 'Copy skill text'}</button>
        </Row>
        <Row title="Install it" description="Claude Code and Codex, once. (make skills-copy copies it instead of linking.)" stacked>
          <CopyCode>make skills</CopyCode>
        </Row>
      </Section>
      <div class="toolbar">
        <Choice label="Document" value={file.path} onChange={setPath} options={SKILL_FILES.map(f => ({ value: f.path, label: f.label }))} />
        <Choice label="View" value={view} onChange={setView} options={[{ value: 'formatted', label: 'Formatted' }, { value: 'raw', label: 'Raw text' }]} />
      </div>
      {view === 'formatted' ? (
        <>
          {file.path === 'SKILL.md' ? <p class="doc-description"><span class="muted">When it is used:</span> <Inline text={data.description ?? ''} /></p> : <p class="doc-description muted"><code>{file.path}</code>, read by assistants when the skill links to it</p>}
          <Doc blocks={parsed.get(file.path)!} onLink={follow} />
        </>
      ) : (
        <pre class="doc raw" aria-label={file.path === 'SKILL.md' ? 'Raw skill text' : `Raw text of ${file.path}`}><code>{file.text}</code></pre>
      )}
    </>
  )
}
