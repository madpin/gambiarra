# Commands, calls and capabilities

Back to [the skill](../SKILL.md).

If `gambiarra` is not found, ask the user to run `make install-cli` in the Gambiarra folder.

## Every command

`gambiarra describe` prints this list from the command line itself (`--json` for data); this table is a summary. Effect: read looks only, change loses nothing, destructive needs a yes (`--ask`, or `--confirm` after asking).

| Command | Effect | Capability |
| --- | --- | --- |
| `gambiarra status` | read | none |
| `gambiarra capabilities [--json]` | read | none |
| `gambiarra describe [command or api] [--json]` | read | none |
| `gambiarra log [-n N] [-f]` | read | none (the audit log on this computer) |
| `gambiarra tabs [--search TEXT] [--window current or ID]` | read | Tabs and windows |
| `gambiarra find TEXT [--limit N]` | read | any of Tabs, Bookmarks, History (the others are skipped) |
| `gambiarra content [tab] [--format text] [--max N] [--section H] [--offset N]` | read | Read page content |
| `gambiarra images [tab]`, `gambiarra snapshot [tab]` | read | Read page content |
| `gambiarra content --url URL` (also `images --url`, `snapshot --url`) | read | Read page content and Tabs and windows |
| `gambiarra data [tab]` | read | Read page content |
| `gambiarra data --url URL` | read | Read page content and Tabs and windows |
| `gambiarra selection [tab]` | read | Read page content |
| `gambiarra screenshot [tab] [-o FILE]` | read | Tabs and windows, and Read page content (or Read and drive pages) |
| `gambiarra wait-signin TAB [--timeout S]` | read | Tabs and windows |
| `gambiarra api list` | read | Read page content |
| `gambiarra api NAME key=value` | read | Read page content and Tabs and windows |
| `gambiarra api try TAB --def DEF` | read | Read page content and Tabs and windows |
| `gambiarra api try --url URL --def DEF` | read | Read page content and Tabs and windows |
| `gambiarra api save DEF`, `gambiarra api delete NAME` | change | Read page content |
| `gambiarra api discover TAB [--seconds N]` | change (reloads the page) | Read and drive pages (full build) |
| `gambiarra api fetch TAB URL` | read | Read and drive pages (full build) |
| `gambiarra inbox [--limit N]` | read | Things you send to assistants |
| `gambiarra inbox --take`, `gambiarra inbox done ID` | change | Things you send to assistants |
| `gambiarra ask "QUESTION" [--choices "A,B"]` | read | Ask you in the browser |
| `gambiarra recipes` | read | Run your recipes |
| `gambiarra recipe NAME --dry-run` | read | Run your recipes |
| `gambiarra recipe NAME [--ask or --confirm]` | destructive when it closes tabs | Run your recipes |
| `gambiarra bookmarks report [--links]`, `gambiarra bookmarks removed`, `gambiarra bookmarks sort` | read | Bookmarks and reading list |
| `gambiarra bookmarks sort --apply`, `gambiarra bookmarks restore KEY` | change | Bookmarks and reading list |
| `gambiarra bookmarks remove ID`, `gambiarra bookmarks remove-empty ID` | destructive | Bookmarks and reading list |
| `gambiarra call API '[args]'` | depends on the API | the capability of its namespace (table below) |

Every command that talks to the browser takes `--client NAME` and `--json`; with `--json` a failure is printed as JSON on stdout too.

## Calling

```bash
gambiarra call <chrome.api.path> '[json, args, array]' --client claude [--confirm | --ask] [--timeout 30]
```

- The path is the `chrome.` API without the prefix: `tabs.query`, `bookmarks.getTree`, `windows.getAll`.
- Arguments are one JSON array, in the order of the API's parameters. Omit it for no arguments. Callbacks are not needed: results are promises.
- The result is printed as JSON. Errors go to stderr and the exit code is not 0.
- Use `--client claude` (or `codex`, …), or `export GAMBIARRA_CLIENT=claude` once.

```bash
gambiarra call tabs.query '[{"currentWindow":true}]' --client claude
gambiarra call tabs.query '[{"active":true,"lastFocusedWindow":true}]' --client claude
gambiarra call tabs.create '[{"url":"https://example.com"}]' --client claude
gambiarra call tabs.update '[123,{"active":true}]' --client claude
gambiarra call tabGroups.query '[{}]' --client claude
gambiarra call tabs.group '[{"tabIds":[1,2,3]}]' --client claude
gambiarra call bookmarks.search '["recipe"]' --client claude
gambiarra call history.search '[{"text":"invoice","maxResults":20}]' --client claude
gambiarra call tabs.remove '[123]' --client claude          # [needs-confirm]: ask first, then add --confirm
```

## For agents with their own approvals

`gambiarra describe --json` lists every command with its effect (`read`, `change`, `destructive`), the capability it needs and the exit codes; `gambiarra describe <api>` says how one `call` is classified (`gambiarra describe tabs.remove` → destructive). Use it to decide what to run without asking and what to ask about. With `--json`, a failure is also printed as `{"ok":false,"code":"needs-confirm","error":"…"}` on stdout. Identify yourself once with `export GAMBIARRA_CLIENT=<your name>` instead of `--client` on every call.

