/**
 * Bookmarks organizer. The page reads the bookmarks when it opens (and after every change), checks links only when
 * you press the button, and asks the worker to remove, move or restore. Every removed bookmark can be put back.
 */
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { FeatureSettings } from '../core/settings'
import { REMOVED_KEY, checkLink, loadRemoved } from '../features/bookmarks/store'
import { loadBridgeConfig } from '../features/bridge/store'
import { type Bookmark, type BookmarkNode, type LinkVerdict, type RemovedBookmark, checkable, looksOffline, findDuplicateBookmarks, findEmptyFolders, flattenBookmarks, inBatches, planFolderMoves, removedKey } from '../lib/bookmarks'
import { permissionsFor } from '../lib/bridge'
import { compileGroups } from '../lib/match'
import type { GroupConfiguration } from '../lib/types'
import { FeatureRow, Notice, PageHeader, Section } from './kit'
import { ask } from './messages'
import type { Toggle } from './toggles'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const where = (path: string[]) => path.join(' › ') || 'Bookmarks'

type Status = { text: string; error?: boolean } | undefined
const StatusLine = ({ status }: { status: Status }) => (status ? <span class={`small ${status.error ? 'err' : 'muted'}`} role="status">{status.text}</span> : null)

function useAction(after: () => void) {
  const [status, setStatus] = useState<Status>()
  const run = async (work: () => Promise<string>) => {
    setStatus({ text: 'Working…' })
    try {
      setStatus({ text: await work() })
    } catch (error) {
      setStatus({ text: String((error as Error).message ?? error), error: true })
    }
    after()
  }
  return { status, run }
}

function useBookmarkTree(enabled: boolean) {
  const [tree, setTree] = useState<BookmarkNode[]>()
  const refresh = () => {
    if (!chrome.bookmarks) return setTree(undefined)
    chrome.bookmarks.getTree().then(t => setTree(t as BookmarkNode[]), () => setTree(undefined))
  }
  useEffect(() => {
    if (enabled) refresh()
  }, [enabled])
  return { tree, refresh }
}

function useRemoved() {
  const [list, setList] = useState<RemovedBookmark[]>([])
  useEffect(() => {
    const refresh = () => loadRemoved().then(setList)
    refresh()
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'local' && REMOVED_KEY in changes && refresh()
    chrome.storage.onChanged.addListener(on)
    return () => chrome.storage.onChanged.removeListener(on)
  }, [])
  return list
}

function Duplicates({ bookmarks, refresh }: { bookmarks: Bookmark[]; refresh: () => void }) {
  const sets = useMemo(() => findDuplicateBookmarks(bookmarks), [bookmarks])
  const extras = sets.flatMap(s => s.extras)
  const { status, run } = useAction(refresh)
  return (
    <Section id="bookmarks-duplicates" title="Duplicates" description={extras.length ? `${plural(extras.length, 'bookmark points', 'bookmarks point')} to a page bookmarked already. The oldest one stays.` : 'No bookmark points to a page bookmarked already.'}>
      {sets.length > 0 && (
        <>
          <ul class="session-tabs">
            {sets.slice(0, 100).map(s => (
              <li key={s.keep.id}>
                <b>{s.keep.title || s.keep.url}</b> <span class="muted">stays in {where(s.keep.path)}; removes {s.extras.map(e => where(e.path)).join(', ')}</span>
              </li>
            ))}
            {sets.length > 100 && <li class="muted">and {sets.length - 100} more</li>}
          </ul>
          <div class="row wrap">
            <button class="primary" onClick={() => run(async () => `Removed ${plural((await ask<{ removed: number }>('bookmarks:remove', { ids: extras.map(e => e.id) })).removed, 'bookmark', 'bookmarks')}. They are in “Removed”, below.`)}>Remove {plural(extras.length, 'copy', 'copies')}</button>
          </div>
        </>
      )}
      <StatusLine status={status} />
    </Section>
  )
}

function EmptyFolders({ tree, refresh }: { tree: BookmarkNode[]; refresh: () => void }) {
  const folders = useMemo(() => findEmptyFolders(tree), [tree])
  const { status, run } = useAction(refresh)
  return (
    <Section id="bookmarks-empty" title="Empty folders" description={folders.length ? `${plural(folders.length, 'folder holds', 'folders hold')} no bookmark at all.` : 'Every folder holds at least one bookmark.'}>
      {folders.length > 0 && (
        <>
          <ul class="session-tabs">{folders.map(f => <li key={f.id}>{where(f.path)}</li>)}</ul>
          <div class="row wrap">
            <button class="primary" onClick={() => run(async () => `Removed ${plural((await ask<{ removed: number }>('bookmarks:removeFolders', { ids: folders.map(f => f.id) })).removed, 'folder', 'folders')}.`)}>Remove empty folders</button>
          </div>
        </>
      )}
      <StatusLine status={status} />
    </Section>
  )
}

