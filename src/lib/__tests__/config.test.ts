import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../../core/settings'
import { CONFIG_FORMAT, featureNeeds, keepBridge, parseSnapshot, planSettingsPatch, snapshot, upsertGroups } from '../config'
import { checkCall, needsConfirm } from '../bridge'
import { defaultGroupOptions } from '../groups'
import { defaultAppearance } from '../themes'
import { defaultNotifications } from '../notify'

const g = (id: string, title: string, ...matchers: string[]) => ({ id, title, color: 'blue' as const, options: defaultGroupOptions(), matchers })

describe('snapshot', () => {
  it('round-trips settings, groups and appearance', () => {
    const settings = { ...defaultSettings(), collapse: { ...defaultSettings().collapse, enabled: true } }
    const file = snapshot('0.4.0', settings, [g('a', 'Work', 'github.com')], { theme: 'dark', accent: 'teal', notifications: { ...defaultNotifications(), position: 'top-right' } })
    const parsed = parseSnapshot(JSON.parse(JSON.stringify(file)))!
    expect(file.format).toBe(CONFIG_FORMAT)
    expect(parsed.settings!.collapse.enabled).toBe(true)
    expect(parsed.groups.map(x => x.title)).toEqual(['Work'])
    expect(parsed.appearance).toEqual({ theme: 'dark', accent: 'teal', notifications: { ...defaultNotifications(), position: 'top-right' } })
  })
  it('does not take a bare list of groups for a snapshot', () => {
    expect(parseSnapshot([g('a', 'Work', 'x.com')])).toBeUndefined()
    expect(parseSnapshot(null)).toBeUndefined()
  })
  it('normalizes what a hand-edited file says', () => {
    const parsed = parseSnapshot({ format: CONFIG_FORMAT, settings: { collapse: { delaySeconds: 1 } }, groups: [{ nope: 1 }], appearance: { theme: 'bogus' } })!
    expect(parsed.settings!.collapse.delaySeconds).toBeGreaterThanOrEqual(30)
    expect(parsed.groups).toEqual([])
    expect(parsed.appearance).toEqual(defaultAppearance)
  })
  it('never lets a file change the bridge switch', () => {
    const current = defaultSettings()
    const incoming = { ...defaultSettings(), bridge: { enabled: true } }
    expect(keepBridge(incoming, current).bridge.enabled).toBe(false)
  })
})

describe('planSettingsPatch: closing tabs on a timer', () => {
  it('is for the user to switch on, not an assistant', () => {
    expect(planSettingsPatch(defaultSettings(), { staleTabs: { enabled: true, autoClose: true } })).toMatchObject({ ok: false, error: expect.stringContaining('for the user') })
  })
  it('lets an assistant change the rest of the setting, and switch it off', () => {
    expect(planSettingsPatch(defaultSettings(), { staleTabs: { enabled: true, days: 30 } })).toMatchObject({ ok: true })
    const on = { ...defaultSettings(), staleTabs: { ...defaultSettings().staleTabs, enabled: true, autoClose: true } }
    expect(planSettingsPatch(on, { staleTabs: { days: on.staleTabs.days + 7 } }).ok).toBe(true)
    expect(planSettingsPatch(on, { staleTabs: { autoClose: false } })).toMatchObject({ ok: true })
    expect(planSettingsPatch(on, { staleTabs: { enabled: false } })).toMatchObject({ ok: true })
  })
  it('does not let an assistant make an automatic closing close more', () => {
    const on = { ...defaultSettings(), staleTabs: { ...defaultSettings().staleTabs, enabled: true, autoClose: true, days: 14, skipGrouped: true } }
    const refused = { ok: false, error: expect.stringContaining('for the user') }
    expect(planSettingsPatch(on, { staleTabs: { days: 1 } })).toMatchObject(refused)
    expect(planSettingsPatch(on, { staleTabs: { skipGrouped: false } })).toMatchObject(refused)
    // Ticked earlier, then the feature switched off: switching it back on would start closing again
    const off = { ...on, staleTabs: { ...on.staleTabs, enabled: false } }
    expect(planSettingsPatch(off, { staleTabs: { enabled: true } })).toMatchObject(refused)
    expect(planSettingsPatch(off, { staleTabs: { days: 1 } })).toMatchObject(refused)
    expect(planSettingsPatch(off, { staleTabs: { days: 30 } })).toMatchObject({ ok: true })
  })
})

describe('planSettingsPatch', () => {
  it('changes one setting and leaves the rest', () => {
    const plan = planSettingsPatch(defaultSettings(), { collapse: { enabled: true, delaySeconds: 600 } })
    expect(plan).toMatchObject({ ok: true, turnedOn: ['collapse'] })
    if (plan.ok) expect(plan.settings.collapse).toMatchObject({ enabled: true, delaySeconds: 600, onNewTab: false })
  })
  it('refuses to touch the bridge: an assistant must not widen or keep its own access', () => {
    expect(planSettingsPatch(defaultSettings(), { bridge: { enabled: false } })).toMatchObject({ ok: false, error: expect.stringContaining('for the user') })
    expect(planSettingsPatch(defaultSettings(), { bridge: { enabled: true }, collapse: { enabled: true } }).ok).toBe(false)
  })
  it('refuses unknown features and malformed input instead of ignoring them', () => {
    expect(planSettingsPatch(defaultSettings(), { nothing: {} }).ok).toBe(false)
    expect(planSettingsPatch(defaultSettings(), { collapse: true }).ok).toBe(false)
    expect(planSettingsPatch(defaultSettings(), 'x').ok).toBe(false)
  })
  it('knows the gesture compass needs site access', () => {
    expect(featureNeeds.gestures).toEqual({ origins: ['<all_urls>'] })
  })
  it('reports what was switched on, so permissions can be checked', () => {
    const plan = planSettingsPatch(defaultSettings(), { share: { enabled: true } })
    expect(plan).toMatchObject({ ok: true, turnedOn: ['share'] })
  })
})

describe('upsertGroups', () => {
  it('replaces by id, merges by name and color, adds the rest, deletes nothing', () => {
    const existing = [g('a', 'Work', 'github.com'), g('b', 'News', 'bbc.com')]
    const result = upsertGroups(existing, [g('a', 'Work', 'gitlab.com'), g('x', 'News', 'cnn.com'), g('y', 'Fun', 'xkcd.com')])
    if ('error' in result) throw new Error(result.error)
    expect(result.groups.map(x => x.title)).toEqual(['Work', 'News', 'Fun'])
    expect(result.groups[0].matchers).toEqual(['gitlab.com'])
    expect(result.groups[1].matchers).toEqual(['bbc.com', 'cnn.com'])
  })
  it('explains invalid input', () => {
    expect(upsertGroups([], [])).toHaveProperty('error')
    expect(upsertGroups([], [{ title: 'x' }])).toHaveProperty('error')
  })
})

describe('the config capability in the bridge policy', () => {
  it('is off until the user ticks it', () => {
    expect(checkCall('ext.configSet', ['tabs'], false)).toMatchObject({ ok: false, reason: 'capability-off', capability: 'config' })
    expect(checkCall('ext.configGet', ['config'], false)).toMatchObject({ ok: true })
  })
  it('asks before replacing the whole list of groups, not before adding to it', () => {
    expect(needsConfirm('ext.groupsSet')).toBe(true)
    expect(checkCall('ext.groupsSet', ['config'], false)).toMatchObject({ ok: false, reason: 'needs-confirm' })
    expect(checkCall('ext.groupsUpsert', ['config'], false)).toMatchObject({ ok: true })
  })
})
