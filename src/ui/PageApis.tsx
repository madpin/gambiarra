/**
 * Page APIs (lib/page-api): the definitions assistants saved, or you wrote, that turn a kind of page into JSON. Here you
 * see, edit, try and delete them. They only name what to read from a page, so they decide nothing about access: running
 * one needs "Read page content" (and "Tabs and windows", since it opens the page in a background tab).
 *
 * "Try" runs the definition on one of your open web pages from this page (the extractor injected into that tab), not
 * through the bridge, so it works while the bridge is off and appears in no log.
 */
import { useEffect, useState } from 'preact/hooks'
import { deletePageApi, loadPageApis, savePageApi } from '../features/bridge/page-apis'
import { askOrHere } from './messages'
import { PAGE_APIS_KEY, type PageApi, MAX_PAGE_APIS, checkDefinition, checkPageApi, templateParams } from '../lib/page-api'
import { isProtectedUrl } from '../lib/bridge'
import { Notice, Row, Section } from './kit'

const EXAMPLE = {
  name: 'jira-issue',
  description: 'One Jira issue: its title, status and comments',
  url: 'https://jira.example.com/browse/{key}',
  wait: '#summary-val',
  fields: { title: '#summary-val', status: '#status-val', links: 'all:.issue-links a@href' },
  list: { item: '.activity-comment', fields: { author: '.user-hover', body: '.action-body' } },
}

const pretty = (v: unknown) => JSON.stringify(v, null, 2)

function usePageApis() {
  const [apis, setApis] = useState<PageApi[]>()
  useEffect(() => {
    const refresh = () => loadPageApis().then(setApis)
    refresh()
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'local' && PAGE_APIS_KEY in changes && refresh()
    chrome.storage.onChanged.addListener(on)
    return () => chrome.storage.onChanged.removeListener(on)
  }, [])
  return apis
}

/** The open web pages a definition can be tried on (never the browser's or the extension's own) */
function useWebTabs() {
  const [tabs, setTabs] = useState<chrome.tabs.Tab[]>([])
  const refresh = () => chrome.tabs.query({}).then(all => setTabs(all.filter(t => t.id !== undefined && !isProtectedUrl(t.url) && /^https?:/.test(t.url ?? '')).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))))
  useEffect(() => void refresh(), [])
  return { tabs, refresh }
}

async function tryOnTab(tabId: number, definition: unknown) {
  const tab = await chrome.tabs.get(tabId)
  if (isProtectedUrl(tab.url)) throw new Error('That tab shows a browser or extension page.')
  const origin = new URL(tab.url!).origin
  if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) throw new Error(`Gambiarra may not read ${origin}: tick “Read page content” in Connection and allow it.`)
  await chrome.scripting.executeScript({ target: { tabId }, files: ['extract.js'] })
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: (opts: object) => (globalThis as any).__gambiarraExtract('api', opts), args: [{ definition }] })
  return r?.result
}

