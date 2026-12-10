import { describe, expect, it } from 'vitest'
import { parseRoute } from '../route'

describe('parseRoute', () => {
  it('knows the apps and their sections', () => {
    expect(parseRoute('#groups')).toEqual({ page: 'groups', tab: '', setup: false })
    expect(parseRoute('#groups/behavior')).toEqual({ page: 'groups', tab: 'behavior', setup: false })
    expect(parseRoute('#assistants/activity').tab).toBe('activity')
    expect(parseRoute('#welcome').page).toBe('welcome')
    expect(parseRoute('#changelog').page).toBe('changelog')
    expect(parseRoute('#appearance')).toEqual({ page: 'appearance', tab: '', setup: false })
  })
  it('falls back to home', () => {
    for (const h of ['', '#', '#nonsense', '#home']) expect(parseRoute(h).page).toBe('home')
  })
  it('keeps the old per-feature addresses working', () => {
    expect(parseRoute('#autoGroup').page).toBe('groups')
    expect(parseRoute('#collapse')).toMatchObject({ page: 'groups', tab: 'behavior' })
    expect(parseRoute('#share').page).toBe('actions')
    expect(parseRoute('#helpers').page).toBe('actions')
    expect(parseRoute('#tabRules')).toMatchObject({ page: 'tabs', tab: 'rules' })
    expect(parseRoute('#groups/tidy')).toMatchObject({ page: 'tabs', tab: 'tidy' })
    expect(parseRoute('#groups/sessions')).toMatchObject({ page: 'tabs', tab: 'sessions' })
    expect(parseRoute('#commandCenter').page).toBe('search')
    expect(parseRoute('#bridge?setup')).toEqual({ page: 'assistants', tab: '', setup: true })
    expect(parseRoute('#activity')).toMatchObject({ page: 'assistants', tab: 'activity' })
  })
})
