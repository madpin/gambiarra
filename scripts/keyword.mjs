#!/usr/bin/env node
/**
 * The address bar keyword of the copy you install (`make update`): Chrome reads it from the manifest only, so it is
 * chosen at build time. Kept in ~/.config/gambiarra/keyword (see bridge/paths.mjs); the release zip always uses `g`.
 *
 *   node scripts/keyword.mjs            prints the keyword to build with
 *   node scripts/keyword.mjs set gg     keeps gg for the next builds
 *   node scripts/keyword.mjs reset      back to g
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { paths } from '../bridge/paths.mjs'

export const DEFAULT_KEYWORD = 'g'
export const isKeyword = value => typeof value === 'string' && /^[^\s]{1,20}$/.test(value)
const file = () => join(paths().config, 'keyword')

export function configuredKeyword() {
  try {
    const k = readFileSync(file(), 'utf8').trim()
    return isKeyword(k) ? k : DEFAULT_KEYWORD
  } catch {
    return DEFAULT_KEYWORD
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [command, value] = process.argv.slice(2)
  if (command === 'set') {
    if (!isKeyword(value)) {
      console.error('A keyword is one word of 1 to 20 characters, without spaces: make keyword K=gg')
      process.exit(1)
    }
    mkdirSync(paths().config, { recursive: true })
    writeFileSync(file(), `${value}\n`)
    console.log(value)
  } else if (command === 'reset') {
    rmSync(file(), { force: true })
    console.log(DEFAULT_KEYWORD)
  } else console.log(configuredKeyword())
}
