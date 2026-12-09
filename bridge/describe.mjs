/**
 * What each `gambiarra` command does, as data: for an agent that keeps its own approvals (which commands are only
 * reads, which change the browser, which destroy something) and wants to plan instead of trying and failing.
 * `gambiarra describe --json` prints it. It describes the policy, it does not make it: the extension decides
 * (src/lib/bridge.ts), and a unit test keeps this list in line with it.
 *
 * effect: "read" looks only; "change" changes the browser but loses nothing; "destructive" deletes or closes
 * something, and needs --confirm after asking the user, or --ask to have the user confirm it in the browser (for
 * `call`, only the calls the policy marks; for `recipe`, only recipes that close tabs and that the user did not exempt).
 * When the user chose to confirm destructive calls in the browser, --confirm alone also opens that question.
 * One exception the classification cannot show: `tabs.remove` of tabs that the same client (same --client name) opened
 * itself needs no confirm (src/lib/own-tabs.ts); one tab of the user's in the list brings the yes back.
 *
 * capability: the one the call needs; `also`: others it needs too; `alsoOneOf`: one of these is needed too.
 * A command that combines sources (`find`) has capability "any" and lists them in `anyOf`: each source whose
 * capability is off is skipped, not an error.
 */
export const COMMANDS = [
  { command: 'status', effect: 'read', rpc: null, capability: null, summary: 'Is the browser connected?' },
  { command: 'capabilities', effect: 'read', rpc: 'ext.capabilities', capability: null, summary: 'What this client (--client NAME) may do now: each capability and whether it is on for you, whether a per assistant limit of the user applies, whether destructive calls are confirmed in the browser, how many recipes there are. Needs no capability' },
  { command: 'tabs', effect: 'read', rpc: 'tabs.query', capability: 'tabs', summary: 'The open tabs, one line each, by window: id, shown (*), pinned, group, title, address; --search TEXT, --window current|ID' },
  { command: 'find', effect: 'read', rpc: '<tabs.query, bookmarks.search, history.search>', capability: 'any', anyOf: ['tabs', 'bookmarks', 'history'], summary: 'One search over open tabs, bookmarks and history (last 90 days), deduplicated by address; a source whose capability is off is reported as skipped. Exit 6 only when all three are off' },
  { command: 'content', effect: 'read', rpc: 'ext.content', capability: 'read', summary: 'The readable text of a tab (default: the active one), without ads and menus. --section "Heading" gives only that part, --offset N the text from character N (a long page in parts); --json lists the headings ("outline")' },
  { command: 'images', effect: 'read', rpc: 'ext.images', capability: 'read', summary: 'The relevant images of a tab' },
  { command: 'snapshot', effect: 'read', rpc: 'ext.snapshot', capability: 'read', summary: 'An outline of a tab: headings, forms and fields (never their values), buttons, links' },
  { command: 'content --url', effect: 'read', rpc: 'ext.visit', capability: 'read', also: ['tabs'], summary: 'Read an address in the user\'s browser (their logins): opened in a background tab, read, closed. The same for images --url and snapshot --url. Exit 8: it led to a sign-in page, left open for the user' },
  { command: 'data', effect: 'read', rpc: 'ext.data', capability: 'read', summary: 'The structured data of a tab (default: the active one) as JSON: tables as rows of {header: value} (layout tables skipped), JSON-LD, microdata, meta tags (title, description, canonical, OpenGraph, Twitter) and definition lists; "truncated" says what was cut' },
  { command: 'data --url', effect: 'read', rpc: 'ext.visit', capability: 'read', also: ['tabs'], summary: 'The same for an address, read in the user\'s browser and closed again. Exit 8: a sign-in page, left open' },
  { command: 'api list', effect: 'read', rpc: 'ext.pageApis', capability: 'read', summary: 'The saved page APIs: name, address template, its {parameters} and fields' },
  { command: 'api', effect: 'read', rpc: 'ext.pageApi', capability: 'read', also: ['tabs'], summary: 'Run a page API: `api NAME key=value…` fills its address, reads it in a background tab (--keep leaves it open) and prints {api, url, data, missing}. Exit 8: a sign-in page, left open' },
  { command: 'api try', effect: 'read', rpc: 'ext.pageApiTry', capability: 'read', also: ['tabs'], summary: 'Try a definition (--def FILE or JSON) on an open tab before saving it: the data, and the fields that matched nothing' },
  { command: 'api try --url', effect: 'read', rpc: 'ext.pageApiTry', capability: 'read', also: ['tabs'], summary: 'Try a definition on an address, read in a background tab and closed again' },
  { command: 'api save', effect: 'change', rpc: 'ext.pageApiSave', capability: 'read', summary: 'Save a page API (FILE or JSON), replacing one of the same name; it only reads, so no confirm' },
  { command: 'api delete', effect: 'change', rpc: 'ext.pageApiDelete', capability: 'read', summary: 'Delete a saved page API by name (logged; nothing of the user\'s browsing is lost)' },
  { command: 'api discover', effect: 'change', rpc: 'ext.apiDiscover', capability: 'page', summary: 'Full build: reload a tab (or open --url, which needs "Tabs and windows" too) and list for --seconds N (default 8, at most 30) the JSON it fetches: method, address (secrets redacted), status, size and the keys of the answer, never its body. Reloads the page' },
  { command: 'api fetch', effect: 'read', rpc: 'ext.pageFetch', capability: 'page', summary: 'Full build: a GET from inside a tab, with that site\'s session, of an address on the same site only (another site is refused); JSON or text, at most 1 MB' },
  { command: 'screenshot', effect: 'read', rpc: 'tabs.captureVisibleTab', capability: 'tabs', alsoOneOf: ['read', 'page'], summary: 'A PNG of what a tab shows, written to a file (-o FILE); refuses a tab that is not the one shown in its window rather than switching to it' },
  { command: 'wait-signin', effect: 'read', rpc: 'ext.waitSignin', capability: 'tabs', summary: 'Wait (default 300 s, at most 900) until the user signed in in a tab that --url left on a sign-in page; prints its new address. Exit 9: timed out; exit 1: the tab was closed' },
  { command: 'selection', effect: 'read', rpc: 'ext.selection', capability: 'read', summary: 'The text the user has selected in a tab (default: the active one), with its title and address; "" when nothing is selected. At most 20000 characters (says when it was cut)' },
  { command: 'inbox', effect: 'read', rpc: 'ext.inbox', capability: 'inbox', summary: 'What the user sent to assistants (pages, selected text, a note), oldest first; --limit N. Leaves them there' },
  { command: 'inbox --take', effect: 'change', rpc: 'ext.inbox', capability: 'inbox', summary: 'The same, and removes what it printed from the inbox: the assistant takes its queue (logged, not confirmed: nothing else is lost)' },
  { command: 'inbox done', effect: 'change', rpc: 'ext.inboxDone', capability: 'inbox', summary: 'Remove items from the inbox by id, once they were handled' },
  { command: 'recipes', effect: 'read', rpc: 'ext.recipes', capability: 'recipes', summary: 'The tidy-up recipes the user wrote' },
  { command: 'recipe', effect: 'destructive', rpc: 'ext.recipeRun', capability: 'recipes', summary: 'Run a recipe by name; one that closes tabs saves them to a session first, and needs --confirm unless the user exempted it (or --ask: the user confirms it in the browser; exit 10 when they do not)' },
  { command: 'recipe --dry-run', effect: 'read', rpc: 'ext.recipePlan', capability: 'recipes', summary: 'What a recipe would do now (how many tabs each step would close), without doing it' },
  { command: 'ask', effect: 'read', rpc: 'ext.ask', capability: 'ask', summary: 'Ask the user a question in a window of the browser, with --choices "A,B,C" (default Yes,No) and --details; prints the answer. One question at a time, at most 110 s. Exit 10: they closed it or did not answer' },
  { command: 'bookmarks report', effect: 'read', rpc: 'ext.bookmarksReport', capability: 'bookmarks', summary: 'Duplicate bookmarks (the oldest stays), empty folders and loose bookmarks that match a tab group; --links also checks the links (at most about 90 s; "missing" needs "Read page content" too, and it warns when the computer looks offline)' },
  { command: 'bookmarks removed', effect: 'read', rpc: 'ext.bookmarksRemoved', capability: 'bookmarks', summary: 'The bookmarks removed through Gambiarra, newest first, with the key that puts each back' },
  { command: 'bookmarks remove', effect: 'destructive', rpc: 'ext.bookmarksRemove', capability: 'bookmarks', summary: 'Remove bookmarks by id (never folders), saved to the removed list first so `bookmarks restore` can put them back; needs --confirm after asking the user, or --ask. Prefer it to `call bookmarks.remove`' },
  { command: 'bookmarks remove-empty', effect: 'destructive', rpc: 'ext.bookmarksRemoveEmptyFolders', capability: 'bookmarks', summary: 'Remove empty folders by id (re-checked right before; top folders and managed ones never); needs --confirm or --ask' },
  { command: 'bookmarks restore', effect: 'change', rpc: 'ext.bookmarksRestore', capability: 'bookmarks', summary: 'Put removed bookmarks back where they were (or in Other bookmarks when the folder is gone), by key' },
  { command: 'bookmarks sort', effect: 'read', rpc: 'ext.bookmarksReport', capability: 'bookmarks', summary: 'Which loose bookmarks would go into a folder named after the tab group they match (a dry run)' },
  { command: 'bookmarks sort --apply', effect: 'change', rpc: 'ext.bookmarksSort', capability: 'bookmarks', summary: 'Move them: each into a folder of that name inside the top folder it is in (made when missing). Moves only' },
  { command: 'call', effect: 'depends', rpc: '<chrome.api>', capability: 'depends', summary: 'Any allowed chrome.* call; see "calls" for how they are classified' },
  { command: 'log', effect: 'read', rpc: null, capability: null, summary: 'What assistants did (the audit log on this computer)' },
  { command: 'describe', effect: 'read', rpc: null, capability: null, summary: 'This list' },
]

