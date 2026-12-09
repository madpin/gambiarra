import { describe, expect, it } from 'vitest'
import { contrast } from '../contrast'
import { badgeFor, defaultNotifications, normalizeNotifications, notifyPositions, notifyStyles, toastSpec } from '../notify'
import { accentIds, themeIds } from '../themes'

describe('notification settings', () => {
  it('fall back to the defaults for anything unknown', () => {
    expect(normalizeNotifications(undefined)).toEqual(defaultNotifications())
    expect(normalizeNotifications({ enabled: false, position: 'middle', style: 'neon', seconds: 'x' })).toEqual({ ...defaultNotifications(), enabled: false })
  })
  it('keep the duration within reason', () => {
    expect(normalizeNotifications({ seconds: 0 }).seconds).toBe(1)
    expect(normalizeNotifications({ seconds: 99 }).seconds).toBe(10)
    expect(normalizeNotifications({ seconds: 4 }).seconds).toBe(4)
  })
  it('keep every known position and style', () => {
    for (const position of notifyPositions) expect(normalizeNotifications({ position }).position).toBe(position)
    for (const style of notifyStyles) expect(normalizeNotifications({ style }).style).toBe(style)
  })
})

describe('the pill', () => {
  it('carries the text, the place and the time', () => {
    const spec = toastSpec('Link copied', 'ok', { theme: 'dark', accent: 'teal', notifications: { ...defaultNotifications(), position: 'top-right', seconds: 4 } })
    expect(spec).toMatchObject({ text: 'Link copied', tone: 'ok', position: 'top-right', ms: 4000 })
    // A fixed theme looks the same whatever the computer's mode
    expect(spec.light).toEqual(spec.dark)
  })
  it('follows the computer when the theme is System', () => {
    const spec = toastSpec('x', 'ok', { theme: 'system', accent: 'indigo', notifications: defaultNotifications() })
    expect(spec.light.bg).not.toBe(spec.dark.bg)
  })
  it('is cut short when the text is very long', () => {
    expect(toastSpec('a'.repeat(500), 'ok', { theme: 'light', accent: 'indigo', notifications: defaultNotifications() }).text).toHaveLength(200)
  })
  it('falls back to a ✓ or ✗ on the toolbar button', () => {
    expect(badgeFor('ok')).toBe('✓')
    expect(badgeFor('info')).toBe('✓')
    expect(badgeFor('error')).toBe('✗')
  })

  for (const style of notifyStyles) {
    it(`is readable in the ${style} style, with every theme and accent`, () => {
      for (const theme of themeIds) {
        for (const accent of accentIds) {
          const spec = toastSpec('x', 'ok', { theme, accent, notifications: { ...defaultNotifications(), style } })
          for (const c of [spec.light, spec.dark]) {
            const at = `${style}/${theme}/${accent}`
            expect(contrast(c.fg, c.bg), `text ${at}`).toBeGreaterThanOrEqual(4.5)
            // The ✓ and ✕ marks are drawn in the pill's background color on the mark color
            expect(contrast(c.bg, c.mark), `mark ${at}`).toBeGreaterThanOrEqual(3)
            expect(contrast(c.bg, c.error), `error mark ${at}`).toBeGreaterThanOrEqual(3)
          }
        }
      }
    })
  }
})
