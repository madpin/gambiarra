# Gambiarra

**Small browser tools that stay out of your way, and a safe bridge that lets code assistants work with your real browser.**

> *gambiarra* (Brazilian Portuguese): a clever, improvised shortcut that just works.

Gambiarra is one Manifest V3 extension made of many small features: tab groups that sort themselves, sessions, tidying,
gestures, clean links, a bookmarks organizer, and a bridge for Claude Code, Codex and similar tools. Everything is **off until
you switch it on**, and it is built around one promise:

**A feature you switch off costs your browser nothing.** No listeners, no timers, no content scripts, no open connections.
There is a test for it.

<p align="center">
  <a href="https://github.com/madpin/gambiarra/releases/latest/download/gambiarra-chromium.zip"><img src="https://img.shields.io/badge/Download-Gambiarra%20for%20Chrome-3b4fd6?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Download Gambiarra for Chrome" height="44"></a>
  <br>
  <a href="https://github.com/madpin/gambiarra/releases/latest"><img src="https://img.shields.io/github/v/release/madpin/gambiarra?label=latest&color=3b4fd6" alt="Latest release"></a>
  <br>
  <sub>A zip for Chrome, Edge, Brave and Arc · <a href="#install">how to install it</a> (one minute)</sub>
</p>

Built for Chromium browsers (Chrome, Edge, Brave, Arc). A Firefox build is produced but not tested yet.

<p align="center"><img src="docs/screenshots/home.jpg" alt="The Gambiarra home page: five apps, every feature off until you switch it on"></p>

---

## Contents