function Editor({ initial, existing, onDone }: { initial: string; existing?: string; onDone: () => void }) {
  const [text, setText] = useState(initial)
  const [saveError, setSaveError] = useState('')
  const [tabId, setTabId] = useState<number>()
  const [result, setResult] = useState<string>()
  const [busy, setBusy] = useState(false)
  const { tabs, refresh } = useWebTabs()
  let parsed: unknown
  let errors: string[] = []
  try {
    parsed = JSON.parse(text)
    const r = checkPageApi(parsed)
    if (!r.ok) errors = r.errors
  } catch (error) {
    errors = [`Not valid JSON: ${(error as Error).message}`]
  }
  const chosen = tabId ?? tabs[0]?.id

  const save = async () => {
    setSaveError('')
    try {
      // Renaming replaces the old entry
      await askOrHere('bridge:pageApiSave', { raw: parsed, replacing: existing }, () => savePageApi(parsed, existing))
      onDone()
    } catch (error) {
      setSaveError((error as Error).message)
    }
  }
  const runTry = async () => {
    if (chosen === undefined) return
    const def = checkDefinition(parsed)
    if (!def.ok) return setResult(def.errors.join('\n'))
    setBusy(true)
    try {
      setResult(pretty(await tryOnTab(chosen, def.definition)))
    } catch (error) {
      setResult(String((error as Error).message ?? error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div class="card page-api-editor">
      <textarea class="code-editor" aria-label="Page API definition (JSON)" spellcheck={false} rows={16} value={text} onInput={e => setText(e.currentTarget.value)} />
      {errors.length ? (
        <Notice kind="warn">
          <ul class="tight">{errors.map(e => <li key={e}>{e}</li>)}</ul>
        </Notice>
      ) : null}
      {saveError && <Notice kind="warn">{saveError}</Notice>}
      <div class="row wrap">
        <button class="primary" disabled={errors.length > 0} onClick={() => void save()}>Save</button>
        <button onClick={onDone}>Cancel</button>
        <span class="grow" />
        <select aria-label="Tab to try it on" value={chosen === undefined ? '' : String(chosen)} onFocus={() => void refresh()} onChange={e => setTabId(Number(e.currentTarget.value))}>
          {tabs.length ? tabs.map(t => <option key={t.id} value={String(t.id)}>{(t.title || t.url || '').slice(0, 60)}</option>) : <option value="">No web page is open</option>}
        </select>
        <button disabled={chosen === undefined || busy || errors.some(e => e.startsWith('Not valid JSON'))} onClick={() => void runTry()}>{busy ? 'Trying…' : 'Try on this tab'}</button>
      </div>
      {result !== undefined && <pre class="codeblock page-api-result" aria-label="Try result">{result}</pre>}
    </div>
  )
}

export function PageApisPanel({ readOn }: { readOn: boolean }) {
  const apis = usePageApis()
  const [editing, setEditing] = useState<{ text: string; name?: string }>()
  if (!apis) return null
  const remove = (name: string) => void askOrHere('bridge:pageApiDelete', { name }, () => deletePageApi(name)).catch(() => {})
  return (
    <>
      <Section
        title="Page APIs"
        description={<>Turn a kind of page into JSON: an address with <code>{'{parameters}'}</code> and the CSS selectors to read from it. Assistants run one with <code>gambiarra api NAME key=value</code>, and may save their own: they only read what “Read page content” could read anyway.</>}
        actions={!editing && <button onClick={() => setEditing({ text: pretty(EXAMPLE) })} disabled={apis.length >= MAX_PAGE_APIS}>New page API</button>}
      >
        {!readOn && <Notice>Assistants cannot use page APIs until you tick “Read page content” (and “Tabs and windows”, to open the page) in Connection.</Notice>}
        <ul class="muted inbox-how">
          <li><b>Fields:</b> <code>"css"</code> the text of the first match, <code>"css@attr"</code> an attribute (links made absolute), <code>"all:css"</code> every match. Form fields are never read.</li>
          <li><b>list:</b> repeated items, <code>{'{"item": "css", "fields": {…}}'}</code> with selectors inside each item. <b>wait:</b> a selector to wait for (15 s at most), for pages that render with script.</li>
        </ul>
        {editing && <Editor key={editing.name ?? 'new'} initial={editing.text} existing={editing.name} onDone={() => setEditing(undefined)} />}
      </Section>
      <Section title={`Saved (${apis.length})`}>
        {apis.length ? (
          apis.map(a => (
            <Row
              key={a.name}
              title={<><code>{a.name}</code>{templateParams(a.url).map(p => <span key={p} class="muted small"> {p}=…</span>)}</>}
              description={<>{a.description && <div>{a.description}</div>}<div class="small">{a.url}</div><div class="small">{Object.keys(a.fields).length} field(s){a.list ? `, a list of ${Object.keys(a.list.fields).length}` : ''}</div></>}
            >
              <div class="row">
                <button onClick={() => setEditing({ text: pretty(a), name: a.name })}>Edit</button>
                <button class="danger" aria-label={`Delete ${a.name}`} onClick={() => remove(a.name)}>Delete</button>
              </div>
            </Row>
          ))
        ) : (
          <div class="card empty"><b>No page APIs yet.</b><div class="muted">Write one with “New page API”, or ask an assistant to make one for a page you use often.</div></div>
        )}
      </Section>
    </>
  )
}

