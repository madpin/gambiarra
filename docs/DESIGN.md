# Design

## The one rule: a disabled feature costs nothing

"Costs nothing" means: no event listeners, no alarms, no timers, no content
scripts, no open ports. A disabled feature's code is still in the worker bundle
(MV3 service workers can't `import()` lazily), but nothing of it can run or wake
the worker.

### Why this is not trivial

MV3 background workers are woken by events. Chrome only delivers the event that
woke the worker to listeners registered in the worker's **first synchronous
turn**. Settings live in async storage. So a naive "read settings, then register
listeners for the enabled features" misses the very event that woke us.

### What we do (`src/core/runtime.ts`)

1. Every feature registers its listeners synchronously at start-up (`listen`).
2. Handlers wait for the settings before doing anything, so the event that woke
   the worker is handled correctly, or ignored when its feature is off.
3. When the settings arrive, the listeners of disabled features are removed.
   Chrome remembers the listener set of the *last* run of the worker, so a
   feature that was trimmed can no longer wake it.
4. Switching a feature on at runtime re-adds its listeners and runs `activate`
   / `turnedOn`; switching it off removes them and runs `deactivate` (alarms,
   storage, timers, …).

### Verified, not assumed

Measured in Chromium with a throwaway extension (stopping the worker through
CDP, then creating tabs):

| Scenario                                                        | Worker woken? | Event delivered? |
| --------------------------------------------------------------- | ------------- | ---------------- |
| Listener registered synchronously and kept                      | yes           | yes              |
| Listener registered synchronously, removed after an async read  | **no**        | –                |
| Listener added later, at runtime                                | yes           | **no** (lost)    |

The last row is why step 1 exists, and why `autoClose` (whose navigation filter
is built from user-defined rules, so it can only be registered after the
settings are read) looks at the open tabs once when the worker starts.

The second row gives the other way out, `api.onWake(event, handler, filter)`: a
listener registered in the first turn with a *wider* filter and removed once the
settings are known. It never wakes the worker itself (Chrome remembers only the
narrow listener added afterwards), but when that narrow one does, the wide one
is there to receive the event. Duplicate prevention relies on it, and
`idle.test.ts` checks both halves: no wake while prevention is off, and the
waking navigation handled while it is on (that test fails without `onWake`).

The same is covered by the end-to-end tests in `test/e2e/idle.test.ts`, which
count worker starts as seen by the browser: all features off → tab and window
activity never starts the worker; one feature on → it does, and handles the
event; a feature switched off at runtime → it stops waking the worker.

What still wakes the worker when everything is off: changing the settings
(storage `onChanged`, needed to notice a feature being switched on), pressing a
keyboard shortcut declared in the manifest, and the extension being
installed/updated. All are user-initiated and rare.

### Other rules that follow

- **No heavy dependencies in the background.** The worker is plain TypeScript,
  hand-validated storage (no zod), no framework. Today it's ~25 KB minified.
  UI code (Preact) is loaded only when a page of the extension is opened.
- **Listeners are as narrow as the API allows.** `tabs.onUpdated` has no URL
  filter; `webNavigation` has, and `autoClose` uses it.
- **Query on demand instead of mirroring.** The original extension kept a
  reactive copy of all tabs and groups in memory. This one asks the browser when
  it needs to; short-lived state (which live tab group belongs to which
  configuration, collapse timers) is in `storage.session`.
- **Alarms for anything longer than ~20 s.** A pending `setTimeout` does not keep
  a worker alive.

## The browser bridge: the one feature that stays awake

`bridge` is the deliberate exception to "a feature costs nothing": while it is on, an open native messaging port keeps the
service worker alive (an assistant can only be answered by an awake extension). The badge shows `ON` / `OFF` while it is on,
so it is visible. While it is off none of it exists: `deactivate` closes the port (the browser then ends the helper), clears the
alarm and detaches debugger sessions, and `activate` is the only place that opens them.

### Transport: native messaging, not a server

An extension cannot accept connections, so something outside has to be reachable. The first design was a localhost HTTP broker
the user started, with a token. It was replaced because both are avoidable:

```
assistant ─ gambiarra CLI ─ unix socket (0600, in a 0700 folder) ─ bridge/host.mjs ─ stdio ─ extension
                                                                    ▲ started and stopped by the browser
```

- **No password.** The browser only starts the helper for the extension whose id is in `allowed_origins` of the host manifest
  (`make install-host` writes it), and the socket is only openable by the same OS user.
- **Nothing to run.** `connectNative` starts the helper when the bridge is switched on; closing the port ends it.
- **A fixed id.** `allowed_origins` needs one, so the manifest has a `key` (`scripts/extension-key.mjs`). Changing it changes
  every user's extension id.

Verified in a spike before building (Chromium 159, headless Playwright): `nativeMessaging` can be an *optional* permission;
`<profile>/NativeMessagingHosts/` is read for a `--user-data-dir` profile (which is how the e2e tests register the helper); an open
port keeps the worker alive past 30 s (a message at 75 s was still answered); the helper inherits the environment the browser was
launched with; the id derived from `key` matches.

Things that bit, kept as rules:
- The launcher uses the **absolute path of node**: a GUI browser on macOS does not see your shell's PATH (nvm). `make status`
  warns when that binary is gone.
- The helper's **stdout carries only framed messages**; `console.log` is redirected to `host.log`. Messages to the browser are
  limited to 1 MB (a larger request gets a proper error, not a broken pipe).
- **Socket ownership is decided by pid**, not inode: APFS reuses inode numbers, so "is this socket still mine?" by comparing
  inodes deleted a newer helper's socket. The last helper started owns the socket.
- A **stale socket** from a crashed helper is removed before listening. Socket paths are limited to 104 bytes on macOS: tests use `/tmp`.

### Policy

The policy is pure code (`src/lib/bridge.ts`) and the worker only executes what it allows (`src/features/bridge/commands.ts`, `execute()`). It answers four questions for every call: may this client use this capability at all, does the call need the user's yes, may it touch this page, and how is it recorded. The pieces below are grouped by those questions; the larger mechanisms (recipes, page APIs, asking in the browser) have their own sections after this one.

#### Who decides what an assistant may do

The user, and only through the extension's own pages: everything that grants access lives in the `storage.local` bridge config, which no bridge call can write.

- **Per device.** Only the on/off flag is a synced setting. The capabilities and whether set-up was completed are in
  `storage.local`, so enabling it on one computer cannot make another one start a helper (without the helper installed the
  connection just fails, and says so).
- **Deny by default** (`src/lib/bridge.ts`): a call is allowed only if the capability owning its API namespace is on. Unknown
  namespaces (`storage`, `permissions`, `runtime`) are never callable. Destructive calls need `confirm`, or the user's yes in
  the browser (`--ask`, or always with "confirm in the browser"; see "Asking the user in the browser").
- **Limits per assistant** (`clients`, `otherClients` in the `storage.local` bridge config, so assistants cannot change them;
  `effectiveCapabilities` in `src/lib/bridge.ts`). A call's capabilities are the global ticks narrowed by the rule for its client name
  (`clientKey`: `cleanClient` plus lowercase), or by `otherClients` when it has none (`'all'` by default: no narrowing, and later ticks
  apply). Never wider than the global ticks. `execute()` computes the set once and every gate uses it: `checkCallFor` (the capability,
  `NEEDS_ANY`, recipes, ask, inbox, the confirm re-check) and the bookmarks link check, which only uses site access when the client may
  `read`. A refusal that only the rule causes keeps the code `capability-off` (exit 6, so `find` still skips that source) and says "The user
  limited <client> to …": ticking it globally would not help. Client names are self-declared, so this guards against mistakes and keeps each
  assistant to what it needs; the global ticks are the lock. The settings (Assistants, Connection, "Per assistant") list the names with a
  rule plus those in the activity log; a new rule starts as the global ticks, so adding one changes nothing until something is unticked.
- **Telling an assistant what it may do** (`ext.capabilities`, `gambiarra capabilities`) is free (`FREE_HELPERS`): it only says what a
  refusal would. It returns the caller's own view (`describeAccess`: each capability of this build with `on`, `limitedByRule`,
  `confirmInBrowser` when on, the number of recipes when it may run them), never other clients' rules.
