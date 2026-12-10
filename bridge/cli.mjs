#!/usr/bin/env node
/**
 * gambiarra: the command line for the browser bridge.
 *
 *   gambiarra status                       is the browser connected? (exit 0 yes, 2 helper not installed, 4 not connected)
 *   gambiarra capabilities [--json]        what this client (--client NAME) may do now: the capabilities on for it, whether
 *                                          the user limited it, whether destructive calls are confirmed in the browser
 *   gambiarra call <chrome.api> [json-args] [--confirm | --ask] [--timeout S] [--client NAME]
 *                                          --ask: a destructive call is confirmed by the user in a window of the browser
 *                                          (exit 10 when they say no, close it or do not answer)
 *   gambiarra tabs [--search TEXT] [--window current|ID] [--json]
 *                                          the open tabs, one line each, by window (* = the tab shown in its window)
 *   gambiarra find TEXT [--limit N] [--json]
 *                                          one search over open tabs, bookmarks and history (last 90 days): whichever
 *                                          capabilities are on; the others are reported as skipped
 *   gambiarra content [tabId] [--format markdown|text] [--max N] [--images] [--json]
 *                                          the readable content of a page (default: the active tab), without ads and menus
 *   gambiarra content [tabId] --section "Heading" | --offset N [--max N]
 *                                          only the part under a heading, or the text from character N (a long page in parts;
 *                                          --json lists the headings as "outline")
 *   gambiarra screenshot [tabId] [-o FILE] [--json]
 *                                          a PNG of what a tab shows (it must be the tab shown in its window), to ./screenshot-<tabId|active>.png
 *   gambiarra wait-signin TAB_ID [--timeout S] [--json]
 *                                          wait (default 300 s, at most 900) until the user signed in in that tab: exit 0 with
 *                                          its new address, 9 when it timed out, 1 when the tab was closed
 *   gambiarra images [tabId] [--limit N] [--min PIXELS] [--json]
 *                                          the relevant images of a page: no logos, icons, ads or avatars
 *   gambiarra snapshot [tabId] [--limit N] [--json]
 *                                          an outline of a page: headings, forms, fields, buttons, links (never what is typed into a field)
 *   gambiarra content|images|snapshot --url URL [--wait S] [--keep]
 *                                          the same for an address, opened in your browser (your logins) in a background tab and
 *                                          closed again; a sign-in page instead exits 8 and leaves that tab open for you to sign in
 *   gambiarra data [tabId] [--url URL] [--json]
 *                                          the structured data of a page as JSON: tables (rows of {header: value}), JSON-LD,
 *                                          microdata, meta tags (OpenGraph, Twitter), definition lists
 *   gambiarra api list [--json]            the saved page APIs: named definitions that turn a kind of page into JSON
 *   gambiarra api NAME key=value… [--keep] [--wait S] [--json]
 *                                          run one: its address filled in, read in a background tab, closed again; prints
 *                                          the data (--json: with the fields that matched nothing); exit 8 at a sign-in page
 *   gambiarra api try (TAB_ID | --url URL) --def FILE_OR_JSON [--json]
 *                                          try a definition before saving it
 *   gambiarra api save FILE_OR_JSON        save (or replace, by name) a page API
 *   gambiarra api delete NAME              delete one
 *   gambiarra api discover (TAB_ID | --url URL) [--seconds N] [--keep] [--json]
 *                                          full build: reload the page and list the JSON it fetches (method, address with
 *                                          secrets redacted, status, size, keys; never the bodies), for N s (default 8, at most 30)
 *   gambiarra api fetch TAB_ID URL [--json]
 *                                          full build: GET an address of the tab's own site from inside the tab (its session);
 *                                          JSON or text, at most 1 MB
 *   gambiarra selection [tabId] [--json]   the text the user has selected in a tab (default: the active one), with its
 *                                          title and address; "nothing is selected" (exit 0) when there is none
 *   gambiarra inbox [--take] [--limit N] [--json]
 *                                          what the user sent to assistants (pages, selected text, a note), oldest first;
 *                                          --take also removes what it printed (the assistant takes its queue)
 *   gambiarra inbox done ID [ID…]          remove items from the inbox once they were handled
 *   gambiarra recipes [--json]             the tidy-up recipes the user wrote
 *   gambiarra recipe <name> [--confirm | --ask] [--json]
 *                                          run one of them (it needs --confirm, after asking the user, when it closes tabs;
 *                                          or --ask, and the user confirms it in the browser)
 *   gambiarra recipe <name> --dry-run [--json]
 *                                          what it would do now (how many tabs it would close), without doing it
 *   gambiarra ask "QUESTION" [--choices "A,B,C"] [--details TEXT] [--timeout S] [--json]
 *                                          ask the user in a window of the browser (default choices Yes,No; wait at most
 *                                          110 s): prints the answer; exit 10 when they close it or do not answer
 *   gambiarra bookmarks report [--links] [--json]
 *                                          duplicate bookmarks, empty folders, loose bookmarks that match a tab group; --links
 *                                          also checks the links (about 90 s at most)
 *   gambiarra bookmarks remove ID [ID…] [--confirm | --ask]
 *                                          remove bookmarks so they can be put back (prefer it to call bookmarks.remove)
 *   gambiarra bookmarks remove-empty ID [ID…] [--confirm | --ask]
 *                                          remove empty folders
 *   gambiarra bookmarks removed [--json]   what was removed, with the key that puts each back
 *   gambiarra bookmarks restore KEY [KEY…] put removed bookmarks back where they were
 *   gambiarra bookmarks sort [--apply] [--json]
 *                                          loose bookmarks that would go into a folder named after their tab group; --apply moves them
 *   gambiarra describe [<command>|<chrome.api>] [--json]
 *                                          what each command does (read, change, destructive), its capability and the exit codes;
 *                                          with a command or an API path, just that one
 *
 *   Every command that talks to the browser takes --client NAME (or GAMBIARRA_CLIENT) for the audit log, and with
 *   --json prints failures as {"ok":false,"code":…,"error":…} on stdout too (the exit code says the same).
 *   gambiarra log [-n N] [-f]              what assistants did (the audit log)
 *   gambiarra install-host [--browser NAME] [--id EXTENSION_ID]
 *                                          one time: let your browser start the helper (also removes the old token setup)
 *   gambiarra uninstall-host               undo that
 *   gambiarra skill install|uninstall [--claude] [--codex] [--dir SKILLS_DIR] [--copy]
 *                                          the gambiarra-browser skill, for Claude Code, Codex, or any agent that reads a skills folder
 */
