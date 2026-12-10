import { describe, expect, it } from 'vitest'
import { parseSnapshot } from '../config'
import { applyPreset, currentPreset, defaultPopupLayout, moveSection, normalizePopupLayout, popupActionChoices, popupPresets, popupSectionIds, toggleSection } from '../popup-layout'

const on = (l: ReturnType<typeof normalizePopupLayout>) => l.sections.filter(s => s.on).map(s => s.id)

describe('popup layout', () => {
  it('starts as the popup always was, and lists every section once', () => {
    expect(on(defaultPopupLayout)).toEqual(['page', 'link', 'assistants', 'tidy', 'sessions'])
    expect(currentPreset(defaultPopupLayout)).toBe('classic')
    expect(defaultPopupLayout.sections.map(s => s.id).sort()).toEqual([...popupSectionIds].sort())
  })
  it('falls back to the default for garbage', () => {
    for (const raw of [undefined, null, 'x', 42, []]) expect(normalizePopupLayout(raw)).toEqual(defaultPopupLayout)
  })
  it('drops unknown and repeated sections, and appends sections a newer version added, as their default says', () => {
    const l = normalizePopupLayout({ sections: [{ id: 'search', on: true }, { id: 'nope', on: true }, { id: 'search', on: false }, { id: 'page', on: 'yes' }], actions: ['copy:url'] })
    expect(l.sections.slice(0, 2)).toEqual([{ id: 'search', on: true }, { id: 'page', on: false }])
    expect(l.sections.map(s => s.id).sort()).toEqual([...popupSectionIds].sort())
    expect(l.sections.find(s => s.id === 'link')?.on).toBe(true)
    expect(l.sections.find(s => s.id === 'switches')?.on).toBe(false)
  })
  it('keeps actions as unique strings, in order, capped', () => {
    expect(normalizePopupLayout({ sections: [], actions: ['b', 'a', 'b', 3, '', null] }).actions).toEqual(['b', 'a'])
    expect(normalizePopupLayout({ sections: [], actions: Array.from({ length: 100 }, (_, i) => `x${i}`) }).actions).toHaveLength(popupActionChoices.length)
    expect(normalizePopupLayout({ sections: [] }).actions).toEqual(defaultPopupLayout.actions)
  })
  it('applies presets: their sections first and on, the rest off; and recognizes them', () => {
    for (const p of popupPresets) {
      const l = applyPreset(defaultPopupLayout, p.id)
      expect(on(l)).toEqual(p.on)
      expect(currentPreset(l)).toBe(p.id)
      expect(l.sections).toHaveLength(popupSectionIds.length)
    }
    expect(applyPreset(defaultPopupLayout, 'unknown')).toBe(defaultPopupLayout)
  })
  it('moves and switches sections, and stops at the ends', () => {
    const moved = moveSection(defaultPopupLayout, 'link', -1)
    expect(on(moved).slice(0, 2)).toEqual(['link', 'page'])
    expect(currentPreset(moved)).toBeUndefined()
    expect(moveSection(defaultPopupLayout, 'page', -1)).toBe(defaultPopupLayout)
    expect(on(toggleSection(defaultPopupLayout, 'search', true))).toContain('search')
  })
  it('travels in a full export', () => {
    const popup = applyPreset(defaultPopupLayout, 'search')
    expect(parseSnapshot({ format: 'gambiarra-config', groups: [], popup })?.popup).toEqual(popup)
    expect(parseSnapshot({ format: 'gambiarra-config', groups: [] })?.popup).toBeUndefined()
  })
})
