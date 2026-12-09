import { describe, expect, it } from 'vitest'
import { ASK_MAX_S, COOLDOWN_FORGET_MS, MAX_CHOICES, addStrike, callSecondsLeft, cooldownLeft, cooldownMs, capLines, clampAskSeconds, cleanDetails, cleanQuestion, confirmRoute, describeConfirm, isAnswer, normalizeChoices } from '../ask'
import { capabilityFor, checkCall } from '../bridge'

describe('choices', () => {
  it('are Yes and No unless the assistant gives some', () => {
    expect(normalizeChoices(undefined)).toEqual(['Yes', 'No'])
    expect(normalizeChoices('')).toEqual(['Yes', 'No'])
    expect(normalizeChoices(' , ,')).toEqual(['Yes', 'No'])
  })
  it('come from a comma list or an array, trimmed, without repeats, at most six, each short', () => {
    expect(normalizeChoices('Keep, Archive ,keep,Delete')).toEqual(['Keep', 'Archive', 'Delete'])
    expect(normalizeChoices(['A', 2, {}, null, 'b'])).toEqual(['A', '2', 'b'])
    expect(normalizeChoices('1,2,3,4,5,6,7,8')).toHaveLength(MAX_CHOICES)
    expect(normalizeChoices(['x'.repeat(100)])[0].length).toBeLessThanOrEqual(40)
  })
})

describe('timeouts', () => {
  it('stay between 5 and 110 s, 110 by default', () => {
    expect(clampAskSeconds(undefined)).toBe(ASK_MAX_S)
    expect(clampAskSeconds(1)).toBe(5)
    expect(clampAskSeconds(600)).toBe(ASK_MAX_S)
    expect(clampAskSeconds('30')).toBe(30)
  })
  it('end before the helper gives up on the call, so a late yes can never run what the assistant was told timed out', () => {
    expect(clampAskSeconds(undefined, 30)).toBe(25)
    expect(clampAskSeconds(60, 30)).toBe(25)
    expect(clampAskSeconds(undefined, 120)).toBe(110)
    expect(clampAskSeconds(3, 30)).toBe(5)
  })
  it('are not shown at all when the call is too short for a question to end before it', () => {
    expect(clampAskSeconds(undefined, 4)).toBeNull()
    expect(clampAskSeconds(60, 9)).toBeNull()
    expect(clampAskSeconds(60, 10)).toBe(5)
  })
})

describe('the question', () => {
  it('is one short line, and the details a few lines', () => {
    expect(cleanQuestion('  Which\n one?  ')).toBe('Which one?')
    expect(cleanQuestion(42)).toBe('')
    expect(cleanQuestion('x'.repeat(1000)).length).toBeLessThanOrEqual(300)
    expect(cleanDetails('a\n\n b\n')).toEqual(['a', ' b'])
    expect(cleanDetails(Array.from({ length: 30 }, (_, i) => `l${i}`).join('\n'))).toHaveLength(12)
    expect(capLines(Array.from({ length: 20 }, (_, i) => `${i}`)).at(-1)).toBe('… and 9 more')
  })
  it('accepts only one of the choices it showed, for that question', () => {
    const ask = { id: 'q1', choices: ['Yes', 'No'] }
    expect(isAnswer(ask, { id: 'q1', answer: 'No' })).toBe(true)
    expect(isAnswer(ask, { id: 'q1', answer: 'Maybe' })).toBe(false)
    expect(isAnswer(ask, { id: 'q2', answer: 'Yes' })).toBe(false)
    expect(isAnswer(undefined, { id: 'q1', answer: 'Yes' })).toBe(false)
    expect(isAnswer(ask, 'Yes')).toBe(false)
  })
})