/**
 * How `gambiarra call <api>` is classified, first match wins. `destructive` mirrors the calls the extension refuses
 * without confirm; `read` are the ones that only look.
 */
export const CALLS = {
  destructive: [
    '^bookmarks\\.(remove|removeTree)$', '^tabs\\.remove$', '^windows\\.remove$', '^history\\.(deleteAll|deleteRange|deleteUrl)$',
    '^browsingData\\.', '^cookies\\.remove$', '^management\\.(setEnabled|uninstall|uninstallSelf)$', '^downloads\\.(erase|removeFile)$',
    '^readingList\\.removeEntry$', '^ext\\.groupsSet$', '^ext\\.(bookmarksRemove|bookmarksRemoveEmptyFolders)$', '^(privacy|proxy|contentSettings)\\..*\\.(set|clear)$',
  ],
  read: [
    '\\.(get|getAll|getCurrent|getLastFocused|getTree|getSubTree|getChildren|getRecent|getVisits|getInfo|getZoom|getZoomSettings|query|search|getSettings)$',
    '^tabs\\.(captureVisibleTab|detectLanguage)$', '^ext\\.(capabilities|content|images|snapshot|selection|data|pageApis|pageApi|pageApiTry|pageFetch|visit|waitSignin|configGet|recipes|recipePlan|ping|favicon|screenshot|ask|bookmarksReport|bookmarksRemoved)$',
    '^topSites\\.get$', '^sessions\\.getDevices$',
  ],
}

