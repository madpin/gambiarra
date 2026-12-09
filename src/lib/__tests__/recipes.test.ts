import { describe, expect, it } from 'vitest'
import { checkCall, defaultBridgeConfig, normalizeBridgeConfig } from '../bridge'
import { MAX_RECIPES, MAX_STEPS, checkRecipeRun, cleanHost, describeStep, isDestructive, listRecipes, normalizeRecipes, type Recipe } from '../recipes'

const recipe = (over: Partial<Recipe> = {}): Recipe => ({ id: 'r1', name: 'Tidy', ask: true, steps: [{ kind: 'closeDuplicates' }], ...over })

describe('cleanHost', () => {
  it('reduces what was typed to a host name', () => {
    expect(cleanHost(' https://News.Example.com/path?x=1 ')).toBe('news.example.com')
    expect(cleanHost('*.example.com')).toBe('example.com')
    expect(cleanHost('example.com:8080')).toBe('example.com')
  })
  it('refuses what is not a host, so a step cannot mean "everything"', () => {
    for (const bad of ['', '*', 'localhost', 'a b.com', '..', '.com', 'x/y', 42, undefined, null]) expect(cleanHost(bad), String(bad)).toBeUndefined()
  })
})

describe('normalizeRecipes', () => {
  it('keeps valid recipes and fills in what is missing', () => {
    const [r] = normalizeRecipes([{ name: ' Tidy ', steps: [{ kind: 'sweepStale', days: 400 }, { kind: 'closeSite', host: 'https://x.example.com/a' }, { kind: 'saveWindow', evil: 1 }] }])
    expect(r.name).toBe('Tidy')
    expect(r.ask).toBe(true)
    expect(r.id).toBeTruthy()
    expect(r.steps).toEqual([{ kind: 'sweepStale', days: 365 }, { kind: 'closeSite', host: 'x.example.com' }, { kind: 'saveWindow' }])
  })
  it('only turns "ask first" off when it is explicitly false', () => {
    expect(normalizeRecipes([{ name: 'a', steps: [{ kind: 'regroup' }], ask: false }])[0].ask).toBe(false)
    expect(normalizeRecipes([{ name: 'a', steps: [{ kind: 'regroup' }], ask: 'no' }])[0].ask).toBe(true)
  })
  it('drops steps and recipes that are not valid, and duplicate names', () => {
    const list = normalizeRecipes([
      { name: 'Empty', steps: [] },
      { name: 'Unknown', steps: [{ kind: 'eval' }, { kind: 'closeSite' }, { kind: 'closeSite', host: '*' }] },
      { name: '', steps: [{ kind: 'regroup' }] },
      'junk',
      { id: 'a', name: 'Same', steps: [{ kind: 'regroup' }] },
      { id: 'b', name: 'same', steps: [{ kind: 'saveWindow' }] },
    ])
    expect(list.map(r => r.name)).toEqual(['Same'])
  })
  it('limits how many recipes and steps there are', () => {
    const many = Array.from({ length: MAX_RECIPES + 5 }, (_, i) => ({ id: `i${i}`, name: `r${i}`, steps: Array.from({ length: MAX_STEPS + 3 }, () => ({ kind: 'regroup' })) }))
    const list = normalizeRecipes(many)
    expect(list).toHaveLength(MAX_RECIPES)
    expect(list[0].steps).toHaveLength(MAX_STEPS)
  })
  it('is empty for anything else', () => {
    expect(normalizeRecipes(undefined)).toEqual([])
    expect(normalizeRecipes({})).toEqual([])
  })
})

describe('checkRecipeRun', () => {
  const recipes = [recipe(), recipe({ id: 'r2', name: 'Save', steps: [{ kind: 'saveWindow' }] }), recipe({ id: 'r3', name: 'Quick', ask: false })]
  it('finds a recipe by its name, in any capitalization', () => {
    expect(checkRecipeRun(recipes, ' save ', false)).toMatchObject({ ok: true })
  })
  it('names what exists when it does not', () => {
    const v = checkRecipeRun(recipes, 'nope', true)
    expect(v).toMatchObject({ ok: false, reason: 'unknown-recipe' })
    expect(!v.ok && v.message).toContain('"Tidy"')
    expect(checkRecipeRun([], 'x', true)).toMatchObject({ ok: false, reason: 'unknown-recipe' })
    expect(checkRecipeRun(recipes, 42, true)).toMatchObject({ ok: false, reason: 'unknown-recipe' })
  })
  it('wants a yes for a recipe that closes tabs, unless the user turned that off', () => {
    expect(checkRecipeRun(recipes, 'Tidy', false)).toMatchObject({ ok: false, reason: 'needs-confirm' })
    expect(checkRecipeRun(recipes, 'Tidy', true)).toMatchObject({ ok: true })
    expect(checkRecipeRun(recipes, 'Quick', false)).toMatchObject({ ok: true })
  })
  it('never asks for a recipe that closes nothing', () => {
    expect(isDestructive(recipes[1])).toBe(false)
    expect(checkRecipeRun([recipe({ steps: [{ kind: 'regroup' }, { kind: 'saveWindow' }] })], 'Tidy', false)).toMatchObject({ ok: true })
  })
})

describe('what an assistant sees', () => {
  it('lists names and steps in words, and whether it must ask', () => {
    expect(listRecipes([recipe({ steps: [{ kind: 'closeSite', host: 'a.com' }, { kind: 'sweepStale', days: 7 }] })])).toEqual([
      { name: 'Tidy', steps: ['Save and close every tab of a site: a.com', 'Save and close tabs not used for a while: 7 days'], closesTabs: true, needsConfirm: true },
    ])
    expect(describeStep({ kind: 'regroup' })).toContain('group')
  })
})

describe('the recipes capability', () => {
  it('is off until the user ticks it, and needs no other capability', () => {
    expect(checkCall('ext.recipes', ['tabs'], false)).toMatchObject({ ok: false, reason: 'capability-off', capability: 'recipes' })
    expect(checkCall('ext.recipeRun', ['tabs'], false)).toMatchObject({ ok: false, reason: 'capability-off', capability: 'recipes' })
    expect(checkCall('ext.recipeRun', ['recipes'], false).ok).toBe(true)
    expect(checkCall('ext.recipes', ['recipes'], false).ok).toBe(true)
  })
  it('lives in the bridge configuration, where the assistants cannot write', () => {
    expect(defaultBridgeConfig().recipes).toEqual([])
    const config = normalizeBridgeConfig({ setUp: true, capabilities: ['recipes'], recipes: [{ name: 'Tidy', steps: [{ kind: 'regroup' }] }, 'junk'] })
    expect(config.recipes.map(r => r.name)).toEqual(['Tidy'])
    expect(normalizeBridgeConfig({ setUp: true }).recipes).toEqual([])
  })
})
