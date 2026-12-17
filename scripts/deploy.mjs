/**
 * Publishes the current version to GitHub with `make deploy`. Set DRY=1 to check and package only.
 *
 * Checks for a clean, up-to-date main, a changelog entry, a new tag and release, and a public npm lockfile.
 * Runs `make check`, then packages the lean, non-test Chromium build through release-zip.mjs.
 * Pushes main and the version tag, creates the release with its notes and ZIP, then updates the installed copy if present.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { buildLeanChromium, version, writeReleaseZip } from './release-zip.mjs'

const root = resolve(import.meta.dirname, '..')
const dry = process.argv.includes('--dry-run')
const color = process.stderr.isTTY && !process.env.NO_COLOR
const paint = (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text)
const step = text => console.log(`${paint(36, '▸')} ${paint(1, text)}`)
const ok = text => console.log(`${paint(32, '✓')} ${text}`)
const fail = text => {
  console.error(`${paint(31, '✗')} ${text}`)
  process.exit(1)
}

const run = (cmd, args, options = {}) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options }).trim()
const tryRun = (cmd, args) => {
  try {
    return run(cmd, args)
  } catch {
    return undefined
  }
}
const show = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit' })

const tag = `v${version}`
const zip = join(root, 'dist', 'gambiarra-chromium.zip')

step(`${dry ? 'Checking' : 'Deploying'} Gambiarra ${version}`)

// Tools and where to publish
if (!tryRun('gh', ['auth', 'status'])) fail('The GitHub CLI is missing or not signed in: gh auth login')
const remote = tryRun('git', ['remote', 'get-url', 'origin']) ?? fail('No "origin" remote to push to')
const repo = tryRun('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']) ?? fail(`Cannot find the GitHub repository of ${remote}`)

// The tree
const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
if (branch !== 'main') fail(`On "${branch}": deploy from main`)
const dirty = run('git', ['status', '--porcelain'])
if (dirty) fail(`Uncommitted changes: commit them first\n${dirty}`)
run('git', ['fetch', '--quiet', 'origin'])
const behind = tryRun('git', ['rev-list', '--count', 'HEAD..origin/main'])
if (behind && behind !== '0') fail(`main is ${behind} commit(s) behind origin/main: pull first`)
ok(`main is clean (${repo})`)

// The version
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
const section = new RegExp(`^## \\[${version.replace(/\./g, '\\.')}\\][^\\n]*\\n([\\s\\S]*?)(?=^## \\[|(?![\\s\\S]))`, 'm').exec(changelog)
if (!section || !section[1].trim()) fail(`CHANGELOG.md has no "## [${version}]" section: bump the version and say what changed`)
if (tryRun('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`])) fail(`The tag ${tag} exists already: bump the version (npm version x.y.z --no-git-tag-version)`)
if (tryRun('git', ['ls-remote', '--exit-code', '--tags', 'origin', `refs/tags/${tag}`])) fail(`The tag ${tag} is on GitHub already: bump the version`)
if (tryRun('gh', ['release', 'view', tag, '--repo', repo])) fail(`A release ${tag} exists already`)
ok(`${tag} is new, and CHANGELOG.md says what changed`)

// Nothing private in what is published
const lock = readFileSync(join(root, 'package-lock.json'), 'utf8')
const registries = [...new Set([...lock.matchAll(/"resolved": "(https?:\/\/[^/"]+)/g)].map(m => m[1]))]
const foreign = registries.filter(r => r !== 'https://registry.npmjs.org')
if (foreign.length) fail(`package-lock.json resolves from ${foreign.join(', ')}: point it at https://registry.npmjs.org before publishing`)
ok('The lockfile uses the public npm registry only')

// Tests and the zip
step('make check')
show('make', ['check'])
step('Building the release zip (lean)')
const build = join(root, 'dist', 'chromium')
buildLeanChromium(build)
writeReleaseZip(build, zip)
ok(`dist/gambiarra-chromium.zip (${Math.round(readFileSync(zip).length / 1024)} KB)`)

const notes = `## Install

**Download \`gambiarra-chromium.zip\` below** (under Assets), then:

1. Unzip it into a folder you will keep. The browser loads the extension from there.
2. Open \`chrome://extensions\` (Edge: \`edge://extensions\`, Brave: \`brave://extensions\`) and turn on **Developer mode**.
3. Click **Load unpacked** and pick the unzipped folder.

**Updating** from an earlier version: unzip over the same folder and press reload on Gambiarra's card. Your settings stay. Switch on *Tell me about new versions* (What's new page) to get a notification when the next one is out.

Everything works from the download except the browser bridge for code assistants, which needs a helper installed from source ([setup](https://github.com/${repo}#set-up-the-browser-bridge)).

## What's new in ${version}

${section[1].trim().replace(/^### /gm, '#### ')}
`

if (dry) {
  console.log(`\n${paint(2, '--- release notes ---')}\n${notes}${paint(2, '---------------------')}`)
  ok(`Dry run: everything is ready. \`make deploy\` pushes main, tags ${tag}, publishes the release and updates your browser's copy.`)
  process.exit(0)
}

step('Publishing')
show('git', ['push', 'origin', 'main'])
run('git', ['tag', '-a', tag, '-m', `Gambiarra ${version}`])
show('git', ['push', 'origin', tag])
const notesFile = join(tmpdir(), `gambiarra-${tag}-notes.md`)
writeFileSync(notesFile, notes)
const url = run('gh', ['release', 'create', tag, zip, '--repo', repo, '--verify-tag', '--title', `Gambiarra ${version}`, '--notes-file', notesFile])
rmSync(notesFile, { force: true })
ok(`Released: ${url}`)
ok(`Chrome Web Store upload runs in GitHub Actions: https://github.com/${repo}/actions/workflows/chrome-web-store.yml`)

// Your own browser: the installed copy (built from source, full by default) is separate from the zip. Rebuild and reload
// it, as after any change, if it is installed here.
const installed = join(process.env.USER_DIR || join(homedir(), '.local/share/gambiarra/chromium'), 'manifest.json')
if (existsSync(installed)) {
  step('Updating the copy in your browser')
  show('make', ['update'])
} else ok('No installed copy on this computer to update (make setup installs one)')