import { spawn } from 'node:child_process'
import { closeSync, writeFileSync, createReadStream, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readlinkSync, rmSync, symlinkSync, cpSync, statSync, unwatchFile, watchFile } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ask } from './client.mjs'
import { CALLS, COMMANDS, EXIT_CODES, classifyCall } from './describe.mjs'
import { compactTabs, decodeDataUrl, matches, mergeFind, renderCapabilities, renderFind, renderTabs } from './listing.mjs'
import { hostStatus, installHost, removeLegacy, uninstallHost } from './install.mjs'
import { paths } from './paths.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [command, ...rest] = process.argv.slice(2)

function parse(argv, valued = []) {
  const flags = {}
  const positional = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('-') && a.length > 1 && !/^-\d/.test(a)) {
      const name = a.replace(/^-+/, '')
      flags[name] = valued.includes(name) ? argv[++i] : true
    } else positional.push(a)
  }
  return { flags, positional }
}

const fail = (message, code = 1) => (console.error(message), process.exit(code))

/** A flag that takes a value was given without one (`parse` then stores undefined, or swallows the next flag) */
const missing = (flags, name) => name in flags && (typeof flags[name] !== 'string' || flags[name].startsWith('-'))

/** One question to the host. Explains what to do when it is not there. */
async function toHost(request, timeoutMs = 35_000) {
  const { socket } = paths()
  try {
    return await ask(socket, request, timeoutMs)
  } catch (error) {
    if (error.code === 'ETIMEDOUT') fail('Timed out waiting for the browser.')
    if (!hostStatus().length) fail('The helper is not installed yet. Run once: gambiarra install-host   (in the Gambiarra folder: make install-host)', 2)
    fail('The browser is not connected. Is the browser open, and the Browser bridge switched on in Gambiarra settings?', 4)
  }
}

/** A tab id from the command line; none means the active tab */
const tabArg = value => {
  if (value === undefined) return null
  const id = Number(value)
  if (!Number.isInteger(id)) fail(`Not a tab id: ${value}. Leave it out for the active tab.`, 64)
  return id
}

/**
 * `--url`: the page is opened in the user's browser and read there (ext.visit), instead of a tab that is open.
 * Returns the call to make, and exits 8 when the address led to a sign-in page.
 */
async function readPage(what, positional, options, flags) {
  if (!flags.url) return callRpc(`ext.${what}`, [tabArg(positional[0]), options], flags)
  if (flags.url === true) fail('--url needs an address', 64)
  const wait = Math.min(90, Math.max(1, Number(flags.wait) || 30))
  const r = await callRpc('ext.visit', [flags.url, what, options, { keep: !!flags.keep, waitMs: wait * 1000 }], { ...flags, timeout: flags.timeout || Math.min(115, wait + 25) })
  return signInWall(r, flags, id => `gambiarra wait-signin ${id} && gambiarra ${what} ${id}`)
}

/** A read that led to a sign-in page: say what to do, exit 8 */
function signInWall(r, flags, again) {
  if (!r?.loginWall) return r
  if (flags.json) console.log(JSON.stringify(r, null, 1))
  else console.error(`Sign-in needed: ${r.requested} led to ${r.landed}. A tab is open there (tab ${r.tabId}): ask the user to sign in in it, then wait for that and read it with: ${again(r.tabId)}`)
  process.exit(8)
}

/** The helper gives a call at most this long; a question in the browser ends a little before */
const MAX_TIMEOUT_S = 120

/** Exit codes of refusals (see describe.mjs) */
const EXIT_FOR = { 'needs-confirm': 5, 'capability-off': 6, 'unknown-recipe': 7, declined: 10 }

/**
 * One call through the helper. Prints the problem and exits on failure; returns the result.
 * `askable`: the call may show the user a question in the browser (a destructive call or recipe: with --ask, or
 * when the user has the browser confirm them all), so it waits as long as the helper allows unless told otherwise.
 */
async function callRpc(path, args, flags, askable = false) {
  const timeout = Math.min(MAX_TIMEOUT_S, Number(flags.timeout) || (askable ? MAX_TIMEOUT_S : 30))
  const client = flags.client || process.env.GAMBIARRA_CLIENT || 'cli'
  const body = await toHost({ op: 'rpc', path, args, confirm: !!flags.confirm, ask: !!flags.ask, timeout, client }, (timeout + 5) * 1000)
  if (!body.ok) {
    if (flags.json) console.log(JSON.stringify({ ok: false, code: body.code ?? null, error: body.error ?? null }))
    console.error(`${body.code ? `[${body.code}] ` : ''}${body.error ?? JSON.stringify(body)}`)
    process.exit(EXIT_FOR[body.code] ?? 1)
  }
  return body.result
}

/** The same as callRpc, but a refusal or failure is returned instead of ending the command: for commands that combine sources */
async function tryRpc(path, args, flags) {
  const timeout = Number(flags.timeout) || 30
  const client = flags.client || process.env.GAMBIARRA_CLIENT || 'cli'
  return await toHost({ op: 'rpc', path, args, confirm: false, timeout, client }, (timeout + 5) * 1000)
}

const HISTORY_DAYS = 90

/** `find`: open tabs, bookmarks and history, each only if its capability is on */
async function find(query, flags) {
  const limit = Math.min(100, Math.max(1, Number(flags.limit) || 10))
  const source = async (path, args, pick) => {
    const body = await tryRpc(path, args, flags)
    if (body.ok) return { items: pick(body.result ?? []) }
    return body.code === 'capability-off' ? { skipped: true } : { error: body.error ?? body.code ?? 'failed' }
  }
  const [tabs, bookmarks, history] = await Promise.all([
    source('tabs.query', [{}], list => compactTabs(list).filter(t => matches(t, query))),
    source('bookmarks.search', [query], list => list.filter(b => b.url).map(b => ({ id: b.id, title: b.title, url: b.url, dateAdded: b.dateAdded }))),
    source('history.search', [{ text: query, startTime: Date.now() - HISTORY_DAYS * 86_400_000, maxResults: Math.max(50, limit * 3) }], list => list.map(h => ({ title: h.title, url: h.url, lastVisitTime: h.lastVisitTime, visitCount: h.visitCount }))),
  ])
  const merged = mergeFind({ tabs, bookmarks, history }, limit)
  const allSkipped = [tabs, bookmarks, history].every(s => s.skipped)
  if (flags.json) console.log(JSON.stringify({ query, ...merged }, null, 1))
  else console.log(renderFind(query, merged))
  if (allSkipped) {
    console.error('[capability-off] Searching needs at least one of "Tabs and windows", "Bookmarks and reading list" or "History and recent tabs": ask the user to switch one on in Gambiarra, Browser bridge.')
    process.exit(6)
  }
}

