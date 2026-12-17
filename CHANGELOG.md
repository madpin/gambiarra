# Changelog

All notable changes to Gambiarra. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project follows [Semantic Versioning](https://semver.org/) once it has a public release.

## [Unreleased]

## [0.16.2] - 2026-12-17

### Added
- GitHub releases upload and submit the Chrome Web Store package for review.

## [0.16.1] - 2026-12-16

### Added
- Chrome Web Store submission kit with a lean upload package, reproducible listing images, dashboard copy and a privacy policy.

### Changed
- The manifest description now matches the Chrome Web Store summary in every build.
- The lean build excludes DevTools-backed page scripting, screenshots, and network inspection at compile time.

## [0.16.0] - 2026-12-16

### Added
- **Duplicate tabs: one page, many addresses.** Built-in rules, each of which you can switch off: a Google Doc, Sheet, Slide, Form or Drive file is one page whatever follows its id (`/edit`, `/view`, `/preview`, `/u/1/`, `?usp=`, `?tab=`, `#heading=`, `#gid=`); a YouTube video (`watch?v=`, `youtu.be`, `/shorts/`, any time or playlist); a Jira issue (`/browse/KEY-1` on any Jira, and a board's `?selectedIssue=`); a GitHub pull request or issue with its files, commits and checks; a GitLab merge request or issue with its diffs and pipelines, on any GitLab (recognized by its `/-/` addresses). Plus **your own rules**: a site and a pattern whose ( ) groups name the page, with a box to try an address and see what page it counts as. The button, the popup, the gesture and recipes all use them.
- **Switch to the tab that is already open** (Duplicate tabs, off until you switch it on). Opening a page that another tab already shows takes you to that tab instead. Choose which pages: the sites with a rule and the ones you list (only those wake the extension), or every site, with exceptions. And what happens to a tab that already showed something when it goes to an open page: sent back to where it was (the default), left alone (only new tabs are switched), or closed. Reloads, back and forward, restored windows, "Duplicate tab", restoring a saved session or opening a shared group (every tab comes back), pinned tabs, sign-in popups, and tabs an assistant opens or drives are left alone. Navigations are handled one at a time, so two tabs opening the same page together never both close.

### Changed
- A feature can listen to an event only until its settings are known (`api.onWake`), to catch the event that woke the worker for listeners it adds later with a filter built from the settings.
- Private and normal windows are no longer counted as copies of each other.
- **Drag a group card to change its priority**, with something to see: you drag the whole card by its handle, the card you are moving fades, and a line shows whether it will land before or after the card under the pointer.

### Fixed
- A group card's ⋮ menu (Move up, Move down, Delete group) opened in the wrong column, with a cut-off empty box left under the card. It now opens under its button, and closes on a click elsewhere, Escape or scrolling.

## [0.15.0] - 2026-12-11

### Added
- **Address bar search** (Search, off until you switch it on). Type `g` and a space in the browser's address bar, then a few letters: your open tabs, bookmarks and history are suggested as you type, found the way the command center finds them (words in any order, letters with gaps, typos), with the words you typed in bold. Enter on an open tab switches to it; Enter on what you typed opens the best match, an address, or searches the web. Choose what it searches. It asks for the same permissions as the command center (bookmarks, history, search).
- **Your own keyword.** The browser reads the keyword only when the extension is built, so: `make keyword K=gg`, then `make update` (the release zip keeps `g`). Or, for a keyword you can change any time, add a Chrome site search that opens the command center already searching for what you typed (results after Enter); the Search page shows the address to use and opens the browser's search settings.

### Changed
- The command center and the address bar share one way of finding pages (`lib/page-search.ts`).
- The command center page searches at once for `?q=` and closes its tab after opening a result, when opened that way.

## [0.14.0] - 2026-12-11

### Added
- **Share tab groups** (Tab groups → Share, off until you switch it on). Send one of your open tab groups to one person or several: type their email addresses (one, or several separated by commas) and your mail app opens with the message written: an optional note, the list of links with their titles, and a link that opens them all as the same group (name and color) for people with Gambiarra. Or copy the message or the link and paste it in chat or a document. Also from the toolbar popup (*Share this group*, when the page is in a group), the command center (*Share this tab group*) and as a popup quick action.
- **Open a group someone sent.** With the feature on, opening a share link turns that tab into a page that shows the group and its links; nothing opens until you choose *Open in a new window* or *Open in this window*. You can also paste a link, a whole message, or any list of links there.
- No server and no account: the group travels in the part of the link after `#` (it points to Gambiarra's GitHub page, which never receives it; people without Gambiarra land there and see the download). Only web addresses are ever opened from a link, at most 100 tabs.

### Changed
- A feature's listeners can now carry the event's own filter (`api.on(event, handler, filter)`), registered in the worker's first turn.

## [0.13.0] - 2026-12-11

### Changed
- **Smarter suggested groups** (Tab groups, and the welcome tour). Besides groups made by hand, busy sections and whole sites, they now find:
  - **Projects**: a repository (`github.com/madpin/gambiarra` and its issues), a Jira project from its issue keys (`PAY-101`, `PAY-117`: one group for `/\bPAY-\d+\b/`), and a name that shows up across sites, in addresses and titles alike: the repository, the dev server titled “Gambiarra — dev”, the Google Doc “Gambiarra roadmap”, a search for it.
  - **Words several sites share**, in their titles or addresses (“Payments” in Confluence, Grafana, Figma and a Slack channel).
  - **Words inside host names**, like environments: `staging.initech.dev` and `api-staging.globex.com` make “Staging”. They match whole parts of a host only, so “dev” never catches `developer.chrome.com` or `devdocs.io`.
- Every idea gets a score, and the number of different sites is what counts most; whole sites and local pages take what is left. Noise is filtered: app names at the end of titles (“- Google Docs”, “· GitHub”), words every app uses, ids and hashes, look-alike keys (UTF-8, ISO-8601, SHA-256), and any word in too many of your tabs.
- A tab that belongs only by its title (a doc, a dev server) gets a pattern for that page, and the suggestion says so. Each suggestion lists the tabs it would catch, by title.

## [0.12.0] - 2026-12-10

### Added
- **Automatic backup** (Import & export, off until you switch it on). Removing an extension makes the browser erase its data, which is how a reinstall lost everything. Once a day, when something changed, a copy of your groups, feature settings, appearance, toolbar popup and saved sessions goes outside the browser: to `Downloads/Gambiarra/gambiarra-backup.json` (asks for the downloads permission), to the new **backup helper** (the latest and one a day for two weeks in `~/.local/share/gambiarra/backups`; asks for the native messaging permission), or both. Nothing is written while there is nothing to keep, so switching it on after a reinstall never overwrites the good copy. "Back up now" and the last result per place are shown. What assistants may do is never in it.
- **Restore a backup**: the welcome tour offers it when there are no groups yet (right after a reinstall), and so does Import & export. Pick the backup file, or read it back from the backup helper. Sessions are added to the ones you have; full exports and backups restore them too.
- **A warning against removing to update**, in the update instructions on the What's new page, on Import & export and in the README: replace the files and reload, never Remove.
- The backup helper is a second native messaging host (`bridge/backup-host.mjs`), registered by `make install-host` next to the bridge's. It answers one message and stops; assistants cannot reach it. **Run `make install-host` again** to register it.
- **Suggested groups** on the Tab groups page, worked out from the tabs you have open that no group catches yet: tab groups you made by hand in the browser (keeping their name and color), local pages (localhost, your network), a busy section of a site (`github.com/madpin/*` when most of your GitHub tabs are there), and sites with several tabs (`*.google.com` when they span Docs and Mail). Each shows its patterns and how many open tabs it would catch; one click creates it. This replaces the per-site chips, also in the welcome tour.
- **How patterns work**, a guide at the bottom of the Tab groups page (folded; a link above the groups opens it): what each kind of pattern catches, with addresses it matches and misses.
- **Choose what the toolbar popup shows**, and in which order: Appearance, Toolbar popup, or *Customize* at the bottom of the popup. Sections: the command center's **search** (results as you type, right in the popup), **this page** (adding it to a group), **your tab groups** (with how many open tabs each holds, a click shows a group's tabs, auto-group on or off, Regroup), **quick actions** (buttons for the command center actions you pick: copy the link, pin, duplicate, save the window, close duplicates…), copy a link, assistants, tidy up, sessions, and **feature switches**. Presets: *This page* (the popup as it was, the default), *Search first*, *Tab groups* and *Minimal*. The choice is kept on each computer and travels in a full export.
- **A hint for patterns that probably do not do what you meant.** A wildcard without a slash, like `*eve*`, only looks at the site name: it catches `eve.com` but not `example.com/steve` or `?q=eve`. While you type it, or while a group has it, Gambiarra says so and offers `*/*eve*` (anywhere after the site name) or `/eve/i` (anywhere, any case) in one click. A bare word like `github` gets a hint too.

## [0.11.0] - 2026-12-10

### Added
- **The command center opens over the page you are on**, in a dimmed overlay, instead of a separate window. Clicking outside it, Escape or the shortcut again closes it. On pages no extension may draw on (browser pages, the new tab page, the Web Store) it still opens in a small window, and **Search**, "Where it opens" lets you keep the window everywhere.
- **Command center settings** (the new Search page): choose what it searches (tools and apps, open tabs, bookmarks, history), how far back history goes (7, 30 or 90 days, or a year), and whether it offers a web search. "Open the command center" there tries it out, and its own footer links to these settings.

### Changed
- **The settings are organized by kind of tool**, one page each: **Tab groups** (groups, and how they behave), **Tabs** (Tidy up, Sessions, and Rules: tab rules and auto-close, which used to be in Page helpers), **Search** (the command center), **Page actions** (share shortcut and compass gestures), Bookmarks, Assistants, and Import & export. Page helpers is gone, and Sessions and Tidy up moved from Tab groups to Tabs. Old links and bookmarks to settings pages still land in the right place.

### Fixed
- Keys written in the changelog (like <kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>K</kbd>) show as keys on the What's new page instead of as raw `<kbd>` text.

## [0.10.1] - 2026-12-10

### Fixed
- Page helpers: the Command center's note under its switch is padded like the other settings, instead of running to the edge of the card.

## [0.10.0] - 2026-12-10

### Added
- **Command center** (Search; off by default): <kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>K</kbd> opens a search box over the window you are in (change the key at `chrome://extensions/shortcuts`; the popup has a search button too). Searching is what it does by default, and the results always come in the same order: Gambiarra's tools and apps first (open any app or settings page, switch a feature on or off, regroup tabs, close duplicates, save the window, put unused tabs away, open a saved session, reload, pin, mute, duplicate or close the tab you came from, copy its link), then open tabs, bookmarks and history (the last 90 days). The search is fuzzy: words in any order, initials (“tg” for Tab groups), letters with gaps (“gthb”), and words of four letters or more are found even with a typo (“gihtub”, “bokmarks”). A page appears once, as its open tab if it has one, and Enter shows that tab instead of opening it again. Typing an address opens it; anything else can go to your default search engine. ↑ ↓ choose, Enter opens, Escape closes, and the window closes itself when you click elsewhere. It asks to read your bookmarks and history when you switch it on, reads them only while it is open, and gives the permissions back when you switch it off.

## [0.9.0] - 2026-12-10

### Added
- **Tell me about new versions** (What's new page, and Home under Updates; off by default): once a day Gambiarra asks GitHub for the latest release, and when there is a newer one a notification says so, once per version. Until you install it, a Download pill sits next to the version in the top bar and the popup, and Home shows a banner with Download and Release notes. "Check now" checks right away, and the page says what the last check found. It asks for permission to show notifications when you switch it on and gives it back when you switch it off; switched off, nothing is checked and nothing is kept. The browser cannot update an extension loaded from a download by itself, so installing stays one step: unzip over the folder and reload.

### Developers
- `make deploy` publishes the version in `package.json` as a GitHub release, after checking that main is clean and pushed, the version has a changelog section and no tag yet, the lockfile uses the public npm registry, and `make check` passes, then updates the copy in your own browser (`make update`). `make deploy DRY=1` only checks and builds.

## [0.8.0] - 2026-12-08

### Added
- **Notifications that say what was done**: when the share shortcut or the popup copies a link, a compass gesture runs, or a page is sent to assistants (shortcut, gesture or popup), the page shows a small pill saying what happened ("Plain link copied", "Tab pinned", "Moved to “Work”", "Closed 2 copies of this page", "Window saved as “…”"), with a ✓, or a ✕ when it did not work. Every gesture action says something: those that leave the tab (close, next tab, move to a new window) say it in the tab you land on, and back, forward and reload say it before the page goes. A gesture in an embedded frame shows the pill in the page, not in the frame.
- **Appearance, Notifications**: choose where the pill appears (top or bottom, centered or in a corner), its style (like Gambiarra's theme and accent, dark, light, or filled with the accent), how long it stays, or switch it off to keep only the ✓ / ✗ on the toolbar button. Every choice shows a sample right away. The settings are kept on this computer and travel in a full export.

### Changed
- The ✓ / ✗ on the toolbar button is now only the fallback, for pages no extension may draw on (browser pages, the new tab page) and when notifications are off. The compass's note under the cursor is replaced by the pill. The share shortcut now checks that the copy really happened before it says so.

## [0.7.0] - 2026-12-05

### Added
- **Assistants can list and search what you have open**: `gambiarra tabs` prints your open tabs one line each, by window (which one is shown, pinned, group, title, address), with `--search` and `--window current`. `gambiarra find TEXT` searches open tabs, bookmarks and history (last 90 days) at once, lists each address once, and simply skips a source you have not allowed instead of failing.
- **Long pages in parts**: `gambiarra content --section "Heading"` reads only that part of a page, and `--offset N` reads on from where a cut text stopped (the header says `next: --offset N`); `--json` lists the page's headings to choose from.
- **Waiting for you to sign in**: when an address an assistant reads leads to a sign-in page, it can run `gambiarra wait-signin <tab>` and carry on by itself once you have signed in in that tab, instead of asking you to tell it (up to 5 minutes by default, 15 at most). It needs only "Tabs and windows" and reads nothing from the page.
- **Screenshots without the debugger**: `gambiarra screenshot [tab] [-o file]` saves a PNG of what a tab shows, with "Tabs and windows" and "Read page content" (no "debugging this browser" banner). It only captures the tab shown in its window and never switches tabs to do it.
- **A page as data**: `gambiarra data [tab | --url ADDRESS]` gives an assistant what a page already marks up, as JSON: its tables as rows of header: value (layout tables left out), its JSON-LD, microdata, meta tags (description, canonical, OpenGraph, Twitter) and definition lists, saying what it cut on big pages. It needs "Read page content" (and "Tabs and windows" for `--url`).
- **Page APIs**: a named definition (an address like `https://jira.example.com/browse/{key}` and the CSS selectors to read) turns a kind of page into JSON: `gambiarra api jira-issue key=ABC-123` opens it in a background tab with your logins, reads it, closes it, and says which fields matched nothing. Assistants can try a definition on an open tab (`api try`), save, list and delete them; they only read what "Read page content" could read anyway, and never form fields. You see, edit, try and delete them in Assistants, **Page APIs**.
- **Finding a page's own API** (full build, "Read and drive pages"): `gambiarra api discover TAB` reloads a page and lists the JSON it fetches from its site (address with secrets blanked out, status, size and the names of the fields, never the contents), and `gambiarra api fetch TAB URL` reads one of those addresses from inside the tab, with your session, only on that same site and at most 1 MB.
- **Assistants can read what you selected**: `gambiarra selection` gives an assistant the text you have selected in a tab (the page or a frame in it), with its title and address, so "explain this" just works. It needs "Read page content", never returns what is selected inside a form field, and stops at 20000 characters (it says so).
- **Send a page to your assistants**: the popup has a "Send to assistants" card while the browser bridge is on. It sends the page, the text you selected on it and a note to an inbox that assistants read with `gambiarra inbox` (`--take` also removes what they read). You can also send with a new compass gesture action, "Send to assistants", or with a shortcut you choose at `chrome://extensions/shortcuts` (none is set by default). Assistants need the new capability "Things you send to assistants", and Assistants, Inbox lists what is waiting so you can remove it or clear it.
- **Assistants can ask you a question**: `gambiarra ask "Archive these 12 tabs?" --choices "Archive,Keep,Later"` shows it in the same window and gives the assistant your answer. It needs the new capability "Ask you in the browser"; one question at a time, and closing the window answers nothing.
- **You can answer an assistant in the browser**: with `--ask` (`gambiarra call … --ask`, `gambiarra recipe NAME --ask`), closing tabs, deleting bookmarks and other destructive calls open a small Gambiarra window that asks you and shows what would go (the tab titles, the bookmark names, what a recipe would close). Yes runs it, and Activity says you confirmed it in the browser; No, closing the window or not answering in time does nothing (exit 10). The assistant cannot see or click that window.
- **"Confirm destructive calls in the browser"** (Assistants, Connection): with it on, an assistant's `--confirm` is not enough; every destructive call and every recipe that needs your yes asks you in that window. Off by default, and assistants cannot change it.
- **Tabs opened by assistants go into an “Assistant” group**: a tab an assistant opens and leaves open (a new tab or window, a page it keeps after reading it, a sign-in page it leaves for you) goes into a grey tab group called Assistant in its window, so you can tell it apart and close it with the rest. On by default; switch it off in Assistants, Connection. Auto-group may still move such a tab into one of your groups when its address matches. Pages an assistant reads and closes again leave no group behind.
- **Assistants can close the tabs they opened without asking you**: closing only tabs the same assistant opened (under the same name) needs no yes; as soon as one of the tabs is yours, or another assistant's, it asks as before. Names are whatever an assistant says it is, so this never covers a tab you opened.
- **Assistants can tidy your bookmarks through the organizer**: `gambiarra bookmarks report` lists duplicate bookmarks, empty folders and loose bookmarks that match one of your tab groups (`--links` also checks for links that are gone, by the same rules as the Bookmarks page, and warns when the computer looks offline). `gambiarra bookmarks remove` needs your yes and puts what it removes on the Bookmarks page's Removed list (shown while the organizer is on), so you (or the assistant, with `gambiarra bookmarks restore`) can put it back; `bookmarks remove-empty` removes empty folders, and `bookmarks sort --apply` moves bookmarks into folders named after your groups. It works with the "Bookmarks and reading list" capability, even while the organizer is off.
- **Limits per assistant**: in Assistants, Connection, "Per assistant", you can keep each assistant (by the name it sends with `--client`) to some of the capabilities you ticked, never more, and choose what assistants without a rule of their own get. The assistants that already did something are listed; you can add any other name. A refusal tells the assistant you limited it. Names are chosen by the programs themselves, so these limits guard against mistakes and keep each assistant to what it needs; the capabilities you tick are still the lock. Checking bookmark links only tells a gone page apart for an assistant that may read pages.
- **Assistants can ask what they may do**: `gambiarra capabilities` lists which capabilities are on for the assistant that asks, whether you limited it, whether destructive calls are confirmed in the browser and how many recipes there are. It needs no capability.
- **The skill shows its reference files in Assistants, Skill**: besides the skill itself, a row of buttons opens each reference file it links to (commands, reading pages, page APIs, asking, recipes and bookmarks, settings, page access), and the links inside the text open them too.
- **Safer questions in the browser**: an assistant you turn down twice in a row has to wait before it can open the window again (30 s, then longer); a call that names a tab or bookmark that does not exist is refused instead of asked about, so a yes never closes a tab you opened while the question was up; and a recipe keeps enough time to run after your yes.
- **Page access checks the page the tab is going to**, not only the one it shows, and a script an assistant runs in a page checks again from inside it, so a tab caught mid-way to an extension or browser page is refused. `ext.cdp` now refuses the DevTools methods that reach past the page shown (scripts set up for the next pages, breakpoints, request rewriting, other targets, stored data), because a script set up that way would also run in Gambiarra's own pages.
- **Assistants cannot make automatic closing of unused tabs close more**: once you switched it on, they cannot lower the days, include grouped tabs, or switch it back on after you switched it off.

### Changed
- **The skill assistants read is reorganized**: `SKILL.md` is now a short page (the rules, a "which command for which job" table, worked examples such as reading a Jira page behind your sign-in or tidying up with a dry run first, and every exit code), and the details moved to `reference/*.md` files it links to; nothing was dropped. New rules: prefer `--ask` to `--confirm` when you are not at the terminal, never answer its own question in the browser, and at a sign-in page ask you, then `wait-signin`. Its description now also matches reading pages behind sign-in, page APIs, the selection and the inbox, asking in the browser, recipes and bookmarks. A test checks that every command and exit code is explained and every link works, and `skills/gambiarra-browser/evals/` has cases for `claude plugin eval`. `gambiarra skill install --copy` leaves the evals out.

## [0.6.0] - 2026-12-05

### Added
- **Tab rules** (Page helpers): when a page of a site opens, pin it, mute it, or move it to a window of its own (one window per rule, made when the first page opens). Each rule acts once per tab, so a tab you unpin stays unpinned; rules apply to pages that open from now on, and "Apply to open tabs now" reaches the rest. Tabs restored when the browser starts are left as they were. While it is on, only navigations to the sites your rules name wake the extension; while it is off, nothing.
- **Bookmarks organizer** (a new Bookmarks app): finds bookmarks to a page you bookmarked already (tracking parameters and a trailing slash ignored; the oldest stays), folders without a single bookmark, and links that are gone (checked only when you press the button, no cookies sent, local and intranet addresses skipped; with "also find pages that are gone" it asks for access to all sites while it checks, to tell a 404; only those are selected for removal, and when most sites fail it warns that you may be off the VPN). It can also move loose bookmarks into folders named after your tab groups. Every bookmark it removes is listed under "Removed" and can be put back. Asks for access to your bookmarks when you switch it on, and gives it back when you switch it off (unless the bridge's bookmarks capability uses it).

### Changed
- **Compass gestures open on more pages.** A double-click in the empty space beside a paragraph opens it (the browser selects the nearest word there; only a double-click on the word itself now counts as selecting text). It works inside frames (mail bodies, embedded documents), on pages that stop double-clicks from reaching anything else, and again on open pages after an update without reloading them. While it is open it takes the mouse, so moving over a video or a frame still chooses a direction and the closing click does not click the page; carousels that scroll by themselves no longer close it. It leaves alone apps that use double-click themselves (it waits to see whether the page used it), and no longer skips pictures and icons.
- **Hold ⌥ Option while double-clicking** to open the compass over text or a picture too.
- Copying from the compass says "Link copied" under the cursor, uses the modern clipboard (falling back when a page blocks it), and keeps your text selection and focus. In a frame it copies the page's own address and title.
- **Two more compass actions**: copy the link with its title (pastes as a titled link in docs, mail and chat) and copy the page title. The action picker has a Copy group.
- **The compass settings are laid out as the compass**: the eight directions around the middle, each with its icon, its action and a line on what it does. Four ready-made sets (Browse, Tabs, Read and copy, Organize) and Reset to default; an action set on two directions is pointed out. A pad beside it lets you try the gesture right there: double-click, move, and it says what would run. Action names are shorter, so they fit the menus.
- **Assistants can read an address in your browser**: `gambiarra content --url <address>` (also `images` and `snapshot`) opens it in a background tab, with your logins, reads it and closes the tab. That reaches pages behind your company sign-in, which an assistant's own fetch cannot. If the address leads to a sign-in page, nothing is read and the tab stays open for you to sign in (exit 8). It needs "Read page content" and "Tabs and windows"; only web addresses, and every visit is in the activity log.
- **A recipe's dry run**: `gambiarra recipe <name> --dry-run` says what each step would do now (how many tabs it would close, how many it would save) without doing anything, and needs no yes. Assistants use it to tell you what a recipe would close before asking.
- **For agents with their own approvals** (the bridge's command line): `gambiarra describe [--json]` lists each command's effect (read, change, destructive), its capability and the exit codes, and `gambiarra describe <api>` classifies one call; a unit test keeps it in line with the extension's policy. `recipes` and `recipe` take `--json`, and with `--json` a failure is printed as JSON too. `gambiarra skill install --dir FOLDER` installs the skill for any agent that reads a skills folder. The skill explains running recipes on a schedule.

## [0.5.0] - 2026-12-04

### Added
- **Sessions** (Tab groups, Sessions; and the popup): save a window under a name and open it again later, in a new window or in this one, with the tabs in order, pinned tabs pinned and tab groups restored with their names and colors. Kept on this computer. Nothing runs in the background.
- **Duplicate tabs** (Tab groups, Tidy up; and the popup): the popup counts tabs that show the same page (tracking parameters, parameter order and a trailing slash are ignored; `#sections` only if you ask) and closes the extras in one press. The tab you are on, a pinned one or the one used last stays; pinned tabs and tabs playing sound are never closed.
- **Unused tabs** (Tab groups, Tidy up; and the popup): tabs you have not looked at for a number of days (default 14) are saved to a session and closed, so nothing is lost. By default you press the button; "put them away by itself, once a day" adds a daily alarm, which exists only while that is on. Tab groups, pinned tabs, the active tab and tabs playing sound are left alone. Switching it on also switches on Sessions.
- **Copy a link from the popup**, as a plain link, a Markdown link or "title — link" (a third format for the share shortcut too). The share setting decides whether tracking is removed, for the shortcut, the popup and the gestures.
- **Eight more compass actions**: copy the link as Markdown, mute or unmute the tab, pin or unpin it, move it to the next group (and out again after the last), take it out of its group, move it to a new window, save this window as a session, and close the other copies of this page. The action picker is grouped.
- **Page outline for assistants**: `gambiarra snapshot` (`ext.snapshot`, with "Read page content") returns a page's headings, landmarks, forms and their fields, buttons and links, far smaller than the page. It never contains what is typed into a field, hidden fields or passwords, and a form's address is shortened to its path.
- **Recipes for assistants**: you write named lists of tidy-up steps (close duplicates, save and close tabs unused for N days, save and close every tab of a site, put every tab into its group, save the window) in Assistants, Recipes. With the new "Run your recipes" capability an assistant can list them (`gambiarra recipes`) and run one by name (`gambiarra recipe "Weekly tidy"`). It cannot write or change them, passes no arguments, and a recipe that closes tabs needs its confirmation unless you turned that off for it. Everything a recipe closes is saved to a session first, and every step is in the activity log.

### Changed
- Assistants cannot switch on closing unused tabs automatically (`ext.configSet` refuses it): that is for you to ask for.
- More tracking parameters are removed from links (`gbraid`, `wbraid`, `ttclid`, `twclid`, `li_fat_id`, `mkt_tok`, `_ga`, `_gl`, `ref_src`, `ref_url` and a few more).

## [0.4.1] - 2026-12-04

### Fixed
- Switching **Tab count** off now takes the numbers off every group it numbered, also ones whose configuration was renamed or deleted in the meantime, and tries again when the browser refuses a change (for example while you drag a tab).

## [0.4.0] - 2026-12-04

### Added
- **Compass gestures** (Page helpers): double-click an empty part of a page and a compass with eight directions appears; move the mouse towards one to run its action (back, forward, reload, new/close/duplicate tab, next/previous tab, scroll to top/bottom, copy clean link). Each direction is configurable. Needs access to all sites, asked for when you switch it on; costs nothing while off.
- **Assistants can change Gambiarra's configuration**: a new capability, "Gambiarra settings" (`ext.configGet`, `ext.configSet`, `ext.groupsUpsert`, `ext.groupsSet`). It cannot touch the browser bridge, cannot switch on features that need a permission, and replacing all groups needs confirmation.

### Changed
- **Export now saves everything**: groups, every feature's settings and the appearance, in one file. Importing it restores them; the browser bridge is never changed by an import. Plain groups files (Auto-Group Tabs, older exports) still import as before. The file is no longer readable by Auto-Group Tabs.
- Group cards start folded, show how many patterns they hold, and keep sorting inside the card instead of in a second expander. Long patterns wrap instead of overflowing. A search opens the cards it matches.

## [0.3.0] - 2026-12-04

### Added
- **Skill tab** under Assistants: the exact text your assistants are taught (the `gambiarra-browser` skill for Claude Code and Codex), formatted or raw, with a button to copy it and the command that installs it. (Its text no longer mentions the secret token that the bridge stopped needing.)

## [0.2.2] - 2026-12-04

### Fixed
- The Groups tab no longer shows a "0" badge when there are no groups yet; the count appears with the first group.

## [0.2.1] - 2026-12-04

### Changed
- Squarer, more professional look: the rounded corners of sections, cards, buttons, fields and badges are much smaller (6, 8 and 12 px
  instead of up to 24 px, and no fully round pills). Switches and color dots stay round.

## [0.2.0] - 2026-12-04

### Added
- **What's new**: this changelog is shown inside the extension (the version in the top bar, and a notice on the home page after an update).
- **Themes**: System, Light, Paper, Dark, Graphite and Midnight, with eight accent colors (Appearance in the top bar). Applied to
  the settings and the popup before the first paint, `color-scheme` set per theme. The contrast of every theme and accent pair, and of
  the nine tab group colors, is checked by a test (WCAG AA); the previous dark mode and the white-on-yellow/grey group counters failed it.
- **Keyboard shortcuts the macOS way, always**: every key with its sign and name, in Apple's order (⌃ Control, ⌥ Option, ⇧ Shift,
  ⌘ Command, then the key), shown from the shortcut that is really set (people rebind them; Chrome may leave one unset, which says so).
  The manifest suggests the same keys for macOS explicitly.
- **Expandable groups**: sections can be folded (and are remembered); the home page lists every feature in expandable groups, each with
  its switch. Other pages use the same sections (Order and Folding, Pages and Sharing, the import steps).
- One small set of line icons replaces the emoji.
- **Popup** redesigned: the site (icon, title, host) and the group it is in, an Auto-group switch right there instead of a dead end,
  Undo after adding, "Regroup all tabs", the bridge state when it is on, recent assistant actions, a footer with the real shortcut.
- **Welcome tour** that opens on first install: what Gambiarra offers, how each tool works with an example, a switch for
  everything, presets and suggestions for a first set of groups, how to bring groups over, and the optional assistants.
  Always available from the home page (`#welcome`).
- **Home page as a portal** with four apps: Tab groups, Page helpers, Assistants, Import & export.
- **Import & export** page: drop a groups file (also anywhere in the settings), merge or replace, and a guided hand-over from
  Auto-Group Tabs that tells the two versions apart and shows where each one exports from.
- **Tab groups** manager in the look of Auto-Group Tabs: color-tinted group cards, pattern pills with live open-tab counters,
  Strict / Merge / Own window chips, inline "add pattern", search (`/` or ⌘K), a URL tester and a summary of groups, patterns
  and matched tabs.
- Popup restyled: radio cards for the scopes, group chips, inline new group with color swatches.
- **Content and image tools** for assistants: `gambiarra content` (the article as Markdown or text, without ads, menus or cookie
  banners) and `gambiarra images` (only the relevant images, with size, alt text and caption, and what was left out).
  New "Read page content" capability that needs no debugger.
- **Activity** view (also while the bridge is off) listing everything assistants did, with the page it was about; the popup shows
  the latest actions. The audit log is also written to `~/.local/state/gambiarra/bridge.log`.
- From Auto-Group Tabs: presets, suggestions from open tabs, shared pattern suggestions in the popup, drag and drop to reorder
  groups, the hand-over assistant.
- `make status` (also `make doctor`), `make where`, `make update`, `make reload`, `make install-host`; grouped, colored `make help`.
- The extension has a fixed id (a manifest `key`), so it is the same wherever it is loaded from.
- This changelog.

### Changed
- Every change to the extension now comes with a new version number and an entry here (checked before each commit).
- Popup scope options show the first three and fold the rest.
- **Nothing is on by default** any more (auto-group and groups-first used to be): the settings and the tour always said so.
- **The browser bridge no longer needs a password or a server.** The browser starts a small helper through native messaging
  while the bridge is on and stops it when it is off; assistants reach it through a socket only your user can open. One-time
  setup: `make install-host`. (Replaces the HTTP broker, the token and the pairing code.)
- Settings reorganised: one standard set of building blocks (page header, tabs, section, setting row, feature row) used by every
  feature, and tab-group features (auto-group, groups first, collapse, sort, count) live together under Tab groups.
- Capabilities of the bridge changed at runtime no longer reconnect it.
- `tabs.captureVisibleTab` now needs the read or page capability and refuses the extension's own pages.

### Fixed
- A computer where the bridge's set-up never ran no longer tries to connect (and shows a red OFF badge) when the on/off switch syncs from another computer.
- A command could be lost when the bridge's connection restarted while it was in flight.
- Page access could reach the extension's own settings page (and its capability list); extension, browser and local-file pages
  are now off limits to every page tool.

### Upgrading from the earlier copy
The extension id changed (it now comes from a fixed key), so the new copy starts with empty settings, and the old helper setup stops
working. In this order:
1. In the **current** copy: Auto-group tabs, then **Export**. Keep the file.
2. `make install-user`
3. On `chrome://extensions`, remove the old Gambiarra, then **Load unpacked** from `~/.local/share/gambiarra/chromium`
   (`make where` prints it).
4. Check that the id shown is `hidfieiholahemlineflmdfgbhgifcoc`.
5. `make install-host` (once; it also stops the old broker and deletes the old token file).
6. Drop the exported file on **Import & export**. Switch on what you want; the welcome tour opens on first load.

Until step 5 assistants cannot reach the browser (`gambiarra` and the skill are links into this checkout and already speak the new protocol).

## [0.1.0] - 2026-12-04

First version, in three steps.

### Added
- Feature runtime where a feature that is off costs nothing: no listeners, alarms, timers or background work. Verified against the
  browser, and by end-to-end tests that count worker starts.
- Auto-group tabs engine ported from [Auto-Group Tabs](https://github.com/madpin/auto-group-tabs): wildcard and regular expression
  patterns, strict, merge across windows, own window, priority order, renames flowing back, import and export.
- Groups before single tabs, collapse groups, sort tabs in groups, tab count, auto-close pages (e.g. the Zoom launcher), share
  page shortcut.
- Browser bridge for code assistants (ported from chrome-control): opt-in, deny-by-default capabilities, destructive calls need
  `confirm`, an audit log, the `gambiarra` command and the `gambiarra-browser` skill for Claude Code and Codex.
- Chromium and Firefox builds; unit tests and Playwright end-to-end tests; a Makefile for using and developing it.
