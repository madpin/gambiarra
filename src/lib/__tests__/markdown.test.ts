import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { frontMatter, parseBlocks } from '../markdown'

describe('frontMatter', () => {
  it('splits the header from the body', () => {
    const { data, body } = frontMatter('---\nname: x\ndescription: A thing: with a colon\n---\n# Title\n')
    expect(data).toEqual({ name: 'x', description: 'A thing: with a colon' })
    expect(body).toBe('# Title\n')
  })
  it('copes without one', () => expect(frontMatter('# T').data).toEqual({}))
})

describe('parseBlocks', () => {
  const blocks = parseBlocks('# Title\n\nSome **text**\nover two lines.\n\n## Part\n- one\n  wrapped\n- two\n\n1. first\n2. second\n\n```bash\ngambiarra status\n```\n\n| a | b |\n| --- | --- |\n| 1 | `x` |\n')
  it('reads headings, paragraphs, lists, code and tables', () => {
    expect(blocks.map(b => b.type)).toEqual(['heading', 'paragraph', 'heading', 'list', 'list', 'code', 'table'])
    expect(blocks[1]).toEqual({ type: 'paragraph', text: 'Some **text** over two lines.' })
    expect(blocks[3]).toEqual({ type: 'list', ordered: false, items: ['one wrapped', 'two'] })
    expect(blocks[4]).toMatchObject({ ordered: true, items: ['first', 'second'] })
    expect(blocks[5]).toEqual({ type: 'code', lang: 'bash', text: 'gambiarra status' })
    expect(blocks[6]).toEqual({ type: 'table', header: ['a', 'b'], rows: [['1', '`x`']] })
  })
  it('reads the real skill: it has the rules, the exit codes table and the commands', () => {
    const { data, body } = frontMatter(readFileSync(join(process.cwd(), 'skills/gambiarra-browser/SKILL.md'), 'utf8'))
    expect(data.name).toBe('gambiarra-browser')
    const real = parseBlocks(body)
    expect(real.some(b => b.type === 'table')).toBe(true)
    expect(real.some(b => b.type === 'code' && b.text.includes('gambiarra status'))).toBe(true)
    expect(real.filter(b => b.type === 'heading').length).toBeGreaterThan(4)
    // Nothing fell through as a stray paragraph that starts like a block
    for (const b of real) if (b.type === 'paragraph') expect(b.text).not.toMatch(/^(\||```|#)/)
  })
})