/** `wait-signin`: the helper allows a call 120 s, so the wait is a few calls of at most 100 s each (one log line each) */
async function waitSignin(positional, flags) {
  const tabId = Number(positional[0])
  if (!Number.isInteger(tabId)) fail('wait-signin needs the id of the tab the user signs in to (the one `--url` left open)', 64)
  const total = Math.min(900, Math.max(1, Number(flags.timeout) || 300))
  const deadline = Date.now() + total * 1000
  let last
  let wasSignIn = false
  for (;;) {
    const left = Math.ceil((deadline - Date.now()) / 1000)
    if (left <= 0) break
    const chunk = Math.max(1, Math.min(100, left))
    last = await callRpc('ext.waitSignin', [tabId, chunk * 1000], { ...flags, timeout: chunk + 15 })
    // Each call starts afresh: remember that an earlier one saw the sign-in page
    wasSignIn ||= !!last?.wasSignIn
    if (last?.done) {
      if (flags.json) return console.log(JSON.stringify({ ok: true, ...last, wasSignIn }, null, 1))
      if (!wasSignIn) return console.log(`Tab ${tabId} is not on a sign-in page: ${last.url}`)
      return console.log(`Signed in: tab ${tabId} is now at ${last.url}${last.title ? ` (${last.title})` : ''}`)
    }
  }
  if (flags.json) console.log(JSON.stringify({ ok: false, code: 'timeout', tabId, url: last?.url ?? null }))
  console.error(`Still on a sign-in page after ${total} s (tab ${tabId}${last?.url ? `: ${last.url}` : ''}). Ask the user whether they are signing in; run wait-signin again to keep waiting.`)
  process.exit(9)
}

/** `screenshot`: what a tab shows, without the debugger. Only the tab shown in its window can be captured: never switch tabs for it. */
async function screenshot(positional, flags) {
  const tabId = tabArg(positional[0])
  let windowId
  if (tabId !== null) {
    const tab = await callRpc('tabs.get', [tabId], flags)
    if (!tab.active) {
      if (flags.json) console.log(JSON.stringify({ ok: false, code: 'not-shown', error: `tab ${tabId} is not the tab shown in its window` }))
      fail(`Tab ${tabId} is not the tab shown in its window, and only what is on screen can be captured. Ask the user to switch to it (or, if they agree, run: gambiarra call tabs.update '[${tabId},{"active":true}]'), then try again.`, 1)
    }
    windowId = tab.windowId
  }
  const dataUrl = await callRpc('tabs.captureVisibleTab', windowId === undefined ? [{ format: 'png' }] : [windowId, { format: 'png' }], flags)
  const { bytes } = decodeDataUrl(dataUrl)
  const file = resolve(typeof flags.o === 'string' ? flags.o : typeof flags.output === 'string' ? flags.output : `screenshot-${tabId ?? 'active'}.png`)
  writeFileSync(file, bytes)
  console.log(flags.json ? JSON.stringify({ path: file, bytes: bytes.length }) : file)
}

const usage = () => fail(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n\/\*\*\n/, '').replace(/^ \* ?/gm, ''), 64)