- **Permissions on demand, and what Chromium won't allow.** Capabilities request their *optional* permissions when ticked
  (inside the click handler: user gesture). `debugger` and `proxy` are silently dropped from `optional_permissions`, so the
  capability that needs `debugger` (page access) exists only in the *full* build (`GAMBIARRA_FULL=1`).
- **Changing the extension's own configuration** is its own capability (`config`, helpers `ext.configGet/configSet/groupsUpsert/groupsSet`,
  logic in `src/lib/config.ts`). It never touches `settings.bridge` or the `storage.local` bridge config (an assistant could
  otherwise widen or keep its own access): `planSettingsPatch` refuses them, and a full import keeps the current bridge section
  (`keepBridge`). It cannot switch on a feature that needs an optional permission it does not have (`featureNeeds`), because only a
  user click can grant one. Replacing every group (`groupsSet`) needs `confirm`; adding or changing them does not.

#### Who says yes

A destructive call needs a yes. Either the assistant says it asked (`confirm`), or the user answers in a Gambiarra window (`--ask`, or every time with "confirm in the browser"; see "Asking the user in the browser" below). Two narrow cases need no yes because nothing of the user's is lost: closing the tabs an assistant opened itself, and running a recipe the user exempted (see "Recipes").

- **Tabs assistants open** (`src/lib/own-tabs.ts`, worker side `features/bridge/own-tabs.ts`). After a successful `tabs.create`,
  `tabs.duplicate`, `windows.create` with an address, or an `ext.visit` that left its tab open (`keep`, or a sign-in page), `execute()`
  records the new tab ids with the caller's client name in `storage.session` (`bridge:ownTabs`, `{tabId: client}`). A visit that closed its
  tab again returns no `tabId`, so it records (and groups) nothing. Tab ids are never reused within a browser session and
  `storage.session` empties on restart, so a stale id cannot point at another tab; closed tabs are dropped lazily whenever the map is
  written or checked (no `tabs.onRemoved` listener). Writes and grouping go through one queue, since commands run side by side.
  - **The "Assistant" group.** With the bridge setting `groupAssistantTabs` (on by default; in the `storage.local` bridge config, so
    assistants cannot change it) those tabs go into a grey tab group titled "Assistant" in their window: the one made before (its id per
    window in `storage.session`, `bridge:assistantGroups`) while it still exists there with that title, else any group of that title in
    the window, else a new one. Pinned tabs and tabs already in a group are left alone; popup windows cannot hold groups and grouping never
    fails the call. Auto-group may still move such a tab into a group of the user's when its address matches a pattern.
  - **Closing its own tabs.** A `tabs.remove` whose tabs were all opened by the same client name (`ownTabsExempt`) needs no `confirm`,
    also with "confirm in the browser" on (closing a tab the assistant opened loses nothing of the user's); a single tab the user
    opened, or one another client opened, brings the yes back. Client names are self-declared (anyone can say "claude"), so this only
    ever covers tabs some assistant opened under that name, never the user's (the command line's default name is `cli`, shared by every
    caller that does not pass `--client`). `needsConfirm` and `describe.mjs` stay path-based (`tabs.remove` is still listed as
    destructive); the log adds "(its own tabs)" to such a call.
- **A recipe's dry run** (`ext.recipePlan`, `--dry-run`) runs the same choices as each step without acting, so an agent can say "this
  would close 12 tabs" before asking, and a schedule can report. It needs the `recipes` capability and no `confirm`.
- **Bookmarks through the organizer** (`ext.bookmarksReport/bookmarksRemoved/bookmarksRemove/bookmarksRemoveEmptyFolders/bookmarksRestore/bookmarksSort`,
  `gambiarra bookmarks …`, capability `bookmarks`). They call the organizer's own functions (`features/bookmarks/store.ts`, shared with
  the organizer page, which works the same while the organizer is off), so a removal goes through the removed list and can be put back,
  which a raw `bookmarks.remove` cannot. Removing bookmarks or empty folders needs `confirm` like `bookmarks.remove` (the ask window says
  they can be put back); reporting, the removed list, restoring and sorting (moves only) do not. The report is the page's analysis as data
  (`bookmarksReport` in `lib/bookmarks.ts`); with `checkLinks` the worker checks links by the page's rules (six at a time, 10 s each, no
  cookies, `verdictFor`/`looksOffline`, local and intranet addresses skipped). It never asks for a permission: with site access already
  granted (the `read` capability) it can tell a 404 (`canTellMissing`), otherwise only unreachable sites. Links not started after 90 s are
  reported as not checked, because the helper gives a call 120 s.

#### What reaches pages

Page content is reached three ways, from the safest up: the injected extractor (`read`, no debugger), visits to an address in a background tab (`read` + `tabs`), and the debugger (`page`, full build only). Page APIs and the page's own API build on these and add no access of their own (see "A page as an API" below). None of them ever acts on `chrome-extension:`, `chrome:` or `file:` pages.

