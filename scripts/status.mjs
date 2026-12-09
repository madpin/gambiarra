/**
 * `make status`: is everything set up, and what is out of date? Every problem names the make target that fixes it.
 *   node scripts/status.mjs [--strict]     (--strict: exit 1 if anything is wrong, for scripts)
 * Environment: USER_DIR, BIN_DIR (from the Makefile), NO_COLOR.
 */
import { execSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { ask } from '../bridge/client.mjs'
import { hostStatus } from '../bridge/install.mjs'
import { paths } from '../bridge/paths.mjs'
import { sourceHash } from './source-hash.mjs'

const root = resolve(import.meta.dirname, '..')
const userDir = process.env.USER_DIR || join(homedir(), '.local/share/gambiarra/chromium')
const binDir = process.env.BIN_DIR || join(homedir(), '.local/bin')
const color = process.stdout.isTTY && !process.env.NO_COLOR
const c = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s)
const [bold, dim, green, red, yellow, cyan] = [s => c(1, s), s => c(2, s), s => c(32, s), s => c(31, s), s => c(33, s), s => c(36, s)]

let problems = 0
const section = title => console.log(`\n${bold(title)}`)
const line = (mark, label, detail = '', fix = '') => {
  const icon = { ok: green('✓'), warn: yellow('!'), bad: red('✗'), info: dim('·') }[mark]
  if (mark === 'bad' || mark === 'warn') problems++
  console.log(`  ${icon} ${label.padEnd(26)} ${detail}${fix ? `  ${dim('→')} ${cyan(fix)}` : ''}`)
}
const git = cmd => {
  try {
    return execSync(`git ${cmd}`, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}
const read = file => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {}
}
const ago = iso => {
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000)
  return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`
}

console.log(`${bold('Gambiarra')} ${dim(root)}`)

section('Source')
const wantNode = readFileSync(join(root, '.nvmrc'), 'utf8').trim().split('.')[0]
const haveNode = process.versions.node.split('.')[0]
line(Number(haveNode) >= Number(wantNode) ? 'ok' : 'bad', 'Node', `${process.versions.node} (needs ${wantNode}+)`, Number(haveNode) >= Number(wantNode) ? '' : 'nvm install')
line(existsSync(join(root, 'node_modules')) ? 'ok' : 'bad', 'Dependencies', existsSync(join(root, 'node_modules')) ? 'installed' : 'missing', existsSync(join(root, 'node_modules')) ? '' : 'make install')
const head = git('rev-parse HEAD')
const changed = git('status --porcelain -- src scripts bridge skills package.json').split('\n').filter(Boolean).length
line('info', 'Git', head ? `${git('rev-parse --abbrev-ref HEAD')} @ ${head.slice(0, 7)}${changed ? `, ${changed} changed file${changed > 1 ? 's' : ''}` : ', clean'}` : 'not a git checkout')

section('Extension')
const dev = read(join(root, 'dist/chromium/build-info.json'))
line(dev ? 'ok' : 'info', 'Developer build', dev ? `dist/chromium, built ${ago(dev.builtAt)}${dev.test ? ' (test build)' : dev.full ? ' (full)' : ''}` : 'none yet', dev ? '' : 'make build')
const installed = read(join(userDir, 'build-info.json'))
if (!installed) {
  line('bad', 'Installed copy', existsSync(userDir) ? 'built before stamps existed' : `not installed (${userDir})`, 'make install-user')
} else {
  const behind = installed.commit && head ? Number(git(`rev-list --count ${installed.commit}..HEAD`) || 0) : 0
  const current = installed.source === sourceHash(root)
  const what = `${userDir.replace(homedir(), '~')}, ${installed.full ? 'full' : 'lean'} build, ${ago(installed.builtAt)}`
  if (current) line('ok', 'Installed copy', `${what}, matches your source`)
  else line('warn', 'Installed copy', `${what}; your source has changed since${behind > 0 ? ` (${behind} newer commit${behind > 1 ? 's' : ''})` : ''}`, 'make update')
  if (!installed.full) line('info', 'Page access', 'not in this build: ext.eval, screenshots and clicking need the full build', 'make install-user')
}

section('Assistants')
const cliPath = join(binDir, 'gambiarra')
let cliOk = false
try {
  cliOk = lstatSync(cliPath).isSymbolicLink() && realpathSync(cliPath) === realpathSync(join(root, 'bridge/cli.mjs'))
} catch {}
const onPath = (process.env.PATH || '').split(':').includes(binDir)
line(cliOk ? (onPath ? 'ok' : 'warn') : 'bad', 'gambiarra command', cliOk ? (onPath ? `${cliPath.replace(homedir(), '~')}` : `linked, but ${binDir} is not on your PATH`) : 'not installed', cliOk ? (onPath ? '' : 'add it to PATH') : 'make install-cli')
for (const [name, dir] of [['Claude Code', '.claude'], ['Codex', '.codex']]) {
  const target = join(homedir(), dir, 'skills', 'gambiarra-browser')
  let state = 'missing'
  try {
    const st = lstatSync(target)
    state = st.isSymbolicLink() ? (realpathSync(target) === realpathSync(join(root, 'skills/gambiarra-browser')) ? 'linked' : 'other') : 'copy'
  } catch {}
  if (!existsSync(join(homedir(), dir))) line('info', `${name} skill`, `${name} not installed here`)
  else line(state === 'linked' ? 'ok' : state === 'copy' ? 'warn' : 'bad', `${name} skill`, state === 'linked' ? 'linked' : state === 'copy' ? 'a copy (may be out of date)' : 'not installed', state === 'linked' ? '' : state === 'copy' ? 'make skills-copy' : 'make skills')
}

section('Browser bridge')
const p = paths()
const registered = hostStatus()
if (!registered.length) line('bad', 'Helper', 'not installed: your browser cannot start it', 'make install-host')
for (const h of registered) {
  line(h.problems.length ? 'bad' : 'ok', `Helper (${h.name})`, h.problems.length ? h.problems.join(', ') : 'registered', h.problems.length ? 'make install-host' : '')
}
const legacy = p.legacy.filter(f => existsSync(f))
if (legacy.length) line('warn', 'Old setup', 'a token file from the first design is still there', 'make install-host')
const answer = await ask(p.socket, { op: 'status' }, 1500).catch(() => undefined)
line(answer?.connected ? 'ok' : 'info', 'Browser', answer?.connected ? 'connected: assistants can reach it' : 'not connected (the bridge is off in Gambiarra, or the browser is closed)', answer?.connected ? '' : 'settings > Browser bridge')
if (existsSync(p.logFile)) {
  const lines = readFileSync(p.logFile, 'utf8').split('\n').filter(Boolean)
  const last = (() => { try { return JSON.parse(lines.at(-1)) } catch {} })()
  line('info', 'Audit log', `${lines.length} call${lines.length === 1 ? '' : 's'}${last ? `, last ${ago(last.time)}: ${last.client} ${last.path} (${last.outcome})` : ''}`, 'make bridge-log')
} else line('info', 'Audit log', 'empty: no assistant has called yet')

console.log(`\n${problems ? yellow(`${problems} thing${problems > 1 ? 's' : ''} to look at.`) : green('All good.')} ${dim('make help lists everything.')}\n`)
if (process.argv.includes('--strict') && problems) process.exit(1)