async function main() {
  switch (command) {
    case 'status': {
      const body = await toHost({ op: 'status' }, 3000)
      console.log(JSON.stringify({ connected: !!body.connected }))
      process.exit(body.connected ? 0 : 4)
    }
    case 'install-host': {
      const { flags } = parse(rest, ['browser', 'id'])
      const done = installHost({ only: flags.browser, extraIds: flags.id ? [flags.id] : [] })
      for (const note of removeLegacy()) console.log(`Cleaned up the old setup: ${note}`)
      if (!done.length) fail(`No Chromium browser found${flags.browser ? ` called ${flags.browser}` : ''}. Install the helper for one you use with: gambiarra install-host --browser Chrome`, 1)
      for (const d of done) console.log(`${d.name}: ${d.file}`)
      console.log('\nDone. Nothing runs by itself: the browser starts the helper when you switch the bridge on in Gambiarra, and stops it when you switch it off.')
      console.log('The backup helper is registered too: with Automatic backup on (Import & export), it keeps copies in ' + paths().backups + '.')
      return
    }
    case 'uninstall-host': {
      const removed = uninstallHost()
      console.log(removed.length ? `Removed from: ${removed.join(', ')}` : 'Nothing was installed.')
      return
    }
    case 'capabilities': {
      const { flags } = parse(rest, ['timeout', 'client'])
      const r = await callRpc('ext.capabilities', [], flags)
      return console.log(flags.json ? JSON.stringify(r, null, 1) : renderCapabilities(r))
    }
    case 'call': {
      const { flags, positional } = parse(rest, ['timeout', 'client'])
      const [path, rawArgs] = positional
      if (!path) usage()
      let args = []
      if (rawArgs !== undefined) {
        try {
          args = JSON.parse(rawArgs)
        } catch {
          fail(`The arguments must be a JSON array, e.g. '[{"active":true}]'. Got: ${rawArgs}`, 64)
        }
        if (!Array.isArray(args)) fail('The arguments must be a JSON array', 64)
      }
      console.log(JSON.stringify(await callRpc(path, args, flags, classifyCall(path) === 'destructive'), null, 1))
      return
    }
    case 'ask': {
      const { flags, positional } = parse(rest, ['timeout', 'client', 'choices', 'details'])
      for (const name of ['choices', 'details', 'timeout']) if (missing(flags, name)) fail(`--${name} needs a value`, 64)
      const question = positional.join(' ').trim()
      if (!question) fail('ask needs a question: gambiarra ask "Archive these 12 tabs?" --choices "Archive,Keep"', 64)
      // The question waits up to --timeout (at most 110 s); the call to the helper a little longer
      const wait = Math.min(110, Math.max(5, Number(flags.timeout) || 110))
      const r = await callRpc('ext.ask', [question, { ...(flags.choices ? { choices: flags.choices } : {}), ...(flags.details ? { details: flags.details } : {}), timeout: wait }], { ...flags, timeout: Math.min(MAX_TIMEOUT_S, wait + 10) })
      return console.log(flags.json ? JSON.stringify(r) : r.answer)
    }
    case 'tabs': {
      const { flags } = parse(rest, ['timeout', 'client', 'search', 'window'])
      if (missing(flags, 'search')) fail('--search needs some text', 64)
      if (missing(flags, 'window') || (flags.window !== undefined && flags.window !== 'current' && !Number.isInteger(Number(flags.window)))) fail('--window is "current" or a window id', 64)
      const query = flags.window === 'current' ? { lastFocusedWindow: true } : flags.window !== undefined ? { windowId: Number(flags.window) } : {}
      const [tabs, groups, focused] = await Promise.all([callRpc('tabs.query', [query], flags), callRpc('tabGroups.query', [{}], flags), tryRpc('windows.getLastFocused', [], flags)])
      const list = compactTabs(tabs, groups).filter(t => matches(t, flags.search))
      if (flags.json) return console.log(JSON.stringify(list, null, 1))
      console.log(renderTabs(list, { focusedWindowId: focused.ok ? focused.result?.id : undefined, search: flags.search }))
      return
    }
    case 'find': {
      const { flags, positional } = parse(rest, ['timeout', 'client', 'limit'])
      if ('limit' in flags && !(Number(flags.limit) > 0)) fail('--limit needs a number', 64)
      const query = positional.join(' ').trim()
      if (!query) fail('find needs something to look for: gambiarra find TEXT', 64)
      return find(query, flags)
    }
    case 'wait-signin': {
      const { flags, positional } = parse(rest, ['timeout', 'client'])
      return waitSignin(positional, flags)
    }
    case 'screenshot': {
      const { flags, positional } = parse(rest, ['timeout', 'client', 'o', 'output'])
      if (missing(flags, 'o') || missing(flags, 'output')) fail('-o needs a file name', 64)
      return screenshot(positional, flags)
    }
    case 'content': {
      const { flags, positional } = parse(rest, ['timeout', 'client', 'format', 'max', 'url', 'wait', 'section', 'offset'])
      if (missing(flags, 'section')) fail('--section needs the text of a heading', 64)
      if ('offset' in flags && !(Number(flags.offset) >= 0)) fail('--offset needs a number of characters', 64)
      const options = {
        format: flags.format === 'text' ? 'text' : 'markdown',
        ...(flags.max ? { maxChars: Number(flags.max) } : {}),
        ...(flags.images ? { images: true } : {}),
        ...(typeof flags.section === 'string' ? { section: flags.section } : {}),
        ...(flags.offset !== undefined ? { offset: Number(flags.offset) } : {}),
      }
      const r = await readPage('content', positional, options, flags)
      if (r.section && !r.section.found) {
        if (flags.json) console.log(JSON.stringify(r, null, 1))
        const headings = (r.outline ?? []).map(h => `${'  '.repeat(h.level - 1)}${h.text}`).join('\n')
        fail(`No heading contains "${r.section.query}".${headings ? ` The headings are:\n${headings}` : ' The page has no headings.'}`, 1)
      }
      if (flags.json) return console.log(JSON.stringify(r, null, 1))
      const part = r.total !== undefined && (r.truncated || r.offset > 0) && `characters ${r.offset}–${r.end} of ${r.total}${r.next != null ? `; next: --offset ${r.next}` : ''}`
      const facts = [r.url, r.byline && `by ${r.byline}`, r.siteName, r.publishedTime, `${r.words} words`, r.section && `section "${r.section.heading}"`, part || (r.truncated && `truncated at ${r.chars} characters (use --max)`), !r.article && 'no clear article: best guess from the page']
      console.log(`# ${r.title}\n${facts.filter(Boolean).join(' · ')}\n\n${r.content}`)
      return
    }
    case 'images': {
      const { flags, positional } = parse(rest, ['timeout', 'client', 'limit', 'min', 'url', 'wait'])
      const options = { ...(flags.limit ? { limit: Number(flags.limit) } : {}), ...(flags.min ? { minSize: Number(flags.min) } : {}) }
      const r = await readPage('images', positional, options, flags)
      if (flags.json) return console.log(JSON.stringify(r, null, 1))
      console.log(`${r.title}\n${r.url}\n`)
      if (!r.images.length) console.log('No relevant images found.')
      r.images.forEach((img, i) => {
        const size = img.width ? `${img.width}x${img.height}` : 'size unknown'
        console.log(`${i + 1}. ${img.url}\n   ${[size, img.hero && 'main image', img.inArticle && 'in the article'].filter(Boolean).join(', ')}${img.alt ? ` · alt: ${img.alt}` : ''}${img.caption ? ` · caption: ${img.caption}` : ''}`)
      })
      const left = Object.entries(r.skipped).map(([why, n]) => `${n} ${why}`).join(', ')
      if (left) console.log(`\nLeft out: ${left}`)
      return
    }
    case 'snapshot': {
      const { flags, positional } = parse(rest, ['timeout', 'client', 'limit', 'url', 'wait'])
      const options = flags.limit ? { maxLinks: Number(flags.limit), maxHeadings: Number(flags.limit), maxButtons: Number(flags.limit) } : {}
      const r = await readPage('snapshot', positional, options, flags)
      return console.log(flags.json ? JSON.stringify(r, null, 1) : renderSnapshot(r))
    }
    case 'data': {
      const { flags, positional } = parse(rest, ['timeout', 'client', 'url', 'wait'])
      const r = await readPage('data', positional, {}, flags)
      return console.log(flags.json ? JSON.stringify(r, null, 1) : renderData(r))
    }
    case 'api':
      return pageApis(rest)
    case 'selection': {
      const { flags, positional } = parse(rest, ['timeout', 'client'])
      const r = await callRpc('ext.selection', [tabArg(positional[0])], flags)
      if (flags.json) return console.log(JSON.stringify(r, null, 1))
      if (!r.selection) return console.log(`Nothing is selected in tab ${r.tabId}: ${r.title || '(no title)'} · ${r.url}`)
      console.log(`# ${r.title || '(no title)'}\n${[r.url, `tab ${r.tabId}`, r.truncated ? `cut at ${r.selection.length} of ${r.chars}+ characters` : `${r.chars} characters`].join(' · ')}\n\n${r.selection}`)
      return
    }
    case 'inbox': {
      const { flags, positional } = parse(rest, ['timeout', 'client', 'limit'])
      if (positional[0] === 'done') {
        const ids = positional.slice(1)
        if (!ids.length) fail('inbox done needs the ids of the items to remove (gambiarra inbox --json lists them)', 64)
        const r = await callRpc('ext.inboxDone', [ids], flags)
        return console.log(flags.json ? JSON.stringify(r) : `Removed ${r.removed}; ${r.left} left in the inbox.`)
      }
      if (positional.length) usage()
      if ('limit' in flags && !(Number(flags.limit) > 0)) fail('--limit needs a number', 64)
      const r = await callRpc('ext.inbox', [{ take: !!flags.take, ...(flags.limit ? { limit: Number(flags.limit) } : {}) }], flags)
      if (flags.json) return console.log(JSON.stringify(r, null, 1))
      console.log(renderInbox(r))
      return
    }
    case 'recipes': {
      const { flags } = parse(rest, ['timeout', 'client'])
      const list = await callRpc('ext.recipes', [], flags)
      if (flags.json) return console.log(JSON.stringify(list, null, 1))
      if (!list.length) return console.log('The user has not written any recipes. They are made in Gambiarra, Assistants.')
      for (const r of list) console.log(`${r.name}${r.needsConfirm ? '  (closes tabs: ask the user, then add --confirm; or add --ask to have them confirm it in the browser)' : ''}\n${r.steps.map(s => `  - ${s}`).join('\n')}`)
      return
    }
    case 'recipe': {
      const { flags, positional } = parse(rest, ['timeout', 'client'])
      if (!positional.length) usage()
      if (flags['dry-run']) {
        const plan = await callRpc('ext.recipePlan', [positional.join(' ')], flags)
        if (flags.json) return console.log(JSON.stringify(plan, null, 1))
        console.log(`${plan.recipe} (dry run: nothing was changed)${plan.needsConfirm ? '\nIt closes tabs: running it needs --confirm, after asking the user (or --ask: they confirm it in the browser).' : ''}`)
        for (const s of plan.steps) console.log(`  - ${s.step}: ${Object.entries(s.plan).map(([k, v]) => `${k} ${v}`).join(', ')}`)
        return
      }
      const r = await callRpc('ext.recipeRun', [positional.join(' ')], flags, true)
      if (flags.json) return console.log(JSON.stringify(r, null, 1))
      for (const step of r.steps) console.log(`${step.step}: ${JSON.stringify(step.result)}`)
      return
    }
    case 'bookmarks':
      return bookmarks(rest)
    case 'describe': {
      const { flags, positional } = parse(rest)
      const sub = (positional[0] === 'inbox' || positional[0] === 'bookmarks') && positional[1] ? `${positional[0]} ${positional[1]}`
        : positional[0] === 'api' && API_SUBCOMMANDS.includes(positional[1]) ? `api ${positional[1]}` : positional[0]
      const name = `${sub}${flags['dry-run'] ? ' --dry-run' : flags.url ? ' --url' : flags.take ? ' --take' : flags.apply ? ' --apply' : ''}`
      const known = COMMANDS.find(c => c.command === name)
      if (known) return console.log(flags.json ? JSON.stringify(known) : `${known.command}: ${known.effect}${known.capability ? ` [${known.capability}]` : ''}. ${known.summary}`)
      if (positional[0]) {
        const effect = classifyCall(positional[0])
        return console.log(flags.json ? JSON.stringify({ call: positional[0], effect }) : `${positional[0]}: ${effect}${effect === 'destructive' ? ' (needs --confirm, after asking the user, or --ask to have them confirm it in the browser)' : ''}`)
      }
      if (flags.json) return console.log(JSON.stringify({ commands: COMMANDS, calls: CALLS, exitCodes: EXIT_CODES }, null, 1))
      for (const c of COMMANDS) console.log(`${c.command.padEnd(17)} ${c.effect.padEnd(12)} ${c.capability ? `[${c.capability}] ` : ''}${c.summary}`)
      console.log('\nExit codes:')
      for (const [code, meaning] of Object.entries(EXIT_CODES)) console.log(`  ${code.padStart(2)}  ${meaning}`)
      return
    }
    case 'log':
      return showLog(parse(rest, ['n']).flags)
    case 'skill':
      return skill(rest)
    default:
      return usage()
  }
}

