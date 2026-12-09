/**
 * Page APIs (lib/page-api) in storage.local, under `pageApis`: not in the bridge config, because they decide nothing
 * about access (they only name selectors to read from pages the `read` capability reaches anyway). Changes are
 * serialized: commands run side by side, and the settings page writes here too.
 */
import { PAGE_APIS_KEY, type PageApi, describePageApi, findPageApi, normalizePageApis, upsertPageApi } from '../../lib/page-api'

export async function loadPageApis(): Promise<PageApi[]> {
  return normalizePageApis((await chrome.storage.local.get(PAGE_APIS_KEY))[PAGE_APIS_KEY])
}

let queue: Promise<unknown> = Promise.resolve()

/** Reads, changes and writes the list in one step; `change` returns the new list (or undefined: no write) and a result */
export function changePageApis<T>(change: (apis: PageApi[]) => { apis?: PageApi[]; result: T }): Promise<T> {
  const run = queue.then(async () => {
    const { apis, result } = change(await loadPageApis())
    if (apis) await chrome.storage.local.set({ [PAGE_APIS_KEY]: apis })
    return result
  })
  queue = run.catch(() => {})
  return run
}

/** Saves a page API; `replacing`: the name it had (renaming replaces the old entry) */
export const savePageApi = (raw: unknown, replacing?: string) =>
  changePageApis(apis => {
    const rest = replacing ? apis.filter(a => a.name.toLowerCase() !== replacing.toLowerCase()) : apis
    const r = upsertPageApi(rest, raw)
    if ('errors' in r) throw new Error(`The page API is not valid: ${r.errors.join('; ')}`)
    return { apis: r.apis, result: { saved: r.api.name, replaced: r.replaced, params: describePageApi(r.api).params } }
  })

export const deletePageApi = (name: unknown) =>
  changePageApis(apis => {
    const api = findPageApi(apis, name)
    if (!api) throw new Error(`No page API is called "${String(name).slice(0, 60)}"`)
    return { apis: apis.filter(a => a !== api), result: { deleted: api.name } }
  })
