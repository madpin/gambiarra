/**
 * The skill assistants read (skills/gambiarra-browser) must keep up with the command line: every command and exit code
 * is explained somewhere, every link works, and the extension's Skill tab shows every reference file.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMMANDS, EXIT_CODES } from '../../../bridge/describe.mjs'
import { frontMatter } from '../markdown'

const dir = resolve(__dirname, '../../../skills/gambiarra-browser')
const skillPath = join(dir, 'SKILL.md')
const skill = readFileSync(skillPath, 'utf8')
const references = readdirSync(join(dir, 'reference')).filter(f => f.endsWith('.md')).map(f => join(dir, 'reference', f))
const files = [skillPath, ...references]
const all = files.map(f => readFileSync(f, 'utf8')).join('\n')

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

describe('the gambiarra-browser skill', () => {
  it('has front matter with a name and a one-line description (no YAML that a stricter parser would read differently)', () => {
    const { data } = frontMatter(skill)
    expect(data.name).toBe('gambiarra-browser')
    expect(data.description?.length).toBeGreaterThan(80)
    expect(data.description!.length).toBeLessThanOrEqual(1024)
    // a plain YAML scalar cannot contain ": " or " #", nor start with a block indicator
    expect(data.description).not.toMatch(/: | #|^[>|'"]/)
  })

  it('explains every command of `gambiarra describe`, flags included', () => {
    const lines = all.split('\n')
    for (const { command } of COMMANDS as { command: string }[]) {
      const words = command.split(' ')
      const head = words.filter(w => !w.startsWith('--'))
      const flags = words.filter(w => w.startsWith('--'))
      const re = new RegExp(`gambiarra ${head.map(escape).join(' ')}\\b${flags.map(f => `.*${escape(f)}\\b`).join('')}`)
      expect(lines.some(l => re.test(l)), `gambiarra ${command}`).toBe(true)
    }
  })

  it('has every exit code in its exit code table', () => {
    for (const code of Object.keys(EXIT_CODES)) expect(skill, `exit ${code}`).toMatch(new RegExp(`^\\| ${code} \\|`, 'm'))
  })

  it('links only to files that exist, and links every reference file from SKILL.md', () => {
    for (const file of files) {
      for (const [, href] of readFileSync(file, 'utf8').matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^[a-z]+:/i.test(href)) continue
        const target = resolve(dirname(file), href.replace(/#.*/, ''))
        expect(existsSync(target), `${relative(dir, file)} → ${href}`).toBe(true)
      }
    }
    for (const ref of references) expect(skill, relative(dir, ref)).toContain(`](${relative(dir, ref)})`)
  })

  it('keeps SKILL.md short: the details are in the reference files', () => {
    expect(skill.split('\n').length).toBeLessThan(250)
  })

  it('is shown whole in the extension: the Skill tab imports every reference file', () => {
    const app = readFileSync(resolve(__dirname, '../../ui/SkillApp.tsx'), 'utf8')
    for (const ref of references) {
      const rel = relative(dir, ref)
      expect(app, rel).toContain(`skills/gambiarra-browser/${rel}?raw`)
      expect(app, rel).toContain(`path: '${rel}'`)
    }
  })

  it('has evals in the format of `claude plugin eval`: a prompt and a grader per case', () => {
    const cases = readdirSync(join(dir, 'evals'), { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== 'results')
    expect(cases.length).toBeGreaterThanOrEqual(12)
    for (const c of cases) {
      const prompt = readFileSync(join(dir, 'evals', c.name, 'prompt.md'), 'utf8')
      const grader = readFileSync(join(dir, 'evals', c.name, 'graders', 'criteria.md'), 'utf8')
      expect(prompt, c.name).toMatch(/^---\nmax_turns: \d+\nallowed_tools: \[[^\]]+\]\n---\n/)
      expect(grader, c.name).toMatch(/^---\ntype: llm\nweight: \d+\n---\n/)
    }
  })
})