const API_SUBCOMMANDS = ['list', 'try', 'save', 'delete', 'discover', 'fetch']

/** `api try --url`: the definition on an address, read in a background tab like `content --url` (exit 8 at a sign-in page) */
async function tryOnUrl(definition, flags) {
  if (flags.url === true) fail('--url needs an address', 64)
  const wait = Math.min(90, Math.max(1, Number(flags.wait) || 30))
  const r = await callRpc('ext.pageApiTry', [flags.url, definition, { keep: !!flags.keep, waitMs: wait * 1000 }], { ...flags, timeout: flags.timeout || Math.min(115, wait + 40) })
  return signInWall(r, flags, id => `gambiarra wait-signin ${id} && gambiarra api try ${id} --def …`)
}

/** A definition given as JSON on the command line, or the name of a file that holds it */
function readDefinition(value, what = 'a page API') {
  if (typeof value !== 'string' || !value.trim()) fail(`Give ${what} as JSON or as a file that holds it`, 64)
  const text = value.trim().startsWith('{') ? value : existsSync(value) ? readFileSync(value, 'utf8') : fail(`No such file: ${value} (or give the JSON itself, starting with {)`, 64)
  try {
    return JSON.parse(text)
  } catch (error) {
    fail(`${what} is not valid JSON: ${error.message}`, 64)
  }
}

