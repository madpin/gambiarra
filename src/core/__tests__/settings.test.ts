import { describe, expect, it } from 'vitest'
import { defaultSettings, featureIds, normalizeSettings } from '../settings'

describe('normalizeSettings', () => {
  it('uses defaults for missing or broken input', () => {
    expect(normalizeSettings(undefined)).toEqual(defaultSettings())
    expect(normalizeSettings('garbage')).toEqual(defaultSettings())
    expect(normalizeSettings({ collapse: 3 })).toEqual(defaultSettings())
  })

  it('nothing is on until the user switches it on', () => {
    // The welcome tour, the home page and the README all promise this: a fresh install must not touch the user's tabs
    const on = Object.entries(defaultSettings()).filter(([, v]) => v.enabled).map(([k]) => k)
    expect(on).toEqual([])
  })

  it('clamps the collapse delay', () => {
    expect(normalizeSettings({ collapse: { delaySeconds: 1 } }).collapse.delaySeconds).toBe(30)
    expect(normalizeSettings({ collapse: { delaySeconds: 'x' } }).collapse.delaySeconds).toBe(120)
  })

  it('ignores values of the wrong type', () => {
    expect(normalizeSettings({ groupsFirst: { enabled: 'yes' } }).groupsFirst.enabled).toBe(false)
    expect(normalizeSettings({ groupsFirst: { enabled: true } }).groupsFirst.enabled).toBe(true)
    expect(normalizeSettings({ collapse: { onNewTab: 'yes' } }).collapse.onNewTab).toBe(false)
  })

  it('drops invalid close rules and never widens a broken regular expression', () => {
    const { rules } = normalizeSettings({
      autoClose: {
        rules: [{ hosts: [] }, 'x', { name: 'a', hosts: ['*.Zoom.us'], pathRegex: '(' }],
      },
    }).autoClose
    expect(rules).toHaveLength(1)
    expect(rules[0]).toMatchObject({ hosts: ['zoom.us'], pathRegex: '(' })
  })

  it('keeps the new tidy-up settings in range, and falls back for what it does not know', () => {
    expect(normalizeSettings({ staleTabs: { days: 0 } }).staleTabs.days).toBe(1)
    expect(normalizeSettings({ staleTabs: { days: 9999 } }).staleTabs.days).toBe(365)
    expect(normalizeSettings({ staleTabs: { autoClose: 'yes', skipGrouped: 0 } }).staleTabs).toMatchObject({ autoClose: false, skipGrouped: true })
    expect(normalizeSettings({ duplicates: { ignoreHash: true, allWindows: 'no' } }).duplicates).toMatchObject({ ignoreHash: true, allWindows: true })
    expect(normalizeSettings({ share: { format: 'text' } }).share.format).toBe('text')
    expect(normalizeSettings({ share: { format: 'html' } }).share.format).toBe('url')
  })

  it('has every feature off by default, and a section for each one', () => {
    const d = defaultSettings()
    for (const id of featureIds) expect(d[id].enabled, id).toBe(false)
    expect(Object.keys(d).sort()).toEqual([...featureIds].sort())
  })
})
