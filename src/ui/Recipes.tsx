/**
 * Where the user writes recipes (see lib/recipes for what they are and why only the user can write them).
 * Edits are kept as a draft and saved with a button, because a half-written recipe (a step that closes "a site"
 * with no site yet) must never reach what assistants can run.
 */
import { useState } from 'preact/hooks'
import { saveBridgeConfig } from '../features/bridge/store'
import type { BridgeConfig } from '../lib/bridge'
import { DEFAULT_STALE_DAYS, MAX_STALE_DAYS, MIN_STALE_DAYS, clampStaleDays } from '../lib/stale'
import { MAX_RECIPES, MAX_STEPS, type Recipe, type StepKind, cleanHost, normalizeRecipes, stepInfo, stepKinds } from '../lib/recipes'

type DraftStep = { kind: StepKind; host: string; days: number }
type Draft = { id: string; name: string; ask: boolean; steps: DraftStep[] }

const toDraft = (r: Recipe): Draft => ({ id: r.id, name: r.name, ask: r.ask, steps: r.steps.map(s => ({ kind: s.kind, host: s.host ?? '', days: s.days ?? DEFAULT_STALE_DAYS })) })
const blank = (): Draft => ({ id: crypto.randomUUID(), name: '', ask: true, steps: [{ kind: 'closeDuplicates', host: '', days: DEFAULT_STALE_DAYS }] })

/** What is wrong with the drafts, in words, or nothing */
function problems(drafts: Draft[]): string[] {
  const out: string[] = []
  const names = new Set<string>()
  drafts.forEach((d, i) => {
    const label = d.name.trim() ? `“${d.name.trim()}”` : `Recipe ${i + 1}`
    if (!d.name.trim()) out.push(`${label} needs a name: assistants run it by that name.`)
    else if (names.has(d.name.trim().toLowerCase())) out.push(`${label}: another recipe has the same name.`)
    names.add(d.name.trim().toLowerCase())
    if (!d.steps.length) out.push(`${label} has no steps.`)
    d.steps.forEach((s, j) => s.kind === 'closeSite' && !cleanHost(s.host) && out.push(`${label}, step ${j + 1}: write the site to close, like news.example.com.`))
  })
  return out
}

function StepEditor({ step, onChange, onRemove }: { step: DraftStep; onChange: (s: DraftStep) => void; onRemove: () => void }) {
  const param = stepInfo[step.kind].param
  return (
    <div class="row wrap">
      <select aria-label="Step" value={step.kind} onChange={e => onChange({ ...step, kind: e.currentTarget.value as StepKind })}>
        {stepKinds.map(k => <option value={k}>{stepInfo[k].label}</option>)}
      </select>
      {param === 'host' && <input type="text" aria-label="Site to close" placeholder="news.example.com" value={step.host} onInput={e => onChange({ ...step, host: e.currentTarget.value })} />}
      {param === 'days' && (
        <label class="check"><input type="number" aria-label="Days unused" style="width:5.5em" min={MIN_STALE_DAYS} max={MAX_STALE_DAYS} value={step.days} onChange={e => onChange({ ...step, days: clampStaleDays(e.currentTarget.value) })} /> days</label>
      )}
      <button class="icon danger" aria-label="Remove step" title="Remove step" onClick={onRemove}>✕</button>
    </div>
  )
}

export function RecipesCard({ config, running }: { config: BridgeConfig; /** The “Run your recipes” capability is ticked */ running: boolean }) {
  const [drafts, setDrafts] = useState<Draft[]>(() => config.recipes.map(toDraft))
  const [dirty, setDirty] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [saved, setSaved] = useState(false)
  const edit = (next: Draft[]) => (setDrafts(next), setDirty(true), setSaved(false))
  const patch = (id: string, p: Partial<Draft>) => edit(drafts.map(d => (d.id === id ? { ...d, ...p } : d)))

  const save = async () => {
    const found = problems(drafts)
    setErrors(found)
    if (found.length) return
    const recipes = normalizeRecipes(drafts.map(d => ({ id: d.id, name: d.name, ask: d.ask, steps: d.steps.map(s => ({ kind: s.kind, host: s.host, days: s.days })) })))
    await saveBridgeConfig({ ...config, recipes })
    setDrafts(recipes.map(toDraft))
    setDirty(false)
    setSaved(true)
  }

  return (
    <div class="card" id="recipes">
      <b>Recipes</b>
      <div class="muted" style="margin-bottom:10px">
        Named lists of tidy-up steps that an assistant can run for you, once you have written them here. They are the only way an assistant can close tabs without you approving each call, and they always
        save what they close to a session first. Assistants can list and run recipes; only you can write them.
        {!running && <> <strong>Tick “Run your recipes” above to let assistants use them.</strong></>}
      </div>
      {drafts.map(d => (
        <div class="card recipe" key={d.id}>
          <div class="row wrap">
            <input class="grow" type="text" aria-label="Recipe name" placeholder="Name, for example Weekly tidy" value={d.name} onInput={e => patch(d.id, { name: e.currentTarget.value })} />
            <button class="danger" onClick={() => edit(drafts.filter(x => x.id !== d.id))}>Delete recipe</button>
          </div>
          <div style="display:grid;gap:8px;margin:10px 0">
            {d.steps.map((s, i) => <StepEditor key={i} step={s} onChange={n => patch(d.id, { steps: d.steps.map((x, j) => (j === i ? n : x)) })} onRemove={() => patch(d.id, { steps: d.steps.filter((_, j) => j !== i) })} />)}
            {d.steps.length < MAX_STEPS && <div><button onClick={() => patch(d.id, { steps: [...d.steps, { kind: 'closeDuplicates', host: '', days: DEFAULT_STALE_DAYS }] })}>Add a step</button></div>}
          </div>
          <label class="check" style="align-items:flex-start">
            <input type="checkbox" checked={d.ask} onChange={e => patch(d.id, { ask: e.currentTarget.checked })} />
            <span>Assistants must ask me first <span class="muted">{d.steps.some(s => stepInfo[s.kind].destructive) ? '(they ask you, then confirm; turn off to let them run it straight away)' : '(this recipe closes nothing, so it never asks)'}</span></span>
          </label>
        </div>
      ))}
      <div class="row wrap">
        {drafts.length < MAX_RECIPES && <button onClick={() => edit([...drafts, blank()])}>Write a recipe</button>}
        <button class="primary" disabled={!dirty} onClick={save}>Save recipes</button>
        {saved && <span class="ok" role="status">Saved.</span>}
      </div>
      {errors.length > 0 && <ul class="err" role="alert">{errors.map(e => <li>{e}</li>)}</ul>}
    </div>
  )
}