/** `api …`: page APIs (capability "read"), and finding a page's own API (capability "page", full build) */
async function pageApis(argv) {
  const { flags, positional } = parse(argv, ['timeout', 'client', 'url', 'wait', 'def', 'seconds'])
  const [action, ...more] = positional
  const out = r => console.log(JSON.stringify(r, null, 1))
  switch (action) {
    case undefined:
      return usage()
    case 'list': {
      const list = await callRpc('ext.pageApis', [], flags)
      if (flags.json) return out(list)
      if (!list.length) return console.log('No page APIs are saved. Save one with: gambiarra api save FILE_OR_JSON (try it first with gambiarra api try).')
      for (const a of list) console.log(`${a.name}${a.params.length ? ` ${a.params.map(p => `${p}=…`).join(' ')}` : ''}\n  ${a.url}${a.description ? `\n  ${a.description}` : ''}\n  fields: ${a.fields.join(', ') || '(none)'}${a.listFields ? `; list of: ${a.listFields.join(', ')}` : ''}`)
      return
    }
    case 'try': {
      if (missing(flags, 'def') || !flags.def) fail('api try needs the definition: --def FILE_OR_JSON', 64)
      const definition = readDefinition(flags.def, 'the definition')
      const r = flags.url ? await tryOnUrl(definition, flags) : await callRpc('ext.pageApiTry', [tabArg(more[0] ?? fail('api try needs a tab id, or --url URL', 64)), definition], { ...flags, timeout: flags.timeout || 30 })
      return flags.json ? out(r) : renderPageApi(r)
    }
    case 'save': {
      const r = await callRpc('ext.pageApiSave', [readDefinition(more[0])], flags)
      return flags.json ? out(r) : console.log(`${r.replaced ? 'Replaced' : 'Saved'} ${r.saved}. Run it with: gambiarra api ${r.saved}${r.params.map(p => ` ${p}=…`).join('')}`)
    }
    case 'delete': {
      if (!more[0]) fail('api delete needs the name of a page API (gambiarra api list)', 64)
      const r = await callRpc('ext.pageApiDelete', [more[0]], flags)
      return flags.json ? out(r) : console.log(`Deleted ${r.deleted}.`)
    }
    case 'discover': {
      const seconds = Math.min(30, Math.max(1, Number(flags.seconds) || 8))
      let tabId
      let opened = false
      if (flags.url) {
        if (flags.url === true) fail('--url needs an address', 64)
        if (!/^https?:\/\//i.test(flags.url)) fail('Only web addresses (http or https) can be opened', 64)
        tabId = (await callRpc('tabs.create', [{ url: flags.url, active: false }], flags)).id
        opened = true
      } else tabId = tabArg(more[0] ?? fail('api discover needs a tab id, or --url URL', 64))
      const timeout = flags.timeout || Math.min(115, seconds + 45)
      if (!opened) {
        const r = await callRpc('ext.apiDiscover', [tabId, { seconds }], { ...flags, timeout })
        return flags.json ? out(r) : renderDiscover(r)
      }
      // A failure must not leave the tab it opened behind (callRpc would exit at once): close it first, then report
      const body = await tryRpc('ext.apiDiscover', [tabId, { seconds }], { ...flags, timeout })
      // The tab it opened itself: closing it needs no confirm (the same client opened it)
      if (!flags.keep) await tryRpc('tabs.remove', [tabId], flags)
      if (!body.ok) {
        if (flags.json) console.log(JSON.stringify({ ok: false, code: body.code ?? null, error: body.error ?? null }))
        console.error(`${body.code ? `[${body.code}] ` : ''}${body.error ?? JSON.stringify(body)}`)
        process.exit(EXIT_FOR[body.code] ?? 1)
      }
      return flags.json ? out(body.result) : renderDiscover(body.result)
    }
    case 'fetch': {
      const [rawTab, url] = more
      if (!rawTab || !url) fail('api fetch needs a tab id and an address of that tab\'s site: gambiarra api fetch 123 /api/items', 64)
      const r = await callRpc('ext.pageFetch', [tabArg(rawTab), url], flags)
      if (flags.json) return out(r)
      console.error(`${r.status} ${r.contentType} · ${r.bytes} bytes${r.truncated ? ' (cut at 1 MB)' : ''} · ${r.url}`)
      return console.log(r.json !== undefined ? JSON.stringify(r.json, null, 1) : r.text)
    }
    default: {
      const parsed = more.map(a => a.indexOf('='))
      if (parsed.some(i => i < 1)) fail(`Parameters are name=value: gambiarra api ${action} key=ABC-123`, 64)
      const params = Object.fromEntries(more.map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]))
      const wait = Math.min(90, Math.max(1, Number(flags.wait) || 30))
      const r = signInWall(await callRpc('ext.pageApi', [action, params, { keep: !!flags.keep, waitMs: wait * 1000 }], { ...flags, timeout: flags.timeout || Math.min(115, wait + 40) }), flags, id => `gambiarra wait-signin ${id}, then run the same gambiarra api command again`)
      if (flags.json) return out(r)
      out(r.data)
      if (r.missing.length) console.error(`Matched nothing: ${r.missing.join(', ')} (the page may have changed, or needs a "wait" selector)`)
      if (r.tabId !== undefined) console.error(`The tab was left open: ${r.tabId}`)
      return
    }
  }
}

function renderPageApi(r) {
  console.log(JSON.stringify(r.data, null, 1))
  const notes = [r.missing?.length && `matched nothing: ${r.missing.join(', ')}`, r.invalid?.length && `not valid CSS: ${r.invalid.join(', ')}`, r.refused?.length && `form fields are never read: ${r.refused.join(', ')}`, r.waitTimedOut && 'the "wait" selector did not show up in 15 s', r.listTruncated && `${r.listTruncated} more list items left out`]
  const said = notes.filter(Boolean)
  if (said.length) console.error(said.join('\n'))
}

function renderDiscover(r) {
  const out = [`${r.calls.length} JSON endpoint(s) seen in ${r.seconds} s on ${r.url ?? `tab ${r.tabId}`}${r.more ? ` (${r.more} more left out)` : ''}`]
  for (const c of r.calls) {
    const shape = !c.shape ? '' : c.shape.kind === 'array' ? ` · array of ${c.shape.length}${c.shape.itemKeys ? `: {${c.shape.itemKeys.join(', ')}}` : ''}` : c.shape.kind === 'object' ? ` · {${c.shape.keys.join(', ')}}${Object.entries(c.shape.arrays ?? {}).map(([k, a]) => ` · ${k}: ${a.length} × {${(a.itemKeys ?? []).join(', ')}}`).join('')}` : ''
    out.push(`${c.method} ${c.url}  ${c.status} · ${c.size} bytes${c.count > 1 ? ` · ${c.count}×` : ''}${shape}`)
  }
  if (!r.calls.length) out.push('Nothing: the page may render on the server (try gambiarra data), or load its data later (try --seconds 20 and use the page meanwhile).')
  else out.push('', `Read one with the user's session: gambiarra api fetch ${r.tabId} URL (same site only)`)
  console.log(out.join('\n'))
}