const verdictLabel: Record<LinkVerdict, string> = { ok: 'fine', missing: 'page not found', unreachable: 'site unreachable', timeout: 'no answer in 10 s', skipped: 'not checked' }

async function allSitesNeededElsewhere(settings: FeatureSettings) {
  return settings.gestures.enabled || permissionsFor((await loadBridgeConfig()).capabilities).origins.includes('<all_urls>')
}

function DeadLinks({ bookmarks, settings, refresh }: { bookmarks: Bookmark[]; settings: FeatureSettings; refresh: () => void }) {
  const candidates = useMemo(() => bookmarks.filter(b => !b.locked && checkable(b.url)), [bookmarks])
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const [found, setFound] = useState<{ bookmark: Bookmark; verdict: LinkVerdict }[]>()
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [missingToo, setMissingToo] = useState(false)
  const [offline, setOffline] = useState(false)
  const { status, run } = useAction(refresh)

  const start = async () => {
    // Reading the status (to tell "not found") needs access to the sites; without it only unreachable sites show up.
    // Asked for here, in the click, and given back afterwards unless something else needs it.
    const granted = missingToo && (await chrome.permissions.request({ origins: ['<all_urls>'] }).catch(() => false))
    setFound(undefined)
    setProgress({ done: 0, total: candidates.length })
    try {
      const verdicts = await inBatches(candidates, 6, b => checkLink(b.url, granted), done => setProgress({ done, total: candidates.length }))
      const bad = candidates.map((bookmark, i) => ({ bookmark, verdict: verdicts[i] })).filter(r => r.verdict !== 'ok' && r.verdict !== 'skipped')
      setFound(bad)
      setOffline(looksOffline(verdicts))
      // Only pages a site said are gone are selected: an unreachable site may be down for a while, or need the VPN
      setChosen(new Set(bad.filter(r => r.verdict === 'missing').map(r => r.bookmark.id)))
    } finally {
      setProgress(undefined)
      if (granted && !(await allSitesNeededElsewhere(settings))) await chrome.permissions.remove({ origins: ['<all_urls>'] }).catch(() => {})
    }
  }

  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(id)
    else next.delete(id)
    setChosen(next)
  }

  return (
    <Section id="bookmarks-dead" title="Links that are gone" description={`Asks each of ${plural(candidates.length, 'site', 'sites')} whether the page still answers, only when you press the button. No cookies are sent. Local and intranet addresses are not checked: they look dead whenever you are off that network.`}>
      <div class="row wrap">
        <button class="primary" disabled={!!progress || !candidates.length} onClick={start}>{progress ? `Checking… ${progress.done} of ${progress.total}` : 'Check links'}</button>
        <label class="check"><input type="checkbox" checked={missingToo} disabled={!!progress} onChange={e => setMissingToo(e.currentTarget.checked)} /> Also find pages that are gone from a site that is up (asks for access to all sites while it checks)</label>
      </div>
      {found && !found.length && !status && <p class="muted">Every link answered.</p>}
      {found && offline && <Notice kind="warn">Most sites did not answer. You may be offline, off the VPN or behind a proxy: check again from there before removing anything.</Notice>}
      {found && found.length > 0 && (
        <>
          <ul class="session-tabs">
            {found.map(({ bookmark, verdict }) => (
              <li key={bookmark.id}>
                <label class="check" style="align-items:flex-start">
                  <input type="checkbox" checked={chosen.has(bookmark.id)} onChange={e => toggle(bookmark.id, e.currentTarget.checked)} />
                  <span><b>{bookmark.title || bookmark.url}</b> <span class="badge">{verdictLabel[verdict]}</span> <span class="muted">{where(bookmark.path)} · {bookmark.url}</span></span>
                </label>
              </li>
            ))}
          </ul>
          <div class="row wrap">
            <button class="danger" disabled={!chosen.size} onClick={() => run(async () => {
              const { removed } = await ask<{ removed: number }>('bookmarks:remove', { ids: [...chosen] })
              setFound(found.filter(r => !chosen.has(r.bookmark.id)))
              setChosen(new Set())
              return `Removed ${plural(removed, 'bookmark', 'bookmarks')}. They are in “Removed”, below.`
            })}>Remove {plural(chosen.size, 'selected bookmark', 'selected bookmarks')}</button>
            <span class="muted small">Only pages a site said are gone are selected. Unreachable sites may be down for a while or need the VPN: tick them yourself if you are sure.</span>
          </div>
        </>
      )}
      <StatusLine status={status} />
    </Section>
  )
}

