import { describe, expect, it } from 'vitest'
import { DEFAULT_STALE_DAYS, clampStaleDays, findStale, type StaleTab } from '../stale'

const DAY = 24 * 60 * 60 * 1000
const now = 100 * DAY
const tab = (id: number, daysAgo: number | undefined, over: Partial<StaleTab> = {}): StaleTab => ({ id, url: 'https://a.com/', lastAccessed: daysAgo === undefined ? undefined : now - daysAgo * DAY, groupId: -1, ...over })
const ids = (tabs: StaleTab[]) => tabs.map(t => t.id)

describe('findStale', () => {
  it('finds tabs unused for at least the number of days', () => {
    expect(ids(findStale([tab(1, 20), tab(2, 14), tab(3, 13.9), tab(4, 0)], now, { days: 14, skipGrouped: true }))).toEqual([1, 2])
  })
  it('never touches the active, pinned or audible tab', () => {
    const tabs = [tab(1, 99, { active: true }), tab(2, 99, { pinned: true }), tab(3, 99, { audible: true }), tab(4, 99)]
    expect(ids(findStale(tabs, now, { days: 1, skipGrouped: false }))).toEqual([4])
  })
  it('leaves tab groups alone when asked to, and includes them otherwise', () => {
    const tabs = [tab(1, 30, { groupId: 5 }), tab(2, 30)]
    expect(ids(findStale(tabs, now, { days: 7, skipGrouped: true }))).toEqual([2])
    expect(ids(findStale(tabs, now, { days: 7, skipGrouped: false }))).toEqual([1, 2])
  })
  it('skips tabs it could not reopen and tabs of unknown age', () => {
    const tabs = [tab(1, 30, { url: 'chrome://settings' }), tab(2, 30, { url: undefined }), tab(3, undefined), tab(4, 30)]
    expect(ids(findStale(tabs, now, { days: 7, skipGrouped: true }))).toEqual([4])
  })
})

describe('clampStaleDays', () => {
  it('keeps the setting between one day and a year', () => {
    expect(clampStaleDays(0)).toBe(1)
    expect(clampStaleDays(9999)).toBe(365)
    expect(clampStaleDays('7')).toBe(7)
    expect(clampStaleDays('x')).toBe(DEFAULT_STALE_DAYS)
    expect(clampStaleDays(undefined)).toBe(DEFAULT_STALE_DAYS)
  })
})