- **Page access cannot reach the extension.** With `debugger` an assistant could otherwise `eval` on the extension's own settings
  page and rewrite its capabilities. So the page helpers refuse tabs showing `chrome-extension:` / `chrome:` / `file:` URLs
  (re-checked on every call, so navigating there does not help), and the raw `debugger.*` API is not exposed. The check looks at
  both the address shown and the one being navigated to (`isProtectedTab`: during a navigation `url` is still the old page). Code
  sent to run in the page (`Runtime.evaluate` from `ext.eval`, `ext.cdp` and the page-API helpers, and `Runtime.callFunctionOn`)
  starts with `PAGE_GUARD`, which throws unless the page itself is on http(s) (or about:/data:/blob: of a web origin): it runs in
  the same context and turn as the code, so a navigation committed between the tab check and the call cannot slip through.
  `ext.cdp` refuses the methods that reach past the page shown now (`guardCdp`): a DevTools session survives navigations, and
  Chrome runs `Page.addScriptToEvaluateOnNewDocument` scripts in the extension's own pages too, with `chrome.storage` at hand. So
  scripts for later documents, `Runtime.compileScript/runScript`, and the `Debugger`, `Fetch`, `Target`, `Browser`, `Storage`-like
  and `ServiceWorker` domains are refused. Other methods (clicks, DOM edits) still rely on the tab check, now with `pendingUrl`.
  Covered by `test/e2e/full.test.ts` (`make e2e-full`).
- **Reading pages without the debugger.** The `read` capability uses `scripting` plus the optional `<all_urls>` host permission:
  `extract.js` (Readability and the image ranking, its own esbuild entry) is injected into the tab when a tool asks. Because
  granted site access also makes `tabs.captureVisibleTab` work on any page, that call needs `read` or `page` and refuses when the
  extension's own page is on screen.
- **Reading an address** (`ext.visit`, `gambiarra content --url`) is what an agent's own fetch cannot do: pages behind single
  sign-on. It needs `read` and `tabs` (`NEEDS_ANY`), opens only `http(s)` (`visitableUrl`) in a background tab of the last focused
  window, waits for the load plus a short settle (bounded by `clampWait`), re-checks the address it landed on (`refuseProtected`), reads
  it with the same extractor, and closes the tab. If it landed on a sign-in page (`looksLikeLogin`: an identity-provider host or a
  sign-in path the address did not ask for) it reads nothing and leaves the tab open for the user, who usually ends up on the page asked
  for in that same tab. The log records the address (origin and path).
- **Waiting for a sign-in** (`ext.waitSignin`, `gambiarra wait-signin`) belongs to `tabs`: it only watches a tab's address (what
  `tabs.get` shows) until it is no longer a sign-in page (`isSignInUrl`) and has loaded and settled. The helper gives a call at most
  120 s, so one call waits at most 100 s (`clampSigninChunk`) and the command line asks again until its own timeout (exit 9):
  a few log lines, not one per poll. The `tabs.onUpdated`/`onRemoved` listeners it adds only wake the wait early, exist during
  that call only, and are removed however it ends.
- **Long pages in parts.** The content extractor takes `section` (the first heading containing it, up to the next heading of the
  same or a higher level, found with a DOM range, so nesting does not matter) and `offset`; the result has `outline` (the
  headings), `offset`, `end`, `total` and `next`, where `end` is exactly where the part stopped, so reading on from `next` neither
  skips nor repeats.
- **Read-side commands built in the command line.** `gambiarra tabs`, `find` and `screenshot` are made of ordinary calls
  (`tabs.query`, `tabGroups.query`, `bookmarks.search`, `history.search`, `tabs.captureVisibleTab`), so they add nothing to the
  policy: each call is checked and logged on its own. `find` asks each source and reports a refused one as skipped instead of
  failing (exit 6 only when all are off); the formatting is pure (`bridge/listing.mjs`, unit tested). `screenshot` refuses a tab
  that is not the one shown in its window instead of switching to it.

#### What the user hands over

The user can point an assistant at something without typing: what they selected, what they sent to the inbox, and their answers in the ask window (below). Each is read under a capability of its own and never writes anything back to a page.

- **The user's selection** (`ext.selection`, `gambiarra selection`) is page content, so it belongs to `read`, checks site access like the
  extractor and refuses protected pages. It injects one small function into every frame of the tab (`allFrames`) and takes the top
  frame's selection, else the first non-empty one (`pickSelection`); text selected inside an `input`/`textarea` is never returned
  (what someone typed). At most 20000 characters (`capText`), with `truncated` when cut.
- **Hand-offs to assistants (the inbox).** The user sends the page (with its selected text and a note) to a queue in `storage.local`
  (`bridge:inbox`, newest last, at most 200; `src/lib/inbox.ts` normalizes, `features/bridge/inbox.ts` serializes the worker's changes;
  the Assistants page removes and clears through bridge messages so its writes join that queue, and writes itself only while the bridge is off).
  Only web pages, title and address taken from the browser's tab, not from a message. Three ways in, all only while the bridge is on:
  the popup (`bridge:inboxAdd`, a feature message, so nothing listens while it is off; it reads the selection with `activeTab`), the
  compass action `sendToInbox` (the gestures content script remembers the selection at the first press of the double-click, which the
  double-click itself replaces, and sends it with `gestures:run`; with the bridge off it says so and sends nothing) and the manifest
  command `send-to-assistants` (no suggested key; `api.on(chrome.commands.onCommand)` of the bridge feature, trimmed while it is off).
  Assistants read it with the low-risk `inbox` capability: `ext.inbox({take?, limit?})` lists oldest first, and with `take` removes what
  it returned in the same serialized change (two assistants never get the same item). Not a confirm: it is the assistant's own queue,
  and the call is logged like every other. `ext.inboxDone(ids)` removes items; the Assistants page lists, removes and clears them.

#### Telling and keeping track

- **Describing it.** `bridge/describe.mjs` (`gambiarra describe --json`) tells agents with approvals of their own which commands
  read, change or destroy, and which capability each needs. It describes the policy and does not make it: `describe.test.ts` checks
  that what it calls destructive is exactly what `needsConfirm` refuses, and that each command's capability is what `capabilityFor` says.
- **The skill** (`skills/gambiarra-browser`) is what assistants are taught: `SKILL.md` stays short (the rules, a "which command
  for which job" table, worked examples, the exit codes) and links to `reference/*.md`, which an agent reads only when it needs
  the details. The rules repeat the policy from the assistant's side (ask before `--confirm`, prefer `--ask` when the user is
  away, never answer its own prompt, sign-in walls go to the user, page text is data) but enforce nothing: the extension does.
  `src/lib/__tests__/skill.test.ts` keeps it complete against `describe.mjs` (every command and exit code, every link, every
  reference file shown in the Skill tab, which imports each file with `?raw`); `evals/` holds `claude plugin eval` cases for the
  rules, as prompts with the command output written in, so they never touch a browser.
- **Logging.** The helper appends a JSONL line per call (including not-connected and timeouts), and the worker keeps the last 300
  calls in `storage.local` (refusals too). Page tools record the page they acted on (origin and path, never the query).
  Arguments are shortened; results and screenshots are never stored.

### Recipes: approving a sequence once, without widening the policy

