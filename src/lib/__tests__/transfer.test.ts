import { describe, expect, it } from 'vitest'
import { defaultGroupOptions } from '../groups'
import { snapshot } from '../config'
import { defaultSettings } from '../../core/settings'
import { exportFileName, planImport } from '../transfer'
import { defaultNotifications } from '../notify'

const g = (id: string, title: string, ...matchers: string[]) => ({ id, title, color: 'blue' as const, options: defaultGroupOptions(), matchers })

describe('planImport', () => {
  const file = JSON.stringify([g('x', 'Work', 'github.com'), g('y', 'News', 'news.ycombinator.com')])
  it('merges into what you have: same name and color are combined, the rest added', () => {
    const plan = planImport(file, [g('a', 'Work', 'example.com')], 'merge')
    expect(plan).toMatchObject({ ok: true, added: 1, merged: 1, total: 2 })
    if (plan.ok) expect(plan.groups.find(x => x.title === 'Work')!.matchers).toEqual(['example.com', 'github.com'])
  })
  it('replaces everything on request', () => {
    const plan = planImport(file, [g('a', 'Old', 'old.test')], 'replace')
    expect(plan).toMatchObject({ ok: true, total: 2 })
    if (plan.ok) expect(plan.groups.map(x => x.title)).toEqual(['Work', 'News'])
  })
  it('explains what went wrong in plain words', () => {
    expect(planImport('not json', [], 'merge')).toMatchObject({ ok: false, error: expect.stringContaining('not a JSON file') })
    expect(planImport('{"a":1}', [], 'merge')).toMatchObject({ ok: false, error: expect.stringContaining('No groups found') })
    expect(planImport('[]', [], 'merge').ok).toBe(false)
  })
  it('still takes a bare list, as Auto-Group Tabs writes it, without touching settings', () => {
    const plan = planImport(file, [], 'merge')
    expect(plan).toMatchObject({ ok: true, total: 2 })
    if (plan.ok) expect(plan.settings).toBeUndefined()
  })
  it('takes a full export: groups, settings and appearance', () => {
    const full = JSON.stringify(snapshot('0.4.0', defaultSettings(), [g('x', 'Work', 'github.com')], { theme: 'dark', accent: 'rose', notifications: defaultNotifications() }))
    const plan = planImport(full, [], 'replace')
    expect(plan).toMatchObject({ ok: true, total: 1, appearance: { theme: 'dark', accent: 'rose' } })
    if (plan.ok) expect(plan.settings).toBeDefined()
  })
  it('accepts a full export that has no groups', () => {
    const full = JSON.stringify(snapshot('0.4.0', defaultSettings(), [], { theme: 'dark', accent: 'rose', notifications: defaultNotifications() }))
    expect(planImport(full, [g('a', 'Keep', 'k.com')], 'merge')).toMatchObject({ ok: true, total: 0 })
  })
  it('names the export file by date', () => {
    expect(exportFileName(new Date('2026-12-04T10:00:00Z'))).toBe('gambiarra-config-2026-12-04.json')
  })
})
