import { describe, expect, it } from 'vitest'
import { contrast, readableOn } from '../contrast'
import { colors } from '../colors'
import { accentIds, accents, cssVariables, defaultAppearance, normalizeAppearance, resolveTheme, themeIds, themes } from '../themes'

// The UI's group colors (ui/colors.ts), which are the browser's tab group colors
const groupColors: Record<string, string> = { grey: '#80868b', blue: '#1a73e8', red: '#d93025', yellow: '#f9ab00', green: '#188038', pink: '#d01884', purple: '#9334e6', cyan: '#007b83', orange: '#e8710a' }

describe('contrast', () => {
  it('is the WCAG ratio', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrast('#777777', '#777777')).toBe(1)
    expect(contrast('#767676', '#ffffff')).toBeGreaterThan(4.5) // the well-known threshold gray
  })
})

describe('every theme is readable', () => {
  for (const [id, t] of Object.entries(themes)) {
    it(`${id}: text, muted text and status colors on its surfaces`, () => {
      for (const surface of [t.bg, t.card]) {
        expect(contrast(t.fg, surface), `fg on ${surface}`).toBeGreaterThanOrEqual(7)
        expect(contrast(t.muted, surface), `muted on ${surface}`).toBeGreaterThanOrEqual(4.5)
        for (const status of [t.danger, t.ok, t.warn]) expect(contrast(status, surface), `${status} on ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
    })
    for (const accent of accentIds) {
      it(`${id} with ${accent}: the accent as text and as a fill`, () => {
        const a = accents[accent][t.scheme]
        // Used as text (links, the active tab) on both surfaces, and as a button fill with its own text on top
        for (const surface of [t.bg, t.card]) expect(contrast(a.color, surface), `${a.color} on ${surface}`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(a.on, a.color), `${a.on} on ${a.color}`).toBeGreaterThanOrEqual(4.5)
      })
    }
  }
})

describe('group colors', () => {
  it('have readable text on top, whichever color the browser gives them', () => {
    expect(Object.keys(groupColors).sort()).toEqual([...colors].sort())
    for (const [name, hex] of Object.entries(groupColors)) expect(contrast(readableOn(hex), hex), name).toBeGreaterThanOrEqual(4.5)
  })
})

describe('appearance', () => {
  it('resolves System to what the computer uses', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('midnight', false)).toBe('midnight')
  })
  it('falls back to the defaults for anything unknown', () => {
    expect(normalizeAppearance(undefined)).toEqual(defaultAppearance)
    expect(normalizeAppearance({ theme: 'neon', accent: 'rose' })).toEqual({ ...defaultAppearance, theme: 'system', accent: 'rose' })
    expect(normalizeAppearance({ theme: 'graphite', accent: 'x' })).toEqual({ ...defaultAppearance, theme: 'graphite', accent: 'indigo' })
  })
  it('fills in notifications for an appearance saved before they existed', () => {
    expect(normalizeAppearance({ theme: 'dark', accent: 'teal' }).notifications).toEqual(defaultAppearance.notifications)
  })
  it('sets color-scheme per theme, so selects and scrollbars follow the theme, not the OS', () => {
    expect(cssVariables('dark', 'indigo')['color-scheme']).toBe('dark')
    expect(cssVariables('paper', 'indigo')['color-scheme']).toBe('light')
    expect(themeIds).toContain('system')
  })
})