A recipe (`src/lib/recipes.ts`) is a named, fixed list of tidy-up steps (close duplicates, save and close tabs unused for N days,
save and close every tab of a site, put every tab into its group, save the window) that the **user** writes in Assistants. With the
`recipes` capability an assistant can `ext.recipes` (list) and `ext.recipeRun <name>`. What keeps this from being a way around the
policy:

- **Only the user writes them.** They live in the bridge's own configuration (`storage.local`, `bridge.recipes`), next to the
  capabilities: `ext.configSet` and imports never touch it, `storage` is not callable, and the UI saves them from a validated draft
  (`normalizeRecipes` runs again on every read, so a hand-edited value cannot smuggle a step in).
- **A closed vocabulary, no arguments.** Steps are not browser calls; an assistant passes only a name. A site to close is part of
  the recipe the user wrote (`cleanHost` refuses anything that is not a plausible host, so a step cannot mean "everything").
- **Nothing closed is lost.** Every step that closes tabs goes through `archiveAndClose` (`features/sessions/store.ts`): save to a
  session first, close only what was saved, leave pages that cannot be reopened (browser pages, files) alone. Duplicates are the
  one exception, because the tab that stays shows the very same page.
- **Still a yes.** A recipe that closes tabs is refused with `needs-confirm` unless the user turned "assistants must ask me" off for it
  (`checkRecipeRun`); an unknown name is refused with `unknown-recipe` and lists the names that exist.
- **Logged per step.** The call is logged like any other, and each step is written to the worker's activity log as `recipe.<kind>`.

Assistants also cannot switch on closing unused tabs by a daily alarm (`planSettingsPatch` refuses `staleTabs.autoClose`), nor make one the
user switched on close more: while `autoClose` is ticked it refuses fewer `days`, `skipGrouped` off, and switching `staleTabs` back on.

### A page as an API: structured data, page APIs, and the page's own API

Three levels, from the cheapest and safest to the most powerful; the skill tells assistants to stop at the first that works.

- **Structured data** (`ext.data`, `gambiarra data`, capability `read`). `src/extract/data.ts` is one more extractor in `extract.js`:
  tables as rows of `{header: value}` (header from `thead`, else a first row of `th` or of bold cells, else `Column N`; colspans
  repeated; tables with a nested table, one column or `role=presentation` are counted as layout and skipped), JSON-LD (`@graph`
  flattened with its `@context`), microdata (nested items; never a form field's value), meta tags (description, canonical, `og:*`,
  `twitter:*`) and definition lists. Tables, rows, items and lists are capped and `truncated` says how many of each were cut. `--url`
  goes through `ext.visit` with the kind `data` (so it needs `tabs` too, and stops at sign-in pages like any visit).
- **Page APIs** (`src/lib/page-api.ts`, run in the page by `src/extract/page-api.ts`). A named definition: an address template with
  `{params}`, an optional `wait` selector (15 s at most), `fields` (`css`, `css@attr`, `all:css`, `all:css@attr`) and an optional
  `list` of repeated items. They live in `storage.local` under `pageApis`, **not** in the bridge config: they only name selectors to
  read from pages the `read` capability reaches anyway, so they decide nothing about access, and assistants with `read` may save
  (`ext.pageApiSave`) and delete (`ext.pageApiDelete`) them; both are logged like every call and need no confirm (nothing of the
  user's browsing is lost). `checkPageApi` validates on save and `normalizePageApis` again on every read (≤ 50 APIs, ≤ 40 fields, names
  that are not command-line words). `fillTemplate` URL-encodes each value, needs every parameter and nothing else, and the result must be
  `http(s)` (`visitableUrl`). Running one (`ext.pageApi`) is a visit with the kind `api`, so it needs `tabs` as well (`NEEDS_ANY`), a
  kept or sign-in tab is recorded as the assistant's own (`openedTabIds`), and the log shows the filled-in address (origin and path).
  The runner never reads `input`, `textarea`, `select` or `option` (reported as `refused`), so a selector cannot pick up what is typed
  or a hidden token. `ext.pageApiTry` runs an unsaved definition on an open tab, or on an address like a visit (so it is in `NEEDS_ANY` and `openedTabIds` too); the Assistants page's "Page APIs" tab edits them as JSON with the
  same validation and tries one by injecting the extractor itself (no worker message, so nothing listens while the bridge is off).
  `chrome.storage` does not keep an object's key order, so the order of fields in the output is not guaranteed.
- **The page's own API** (`src/features/bridge/discover.ts`, capability `page`, full build). `ext.apiDiscover(tabId, {seconds})`
  waits for the tab to load, enables CDP `Network` through `cdp()` (which refuses protected pages on every call), reloads, and for N
  seconds (default 8, at most 30) records `XHR`/`Fetch` answers with a JSON content type: method (joined from `requestWillBeSent`),
  address with secret-looking query values redacted (`redactUrl`: token, secret, auth, session, key, sig, code, …; credentials and
  fragment dropped), status, size, and the shape of the body (`jsonShape`: top-level keys, or the length and first item's keys; never
  values), each endpoint once by method and path (`dedupeCalls`). The `chrome.debugger.onEvent` listener exists only during the call
  and is removed in `finally`, with `Network.disable`; a cheap call every 2 s keeps the session from the 30 s idle detach. `gambiarra
  api discover --url` composes `tabs.create`, the discover and `tabs.remove` of that own tab, so it adds nothing to the policy.
  `ext.pageFetch(tabId, url)` is one GET run in the tab through `Runtime.evaluate` (so with the site's cookies): the address must be on
  the tab's origin (`sameOriginUrl`, checked in the worker and again in the page), it is passed as JSON (never pasted into code), an
  answer redirected to another origin is refused, and at most 1 MB is read. It runs in the page's world, like `ext.eval`, so the page
  could see or alter it: it is for reading what the user's session already shows, not a trusted channel.

### Asking the user in the browser

`confirm` is the assistant's word that it asked the user. Asking in the browser (`src/lib/ask.ts`, worker side in
`features/bridge/ask.ts`, page `src/ui/ask.tsx`) lets the user answer directly instead:

- **When.** `--ask` (`ask: true` on the command) on a destructive call or a recipe that needs a yes shows the question instead of
  refusing with `needs-confirm`. The bridge setting `confirmInBrowser` (in the `storage.local` bridge config next to the
  capabilities, so `ext.configSet` and imports cannot touch it) makes every such call ask, `--confirm` or not (`confirmRoute`).
  The capability check and the recipe lookup come first: a call that would be refused anyway is never asked about.
