/** Builds and packages the lean Chromium distribution. */
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
export const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version

export function buildLeanChromium(directory) {
  execFileSync(process.execPath, ['scripts/build.mjs', 'chromium', `--out=${directory}`], {
    cwd: root,
    env: { ...process.env, GAMBIARRA_FULL: '0' },
    stdio: 'inherit',
  })
  const info = JSON.parse(readFileSync(join(directory, 'build-info.json'), 'utf8'))
  const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'))
  if (info.target !== 'chromium' || info.full !== false || info.test !== false) {
    throw new Error('Expected the lean, non-test Chromium build')
  }
  if (manifest.version !== version) throw new Error(`The build says ${manifest.version}, package.json says ${version}`)
  return manifest
}

export function stripManifestKey({ key, ...manifest }) {
  return manifest
}

export function writeReleaseZip(directory, zip, storeManifest) {
  if (storeManifest) {
    writeFileSync(join(directory, 'manifest.json'), JSON.stringify(stripManifestKey(storeManifest), null, 2))
  }
  rmSync(zip, { force: true })
  execFileSync('zip', ['-qr', zip, '.'], { cwd: directory, stdio: 'inherit' })
}
