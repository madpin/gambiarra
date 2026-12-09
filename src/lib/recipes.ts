/**
 * Recipes: named, fixed sequences of tidy-up steps that YOU write in the Assistants page, and an assistant can
 * then list and run. They exist so that "tidy my browser" can be approved once instead of call by call, without
 * widening what an assistant may do on its own.
 *
 * What keeps that safe (see "Recipes" in docs/DESIGN.md):
 *  - an assistant can only list and run them: they are created and changed in the settings, never over the bridge,
 *    and they are stored with the bridge's capabilities, which neither an import nor `ext.configSet` can touch;
 *  - the steps are a short fixed vocabulary, not browser calls, and an assistant passes no arguments to them
 *    (a site to close is part of the recipe, written by you);
 *  - every step that closes tabs saves them to a session first, so it can be undone;
 *  - a recipe that closes things still needs the assistant to ask you first (`confirm`) unless you turned that off.
 *
 * Pure (no browser APIs), unit tested.
 */
import { DEFAULT_STALE_DAYS, clampStaleDays } from './stale'

export const stepKinds = ['regroup', 'closeDuplicates', 'sweepStale', 'closeSite', 'saveWindow'] as const
export type StepKind = (typeof stepKinds)[number]

export type Step = { kind: StepKind; /** closeSite: the site, with its subdomains */ host?: string; /** sweepStale: days unused */ days?: number }
export type Recipe = {
  id: string
  name: string
  steps: Step[]
  /** An assistant must get your yes (`confirm`) before running a recipe that closes tabs */
  ask: boolean
}

export const MAX_RECIPES = 20
export const MAX_STEPS = 8

export const stepInfo: Record<StepKind, { label: string; destructive: boolean; param?: 'host' | 'days' }> = {
  regroup: { label: 'Put every tab into its group (needs Auto-group)', destructive: false },
  closeDuplicates: { label: 'Close duplicate tabs', destructive: true },
  sweepStale: { label: 'Save and close tabs not used for a while', destructive: true, param: 'days' },
  closeSite: { label: 'Save and close every tab of a site', destructive: true, param: 'host' },
  saveWindow: { label: 'Save the current window as a session', destructive: false },
}

const HOST = /^[a-z0-9]([a-z0-9.-]{0,98}[a-z0-9])?$/

/** A site as the recipe stores it: lowercase, no scheme, path or `*.`; undefined when it is not a plausible host name */
export function cleanHost(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const host = value.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^\*?\./, '').replace(/[/?#:].*$/, '')
  return HOST.test(host) && host.includes('.') ? host : undefined
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function parseStep(raw: unknown): Step | undefined {
  if (!isObject(raw) || !(stepKinds as readonly unknown[]).includes(raw.kind)) return undefined
  const kind = raw.kind as StepKind
  if (kind === 'closeSite') {
    const host = cleanHost(raw.host)
    return host ? { kind, host } : undefined
  }
  if (kind === 'sweepStale') return { kind, days: clampStaleDays(raw.days ?? DEFAULT_STALE_DAYS) }
  return { kind }
}

function parseRecipe(raw: unknown): Recipe | undefined {
  if (!isObject(raw) || !Array.isArray(raw.steps)) return undefined
  const steps = raw.steps.flatMap(s => parseStep(s) ?? []).slice(0, MAX_STEPS)
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : ''
  if (!steps.length || !name) return undefined
  return { id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 60) : crypto.randomUUID(), name, steps, ask: raw.ask !== false }
}

/** What is read back from storage. Invalid recipes and steps are dropped; names stay unique (the first one wins). */
export function normalizeRecipes(raw: unknown): Recipe[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const recipes: Recipe[] = []
  for (const r of raw) {
    const recipe = parseRecipe(r)
    if (!recipe || seen.has(recipe.name.toLowerCase()) || recipes.some(x => x.id === recipe.id)) continue
    seen.add(recipe.name.toLowerCase())
    recipes.push(recipe)
  }
  return recipes.slice(0, MAX_RECIPES)
}

export function describeStep(step: Step) {
  const { label } = stepInfo[step.kind]
  if (step.kind === 'closeSite') return `${label}: ${step.host}`
  if (step.kind === 'sweepStale') return `${label}: ${step.days} days`
  return label
}

export const isDestructive = (recipe: Recipe) => recipe.steps.some(s => stepInfo[s.kind].destructive)

/** It closes tabs, and the user did not exempt it from asking */
export const recipeNeedsConfirm = (recipe: Recipe) => recipe.ask && isDestructive(recipe)

/** What an assistant sees when it asks which recipes exist */
export const listRecipes = (recipes: readonly Recipe[]) =>
  recipes.map(r => ({ name: r.name, steps: r.steps.map(describeStep), closesTabs: isDestructive(r), needsConfirm: recipeNeedsConfirm(r) }))

export type RecipeVerdict =
  | { ok: true; recipe: Recipe }
  | { ok: false; reason: 'unknown-recipe' | 'needs-confirm'; message: string }

/** May this run? A recipe is found by its name, as the user wrote it (any capitalization). */
export function checkRecipeRun(recipes: readonly Recipe[], name: unknown, confirm: boolean): RecipeVerdict {
  const wanted = typeof name === 'string' ? name.trim().toLowerCase() : ''
  const recipe = recipes.find(r => r.name.toLowerCase() === wanted)
  if (!recipe) {
    const names = recipes.map(r => `"${r.name}"`).join(', ')
    return { ok: false, reason: 'unknown-recipe', message: `There is no recipe called ${JSON.stringify(String(name))}. ${recipes.length ? `The user made: ${names}.` : 'The user has not made any: they are written in Gambiarra, Assistants.'}` }
  }
  if (recipeNeedsConfirm(recipe) && !confirm) {
    return { ok: false, reason: 'needs-confirm', message: `The recipe "${recipe.name}" closes tabs (saved to a session first): ask the user, then repeat the call with confirm=true (or with ask=true, --ask, to have the user confirm it in the browser)` }
  }
  return { ok: true, recipe }
}
