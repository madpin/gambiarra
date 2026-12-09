import { describe, expect, it } from 'vitest'
import { DEAD_ZONE, FORCE_SKIP_SELECTOR, SKIP_SELECTOR, actionGroups, actions, actionIds, nextGroup, defaultGestureActions, directionOf, directions, normalizeGestureActions, onSelectedText, pageActions, gesturePresets, matchingPreset, repeatedDirections, compassLayout } from '../gestures'

describe('directionOf', () => {
  it('is undefined inside the dead zone', () => {
    expect(directionOf(0, 0)).toBeUndefined()
    expect(directionOf(DEAD_ZONE - 1, 0)).toBeUndefined()
  })
  it('maps the eight axes (y grows downward)', () => {
    const d = 100
    expect([directionOf(0, -d), directionOf(d, -d), directionOf(d, 0), directionOf(d, d), directionOf(0, d), directionOf(-d, d), directionOf(-d, 0), directionOf(-d, -d)]).toEqual([...directions])
  })
  it('uses 45 degree sectors', () => {
    expect(directionOf(30, -100)).toBe('n')
    expect(directionOf(60, -100)).toBe('ne')
    expect(directionOf(-30, -100)).toBe('n')
    expect(directionOf(-100, -30)).toBe('w')
  })
})

describe('normalizeGestureActions', () => {
  it('fills defaults and drops unknown actions', () => {
    expect(normalizeGestureActions(undefined)).toEqual(defaultGestureActions())
    const n = normalizeGestureActions({ n: 'reload', e: 'launch-missiles', zz: 'back' })
    expect(n.n).toBe('reload')
    expect(n.e).toBe(defaultGestureActions().e)
    expect(Object.keys(n)).toHaveLength(8)
  })
  it('defaults are all real actions', () => {
    for (const a of Object.values(defaultGestureActions())) expect(actionIds).toContain(a)
  })
})

describe('the action picker', () => {
  it('lists every action once, each with a label', () => {
    const listed = actionGroups.flatMap(g => g.ids)
    expect([...listed].sort()).toEqual(actionIds.filter(id => id !== 'none').sort())
    for (const id of actionIds) expect(actions[id].label).toBeTruthy()
  })
})

describe('nextGroup', () => {
  it('goes from no group to the first, along the groups, and out after the last', () => {
    const groups = [10, 11, 12]
    expect(nextGroup(-1, groups)).toBe(10)
    expect(nextGroup(10, groups)).toBe(11)
    expect(nextGroup(12, groups)).toBeUndefined()
  })
  it('has nowhere to go without groups, and recovers from an unknown group', () => {
    expect(nextGroup(-1, [])).toBeUndefined()
    expect(nextGroup(99, [10, 11])).toBe(10)
  })
})

describe('opening the compass', () => {
  it('a double-click on the selected word is selecting text; one beside it is not', () => {
    const word = [{ left: 100, top: 50, right: 140, bottom: 66 }]
    expect(onSelectedText(120, 58, word)).toBe(true)
    expect(onSelectedText(141, 58, word)).toBe(true) // within the slack
    expect(onSelectedText(400, 58, word)).toBe(false)
    expect(onSelectedText(120, 90, word)).toBe(false)
    expect(onSelectedText(120, 58, [{ left: 100, top: 50, right: 100, bottom: 66 }])).toBe(false) // an empty rectangle
  })
  it('skips what acts on a click and apps that use double-click; forcing still skips fields and links', () => {
    for (const s of ['input', 'a[href]', 'button', '[role=application]', 'canvas']) expect(SKIP_SELECTOR.split(',')).toContain(s)
    for (const s of ['img', 'svg']) expect(SKIP_SELECTOR.split(',')).not.toContain(s)
    for (const s of ['input', 'a[href]', 'textarea']) expect(FORCE_SKIP_SELECTOR.split(',')).toContain(s)
    expect(FORCE_SKIP_SELECTOR.split(',')).not.toContain('button')
  })
  it('every action is in the picker once, and the page runs its own copies and scrolls', () => {
    const listed = actionGroups.flatMap(g => g.ids)
    expect(new Set(listed).size).toBe(listed.length)
    expect([...listed, 'none'].sort()).toEqual([...actionIds].sort())
    expect(pageActions).toContain('copyRich')
    expect(pageActions).not.toContain('closeTab')
  })
})

describe('presets', () => {
  it('use only known actions, have unique ids, and the first is the default', () => {
    expect(new Set(gesturePresets.map(p => p.id)).size).toBe(gesturePresets.length)
    for (const p of gesturePresets) expect(normalizeGestureActions(p.actions), p.id).toEqual(p.actions)
    expect(gesturePresets[0].actions).toEqual(defaultGestureActions())
    expect(matchingPreset(defaultGestureActions())).toBe('browse')
    expect(matchingPreset({ ...defaultGestureActions(), n: 'none' })).toBeUndefined()
  })
  it('points out an action set on two directions, never "nothing"', () => {
    expect(repeatedDirections(defaultGestureActions())).toEqual([])
    expect(repeatedDirections({ ...defaultGestureActions(), e: 'back', n: 'none', s: 'none' })).toEqual(['e', 'w'])
  })
  it('lays out every direction once around the middle', () => {
    expect(compassLayout.filter(c => c !== 'center').sort()).toEqual([...directions].sort())
    expect(compassLayout[4]).toBe('center')
  })
})
