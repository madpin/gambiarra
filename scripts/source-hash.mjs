/** A fingerprint of everything a build is made from, so "is the installed copy current?" does not depend on git state */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const INPUTS = ['src', 'scripts', 'bridge', 'skills', 'package.json', 'package-lock.json']
const SKIP = new Set(['__tests__', 'node_modules', 'dist', 'evals']) // evals: the skill's eval cases and their results, not part of a build

function* files(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name)) continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* files(path)
    else yield path
  }
}

export function sourceHash(root) {
  const hash = createHash('sha1')
  for (const input of INPUTS) {
    const path = join(root, input)
    for (const file of statSync(path).isDirectory() ? files(path) : [path]) {
      hash.update(relative(root, file)).update(readFileSync(file))
    }
  }
  return hash.digest('hex').slice(0, 12)
}
