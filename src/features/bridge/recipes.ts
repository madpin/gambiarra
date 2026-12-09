/**
 * Runs a recipe: the steps the user wrote, in order, one at a time. The policy (the capability, the recipe's name,
 * `confirm`) was decided before this is called; see lib/recipes.ts for what keeps it safe. A step that closes tabs
 * saves them to a session first (tab-ops), and a step that fails stops the recipe and says which one.
 */
import { loadSettings } from '../../core/store'
import { countExtras, findDuplicates } from '../../lib/duplicates'
import { type Recipe, type Step, describeStep, isDestructive } from '../../lib/recipes'
import { hostMatches } from '../../lib/closing'
import { isRestorable } from '../../lib/sessions'
import { regroupAll } from '../auto-group'
import { saveWindow } from '../sessions/store'
import { closeDuplicateTabs, closeSiteTabs, staleTabs, sweepStaleTabs } from '../shared/tab-ops'

async function runStep(step: Step): Promise<unknown> {
  const settings = await loadSettings()
  switch (step.kind) {
    case 'regroup':
      if (!settings.autoGroup.enabled) return { skipped: 'Auto-group is switched off' }
      await regroupAll()
      return { done: true }
    case 'closeDuplicates':
      return closeDuplicateTabs({ ignoreHash: settings.duplicates.ignoreHash, allWindows: settings.duplicates.allWindows }, (await chrome.windows.getLastFocused()).id)
    case 'sweepStale':
      return sweepStaleTabs({ days: step.days ?? settings.staleTabs.days, skipGrouped: settings.staleTabs.skipGrouped })
    case 'closeSite':
      return closeSiteTabs(step.host!, 'assistant')
    case 'saveWindow': {
      const saved = await saveWindow((await chrome.windows.getLastFocused()).id!, { source: 'assistant' })
      return saved ? { session: saved.name, tabs: saved.tabs.length } : { skipped: 'nothing here can be opened again' }
    }
  }
}

/** What a step would do now, without doing it (the same choices the step makes) */
async function planStep(step: Step): Promise<Record<string, unknown>> {
  const settings = await loadSettings()
  switch (step.kind) {
    case 'regroup':
      return settings.autoGroup.enabled ? { wouldRegroup: true } : { skipped: 'Auto-group is switched off' }
    case 'closeDuplicates': {
      const { ignoreHash, allWindows } = settings.duplicates
      const windowId = (await chrome.windows.getLastFocused()).id
      const tabs = await chrome.tabs.query(!allWindows && windowId !== undefined ? { windowId } : {})
      const sets = findDuplicates(tabs.filter(t => t.id !== undefined).map(t => ({ id: t.id!, windowId: t.windowId, url: t.url, pinned: t.pinned, audible: t.audible, active: t.active, lastAccessed: t.lastAccessed })), { ignoreHash, allWindows })
      return { wouldClose: countExtras(sets) }
    }
    case 'sweepStale': {
      const tabs = await staleTabs({ days: step.days ?? settings.staleTabs.days, skipGrouped: settings.staleTabs.skipGrouped })
      return { wouldClose: tabs.length, savedToSessionFirst: true }
    }
    case 'closeSite': {
      const tabs = (await chrome.tabs.query({})).filter(t => {
        if (t.pinned || !isRestorable(t.url)) return false
        try {
          return hostMatches(new URL(t.url!).hostname, step.host!)
        } catch {
          return false
        }
      })
      return { wouldClose: tabs.length, savedToSessionFirst: true }
    }
    case 'saveWindow': {
      const tabs = await chrome.tabs.query({ windowId: (await chrome.windows.getLastFocused()).id })
      return { wouldSave: tabs.filter(t => isRestorable(t.url)).length }
    }
  }
}

/** A recipe's steps and what each would do now. Nothing changes: a step's numbers can differ once earlier steps ran. */
export async function planRecipe(recipe: Recipe) {
  const steps = []
  for (const step of recipe.steps) steps.push({ step: describeStep(step), kind: step.kind, plan: await planStep(step) })
  return { recipe: recipe.name, closesTabs: isDestructive(recipe), needsConfirm: recipe.ask && isDestructive(recipe), steps }
}

export type StepReport = { step: string; kind: string; ok: boolean; result?: unknown; error?: string }

/** `report` is called after every step, so each one can be written to the activity log */
export async function runRecipe(recipe: Recipe, report: (r: StepReport, ms: number) => void) {
  const done: StepReport[] = []
  for (const step of recipe.steps) {
    const started = Date.now()
    let entry: StepReport
    try {
      entry = { step: describeStep(step), kind: step.kind, ok: true, result: await runStep(step) }
    } catch (error) {
      entry = { step: describeStep(step), kind: step.kind, ok: false, error: String((error as Error)?.message ?? error) }
    }
    done.push(entry)
    report(entry, Date.now() - started)
    if (!entry.ok) break
  }
  const failed = done.find(s => !s.ok)
  if (failed) throw new Error(`Recipe "${recipe.name}" stopped at "${failed.step}": ${failed.error}. Done before that: ${JSON.stringify(done.filter(s => s.ok))}`)
  return { recipe: recipe.name, steps: done }
}
