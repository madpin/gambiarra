# AGENTS.md

Guidance for AI assistants working on this repository. The user is both its developer and its daily user.
For the why behind the architecture read [docs/DESIGN.md](docs/DESIGN.md); for what the product does, [README.md](README.md).

## What this is

Gambiarra: a Manifest V3 browser extension (Chromium first; a Gecko build is produced but untested) made of small
features, plus a bridge that lets code assistants drive the user's real browser. TypeScript, Preact for the UI, esbuild/Vite
for the build, Vitest for unit tests, Playwright for end-to-end tests. Node version in `.nvmrc`.

## The rules that matter most

1. **A disabled feature costs nothing.** No listeners, alarms, timers, content scripts or open ports while it is off. The
   mechanism is in `src/core/runtime.ts` and is subtle (listeners must be registered synchronously at worker start, then trimmed
   once settings load). Read "The one rule" in DESIGN.md before touching `src/core/` or any `src/features/*/index.ts`.
   The one deliberate exception is the bridge, which keeps the worker awake while on and shows an `ON`/`OFF` badge.
2. **Every commit that changes the extension bumps the version.** Bump `package.json` (`npm version <x.y.z> --no-git-tag-version`;
   the manifest reads it) and add a `## [x.y.z] - date` section to `CHANGELOG.md` saying what changed. "Changes the extension"
   means a change to `src/`, `scripts/`, `bridge/`, `skills/`, `package.json` or the lockfile, excluding `__tests__/`.
   Docs-only and test-only commits need no bump. The rule lives in `scripts/version-rule.mjs`; `make hooks` enables the
   pre-commit check that enforces it (run it once per clone).
3. **Finish a task with `make update`.** It rebuilds the installed copy in `~/.local/share/gambiarra/chromium` (the one the user
   loads in their daily browser) and reloads it through the bridge if connected. Then say so, and tell the user to reload on
   `chrome://extensions` if the bridge was not connected.
4. **Never load or point the user at `dist/chromium` for daily use.** It is the developer build, wiped by every build and by `make e2e`.
5. **The extension ID is fixed** (manifest `key`, `scripts/extension-key.mjs`), because the native-messaging helper's
   `allowed_origins` needs it. Never change the key: it changes every user's extension ID and empties their settings. A copy
   installed before the key existed gets a new ID and empty storage when first reloaded with it; export groups first.
6. **Bridge policy is deny by default** (`src/lib/bridge.ts`). Do not widen what assistants can call, expose raw `debugger.*`,
   or let page tools act on `chrome-extension:`, `chrome:` or `file:` tabs. See "Policy" in DESIGN.md.

## Commands

Run `make` for the full list and `make status` for what is set up or out of date. The ones you need:

| Command | Does |
| --- | --- |
| `make store` | Build the Chrome Web Store upload ZIP and regenerate the listing images. |
| `make webstore-status` | Check the published and submitted store versions using `CWS_SERVICE_ACCOUNT_FILE`. |
| [Chrome Web Store workflow](.github/workflows/chrome-web-store.yml) | Upload and submit the tagged store package after `make deploy`, or run manually with `upload-only`, `publish` (upload and submit), or `publish-only` (submit the existing upload). |
| `make check` | Typecheck, unit tests, build. Run before committing. |
| `make test` / `make typecheck` | Vitest / `tsc --noEmit`. |
| `make e2e` | Real Chromium via Playwright (needs `npx playwright install chromium`). Wipes `dist/chromium`. |
| `make e2e-full` | Same for the full build (page access, and that assistants cannot reach the extension). |
| `make watch`, `make dev-browser` | Rebuild on change; a separate Chromium profile with the dev build loaded. |
| `make update` | Rebuild and reload the user's installed copy (see rule 3). |
| `make keyword K=gg` | The address bar keyword of the installed copy (default `g`); takes effect on the next `make update`. |
| `make install-host` | One-time: register the native-messaging helper. The user does this, not you. |
| `make bridge-log` | Follow the audit log of assistant calls. |

The Makefile works with macOS's make 3.81: avoid GNU-make-only features.

## Layout

| Path | Contents |
| --- | --- |
| `src/background.ts` | Service worker entry; registers every feature. |
| `src/core/` | `runtime.ts` (feature lifecycle), `settings.ts` (defaults and normalization), `store.ts`. |
| `src/features/<name>/` | One folder per feature, exporting a `Feature` (`listen`, `activate`, `turnedOn`, `changed`, `deactivate`). |
| `src/lib/` | Pure, browser-free logic, with unit tests in `src/lib/__tests__/`. Put anything testable here. |
| `src/ui/` | Preact settings pages and popup, built from the kit in `kit.tsx`. Routes in `route.ts`. |
| `src/extract/` | Page reading (Readability, image ranking), injected on demand as its own bundle. |
| `bridge/` | Native-messaging helper (`host.mjs`), the `gambiarra` CLI, installer, audit log. |
| `skills/gambiarra-browser/` | The skill taught to Claude Code and Codex; also shown in the Assistants page. |
| `scripts/` | Build, manifest, icons, version rule, status, dev tooling. |
| `test/e2e/` | Playwright tests; `idle.test.ts` guards rule 1. |

## Conventions

- Plain TypeScript in the worker: no heavy dependencies, hand-validated storage (no zod), no framework. Preact only in UI code.
- Listeners as narrow as the API allows; query the browser on demand instead of mirroring its state; use alarms, not
  `setTimeout`, for anything past ~20 s. Short-lived state goes in `storage.session`.
- Storage: feature settings and group configs (`settings`, `g:<id>`, `groupOrder`) are in `storage.sync`. Per-computer state
  (bridge capabilities, appearance) is in `storage.local`. Never put non-feature keys inside `settings`.
- Permissions: say why in `scripts/manifest.mjs`; prefer optional permissions requested in the click handler that enables the feature.
- UI: build pages from `src/ui/kit.tsx`; colors are tokens in `src/lib/themes.ts`, and a test checks WCAG AA contrast for every
  theme/accent pair, so keep that test passing when adding one. Shortcuts are shown the macOS way (`src/lib/keys.ts`).
- Group files exported by the original Auto-Group Tabs must keep importing unchanged.
- Add a unit test for logic in `src/lib`; add an e2e test for behavior that needs a browser.

## Adding a feature

Follow "Adding a feature" in DESIGN.md: settings and defaults in `src/core/settings.ts`, a `Feature` in
`src/features/<name>/index.ts` that only calls `api.on(...)` in `listen`, register it in `src/background.ts`, add its card in
`src/ui/features.ts`, then add tests, a README table row, and a version bump with changelog entry.

## Before you say you are done

`make check` passes, the version is bumped with a changelog entry (if the extension changed), docs are updated if behavior or
architecture changed, and `make update` has been run.