/** "read", "change" or "destructive" for one `gambiarra call` path */
export function classifyCall(path) {
  if (CALLS.destructive.some(re => new RegExp(re).test(path))) return 'destructive'
  if (CALLS.read.some(re => new RegExp(re).test(path))) return 'read'
  return 'change'
}

/** Exit codes of every command */
export const EXIT_CODES = {
  0: 'done',
  1: 'failed (the message says why)',
  2: 'the helper is not installed: the user runs `make install-host` once',
  4: 'the browser is not connected: closed, or the bridge is off in Gambiarra',
  5: 'needs-confirm: ask the user, then repeat with --confirm; or repeat with --ask, and the user confirms it in the browser',
  6: 'capability-off: the user has to switch that capability on in Gambiarra; when the message says "The user limited <client> to …", it is on, but not for this client (a per assistant limit): ask the user to allow it for that client',
  7: 'unknown-recipe: the error lists the recipes that exist',
  8: 'a page read with --url led to a sign-in page: that tab was left open; ask the user to sign in, run `gambiarra wait-signin <tabId>`, then read it by its tab id',
  9: 'wait-signin timed out: the tab is still on a sign-in page',
  10: 'declined: the user said no in the browser, closed the question or did not answer in time (--ask, `ask`, or when the user has every destructive call confirmed in the browser). Do not retry with --confirm',
  64: 'wrong usage',
}
