import { describe, expect, it } from 'vitest'
import { addOwned, forgetOwned, normalizeOwned, openedTabIds, ownTabsExempt, pruneOwned, tabIdsOf } from '../own-tabs'

describe('tabs opened by assistants', () => {
  const owned = { '5': 'claude', '6': 'claude', '7': 'codex' }

  it('lets a client close, without a yes, only tabs it opened itself', () => {
    expect(ownTabsExempt(5, owned, 'claude')).toBe(true)
    expect(ownTabsExempt([5, 6], owned, 'claude')).toBe(true)
    // A tab of another assistant, a tab the user opened, or a mix
    expect(ownTabsExempt([7], owned, 'claude')).toBe(false)
    expect(ownTabsExempt([8], owned, 'claude')).toBe(false)
    expect(ownTabsExempt([5, 8], owned, 'claude')).toBe(false)
    expect(ownTabsExempt([5, 7], owned, 'claude')).toBe(false)
  })
  it('never exempts what it cannot read as tab ids', () => {
    for (const arg of [[], undefined, null, '5', ['5'], [5.5], [5, 'x'], {}]) expect(ownTabsExempt(arg, owned, 'claude'), JSON.stringify(arg)).toBe(false)
  })
  it('reads tab ids from tabs.remove arguments', () => {
    expect(tabIdsOf(3)).toEqual([3])
    expect(tabIdsOf([3, 4])).toEqual([3, 4])
    expect(tabIdsOf([])).toBeUndefined()
    expect(tabIdsOf('3')).toBeUndefined()
  })
  it('finds the tabs a call opened, and none for a visit that closed its tab', () => {
    expect(openedTabIds('tabs.create', [{ url: 'https://a.example' }], { id: 9, windowId: 1 })).toEqual([9])
    expect(openedTabIds('tabs.duplicate', [3], { id: 10 })).toEqual([10])
    expect(openedTabIds('windows.create', [{ url: ['https://a.example', 'https://b.example'] }], { id: 2, tabs: [{ id: 11 }, { id: 12 }] })).toEqual([11, 12])
    expect(openedTabIds('windows.create', [{ url: 'https://a.example' }], { id: 2, tabs: [{ id: 13 }] })).toEqual([13])
    // A tab moved into the new window (perhaps the user's) is listed with the new ones, but was not opened by the assistant
    expect(openedTabIds('windows.create', [{ url: 'https://a.example', tabId: 3 }], { id: 2, tabs: [{ id: 3 }, { id: 20 }] })).toEqual([20])
    // An empty new window is not a page the assistant opened
    expect(openedTabIds('windows.create', [{}], { id: 2, tabs: [{ id: 14 }] })).toEqual([])
    expect(openedTabIds('ext.visit', ['https://a.example', 'content', {}, { keep: true }], { title: 'A', tabId: 15 })).toEqual([15])
    expect(openedTabIds('ext.visit', ['https://a.example'], { loginWall: true, tabId: 16 })).toEqual([16])
    expect(openedTabIds('ext.visit', ['https://a.example'], { title: 'A', content: '' })).toEqual([])
    // A page API reads like a visit: its tab is the assistant's when it is left open
    expect(openedTabIds('ext.pageApi', ['jira', { key: 'A-1' }, { keep: true }], { api: 'jira', tabId: 17 })).toEqual([17])
    expect(openedTabIds('ext.pageApi', ['jira', { key: 'A-1' }], { api: 'jira', data: {} })).toEqual([])
    expect(openedTabIds('ext.pageApiTry', ['https://a.example', {}], { loginWall: true, tabId: 18 })).toEqual([18])
    expect(openedTabIds('tabs.update', [3, {}], { id: 3 })).toEqual([])
    expect(openedTabIds('tabs.create', [{}], null)).toEqual([])
  })
  it('records, forgets and drops closed tabs', () => {
    expect(addOwned({}, [1, 2], 'claude')).toEqual({ '1': 'claude', '2': 'claude' })
    expect(pruneOwned(owned, [5, 7, 99])).toEqual({ '5': 'claude', '7': 'codex' })
    expect(forgetOwned(owned, [5, 6])).toEqual({ '7': 'codex' })
  })
  it('reads back only valid entries', () => {
    expect(normalizeOwned({ '1': 'claude', x: 'a', '2': '', '3': 4 })).toEqual({ '1': 'claude' })
    for (const raw of [undefined, null, [], 'x']) expect(normalizeOwned(raw)).toEqual({})
  })
})
