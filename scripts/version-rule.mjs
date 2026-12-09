/**
 * The rule: a commit that changes what gets built bumps the version, and says what changed under that version
 * in CHANGELOG.md. Pure, so it is unit tested; scripts/check-version.mjs feeds it from git.
 */
/** What a build is made from. Tests and docs are not: changing them does not change the extension. */
export const isBuildInput = file =>
  (/^(src|scripts|bridge|skills)\//.test(file) || /^package(-lock)?\.json$/.test(file)) && !/(^|\/)__tests__\//.test(file)

const parse = v => (/^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? '') ?? []).slice(1).map(Number)
export const isNewer = (a, b) => {
  const [x, y] = [parse(a), parse(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

export function versionProblems({ staged, oldVersion, newVersion, changelog }) {
  const inputs = staged.filter(isBuildInput)
  // Only the version line of package.json changed: that is the bump itself, not a change to bump for
  if (!inputs.some(f => f !== 'package.json' && f !== 'package-lock.json') && newVersion !== oldVersion) return []
  if (!inputs.length) return []
  const problems = []
  if (parse(newVersion).length !== 3) problems.push(`package.json has no valid version (${newVersion})`)
  else if (!isNewer(newVersion, oldVersion))
    problems.push(`This commit changes the extension (${inputs.slice(0, 3).join(', ')}${inputs.length > 3 ? ', …' : ''}) but the version is still ${oldVersion}. Bump it in package.json (npm version <x.y.z> --no-git-tag-version).`)
  if (parse(newVersion).length === 3 && !new RegExp(`^## \\[${newVersion.replaceAll('.', '\\.')}\\]`, 'm').test(changelog ?? ''))
    problems.push(`CHANGELOG.md has no "## [${newVersion}]" section: say what changed in this version.`)
  return problems
}
