import { describe, expect, it } from 'vitest'
import { describeShortcut, parseShortcut } from '../keys'

const signs = (s: string | undefined) => parseShortcut(s)?.map(c => c.sign).join('')

describe('parseShortcut', () => {
  it('reads what Chrome returns on a Mac, and what the manifest says', () => {
    expect(signs('⌥⇧G')).toBe('⌥⇧G')
    expect(signs('Alt+Shift+G')).toBe('⌥⇧G')
    expect(parseShortcut('⌥⇧S')).toEqual(parseShortcut('Alt+Shift+S'))
  })
  it('puts the keys in Apple\'s order, whatever the order given', () => {
    expect(signs('Shift+Alt+G')).toBe('⌥⇧G')
    expect(signs('Command+Shift+Ctrl+K')).toBe('⇧⌘K') // Ctrl is Command on a Mac, as in Chrome
    expect(signs('MacCtrl+Alt+Shift+Command+X')).toBe('⌃⌥⇧⌘X')
    expect(signs('⌘⌃A')).toBe('⌃⌘A')
  })
  it('knows Ctrl is Command and MacCtrl is Control', () => {
    expect(signs('Ctrl+Shift+Y')).toBe('⇧⌘Y')
    expect(signs('MacCtrl+Shift+Y')).toBe('⌃⇧Y')
  })
  it('names every key', () => {
    expect(describeShortcut(parseShortcut('Alt+Shift+S')!)).toBe('Option Shift S')
    expect(parseShortcut('Command+Enter')).toEqual([{ sign: '⌘', name: 'Command' }, { sign: '↩', name: 'Return' }])
    expect(describeShortcut(parseShortcut('Ctrl+Comma')!)).toBe('Command ,')
    expect(parseShortcut('Alt+Up')!.at(-1)).toEqual({ sign: '↑', name: 'Up Arrow' })
    expect(parseShortcut('Ctrl+PageDown')!.at(-1)).toEqual({ sign: '⇟', name: 'Page Down' })
  })
  it('says nothing when there is no shortcut', () => {
    expect(parseShortcut('')).toBeUndefined()
    expect(parseShortcut(undefined)).toBeUndefined()
    expect(parseShortcut('   ')).toBeUndefined()
    expect(parseShortcut('+')).toBeUndefined()
  })
  it('handles a lone key', () => {
    expect(signs('F5')).toBe('F5')
    expect(signs('/')).toBe('/')
  })
})