/** Structured data as text: the meta tags, each table as a few lines, and what else there is */
function renderData(r) {
  const out = [`# ${r.title || '(no title)'}`, r.url]
  const m = r.meta
  if (m.description) out.push(m.description)
  if (m.canonical && m.canonical !== r.url) out.push(`canonical: ${m.canonical}`)
  const og = Object.entries(m.og).map(([k, v]) => `og:${k}=${v}`)
  if (og.length) out.push(og.join(' · '))
  r.tables.forEach((t, i) => {
    out.push('', `## Table ${i + 1}${t.caption ? `: ${t.caption}` : ''} (${t.totalRows} rows${t.rows.length < t.totalRows ? `, ${t.rows.length} shown` : ''})`, t.headers.join(' | '))
    for (const row of t.rows.slice(0, 20)) out.push(t.headers.map(h => row[h]).join(' | '))
    if (t.rows.length > 20) out.push(`… ${t.rows.length - 20} more (use --json)`)
  })
  for (const l of r.lists) out.push('', `## ${l.heading ?? 'Definition list'}`, ...Object.entries(l.items).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(' | ') : v}`))
  if (r.jsonLd.length) out.push('', `## JSON-LD (${r.jsonLd.length})`, ...r.jsonLd.map(x => JSON.stringify(x).slice(0, 400)))
  if (r.microdata.length) out.push('', `## Microdata (${r.microdata.length})`, ...r.microdata.map(x => JSON.stringify(x).slice(0, 400)))
  if (!r.tables.length && !r.lists.length && !r.jsonLd.length && !r.microdata.length) out.push('', 'No tables, definition lists, JSON-LD or microdata on this page.')
  const cut = Object.entries(r.truncated).map(([what, n]) => `${n} more ${what}`).join(', ')
  if (cut) out.push('', `Left out: ${cut} (--json has everything that was kept)`)
  if (r.errors?.length) out.push(...r.errors)
  return out.join('\n')
}

/** `bookmarks …`: the organizer, through the bridge (capability "bookmarks") */
async function bookmarks(argv) {
  const { flags, positional } = parse(argv, ['timeout', 'client'])
  const [action, ...ids] = positional
  const out = r => console.log(JSON.stringify(r, null, 1))
  switch (action) {
    case 'report': {
      const r = await callRpc('ext.bookmarksReport', [{ checkLinks: !!flags.links }], flags.links ? { ...flags, timeout: flags.timeout || MAX_TIMEOUT_S } : flags)
      return flags.json ? out(r) : console.log(renderBookmarksReport(r))
    }
    case 'remove':
    case 'remove-empty': {
      if (!ids.length) fail(`bookmarks ${action} needs the ids (gambiarra bookmarks report --json lists them)`, 64)
      const r = await callRpc(action === 'remove' ? 'ext.bookmarksRemove' : 'ext.bookmarksRemoveEmptyFolders', [ids], flags, true)
      if (flags.json) return out(r)
      if (action === 'remove-empty') return console.log(`Removed ${r.removed} empty folder(s).`)
      console.log(`Removed ${r.removed} bookmark(s). To put them back: gambiarra bookmarks restore ${r.keys.map(k => `'${k}'`).join(' ')}`)
      return
    }
    case 'removed': {
      const list = await callRpc('ext.bookmarksRemoved', [], flags)
      if (flags.json) return out(list)
      if (!list.length) return console.log('Nothing was removed through Gambiarra (or the list was emptied).')
      for (const r of list) console.log(`${new Date(r.removedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}  ${r.title || '(no title)'} · ${r.url}${r.path ? ` · in ${r.path}` : ''}\n  key: '${r.key}'`)
      return
    }
    case 'restore': {
      if (!ids.length) fail('bookmarks restore needs the keys (gambiarra bookmarks removed lists them; quote each one)', 64)
      const r = await callRpc('ext.bookmarksRestore', [ids], flags)
      return flags.json ? out(r) : console.log(`Put back ${r.restored} bookmark(s).`)
    }
    case 'sort': {
      const { sortSuggestions: moves } = await callRpc('ext.bookmarksReport', [{}], flags)
      if (!flags.apply) {
        if (flags.json) return out({ moves, applied: false })
        if (!moves.length) return console.log('No loose bookmark matches one of the tab groups.')
        for (const m of moves) console.log(`${m.title || m.url} → ${m.from ? `${m.from} / ` : ''}${m.folder}`)
        return console.log(`\n${moves.length} bookmark(s) would move (dry run). Run again with --apply to move them.`)
      }
      const r = moves.length ? await callRpc('ext.bookmarksSort', [moves.map(m => ({ id: m.id, folder: m.folder }))], flags) : { moved: 0 }
      return flags.json ? out({ ...r, applied: true }) : console.log(`Moved ${r.moved} bookmark(s) into folders named after their tab groups.`)
    }
    default:
      return usage()
  }
}

function renderBookmarksReport(r) {
  const line = b => `  [${b.id}] ${b.title || '(no title)'} · ${b.url}${b.path ? ` · in ${b.path}` : ''}`
  const out = [`${r.bookmarks} bookmarks.`, '']
  const extras = r.duplicates.flatMap(d => d.extras)
  out.push(`Duplicates: ${extras.length ? `${extras.length} extra copies (the oldest of each stays)` : 'none'}`)
  for (const d of r.duplicates) out.push(`  keep [${d.keep.id}] ${d.keep.title || d.keep.url}${d.keep.path ? ` · in ${d.keep.path}` : ''}`, ...d.extras.map(b => `  ${line(b)}`))
  out.push('', `Empty folders: ${r.emptyFolders.length || 'none'}`, ...r.emptyFolders.map(f => `  [${f.id}] ${f.path}`))
  out.push('', `Would sort into folders by tab group: ${r.sortSuggestions.length || 'none'}`, ...r.sortSuggestions.map(m => `  [${m.id}] ${m.title || m.url} → ${m.folder}`))
  const d = r.deadLinks
  if (d) {
    out.push('', `Links: checked ${d.checked}${d.notChecked ? `, ${d.notChecked} not checked (out of time)` : ''}`)
    if (d.warning) out.push(`  Warning: ${d.warning}`)
    if (d.note) out.push(`  Note: ${d.note}`)
    out.push(`  Gone (404/410): ${d.missing.length || 'none'}`, ...d.missing.map(b => `  ${line(b)}`))
    out.push(`  Unreachable (may be down for a while, or need a VPN): ${d.unreachable.length || 'none'}`, ...d.unreachable.map(b => `  ${line(b)}`))
  }
  if (extras.length || r.emptyFolders.length) out.push('', 'Remove (after asking the user; undo with bookmarks restore): gambiarra bookmarks remove ID… --ask; empty folders: gambiarra bookmarks remove-empty ID… --ask')
  return out.join('\n')
}