function SortByGroups({ bookmarks, groups, refresh }: { bookmarks: Bookmark[]; groups: GroupConfiguration[]; refresh: () => void }) {
  const moves = useMemo(() => planFolderMoves(bookmarks, compileGroups(groups)), [bookmarks, groups])
  const byFolder = useMemo(() => {
    const map = new Map<string, typeof moves>()
    for (const m of moves) map.set(`${where(m.from)} › ${m.folder}`, [...(map.get(`${where(m.from)} › ${m.folder}`) ?? []), m])
    return [...map.entries()]
  }, [moves])
  const { status, run } = useAction(refresh)
  return (
    <Section id="bookmarks-sort" title="Folders by your groups" description="Loose bookmarks (straight in the bookmarks bar or Other bookmarks) whose address matches one of your tab groups go into a folder named after the group. Bookmarks you already put in a folder stay where they are.">
      {!groups.length ? <p class="muted">You have no tab groups yet. <a href="#groups">Create some</a> and this can use them.</p>
      : !moves.length ? <p class="muted">No loose bookmark matches a group.</p>
      : (
        <>
          <ul class="session-tabs">
            {byFolder.map(([folder, list]) => <li key={folder}><b>{folder}</b> <span class="muted">{plural(list.length, 'bookmark', 'bookmarks')}: {list.slice(0, 5).map(m => m.title || m.url).join(', ')}{list.length > 5 ? ', …' : ''}</span></li>)}
          </ul>
          <div class="row wrap">
            <button class="primary" onClick={() => run(async () => `Moved ${plural((await ask<{ moved: number }>('bookmarks:sort', { moves })).moved, 'bookmark', 'bookmarks')}.`)}>Move {plural(moves.length, 'bookmark', 'bookmarks')}</button>
          </div>
        </>
      )}
      <StatusLine status={status} />
    </Section>
  )
}

function Removed({ list, refresh }: { list: RemovedBookmark[]; refresh: () => void }) {
  const { status, run } = useAction(refresh)
  const restore = (entries: RemovedBookmark[]) => run(async () => `Put back ${plural((await ask<{ restored: number }>('bookmarks:restore', { ids: entries.map(removedKey) })).restored, 'bookmark', 'bookmarks')}.`)
  return (
    <Section id="bookmarks-removed" title="Removed" description={list.length ? `${plural(list.length, 'bookmark', 'bookmarks')} removed here, newest first. Put one back where it was (or in Other bookmarks, when its folder is gone).` : 'Bookmarks removed here are listed so you can put them back.'} defaultOpen={false}>
      {list.length > 0 && (
        <>
          <ul class="session-tabs">
            {list.slice(0, 200).map(r => (
              <li key={removedKey(r)} class="row">
                <span class="grow"><b>{r.title || r.url}</b> <span class="muted">{where(r.path)} · {new Date(r.removedAt).toLocaleDateString()}</span></span>
                <button onClick={() => restore([r])}>Put back</button>
              </li>
            ))}
          </ul>
          <div class="row wrap">
            <button onClick={() => restore(list)}>Put all back</button>
            <button class="danger" onClick={() => run(async () => (await ask('bookmarks:forget'), 'The list is empty.'))}>Forget the list</button>
          </div>
        </>
      )}
      <StatusLine status={status} />
    </Section>
  )
}

export function BookmarksApp({ settings, toggle, groups }: { settings: FeatureSettings; toggle: Toggle; groups: GroupConfiguration[] }) {
  const enabled = settings.bookmarks.enabled
  const { tree, refresh } = useBookmarkTree(enabled)
  const removed = useRemoved()
  const { bookmarks, folders } = useMemo(() => flattenBookmarks(tree ?? []), [tree])
  return (
    <>
      <PageHeader icon="bookmark" title="Bookmarks" summary={enabled && tree ? `${plural(bookmarks.length, 'bookmark', 'bookmarks')} in ${plural(folders.length, 'folder', 'folders')}` : 'Tidy your bookmarks. Nothing runs in the background.'} />
      <Section>
        <FeatureRow title="Bookmarks organizer" description="Finds duplicate bookmarks, empty folders and links that are gone, and sorts loose bookmarks into folders by your tab groups. It looks only when this page is open, and changes only what you press. Asks for access to your bookmarks." enabled={enabled} onToggle={toggle('bookmarks')} />
      </Section>
      {enabled && !tree && <Notice kind="warn">Gambiarra cannot read your bookmarks. Switch the organizer off and on again to give it access.</Notice>}
      {enabled && tree && (
        <>
          <Duplicates bookmarks={bookmarks} refresh={refresh} />
          <EmptyFolders tree={tree} refresh={refresh} />
          <DeadLinks bookmarks={bookmarks} settings={settings} refresh={refresh} />
          <SortByGroups bookmarks={bookmarks} groups={groups} refresh={refresh} />
          <Removed list={removed} refresh={refresh} />
        </>
      )}
    </>
  )
}
