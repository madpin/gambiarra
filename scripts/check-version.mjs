/** Pre-commit: refuse a commit that changes the extension without a new version and a changelog entry for it. */
import { execFileSync } from 'node:child_process'
import { versionProblems } from './version-rule.mjs'

const git = (...args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return ''
  }
}
const staged = git('diff', '--cached', '--name-only', '--diff-filter=ACMRD').split('\n').filter(Boolean)
const versionOf = text => {
  try {
    return JSON.parse(text).version
  } catch {
    return undefined
  }
}
const problems = versionProblems({
  staged,
  oldVersion: versionOf(git('show', 'HEAD:package.json')) ?? '0.0.0',
  newVersion: versionOf(git('show', ':package.json')),
  changelog: git('show', ':CHANGELOG.md'),
})
if (problems.length) {
  console.error('\nVersion check failed:\n' + problems.map(p => `  - ${p}`).join('\n') + '\n')
  process.exit(1)
}
