import { describe, expect, it } from 'vitest'
import { normalizeSettings } from '../../core/settings'
import { normalizeHosts, ruleFor } from '../closing'
import { describeTabRule, isActive, navigationFilter, newTabRule, normalizeTabRules, planWindow, tabQueryUrls } from '../tab-rules'

describe('normalizeTabRules', () => {
  it('drops rules without a site and values of the wrong type, keeps a broken regex as typed', () => {
    const rules = normalizeTabRules([{ hosts: [] }, 'x', { id: 'a', hosts: ['*.Mail.Google.com'], pin: 'yes', mute: true, pathRegex: '(' }])
    expect(rules).toHaveLength(1)
    expect(rules[0]).toMatchObject({ id: 'a', hosts: ['mail.google.com'], pin: false, mute: true, ownWindow: false, enabled: true, pathRegex: '(' })
    expect(ruleFor(rules, 'https://mail.google.com/x')).toBeUndefined()
  })
  it('drops a second rule with the same id', () => {
    expect(normalizeTabRules([{ id: 'a', hosts: ['a.com'] }, { id: 'a', hosts: ['b.com'] }])).toHaveLength(1)
  })
  it('is part of the settings, off and empty by default', () => {
    expect(normalizeSettings(undefined).tabRules).toEqual({ enabled: false, rules: [] })
    expect(normalizeSettings({ tabRules: { enabled: true, rules: [newTabRule('r')] } }).tabRules.rules[0].id).toBe('r')
  })
})

describe('normalizeHosts', () => {
  it('reads typed text and lists, removing wildcards, case and repeats', () => {
    expect(normalizeHosts(' *.Zoom.us, meet.google.com zoom.us ')).toEqual(['zoom.us', 'meet.google.com'])
    expect(normalizeHosts(['A.com', 3, ''])).toEqual(['a.com'])
    expect(normalizeHosts(undefined)).toEqual([])
  })
})

describe('matching and watching', () => {
  const pin = { ...newTabRule('p'), hosts: ['mail.google.com'] }
  const idle = { ...newTabRule('i'), hosts: ['idle.com'], pin: false }
  const off = { ...newTabRule('o'), hosts: ['off.com'], enabled: false }

  it('watches only sites of rules that are on and do something', () => {
    expect(isActive(idle)).toBe(false)
    expect(navigationFilter([pin, idle, off])).toEqual({ url: [{ hostSuffix: 'mail.google.com' }] })
    expect(navigationFilter([idle, off])).toBeUndefined()
    expect(tabQueryUrls([pin, idle])).toEqual(['*://*.mail.google.com/*', '*://mail.google.com/*'])
  })
  it('matches subdomains, not look-alikes', () => {
    expect(ruleFor([pin], 'https://mail.google.com/mail/u/0')).toBe(pin)
    expect(ruleFor([pin], 'https://mail.google.com.evil.com/')).toBeUndefined()
  })
  it('says what a rule does', () => {
    expect(describeTabRule({ ...pin, mute: true, ownWindow: true })).toBe('pin it, mute it, move it to its own window')
    expect(describeTabRule(idle)).toBe('does nothing yet')
  })
})

describe('planWindow', () => {
  const own = { ownWindow: true }
  it('leaves tabs alone for rules that do not move them, and tabs already in the window', () => {
    expect(planWindow({ ownWindow: false }, 1, 2, 5)).toBe('stay')
    expect(planWindow(own, 2, 2, 5)).toBe('stay')
  })
  it('moves to the open window, adopts a window the tab is alone in, or opens one', () => {
    expect(planWindow(own, 1, 2, 5)).toBe('existing')
    expect(planWindow(own, 1, undefined, 1)).toBe('adopt')
    expect(planWindow(own, 1, undefined, 3)).toBe('new')
  })
})
