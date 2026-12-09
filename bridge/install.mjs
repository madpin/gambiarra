/**
 * Registering the native messaging host with the browsers on this computer: one small JSON file per
 * browser, pointing at a launcher script that runs host.mjs with the absolute path of the node that runs this.
 * (Chrome on macOS does not see your shell's PATH, so `env node` or nvm would not be found.)
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXTENSION_ID, HOST_NAME } from '../scripts/extension-key.mjs'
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

export const manifestFile = dir => join(dir, 'NativeMessagingHosts', `${HOST_NAME}.json`)

export function hostManifest(launcher, extraIds = []) {
  return {
    name: HOST_NAME,
    description: 'Gambiarra: lets code assistants on this computer work with your browser',
    path: launcher,
    type: 'stdio',
    allowed_origins: [EXTENSION_ID, ...extraIds].map(id => `chrome-extension://${id}/`),
  }
}

export function installHost({ extraIds = [], only, nodePath = process.execPath, env = process.env, home = homedir(), platform = process.platform } = {}) {
  const p = paths(env)
  mkdirSync(p.config, { recursive: true, mode: 0o700 })
  writeFileSync(p.launcher, `#!/bin/sh\n# Written by gambiarra install-host: the browser starts this\nexec "${nodePath}" "${join(root, 'bridge', 'host.mjs')}"\n`)
  chmodSync(p.launcher, 0o755)

  const done = []
  for (const [name, dir] of browsers(platform, home)) {
    if (only && name.toLowerCase() !== only.toLowerCase()) continue
    if (!existsSync(dir)) continue
    mkdirSync(join(dir, 'NativeMessagingHosts'), { recursive: true })
    writeFileSync(manifestFile(dir), JSON.stringify(hostManifest(p.launcher, extraIds), null, 2) + '\n')
    done.push({ name, file: manifestFile(dir) })
  }
  return done
}

export function uninstallHost({ env = process.env, home = homedir(), platform = process.platform } = {}) {
  const removed = []
  for (const [name, dir] of browsers(platform, home)) {
    if (existsSync(manifestFile(dir))) (rmSync(manifestFile(dir)), removed.push(name))
  }
  rmSync(paths(env).launcher, { force: true })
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