## What you may do: `capabilities`

```bash
gambiarra capabilities --client claude          # which capabilities are on for you, and which are not
gambiarra capabilities --json --client claude   # {client, capabilities:[{id,title,on}], limitedByRule, confirmInBrowser?, recipes?}
```

Needs no capability. Run it once before planning instead of trying and failing. The user can keep each assistant (by its `--client` name) to some of what they ticked: then `limitedByRule` is true and a refusal says "The user limited <you> to …" (`[capability-off]`, exit 6). Ask the user to allow it for you; never switch to another client name to get around a limit.

## Tabs you open

- Tabs you open (`tabs.create`, `tabs.duplicate`, `windows.create` with a url, `--url --keep`, a sign-in page `--url` left open) are remembered as yours, under your `--client` name, until they close. By default they go into a grey tab group called "Assistant" in their window (the user can switch that off; Auto-group may move one into the user's own group).
- You may close tabs **you** opened with `tabs.remove` without `--confirm`: `gambiarra call tabs.remove '[123,124]' --client claude`. Close them when you are done with them. If even one of the ids is a tab the user opened, or one opened under another client name, the call needs a yes again (`[needs-confirm]`). Always use the same `--client` name, or it will not count as yours.
- Do not put the user's own tabs into the "Assistant" group, and do not rename it.

## Capabilities and the APIs they unlock

| Capability | APIs |
| --- | --- |
| Tabs and windows | `gambiarra tabs`, `gambiarra wait-signin` (`ext.waitSignin`), the open tabs in `gambiarra find`; `tabs`, `windows`, `tabGroups`, `webNavigation` |
| Read page content | `gambiarra content`, `gambiarra images`, `gambiarra snapshot`, `gambiarra selection`, `gambiarra data`, `gambiarra api list/try/save/delete` (`ext.content`, `ext.images`, `ext.snapshot`, `ext.selection`, `ext.data`, `ext.pageApis`, `ext.pageApiSave`, `ext.pageApiDelete`); with "Tabs and windows" too, the same for an address with `--url` (`ext.visit`), running and trying a page API (`gambiarra api NAME`, `gambiarra api try`: `ext.pageApi`, `ext.pageApiTry`) and `gambiarra screenshot` (`tabs.captureVisibleTab`) |
| Read and drive pages | `ext.eval`, `ext.screenshot`, `ext.cdp`: click, type, run scripts; `gambiarra api discover`, `gambiarra api fetch` (`ext.apiDiscover`, `ext.pageFetch`) (needs the "full" build of the extension) |
| Bookmarks and reading list | `gambiarra bookmarks report/remove/remove-empty/removed/restore/sort` (`ext.bookmarksReport`, `ext.bookmarksRemove`, `ext.bookmarksRemoveEmptyFolders`, `ext.bookmarksRemoved`, `ext.bookmarksRestore`, `ext.bookmarksSort`), the bookmarks in `gambiarra find`; `bookmarks`, `readingList` |
| History and recent tabs | `history`, `topSites`, `sessions` |
| Cookies | `cookies` |
| Downloads | `downloads` |
| System information | `system.cpu`, `system.memory`, `system.display`, `system.storage`, `power`, `idle` |
| Manage extensions | `management` |
| Clear browsing data | `browsingData` |
| Browser settings | `privacy`, `proxy`, `contentSettings` |
| Search, notifications, favicons | `search`, `notifications`, `ext.favicon` |
| Gambiarra settings | `ext.configGet`, `ext.configSet`, `ext.groupsUpsert`, `ext.groupsSet` (see [config and groups](config-and-groups.md)) |
| Run your recipes | `gambiarra recipes`, `gambiarra recipe <name>`, `gambiarra recipe <name> --dry-run` (`ext.recipes`, `ext.recipeRun`, `ext.recipePlan`) |
| Ask you in the browser | `gambiarra ask` (`ext.ask`) |
| Things you send to assistants | `gambiarra inbox`, `gambiarra inbox --take`, `gambiarra inbox done ID` (`ext.inbox`, `ext.inboxDone`) |

Always available: `ext.ping` (returns `"pong"`), `ext.reload` (reloads the extension) and `ext.capabilities` (`gambiarra capabilities`).
Anything else (for example `storage`, `permissions`, `runtime`) is refused with `[unknown-api]`, by design.

## Tips

- List before you act: `tabs.query` first, then use the ids it returned.
- `tabs.query` returns `url` and `title` for each tab. A grouped tab has `groupId` (≠ -1); `tabGroups.query` gives the group titles and colors.
- `tabs.captureVisibleTab` needs "Read page content" or "Read and drive pages"; without them it is refused.
- Do not poll in a loop. One call, one answer. `wait-signin` is the one command that waits for the user, and it does the waiting itself.
- If a call times out, run `gambiarra status` before retrying.
- To see what has been done recently: `gambiarra log -n 20`.