/** The inbox as text: one block per item, oldest first, and what to do next */
function renderInbox(r) {
  if (!r.items.length) return 'The inbox is empty. The user sends pages to it from the Gambiarra popup ("Send to assistants"), a compass gesture or a shortcut.'
  const out = []
  for (const i of r.items) {
    const when = new Date(i.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
    out.push(`[${i.id}] ${when} · ${i.kind === 'selection' ? 'selected text' : 'page'} · from the ${i.from}`, `  ${i.title}`, `  ${i.url}`)
    if (i.note) out.push(`  Note: ${i.note.replace(/\n/g, '\n        ')}`)
    if (i.text) out.push(...i.text.split('\n').map(l => `  > ${l}`), ...(i.truncated ? ['  (the selection was longer: cut at 20000 characters)'] : []))
    out.push('')
  }
  out.push(r.taken
    ? `Took ${r.items.length}: they are no longer in the inbox.${r.left ? ` ${r.left} more waiting.` : ''}`
    : `${r.items.length} item(s)${r.left ? `, ${r.left} more` : ''}. They stay until removed: gambiarra inbox --take reads and removes, gambiarra inbox done ID removes one.`)
  return out.join('\n')
}

/** A page outline as compact text: what an assistant needs to know before it decides what to read or do */
function renderSnapshot(r) {
  const out = [`# ${r.title || '(no title)'}`, [r.url, r.lang && `lang ${r.lang}`, r.landmarks.length && `landmarks: ${r.landmarks.join(', ')}`].filter(Boolean).join(' · ')]
  if (r.description) out.push(r.description)
  const field = f => `${f.type}${f.name ? ` "${f.name}"` : ''}${f.label ? ` (${f.label})` : ''}${f.required ? ' *required' : ''}${f.checked ? ' [ticked]' : ''}${f.options ? ` options: ${f.options.join(' | ')}` : ''}${f.placeholder ? ` placeholder: ${f.placeholder}` : ''}`
  if (r.headings.length) out.push('', 'Headings', ...r.headings.map(h => `${'  '.repeat(h.level - 1)}${'#'.repeat(h.level)} ${h.text}`))
  r.forms.forEach((f, i) => out.push('', `Form ${i + 1}${f.name ? ` "${f.name}"` : ''}: ${f.method.toUpperCase()} ${f.action}`, ...f.fields.map(x => `  - ${field(x)}`), ...(f.buttons.length ? [`  buttons: ${f.buttons.join(' | ')}`] : [])))
  if (r.fields.length) out.push('', 'Fields outside forms', ...r.fields.map(x => `  - ${field(x)}`))
  if (r.buttons.length) out.push('', `Buttons: ${r.buttons.join(' | ')}`)
  if (r.links.items.length) out.push('', `Links (${r.links.total})`, ...r.links.items.map(l => `  - ${l.text}: ${l.href}`))
  out.push('', `${r.counts.images} images, ${r.counts.tables} tables, ${r.counts.iframes} frames, ${r.counts.textChars} characters of text`)
  const cut = Object.entries(r.truncated).map(([what, n]) => `${n} more ${what}`).join(', ')
  if (cut) out.push(`Left out to keep it short: ${cut} (use --limit, or --json)`)
  return out.join('\n')
}

const formatLine = line => {
  try {
    const e = JSON.parse(line)
    const t = e.time.replace('T', ' ').slice(0, 19)
    return `${t}  ${String(e.client).padEnd(12)} ${e.path} ${e.target ? '@ ' + e.target + ' ' : ''}${e.args}${e.confirm === 'browser' ? ' (confirmed in the browser)' : e.confirm ? ' --confirm' : ''}${e.ask && e.confirm !== 'browser' ? ' --ask' : ''}  ${e.outcome}${e.error ? ` (${e.error})` : ''} ${e.ms}ms`
  } catch {
    return line
  }
}

function showLog(flags) {
  const { logFile } = paths()
  if (!existsSync(logFile)) {
    console.log('Nothing logged yet.')
    if (!flags.f) return
  }
  const n = Number(flags.n) || 30
  const lines = existsSync(logFile) ? readFileSync(logFile, 'utf8').split('\n').filter(Boolean) : []
  for (const l of lines.slice(-n)) console.log(formatLine(l))
  if (!flags.f) return
  let offset = existsSync(logFile) ? statSync(logFile).size : 0
  watchFile(logFile, { interval: 300 }, stat => {
    if (stat.size < offset) offset = 0
    if (stat.size === offset) return
    const fd = openSync(logFile, 'r')
    const buf = Buffer.alloc(stat.size - offset)
    readSync(fd, buf, 0, buf.length, offset)
    closeSync(fd)
    offset = stat.size
    for (const l of buf.toString().split('\n').filter(Boolean)) console.log(formatLine(l))
  })
  process.on('SIGINT', () => (unwatchFile(logFile), process.exit(0)))
}

const SKILL = 'gambiarra-browser'
function skill(argv) {
  const [action] = argv
  const { flags } = parse(argv.slice(1), ['dir'])
  const source = join(root, 'skills', SKILL)
  // --dir: any agent that reads skills from a folder (the skill goes into <dir>/gambiarra-browser)
  if (flags.dir === true || flags.dir === undefined && 'dir' in flags) fail('--dir needs a folder', 64)
  const targets = flags.dir
    ? [[flags.dir, resolve(flags.dir.replace(/^~(?=$|\/)/, homedir()))]]
    : [
        ['claude', join(homedir(), '.claude', 'skills')],
        ['codex', join(homedir(), '.codex', 'skills')],
      ].filter(([name, dir]) => (flags.claude || flags.codex ? flags[name] : existsSync(dirname(dir))))
  if (!['install', 'uninstall'].includes(action)) usage()
  if (!targets.length) fail('Neither ~/.claude nor ~/.codex exists. Pass --claude or --codex to create the skills folder anyway, or --dir for another agent.')

  for (const [name, dir] of targets) {
    const dest = join(dir, SKILL)
    const present = (() => { try { return lstatSync(dest) } catch {} })()
    const ours = present?.isSymbolicLink() && resolve(dirname(dest), readlinkSync(dest)) === source
    if (action === 'uninstall') {
      if (!present) console.log(`${name}: not installed`)
      else if (present.isSymbolicLink()) (rmSync(dest), console.log(`${name}: removed ${dest}`))
      else console.log(`${name}: ${dest} is a copy; delete it yourself if you want it gone`)
      continue
    }
    if (present && !present.isSymbolicLink() && !flags.copy) { console.log(`${name}: ${dest} is a copy, not touching it (use --copy to refresh it)`); continue }
    if (present && !ours || (present && flags.copy)) rmSync(dest, { recursive: true, force: true })
    else if (ours && !flags.copy) { console.log(`${name}: already linked`); continue }
    mkdirSync(dir, { recursive: true })
    if (flags.copy) cpSync(source, dest, { recursive: true, filter: from => !from.startsWith(join(source, 'evals')) }) // the evals are for developing it
    else symlinkSync(source, dest)
    console.log(`${name}: ${flags.copy ? 'copied to' : 'linked'} ${dest}`)
  }
}

main().catch(error => fail(String(error?.stack ?? error)))
