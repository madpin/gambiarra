/**
 * Registering the native messaging host with the browsers on this computer: one small JSON file per
 * browser, pointing at a launcher script that runs host.mjs with the absolute path of the node that runs this.
 * (Chrome on macOS does not see your shell's PATH, so `env node` or nvm would not be found.)
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BACKUP_HOST_NAME, EXTENSION_ID, HOST_NAME } from '../scripts/extension-key.mjs'
import { paths } from './paths.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** [name, user data folder] of the Chromium browsers; the host manifest goes in NativeMessagingHosts/ inside it */
export function browsers(platform = process.platform, home = homedir()) {
  const mac = join(home, 'Library', 'Application Support')
  const linux = join(home, '.config')
  if (platform === 'darwin')
    return [
      ['Chrome', join(mac, 'Google', 'Chrome')],
      ['Chromium', join(mac, 'Chromium')],
      ['Edge', join(mac, 'Microsoft Edge')],
      ['Brave', join(mac, 'BraveSoftware', 'Brave-Browser')],
      ['Arc', join(mac, 'Arc', 'User Data')],
    ]
  if (platform === 'linux')
    return [
      ['Chrome', join(linux, 'google-chrome')],
      ['Chromium', join(linux, 'chromium')],
      ['Edge', join(linux, 'microsoft-edge')],
      ['Brave', join(linux, 'BraveSoftware', 'Brave-Browser')],
    ]
  return []
}

export const manifestFile = (dir, name = HOST_NAME) => join(dir, 'NativeMessagingHosts', `${name}.json`)

const descriptions = {
  [HOST_NAME]: 'Gambiarra: lets code assistants on this computer work with your browser',
  [BACKUP_HOST_NAME]: 'Gambiarra: keeps a backup of your settings on this computer, which survives removing the extension',
}

export function hostManifest(launcher, extraIds = [], name = HOST_NAME) {
  return {
    name,
    description: descriptions[name],
    path: launcher,
    type: 'stdio',
    allowed_origins: [EXTENSION_ID, ...extraIds].map(id => `chrome-extension://${id}/`),
  }
}

export function installHost({ extraIds = [], only, nodePath = process.execPath, env = process.env, home = homedir(), platform = process.platform } = {}) {
  const p = paths(env)
  mkdirSync(p.config, { recursive: true, mode: 0o700 })
  // Two hosts: the bridge (assistants), and the backup helper, which is separate so a backup never disturbs the bridge
  const hosts = [[HOST_NAME, p.launcher, 'host.mjs'], [BACKUP_HOST_NAME, p.backupLauncher, 'backup-host.mjs']]
  for (const [, launcher, script] of hosts) {
    writeFileSync(launcher, `#!/bin/sh\n# Written by gambiarra install-host: the browser starts this\nexec "${nodePath}" "${join(root, 'bridge', script)}"\n`)
    chmodSync(launcher, 0o755)
  }

  const done = []
  for (const [name, dir] of browsers(platform, home)) {
    if (only && name.toLowerCase() !== only.toLowerCase()) continue
    if (!existsSync(dir)) continue
    mkdirSync(join(dir, 'NativeMessagingHosts'), { recursive: true })
    for (const [host, launcher] of hosts) writeFileSync(manifestFile(dir, host), JSON.stringify(hostManifest(launcher, extraIds, host), null, 2) + '\n')
    done.push({ name, file: manifestFile(dir) })
  }
  return done
}

export function uninstallHost({ env = process.env, home = homedir(), platform = process.platform } = {}) {
  const removed = []
  for (const [name, dir] of browsers(platform, home)) {
    if (existsSync(manifestFile(dir))) (rmSync(manifestFile(dir)), removed.push(name))
    rmSync(manifestFile(dir, BACKUP_HOST_NAME), { force: true })
  }
  rmSync(paths(env).launcher, { force: true })
  rmSync(paths(env).backupLauncher, { force: true })
  return removed
}

/** What is registered, and whether it still works: for `status` */
export function hostStatus({ env = process.env, home = homedir(), platform = process.platform } = {}) {
  const p = paths(env)
  const result = []
  for (const [name, dir] of browsers(platform, home)) {
    const file = manifestFile(dir)
    if (!existsSync(file)) continue
    const problems = []
    let manifest
    try {
      manifest = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      problems.push('unreadable')
    }
    if (manifest) {
      if (!manifest.allowed_origins?.includes(`chrome-extension://${EXTENSION_ID}/`)) problems.push('does not name this extension')
      if (!existsSync(manifest.path)) problems.push('launcher missing')
      else {
        const node = /exec "([^"]+)" "([^"]+)"/.exec(readFileSync(manifest.path, 'utf8'))
        if (!node) problems.push('launcher not ours')
        else if (!existsSync(node[1])) problems.push(`node is gone (${node[1]})`)
        else if (!existsSync(node[2])) problems.push('host.mjs is gone (moved checkout?)')
      }
    }
    result.push({ name, file, problems })
  }
  return result
}

/** The first design: a token in bridge.json and a server to start. Stop it and remove what it left. */
export function removeLegacy({ env = process.env } = {}) {
  const p = paths(env)
  const notes = []
  const pidFile = p.legacy[1]
  if (existsSync(pidFile)) {
    try {
      process.kill(Number(readFileSync(pidFile, 'utf8')), 'SIGTERM')
      notes.push('stopped the old broker')
    } catch {}
  }
  for (const file of p.legacy) if (existsSync(file)) (rmSync(file), notes.push(`removed ${file}`))
  return notes
}