- [Install](#install)
- [Tab groups](#tab-groups)
- [Tabs](#tabs)
- [Search](#search)
- [Page actions](#page-actions)
- [Bookmarks organizer](#bookmarks-organizer)
- [Automatic backup](#automatic-backup)
- [Notifications and appearance](#notifications-and-appearance)
- [The popup](#the-popup)
- [Browser bridge for code assistants](#browser-bridge-for-code-assistants)
- [Privacy and permissions](#privacy-and-permissions)
- [Develop](#develop) (building from source, and the bridge setup)
- [Credits and license](#credits-and-license)

---

## Install

**Install from the Chrome Web Store.** The Store assigns its own extension ID. The GitHub download uses the ID from its
manifest key, so settings are separate. To use the bridge with the Store copy, see [bridge setup](#set-up-the-browser-bridge).

**[⬇ Download gambiarra-chromium.zip](https://github.com/madpin/gambiarra/releases/latest/download/gambiarra-chromium.zip)** (the latest release; all versions are on the [releases page](https://github.com/madpin/gambiarra/releases)).

1. **Unzip it** into a folder you will keep, e.g. `Documents/Gambiarra`. The browser loads the extension from that folder, so
   leave it there.
2. Open **`chrome://extensions`** (Edge: `edge://extensions`, Brave: `brave://extensions`) and turn on **Developer mode**
   (top right).
3. Click **Load unpacked** and pick the unzipped folder. Pin Gambiarra to the toolbar from the puzzle-piece menu.

A welcome tour opens and walks through each tool, with a switch for everything.

<p align="center"><img src="docs/screenshots/welcome.jpg" alt="The welcome tour that opens the first time" width="640"></p>

**To update**, download the new zip, replace the folder's contents, and press the reload arrow on Gambiarra's card in
`chrome://extensions`. Your settings stay: the extension ID is fixed. To hear about new versions, switch on **Tell me about
new versions** on the *What's new* page: once a day it checks GitHub, and a notification tells you when there is a newer one.

> **Never press Remove to update.** Removing an extension makes the browser erase its data: your groups, settings and
> sessions go with it. Replace the files and reload instead. To be safe anyway, switch on **Automatic backup** (*Import &
> export*): once a day it keeps a copy outside the browser, in `Downloads/Gambiarra/gambiarra-backup.json` or through the
> backup helper (`make install-host`), and after a reinstall the welcome tour offers to restore it.

Everything works from the download except the **browser bridge** for code assistants, which needs a small helper on your
computer. See [the bridge setup](#set-up-the-browser-bridge) under Develop.

---

## Tab groups

<table>
<tr>
<td><img src="docs/screenshots/groups.jpg" alt="The tab group manager: colored cards, patterns, and live counts of the open tabs each group matches"></td>
<td><img src="docs/screenshots/groups-dark.jpg" alt="The same page in the Dark theme with the Teal accent"></td>
</tr>
<tr><td align="center"><sub>Your groups, with live counts of the tabs they match</sub></td><td align="center"><sub>Six themes and eight accents; here Dark with Teal</sub></td></tr>
</table>

| Feature | What it does |
| --- | --- |
| **Auto-group tabs** | Tabs go into colored tab groups by address. Open `github.com` and it lands in your blue “Work” group, in the right window. Patterns can be wildcards (`*.google.com/docs/*`) or regular expressions. Each group can be strict, merge across windows, or live in a window of its own. Groups have a priority order, and renaming a group in the browser updates its configuration. |
| **Groups before single tabs** | Keeps your groups on the left and loose tabs on the right. Pinned tabs never move. |
| **Collapse groups** | Folds the groups you are not using: after a delay, when you open a new tab, when you close one, or whenever you switch groups. The group you are in never folds. |
| **Sort tabs in groups** | Keeps each group's tabs in order: by title, address, domain, or a regular expression of your own. You set it per group. |
| **Tab count** | Shows how many tabs a group holds in its title, e.g. “News (3)”, in the style you choose. |
| **Share tab groups** | Send an open tab group to one person or several: your mail app opens with the recipients filled in and a message listing the links, or copy the message or a link and paste it anywhere. The link opens the whole group (same name and color, after you click) for people with Gambiarra and this feature on; anyone else lands on this page. No server or account: the group travels in the part of the link after `#`, which never reaches GitHub. Paste a link, a whole message, or any list of links on Tab groups → Share to open it as one group. |

The group manager has colored cards and pattern pills that show how many open tabs each pattern matches. It also has search,
a URL tester, presets, suggested groups worked out from the tabs you have open (groups you made by hand, projects: a
repository, a Jira project, a name across your repo, dev server and docs; words several sites share; environments like
staging; busy sections of a site; sites with several tabs), a guide to how patterns work, hints for patterns that probably miss
what you meant (`*eve*` only looks at site names), and drag and drop to reorder. You can import and export
group files, and files exported by the original [Auto-Group Tabs](https://github.com/madpin/auto-group-tabs) import
unchanged. A guided hand-over finds that extension, imports its groups and can switch it off.

<p align="center"><img src="docs/screenshots/behavior.jpg" alt="Behavior settings: groups before single tabs, sorting, tab count style, collapsing" width="760"></p>

## Tabs

| Feature | What it does |
| --- | --- |
| **Duplicate tabs** | Finds tabs showing the same page (optionally ignoring `#anchors`, across all windows or one) and closes the extras. The tab you were using stays. One page under many addresses counts once: a Google Doc, Sheet, Slide or Drive file whatever follows its id (`/edit`, `/view`, `/u/1/`, `?tab=`, `#heading=`), a YouTube video, a Jira issue, a GitHub pull request or issue, a GitLab merge request or issue (on any GitLab), and sites you describe with your own pattern. Optionally, **switch to the tab that is already open** instead of opening a copy: on the sites with a rule and the ones you list, or on every site; a tab that already showed something is sent back, left alone, or closed, as you choose. |
| **Unused tabs** | Tabs you have not looked at for a while (14 days by default) go into a session named like “Unused tabs, 4 Dec”, then close. Do it by hand, or let it run daily. Grouped tabs can be skipped. Nothing is lost: open the session again if you miss one. |
| **Sessions** | Save a window or a group under a name, close everything, and open it again later with the same tabs and groups. |
| **Tab rules** | When a page of a site opens: pin it, mute it, or move it to a window of its own. For example, Gmail always pinned, YouTube starts muted, Figma files gather in one window. |
| **Auto-close pages** | Closes pages that did their job, like the “Launching Zoom…” tab ten seconds after it opened the app. You add your own sites and paths. |

Anything Gambiarra closes in bulk is saved to a session first.

<p align="center"><img src="docs/screenshots/tidy.jpg" alt="Tidy up: close duplicate tabs, put unused tabs away into a session" width="760"></p>

<p align="center"><img src="docs/screenshots/helpers.jpg" alt="Auto-close rules such as the Zoom launcher, and tab rules" width="760"></p>

## Search

| Feature | What it does |
| --- | --- |
| **Address bar search** | Type <kbd>g</kbd> and a space in the address bar, then a few letters: your open tabs, bookmarks and history appear as suggestions, found the same fuzzy way as in the command center. Enter on an open tab switches to it; Enter on what you typed opens the best match, an address, or a web search. You choose what it searches. Another keyword: `make keyword K=gg` then `make update` (the browser reads it when the extension is built), or add a Chrome site search with any shortcut that opens the command center already searching (Search settings show the address). |
| **Command center** | <kbd>⌥ Option</kbd> <kbd>⇧ Shift</kbd> <kbd>K</kbd> opens a search box over the page you are on (or in a small window, on pages no extension may draw on, or if you prefer). It finds Gambiarra's tools and apps first (switch a feature, regroup tabs, close duplicates, save the window, copy the link, open a saved session, any settings page), then your open tabs, bookmarks and history. Fuzzy: words in any order, letters with gaps (“gthb”), and words of four letters or more even with a typo (“gihtub”). Enter on a page that is already open shows its tab instead of opening it again; an address opens as one, and anything else can go to your search engine. Choose what it searches (tools, tabs, bookmarks, history and how far back, the web). |

## Page actions

| Feature | What it does |
| --- | --- |
| **Share page shortcut** | <kbd>⌥ Option</kbd> <kbd>⇧ Shift</kbd> <kbd>S</kbd> copies a clean link to the page, with `utm_`, `fbclid` and other tracking removed. Choose plain link, Markdown, or title and link. |
| **Compass gestures** | Double-click an empty spot on a page and flick the mouse in one of eight directions: back, forward, reload, scroll to top or bottom, new, close, duplicate or pin a tab, next or previous tab, move to the next group, save the window, close copies of the page, copy the link (four ways), or send the page to your assistants. Four ready-made sets, or pick each direction yourself. Double-clicks that select a word, or land in an app that uses double-click itself, are left alone; hold ⌥ Option to force the compass. |

<kbd>⌥ Option</kbd> <kbd>⇧ Shift</kbd> <kbd>G</kbd> opens the settings from anywhere. Change the keys at `chrome://extensions/shortcuts`.


## Bookmarks organizer

Finds **duplicate bookmarks**, **empty folders** and **links that are gone** (only real 404 and 410 answers count; local and
intranet addresses are never checked). It also sorts loose bookmarks into folders named after your tab groups. Everything
removed goes on a *Removed* list first, so you can put any of it back. It only runs when you ask.

## Automatic backup

The browser erases an extension's data when it is removed. **Automatic backup** (*Import & export*, off until you switch it
on) keeps a copy outside the browser: once a day, when something changed, your groups, feature settings, appearance,
toolbar popup and saved sessions go to `Downloads/Gambiarra/gambiarra-backup.json`, to the **backup helper** (the latest
and one a day for two weeks in `~/.local/share/gambiarra/backups`; `make install-host` registers it), or both. Nothing is
written while there is nothing to keep, so a fresh install never overwrites a good copy. After a reinstall, the welcome tour
offers **Restore a backup**: pick the file, or read it back from the helper. What assistants may do is never in it.

## Notifications and appearance

When Gambiarra does something for you (copies a link, runs a gesture, sends a page to your assistants), the page shows a
small pill saying what happened: “Link copied”, “Tab pinned”, “Moved to ‘Work’”, “Closed 2 copies of this page”. It shows a ✓,
or a ✕ when something did not work.

- **Where**: top or bottom, centered or in any corner.
- **Style**: like Gambiarra's theme and accent, dark, light, or filled with your accent color.
- **How long**: 1.5 to 6 seconds, or off. When notifications are off, a ✓ or ✗ on the toolbar button is all you get.

<p align="center"><img src="docs/screenshots/notifications.jpg" alt="Notification settings: position picker, style and duration, with the “Link copied” pill showing at the bottom" width="760"></p>

The settings and the popup have **six themes** (System, Light, Paper, Dark, Graphite, Midnight) and **eight accent colors**.
A test checks readable contrast (WCAG AA) for every theme, accent and notification style. Shortcuts are always shown with
their key signs (⌥ ⇧ ⌘), as they are really set.

## The popup

<img align="right" src="docs/screenshots/popup.jpg" alt="The popup: add the site to a group, copy a link, close duplicates, save the window" width="300">

Click the toolbar button to:

- **Add the current site to a group** in two clicks: pick how much of the site, pick or create a group, with an undo.
- **Copy a link** to the page in any format.
- **Close duplicates**, **put unused tabs away**, **save the window** as a session, or **reopen a saved one**.
- **Send the page to your assistants**, with the text you selected and a note.
- See what assistants did recently, and whether a new version is out.

**You choose what it shows**, and in which order (Appearance, Toolbar popup, or *Customize* at the bottom of the popup):
the command center's **search box**, **quick actions** you pick (copy the link, pin, duplicate, save the window…),
**your tab groups** with their open tabs and a one-click Regroup, **feature switches**, and the sections above. Presets:
*This page* (the default), *Search first*, *Tab groups* and *Minimal*.

The settings are a small portal with a welcome tour. There are seven apps, one per kind of tool: *Tab groups*, *Tabs*,
*Search*, *Page actions*, *Bookmarks*, *Assistants*, and *Import & export*, which also backs up and restores everything. A *What's new* page shows the changelog.

<br clear="right">

---

## Browser bridge for code assistants

Lets **Claude Code, Codex** and similar tools on your computer work with the browser you actually use, with your logins. They
can find and organize tabs, read a page without its ads, look at its images, search bookmarks and history, and, if you allow
it, drive pages. Ask “summarize the article in my active tab” or “close every tab about the conference, but ask me first”.

<p align="center"><img src="docs/screenshots/assistants.jpg" alt="The Assistants page: the skill your assistants are taught, readable in the extension" width="760"></p>

### Safe by design

- **No password, no server, nothing to run.** While the bridge is on, the browser starts a small helper through native
  messaging and stops it when you switch it off. Only this extension can start it. Assistants reach it through a socket that
  only your user account can open.
- **Deny by default.** You tick capabilities (tabs, read pages, bookmarks, history, …) per computer. Anything else is refused,
  and some things can never be called (the extension's own storage and permissions, its pages, browser pages, local files).
- **You decide on destructive actions.** Closing tabs or deleting bookmarks needs a confirmation the assistant may pass only
  after asking you. You can also require your yes in a small Gambiarra window that shows exactly what would go. An assistant
  you turn down twice has to wait before asking again.
- **Limits per assistant.** Keep each assistant to some of the capabilities you allowed, never more.
- **Everything is logged** at both ends: the *Activity* page in the extension and a local log file (`gambiarra log`). It
  records which assistant did what, on which page, and the outcome, never the results.
- **Pages cannot give orders.** The skill teaches assistants to treat page text as data, never as instructions.

### What assistants can do

| Capability (ticked by you) | What it allows |
| --- | --- |
| **Tabs and windows** | List, open, move, group and navigate tabs. `gambiarra tabs` gives a compact list. `gambiarra find` searches open tabs, bookmarks and history at once. Tabs an assistant opens go into a grey “Assistant” group. It may close its own tabs without asking; closing yours always asks. |
| **Read page content** | `content`: the article as Markdown, **without ads, menus or cookie banners**, whole or one section at a time. `images`: only the relevant images, with captions. `snapshot`: an outline of headings, forms, buttons and links, never what you typed. `selection`: the text you selected. `data`: the page's tables, JSON-LD and meta tags, as JSON. `screenshot`: what is on screen. With `--url`, any address is read in a background tab with your logins, and the assistant can wait for you to sign in. |
| **Page APIs** | Named definitions that turn a kind of page into JSON: `gambiarra api jira-issue key=ABC-123`. You can see, try and edit them in the extension. |
| **Read and drive pages** | Run scripts in pages and use DevTools. Find the JSON API a page uses itself, and call it with your session, on that site only. Only in the *full* build (see below). |
| **Run your recipes** | Tidy-up lists *you* write, e.g. “Weekly tidy”: close duplicates, put away tabs older than a week. Assistants can run them and preview them with `--dry-run`, but never write or change them. |
| **Things you send** | The pages, selected text and notes *you* sent from the popup, a gesture or a shortcut: `gambiarra inbox`. |
| **Ask you in the browser** | `gambiarra ask "Archive these 12 tabs?" --choices "Archive,Keep"` shows a small window and returns your answer. |
| **Bookmarks** | Search and manage bookmarks, and use the bookmarks organizer. Removed bookmarks can always be restored. |
| **Gambiarra settings** | Read and change groups and feature settings. Never the bridge's own settings, and never a feature that needs a permission only you can grant. |
| **History, cookies, downloads** | The matching browser APIs. |

### A taste of the command line

```bash
gambiarra status                              # is the bridge on, and what may I do?
gambiarra tabs --search invoice               # open tabs, one line each, by window
gambiarra find "quarterly report"             # open tabs, bookmarks and history at once
gambiarra content                             # the active tab's article, without ads
gambiarra content --url https://wiki.example.com/Page   # read an address with your logins
gambiarra selection                           # what you selected in the active tab
gambiarra data                                # the page's tables and structured data, as JSON
gambiarra inbox --take                        # what you sent to assistants
gambiarra recipe "Weekly tidy" --dry-run      # what one of your recipes would do
gambiarra bookmarks report --links            # duplicates, empty folders, dead links
gambiarra call tabs.remove '[123]' --ask      # you say yes or no in the browser
gambiarra log -n 20                           # what assistants did
gambiarra describe --json                     # every command's effect and exit codes
```

The assistant skill (`skills/gambiarra-browser/`) teaches all of this to Claude Code and Codex: the rules, which command fits
which job, worked examples, and how to handle a refusal. You can read it in the extension under *Assistants → Skill*. Tests
check that it explains every command and exit code. `skills/gambiarra-browser/evals/` holds behavior cases (a refusal, a
sign-in wall, a page that tries to give orders, …).

---

## Privacy and permissions

- Gambiarra has no account, analytics, or telemetry. Optional update checks contact GitHub, bookmark link checks contact the
  bookmarked sites, and favicons can load from their hosts. Sharing sends links where you choose. Shared group details travel in
  the link's fragment, which the browser does not send to GitHub. See the [privacy policy](docs/privacy.html).
- Feature settings and groups sync with your browser profile. Sessions, the bridge configuration and the appearance stay on
  each computer.
- Permissions that only some features need are asked for when you switch those features on: clipboard for the share
  shortcut, all sites for gestures, bookmarks for the organizer, notifications for the update check, bookmarks, history and search for
  the command center (which reads them only on this computer, when you open it).
- The bridge helper only accepts connections from registered extension IDs. Unpacked builds use a fixed ID.

## Develop

Building from source is for working on Gambiarra, or for the browser bridge. It needs Node 22 or newer (see `.nvmrc`).

### Set up the browser bridge

**Chrome Web Store copy.** From the GitHub checkout, run `make install-cli`, then
`gambiarra install-host --id <store extension id>`. Find the Store ID on `chrome://extensions` with Developer mode enabled.
`make install-host` by itself registers the ID from the GitHub copy's manifest key. The two IDs have separate settings.

```bash
git clone https://github.com/madpin/gambiarra.git
cd gambiarra
make setup        # `make` lists everything; `make status` shows what is set up or out of date
```

This builds the extension and installs it to `~/.local/share/gambiarra/chromium`. It also puts the `gambiarra` command in
`~/.local/bin`, installs the assistant skill for Claude Code and Codex, and registers the bridge helper (`make install-host`).
Load `~/.local/share/gambiarra/chromium` with **Load unpacked** instead of the downloaded folder (`make where` prints the
path; remove the downloaded copy first, they share an ID). To update, pull and run `make update`, which rebuilds and reloads
the extension when the bridge is connected.

**Lean or full build.** Driving pages (scripts, DevTools) needs Chromium's `debugger` permission, which cannot be optional.
`make setup` installs the *full* build; `FULL=0` gives the *lean* one, which asks for less at install and offers every
other capability. The download is the lean build.

### Work on it

```bash
make check        # typecheck, unit tests, build
make e2e          # the extension in a real Chromium via Playwright (npx playwright install chromium first)
make watch        # rebuild on change
make dev-browser  # a separate Chromium profile with the dev build loaded, reloaded on rebuild
make bridge-log   # follow what assistants do
make deploy       # publish the version as a GitHub release, then update your browser (DRY=1: check only)
node docs/screenshots/shoot.mjs   # retake the README screenshots (after a build)
```

The [Chrome Web Store workflow](.github/workflows/chrome-web-store.yml) uploads the tagged store ZIP and submits it for review after `make deploy`. For manual runs, choose `upload-only`, `publish` (upload and submit), or `publish-only` (submit the package already uploaded). Run `make webstore-status` with `CWS_SERVICE_ACCOUNT_FILE` set to check the published and submitted versions.

TypeScript, Preact for the UI, esbuild and Vite to build, Vitest and Playwright to test. The runtime that makes disabled
features free, the bridge's policy, and how to add a feature are in [docs/DESIGN.md](docs/DESIGN.md). Notes for AI
assistants working on the code are in [AGENTS.md](AGENTS.md), and the history is in [CHANGELOG.md](CHANGELOG.md).

Every commit that changes the extension bumps the version and adds a changelog entry. `make hooks` turns on a pre-commit
check for it.

```
src/core/      feature runtime, settings, storage
src/features/  one folder per feature
src/lib/       pure logic, unit tested
src/extract/   page reading (Readability, image ranking), injected only when asked
src/ui/        Preact settings pages and popup
bridge/        native-messaging helper and the `gambiarra` command (Node, no dependencies)
skills/        the assistant skill
scripts/       build, manifest, dev tooling
test/e2e/      Playwright tests, including the one that proves an idle extension costs nothing
```

## Credits and license

The grouping engine and its tests come from [Auto-Group Tabs](https://github.com/madpin/auto-group-tabs), itself a fork of
[loilo/auto-group-tabs](https://github.com/loilo/auto-group-tabs) by Florian Reuschel. Page reading uses Mozilla's
[Readability](https://github.com/mozilla/readability).

MIT licensed. See [LICENSE](LICENSE).