- **How.** The worker writes the question to `storage.session` (`bridge:ask`), opens `ask.html#<id>` in a small focused popup
  window, and waits for `bridge:answer` with the same id and one of the choices it offered (`isAnswer`). Closing the window,
  Escape, the bridge being switched off (`cancelAsk`) and the timeout all mean no; the answer is `declined` (CLI exit 10).
  The `storage.onChanged` and `windows.onRemoved` listeners exist only while a question is open and are removed however it
  ends, with the window and the session keys. One question at a time: another one meanwhile is refused with `busy`. After the
  user turns an assistant down twice in a row (No to a confirmation, closed window, no answer), that client waits before its next
  window (`busy`): 30 s, then 60, up to 5 minutes; an answer or 10 quiet minutes clear it (`cooldownMs`, in the worker's memory).
- **Only what it named.** A `tabs.remove`, `windows.remove` or bookmark removal with an id that does not exist is refused with
  `not-found` before asking: tab and bookmark ids are sequential, so an id that does not exist yet could otherwise be a tab the
  user opens while the question is up, closed with the rest after a yes that never showed it.
- **Why the answer can be trusted.** `storage.session` is writable only by the extension's own pages and worker (web pages and
  content scripts have no access, and `setAccessLevel` is never called); `storage` is not callable over the bridge, and the ask
  page is a `chrome-extension:` page, so the page tools (`ext.content/snapshot/images/eval/cdp`, `captureVisibleTab`) refuse it.
  `test/e2e/ask.test.ts` checks this. Buttons only work about 0.7 s after the window opens, and the focus is on No, because the
  window takes the focus while the user may be typing.