describe('describing a destructive call', () => {
  it('names the tabs that would close', () => {
    const d = describeConfirm('tabs.remove', '[[1,2]]', { tabs: [{ title: 'Inbox', url: 'https://mail.example.com/x' }, { url: 'https://a.example/' }] })
    expect(d.question).toBe('Close 2 tabs?')
    expect(d.details).toEqual(['Inbox — mail.example.com', 'https://a.example/'])
    expect(describeConfirm('windows.remove', '[3]', { tabs: [{ title: 'A' }] }).question).toBe('Close a window with 1 tab?')
  })
  it('names the bookmarks, and counts what is inside a folder', () => {
    expect(describeConfirm('bookmarks.remove', '["5"]', { bookmarks: [{ title: 'Docs', url: 'https://docs.example.com/' }] })).toEqual({ question: 'Delete 1 bookmark?', details: ['Docs — docs.example.com'] })
    expect(describeConfirm('bookmarks.removeTree', '["9"]', { bookmarks: [{ title: 'Old', inside: 14 }] })).toEqual({ question: 'Delete 1 bookmark folder with 14 bookmarks inside?', details: ['Old (folder)'] })
  })
  it('says that bookmarks removed through the organizer can be put back', () => {
    const d = describeConfirm('ext.bookmarksRemove', '[["5"]]', { bookmarks: [{ title: 'Docs', url: 'https://docs.example.com/' }] })
    expect(d).toEqual({ question: 'Remove 1 bookmark? They can be put back later (Bookmarks page, Removed, while the organizer is on).', details: ['Docs — docs.example.com'] })
    expect(describeConfirm('ext.bookmarksRemoveEmptyFolders', '[["9"]]', { bookmarks: [{ title: 'Old', inside: 0 }] }).question).toBe('Remove 1 empty bookmark folder?')
    expect(describeConfirm('ext.bookmarksRemove', '[["5"]]').question).toBe('Remove bookmarks? You can put them back.')
  })
  it('shows a recipe as its dry run', () => {
    const d = describeConfirm('ext.recipeRun', '["Tidy"]', { recipe: { name: 'Tidy', steps: [{ step: 'Close duplicate tabs', plan: { wouldClose: 3 } }, { step: 'Save and close every tab of a site: news.example', plan: { wouldClose: 1, savedToSessionFirst: true } }] } })
    expect(d.question).toContain('“Tidy”')
    expect(d.details).toEqual(['Close duplicate tabs: would close 3 tabs', 'Save and close every tab of a site: news.example: would close 1 tab, saved to a session first'])
  })
  it('falls back to plain words and the shortened arguments', () => {
    expect(describeConfirm('history.deleteAll', '[]')).toEqual({ question: 'Delete your whole browsing history?', details: [] })
    expect(describeConfirm('cookies.remove', '[{"name":"sid"}]').details).toEqual(['[{"name":"sid"}]'])
  })
})

describe('routing a destructive call', () => {
  const route = (confirm: boolean, ask: boolean, confirmInBrowser: boolean) => confirmRoute(true, { confirm, ask, confirmInBrowser })
  it('runs what needs no yes, whatever the flags', () => {
    expect(confirmRoute(false, { confirm: false, ask: true, confirmInBrowser: true })).toBe('run')
  })
  it('asks in the browser with --ask, and runs with --confirm, as before', () => {
    expect(route(false, false, false)).toBe('refuse')
    expect(route(true, false, false)).toBe('run')
    expect(route(false, true, false)).toBe('ask')
    expect(route(true, true, false)).toBe('ask')
  })
  it('with "confirm in the browser" on, never trusts the assistant’s --confirm', () => {
    expect(route(true, false, true)).toBe('ask')
    expect(route(false, false, true)).toBe('ask')
  })
})

describe('the ask capability', () => {
  it('owns ext.ask and nothing else, and is off until ticked', () => {
    expect((capabilityFor('ext.ask') as { id: string }).id).toBe('ask')
    expect(checkCall('ext.ask', ['tabs'], false)).toMatchObject({ ok: false, reason: 'capability-off' })
    expect(checkCall('ext.ask', ['ask'], false).ok).toBe(true)
  })
})

describe('the time left for a question', () => {
  it('counts from when the helper started its timer, keeping time for a recipe to run', () => {
    expect(callSecondsLeft(15, 3000)).toBe(12)
    expect(callSecondsLeft(30, 2000, 15)).toBe(13)
    expect(clampAskSeconds(undefined, callSecondsLeft(15, 5000))).toBe(5)
    // Nothing left: too short, never "no timeout"
    expect(callSecondsLeft(10, 20_000)).toBeGreaterThan(0)
    expect(clampAskSeconds(undefined, callSecondsLeft(10, 20_000))).toBeNull()
    expect(callSecondsLeft(undefined, 1000)).toBeUndefined()
  })
})

describe('waiting after the user says no', () => {
  it('lets one no pass, then waits longer each time, up to 5 minutes', () => {
    expect([1, 2, 3, 4, 10].map(cooldownMs)).toEqual([0, 30_000, 60_000, 120_000, 300_000])
  })
  it('counts declines in a row, and forgets them after a quiet while', () => {
    let s = addStrike(undefined, 0)
    expect(cooldownLeft(s, 1)).toBe(0)
    s = addStrike(s, 1000)
    expect(s.count).toBe(2)
    expect(cooldownLeft(s, 1000)).toBe(30_000)
    expect(cooldownLeft(s, 31_000)).toBe(0)
    expect(addStrike(s, 1000 + COOLDOWN_FORGET_MS).count).toBe(1)
    expect(cooldownLeft(undefined, 5)).toBe(0)
  })
})