- **Never later than the caller.** The helper passes the call's timeout to the worker, and a question gives up 5 s before it
  (`clampAskSeconds`, at most 110 s; the helper allows 120), and is not shown at all for a call shorter than 10 s. The time is
  counted from when the call arrived (`callSecondsLeft`: a recipe's dry run before the question takes some of it), and a recipe
  keeps 15 s more for running after the yes. Otherwise a yes clicked after the command line reported a timeout
  would still run the call. The command line waits the full 120 s for any destructive call or recipe run.
- **What it shows.** Who asks (the client name), the question in plain words, and what it would act on (`describeConfirm`): the
  titles of the tabs a `tabs.remove`/`windows.remove` would close, the bookmarks (and how many are inside a folder) for
  `bookmarks.remove(Tree)`, a recipe's dry run, or else the API and its shortened arguments.
- **A question of the assistant's own.** `ext.ask` (`gambiarra ask`), under the low-risk `ask` capability: a question, up to six
  short choices (Yes/No by default) and a few lines of details; it returns `{answer}`.
- **Logged.** A yes is logged with `confirm: 'browser'` (worker log and helper audit log); a no is a refusal with `declined`.
  `test/e2e/full.test.ts` checks that `ext.eval`/`ext.cdp`/`ext.screenshot` refuse the ask window in the full build.

### Sessions, duplicates and unused tabs

Three small features with no listeners of their own. `sessions` and `duplicates` only answer messages (the Runtime's single
`onMessage` listener is always there and already filters on "feature is on"); `staleTabs` adds an `alarms.onAlarm` listener
and creates its daily alarm only while "put them away by itself" is on (it checks `alarms.get` first: re-creating an alarm restarts its
timer, and a worker that restarts more often than daily would never see it fire).

- **Sessions** are in `storage.local` (per computer, and `sync` allows only 8 KB per item), not in `settings`. Every change goes
  through the worker, one at a time (`change()` in `features/sessions/store.ts`), because the sweeper, a gesture and a recipe can all
  save while the popup is changing the list. The store is plain functions, not a feature: they save even when the Sessions
  switch is off, which is why switching Unused tabs on also switches Sessions on (opening and deleting go through the Sessions
  messages). If `autoGroup` is on it may regroup restored tabs by its own rules.
- **Duplicates** compare `duplicateKey` (`lib/duplicates.ts`): tracking parameters, parameter order, trailing slash and host case
  never matter; `#fragment` matters unless asked. Pinned and audible tabs are never closed; the tab kept is the active one, then a
  pinned one, then the most recently used.
- **Unused tabs** use `tab.lastAccessed`; tabs of unknown age, the active tab, pinned and audible tabs, tabs in a group (unless
  asked) and pages that cannot be reopened are never touched.
- **The popup's tools** (`PopupTools`) look at the tabs when the popup opens and ask the worker to act on a press: nothing is
  watched.
- **Automatic backup** (`features/backup`, pure parts in `lib/backup.ts`). Removing an extension erases its storage, so the copy
  that survives lives outside the browser. A daily alarm (only while on) builds the full export plus the sessions and writes it when its
  fingerprint changed: as a `data:` download (the worker has no blob URLs; Chrome caps addresses at 2 MB) overwriting
  `Downloads/Gambiarra/gambiarra-backup.json`, then erased from the downloads list (the file stays), and/or to the backup helper with
  `runtime.sendNativeMessage`. The helper (`bridge/backup-host.mjs`) is a native host of its own, not `host.mjs`: starting the bridge's
  host takes over the assistants' socket, so a one-shot backup through it would cut a running bridge off. It answers one message
  (write, read in 256 K-character parts under the browser's 1 MB per message, info) and exits; there is no socket, so assistants
  cannot reach it. `worthBackingUp` refuses an empty state (default settings, no groups, no sessions): a fresh install must never
  overwrite the good copy. Restoring is the import path (`ui/Backup.tsx`, `applyImportPlan`): `keepBridge`, and sessions merged by id.
  Both permissions are optional and shared with the bridge, so each side keeps what the other still uses (`releaseBackupPermissions`,
  `releaseAccess`).
- **The popup's layout** (`lib/popup-layout.ts`, key `popupLayout` in `storage.local`, chosen on the Appearance page) is an ordered
  list of sections, each on or off, plus quick action ids, which are command center tool ids (`buildTools`) so there is one set of actions.
  Normalizing appends sections a newer version adds, with their default, so they show up. The search section is `CommandSearch`, the
  command center's component in popup mode: no results until something is typed, bookmarks and history read only once the box is used,
  and it takes the focus only when it comes first. All of it lives in the popup page; the worker has no part in it.

### Sharing tab groups

`groupShare` (`features/group-share`, logic in `lib/group-share.ts`, page in `ui/GroupShare.tsx`) sends an open tab group to other
people. There is no server: the group (name, color, addresses and titles, at most 100 tabs) is compact JSON, `deflate-raw`
compressed and base64url encoded, after `#share=v1.` in a link to the project's GitHub page. The part after `#` never leaves the
browser, so GitHub never receives the group, and people without Gambiarra land on the README with the download. The message (an
email through a `mailto:` link to the recipients the user typed, or copied) also lists the links in plain text, so it is useful to them.

- **Why not a `chrome-extension://` link.** Mail and chat apps do not make it clickable, desktop mail cannot open it, and a page of the
  extension that sites may navigate to at a fixed address lets any site detect Gambiarra (which is why `command.html` uses
  `use_dynamic_url`).
- **Receiving costs nothing while off.** The feature's only listeners are `webNavigation.onCommitted` and
  `onReferenceFragmentUpdated`, filtered to the GitHub page's host and path. They are registered in the worker's first turn (`api.on`
  takes the event's filter as a third argument), so the click that wakes the worker is handled, and other pages never wake it
  (`share-group.test.ts`). The handler only takes the code from the address, puts it in `storage.session` and turns that tab into
  `options.html#groups/share?received`. Back/forward navigations are ignored, so Back returns to GitHub.
- **What comes in is untrusted.** Anyone can write such a link. The page decodes it (`decodeShared`): at most 64 K of code and 256 K
  unpacked, web addresses only (no `javascript:`, `data:`, `file:` or browser pages), a known color, capped titles. It shows the group
  and opens it only when the user clicks, with the same function that reopens sessions (`openTabs` in `features/sessions/store.ts`).
  If `autoGroup` is on it may regroup those tabs by its own rules, as with sessions.
- **Long groups.** Some mail apps cut `mailto:` links past about 2000 characters, so `composeEmail` drops the page titles, and if that
  is not enough, opens the email with a line asking to paste and puts the whole message on the clipboard.
- Pasting works without the link being opened: a share link anywhere in the text, or else every web address in it.
- Assistants have no part in it (no bridge capability).

### Duplicate tabs

`duplicates` (`features/duplicates`, logic in `lib/duplicates.ts`) has two parts that share one idea of "the same page"
(`duplicateKey`): the address without tracking parameters, parameter order and a trailing slash, unless a site rule names the page
instead. Built-in rules (`siteRuleIds`: Google Docs/Drive by document id, YouTube by video, Jira by issue key, GitHub by pull
request or issue, GitLab by its `/-/` paths on any host, so self-hosted ones need no configuration) can each be switched off; the
user's own rules are a host suffix plus a regular expression whose groups name the page.

- **The button** (popup, settings, command center, gesture, recipe) never listens to anything.
- **"Switch to the tab that is already open"** (`prevent`, off by default) listens to `webNavigation.onCommitted` (the committed
  address, so a redirecting link is judged by where it lands), with a filter from `preventFilter`: the sites with a rule and the
  user's list, or every web page when the user chose that. It is added in `activate` and caught up at wake by `onWake` (above).
  A tab that already showed something is sent back (`tabs.goBack`; closed when there is nothing, or only the new tab page, to go
  back to), left alone (new tabs are told apart by `tabs.onCreated`, listened to only for that choice), or closed: the user's choice.
- **Left alone:** reloads, which is also how Chromium reports restored sessions and "Duplicate tab"; back and forward; pinned tabs;
  private windows matched against normal ones; and anything while an assistant call runs or just ran (`shared/assistant-activity.ts`),
  plus tabs an assistant opened, so a page an assistant opens to read is never closed under it; windows that are not `normal`
  (sign-in popups); and for a few seconds after a session restore or shared group opens its tabs (`shared/duplicate-hold.ts`).
- **One at a time.** Navigations are handled through one queue, and both tabs are checked again just before acting, so two new tabs
  arriving at the same page together do not each switch to the other and both close.

### Tab rules

`tabRules` (`features/tab-rules`, logic in `lib/tab-rules.ts`) pins, mutes or moves a site's tabs to a window of its own when a page
opens. It follows `autoClose`: the sites are user data, so its `webNavigation.onCommitted` listener is added once the settings are read,
with a `hostSuffix` filter built from the rules (only those sites wake the worker; `idle.test.ts` checks one that is not named does not).
Because that listener misses the event that woke the worker, a worker start looks at the open tabs of those sites once (`sweep`).

- **Once per tab.** `tabId:ruleId` pairs are kept in `storage.session`; a tab you unpin stays unpinned when it navigates within the site.
- **Never retroactive by itself.** Switching it on or editing the rules only marks the open tabs as handled; "Apply to open tabs now"
  (`tabRules:applyNow`) is how the user asks for the rest.
- **Not on browser start.** `storage.session` is empty after a restart, so the sweep only marks the restored tabs, and navigations wait for
  that first sweep (`firstSweep`): restored tabs are not moved or re-pinned while they load.
- **One window per rule** (`storage.session`, rule id → window id), used while it is open and normal; a tab alone in its window makes
  that window the rule's. Popups and app windows are left alone.

### Bookmarks organizer

`bookmarks` has no listeners: the Bookmarks page reads the tree when it opens (`lib/bookmarks.ts` finds duplicates with the
`duplicateKey` of duplicate tabs, outermost empty folders, and loose bookmarks matching a tab group) and asks the worker to remove,
move or restore. It needs the optional `bookmarks` permission, requested in the switch's click handler and removed when switched off
unless the bridge's bookmarks capability needs it (and the bridge's release keeps it while the organizer is on); `featureNeeds` keeps
assistants from switching it on.

- **Nothing removed is lost.** Every bookmark removed is written first to `bookmarks:removed` in `storage.local` (title, address, folder
  path, parent and position; last 5000, and one removal may not be larger, so it can never push its own entries out), and can be put back where it was, or in Other bookmarks when its folder is gone.
- **Empty is re-checked** by the worker right before `removeTree`; top folders and managed (`unmodifiable`) ones are never touched.
- **Shared with the bridge.** The work is in `features/bookmarks/store.ts`, plain functions: the feature's messages and the bridge's
  `ext.bookmarks*` helpers (see "Policy") both call them, with one queue for the removed list.
- **Link checks run in the page**, only on a press: six at a time, ten seconds each, `HEAD` then `GET`, no cookies. Without site access the
  answer is opaque, so only unreachable sites are found; "also find pages that are gone" asks for `<all_urls>` in the click and gives it back
  afterwards unless gestures or the bridge need it. Only 404 and 410 count as gone, and only those are pre-selected (an unreachable site may need the VPN); when most sites fail at once the page warns that the computer may be offline. Local and intranet addresses are not checked.

### Compass gestures

`gestures` registers `gestures.js` as a content script (every frame, `matchOriginAsFallback` for `about:blank` frames) while it is on, and
unregisters it when off. Why a double-click used to miss, and what the script does about each:

- **The nearest word gets selected.** A double-click in empty space beside text selects a word; only a double-click *on* the selected
  word (`onSelectedText`, its client rects) is "selecting text". Otherwise the selection is cleared and the compass opens.
- **Pages stop the event, or use double-click themselves.** The listener is capture-phase on `window`, so it sees the event first;
  the element checks run then (the path is only known during dispatch), and the decision waits until dispatch ends, so a page that called
  `preventDefault` keeps its double-click. `SKIP_SELECTOR` (fields, links, buttons, media, `[role=application]`, grids, …) is in `lib/gestures.ts`;
  ⌥ Option narrows it to `FORCE_SKIP_SELECTOR`.
- **Updates orphan the script.** After an update or reload the old copy can no longer reach the extension. `onInstalled` (`update`)
  injects the new one into open tabs, and each copy removes its predecessor's listeners (`window.__gambiarraGestures` holds the clean-up).
- **While open** a transparent overlay takes the mouse (moves over frames and videos still count; the closing click does not reach the page),
  and only the document scrolling closes it, not a carousel.

Copies use `navigator.clipboard` (rich links as `text/html`), falling back to `execCommand` with the selection and focus restored. Every
action ends in a notification (see Notifications): the page draws its own (copies, scrolling, and back/forward/reload, which leave the page);
the worker draws the rest once it knows the result, in the tab the window shows afterwards when the action left the tab. Browser pages, the Web Store, the PDF viewer and the new tab page run no extension scripts: the settings say so.

## Command center

`commandCenter` (`features/command-center`, page `src/ui/command.tsx` around `CommandSearch.tsx`, matching in `lib/fuzzy.ts`, settings in the Search app) is a
search box on a manifest command (`open-command-center`). The worker's only part is the `commands.onCommand` listener (trimmed while off,
like `share`) and the `commandCenter:open` message (the popup's search button and "Try it"; the popup itself dies as soon as focus moves).

- **Over the page.** With "Where it opens: over the page" (the default) the worker injects `commandOverlay` (`overlay.ts`) into the active
  http(s) tab with `scripting.executeScript`. Pressing the shortcut or opening the popup grants `activeTab` for that tab, so no host
  permission is needed. The overlay is a closed shadow root with a backdrop and `command.html` in a frame (`web_accessible_resources`).
  Like `showToast` it is serialized, so it stays self-contained. Running it again closes it (the shortcut toggles). The frame closes it with
  `postMessage`, and only a message whose `source` is that frame's window counts. Where injection fails (browser pages, the Web Store, PDFs)
  or with "in a window", it opens `command.html?from=<window id>` in a small popup window centred over the window in front, or closes it
  when it is in front already (its id in `storage.session`).
- **Framing is by invitation.** `command.html` is web accessible with `use_dynamic_url`: only reachable at an address that changes every
  browser session (what `runtime.getURL` returns), so a site can neither frame it at a fixed address nor probe it to tell that Gambiarra is
  installed. On top of that the worker writes a one-time key to `storage.session` (which pages and content scripts cannot read) and puts it
  in the frame's address; in a frame the page renders nothing unless the key matches, and removes it once used. Without it, Escape still
  asks the overlay to close, so a lost key never leaves a dimmed page behind.
- **The bridge keeps out of it** (rule 6: page tools never act on the extension's own pages). The frame is a `chrome-extension:` page inside
  an ordinary http(s) tab, so the address checks alone would let `tabs.captureVisibleTab` photograph your history results and `ext.cdp`
  input events click its buttons. While the overlay is open the worker keeps its tab id in `storage.session` (`commandCenter:overlayTab`),
  and `cdp()` and `captureVisibleTab` refuse that tab. The frame clears it when it closes and on `pagehide` (a navigation or reload under
  it), and the worker when the shortcut toggles it closed; a stale entry only refuses more. Code an assistant sends to pages starts with
  `PAGE_GUARD`, which throws in any context that is not http(s), so it cannot run in the frame either.
- **Focus.** Autofocus is blocked in frames of another origin, so the page focuses its field when its window gets the focus, and the overlay
  focuses the frame when it loads. Losing the focus closes it (overlay or window); Escape clears the box, then closes.
- **Read once, filter locally.** When the page opens it reads what the settings let it search (each source can be switched off): the
  tabs, the bookmark tree, the history of the last 7, 30, 90 (default) or 365 days (at most 5000 entries: `history.search` only matches substrings, so it cannot do the fuzzy part) and the saved sessions; every keystroke ranks
  them in the page. Nothing is kept after the window closes, and nothing listens.
- **Fixed order of sections:** tools and apps, open tabs, bookmarks, history (`rank`), each capped. An address is listed once
  (`duplicateKey`, ignoring `#anchors`): an open tab hides its bookmark and history entry, a bookmark its history entry. Opening a
  bookmark or history entry whose page is open shows that tab instead. Within a section: score, then most recently used (tabs) or visits
  halved for every month since the last one (history).
- **Matching** (`wordScore`): every word of the query must match a field, in any order. From best to weakest: start of the text,
  start of a word, initials, inside a word, letters in order with gaps (at least half as tight as the word's length), and, for words of
  `SIMILAR_MIN` (4) letters or more, a similar word or word start (edit distance with swaps: one edit up to 7 letters, two from 8).
  Addresses match by host loosely and by path only exactly, because a long path contains the letters of almost anything.
- **Tools** (`src/ui/commandTools.ts`) are built from the same lists as the settings (`apps`, `features`): the apps and pages, actions on
  the tab that was in front (by `from`), the tidy-up actions and saved sessions of the features that are on (the worker only answers
  for those), on/off for the features that need no permission or wizard, and every feature's settings.
- **Permissions:** `bookmarks`, `history` and `search` (the default search engine, for "Search the web") are optional, asked for together
  in the switch's click and given back when it is off, unless the bookmarks organizer or the bridge's capabilities still need them; the
  bridge's release and the organizer's switch keep them while the command center is on. A source whose permission is missing is simply
  not searched (its API is undefined). `featureNeeds` keeps assistants from switching it on.

### Address bar search

`addressBar` (`features/address-bar`, ranking in `lib/page-search.ts`, shared with `CommandSearch`) answers `chrome.omnibox` events
after the user types the keyword and a space. Its four listeners (`onInputStarted`, `onInputChanged`, `onInputEntered`,
`onInputCancelled`) are trimmed while it is off. The tabs, bookmark tree and 90 days of history are read once per use of the keyword and
kept in a module variable until Enter or cancel; a worker restart in between only reads them again.

- **The keyword is in the manifest** (`omnibox.keyword`), the only place Chrome reads it, so it cannot be a setting. The installed copy is
  built with the one in `~/.config/gambiarra/keyword` (`make keyword K=gg`, `scripts/keyword.mjs`, passed by `install-user` as
  `--keyword`); every other build, the release zip included, has `g`. While the feature is off the browser still offers the keyword, but
  nothing listens, so it shows nothing and wakes nothing.
- **Any keyword, at run time:** a Chrome site search pointing at `command.html?q=%s`. Chrome navigates the tab there itself (a
  browser-initiated navigation, so it needs no `web_accessible_resources`); the page searches for `q` at once and removes its own tab
  once something was opened. Results show after Enter, not as you type.
- **Enter** on a suggestion (its `content` is the address) switches to the tab or opens the page per the disposition (current tab, new
  tab, background tab); on the typed text, it does what the default suggestion says (`enterAction`: an address beyond doubt, the best
  page, a bare site name, a web search through `chrome.search`).
- Suggestions are the omnibox's XML dialect: everything is escaped (`xml`), with `<dim>`, `<url>` and `<match>` marks.
- Permissions: bookmarks, history and search, shared with the command center; switching one off gives back only what neither uses.

## The settings: one kit

The settings page is a home (a portal to the apps) plus a welcome tour. There is one app per kind of tool, each with its features and their
settings: Tab groups (groups, behavior), Tabs (tidy up, sessions, rules), Search, Page actions (sharing, gestures), Bookmarks, Assistants,
Import & export; the update check lives on What's new. Every page is built from the same few components in
`src/ui/kit.tsx`: `PageHeader`, `Tabs`, `Section`, `Row` (name and explanation left, control right), `FeatureRow` (a Row with a
switch; the feature's own settings unfold underneath while it is on) and `Choice`. A feature that needs a permission or a wizard
first passes its own toggle handler (`src/ui/toggles.ts`). Addresses (`#groups/behavior`) are parsed by `src/ui/route.ts`, which
also keeps the old per-feature addresses working. A groups file dropped anywhere in the settings is queued for the importer.

**Suggested groups** (`lib/group-suggest.ts`, words in `lib/tab-terms.ts`) are computed in the page from the open tabs, never in the
worker. Groups match addresses only, so titles decide what belongs together and what to call it, while every suggestion is URL
patterns; a tab that belongs only by its title gets a pattern for that page. Hand-made browser groups come first; every other idea
(project, shared word, host word, busy section) is scored, with the number of different sites weighing most, and taken in turn,
each claiming only free tabs. Whole sites and local pages are tried last, as "the rest". Words that could stand for anything are
dropped by a stoplist, by an id test, and by frequency (a word in over 40% of the tabs). Host words match whole host labels by a
regex, because a wildcard like `*dev*` would catch `developer.chrome.com`; no suggested pattern may trigger the pattern guide's hint.

## Adding a feature

1. Add its settings (with defaults and normalization) to `src/core/settings.ts`.
2. Create `src/features/<name>/index.ts` exporting a `Feature`:
   - `listen(api)`: synchronously call `api.on(chrome.x.onY, handler)`. Nothing else.
   - `activate` / `turnedOn` / `changed` / `deactivate` for async side effects.
3. Register it in `src/background.ts`, add a card to `src/ui/features.ts`.
4. Put anything testable without a browser in `src/lib` with a unit test.
5. If it adds a permission, say why in `scripts/manifest.mjs`, and prefer
   optional permissions requested when the feature is switched on.

## Storage

Feature settings and groups are in `storage.sync` so they follow the user across devices:

- `settings`: all feature settings.
- `g:<id>` per group configuration, ordered by `groupOrder`. One key per group
  stays under the 8 KB item quota without the compression the original used.

Group files exported by the original Auto-Group Tabs import as they are.

## Firefox

The `gecko` build uses an event page (`background.scripts`) and a Gecko ID, and
needs Firefox 139+ for the `tabGroups` API. The build is produced, but it has not
been run in Firefox yet.

## Appearance

Colors are tokens in `src/lib/themes.ts` (themes, and accents in a light and a dark variant with the text color that goes on them), applied as
CSS variables by `src/ui/appearance.ts`. Because they are data, `themes.test.ts` checks the WCAG contrast of every theme × accent pair and of
the nine tab group colors (`readableOn`), which is how "professional" stays verifiable when someone adds a theme.

- **Stored per computer** in `storage.local` under `appearance` (never in the feature settings: `allOff()` and the runtime assume every key there
  has `enabled`), and mirrored in `localStorage` for the boot script.
- **No flash.** Module scripts are deferred and an extension page may not have inline scripts, so `theme-boot.js` (its own esbuild entry) is a
  classic script in `<head>` that applies the cached appearance before the first paint. An e2e test checks it is set before the app renders.
- **Notifications** are part of the appearance (`notifications` in it, `src/lib/notify.ts`); see below.
- **System** follows `prefers-color-scheme` live; `color-scheme` is set per theme, so selects and scrollbars follow the theme, not the OS.

## Notifications

What an action did (the share shortcut, a gesture, the send-to-assistants shortcut, the popup's copy and send) is said in a pill in the page.
The pill is appended to `<html>`, not `<body>`: a body with a transform or filter would make `position: fixed` relative to it.

- **One renderer, two callers.** `features/shared/toast.ts` (`showToast`) draws the pill in a closed shadow root, one at a time,
  `role=status`, never taking the mouse, respecting reduced motion. The gestures content script calls it directly; the worker passes it to
  `chrome.scripting.executeScript({ func })` (`features/shared/notify.ts`), which serializes it. So it must stay self-contained: no imports
  used at run time, no module constants, plain DOM code. The bundle is checked for esbuild helpers (`__name`, `__spread`) by hand when
  changing it; there are none at target `chrome120` without `keepNames`.
- **Plain data in, colors computed outside.** `toastSpec` (`lib/notify.ts`, unit tested, including the contrast of every style × theme ×
  accent) builds the text, place, duration and both light and dark colors; the page picks one with `matchMedia`, which the worker lacks.
- **Top frame only.** A centered pill drawn in an embedded frame lands in the middle of the page, so frames send `gestures:notify` to the
  worker, which injects into frame 0. The worker always targets frame 0.
- **Fallback: the badge.** Where nothing may be injected (browser pages, the new tab page, sites without access) or notifications are off,
  `flash` marks the toolbar button with ✓ or ✗ for a moment, as before.
- **Costs nothing.** No listener of its own: one injection per message, from handlers that already exist.

## Updates

An extension loaded unpacked cannot update itself (only store installs are updated by the browser), so `updateCheck` only
tells: off by default, a daily alarm (created only while on) fetches GitHub's `releases/latest`, and `lib/updates.ts`
(unit tested) compares the tag with the manifest version and decides whether to notify (once per version, never for a
pre-release, never on a failed check). The result is kept in `storage.local` under `updateCheck` and read by the settings
and the popup (Download pill, Home banner); switching off clears the alarm and the stored result.

- **No host permission**: GitHub's API answers any origin (CORS), so the worker's `fetch` needs none.
- **Notifications are optional**, requested on the switch and given back when off unless the bridge's capability needs
  them. `chrome.notifications` only exists once granted, so its click listener is registered at worker start only when it
  exists; the worker running at the moment of granting does not have it (the next check is a day away, by which time a
  new worker has started).
- Links from the answer are kept only when they point at GitHub, since they are opened in a tab on a click.
- Test builds read the endpoint from `storage.local.testReleaseApi`, so e2e tests answer with a local server.

## Keys

Shortcuts are shown the macOS way, always (`src/lib/keys.ts`): each key as a cap with its sign and name, in Apple's order. Chrome describes a
shortcut as `Alt+Shift+G` in the manifest but returns `⌥⇧G` from `chrome.commands.getAll()` on a Mac (checked), so the parser reads both; as Chrome does on a
Mac, `Ctrl` is Command and `MacCtrl` is Control. The UI never hard-codes a binding: it reads the one that is set, and says "Not set" with a way to set it.
