import { describe, expect, it } from 'vitest'
import { isBuildInput, isNewer, versionProblems } from '../version-rule.mjs'

const log = v => `# Changelog\n\n## [Unreleased]\n\n## [${v}] - 2026-12-04\n`

describe('isBuildInput', () => {
  it('is what the extension is built from, not tests or docs', () => {
    for (const f of ['src/ui/popup.tsx', 'bridge/host.mjs', 'scripts/build.mjs', 'skills/gambiarra-browser/SKILL.md', 'package.json']) expect(isBuildInput(f), f).toBe(true)
    for (const f of ['README.md', 'CHANGELOG.md', 'docs/DESIGN.md', 'test/e2e/ui.test.ts', 'src/lib/__tests__/keys.test.ts', 'bridge/__tests__/host.test.mjs', 'Makefile']) expect(isBuildInput(f), f).toBe(false)
  })
})

describe('isNewer', () => {
  it('compares versions as numbers', () => {
    expect(isNewer('0.2.0', '0.1.9')).toBe(true)
    expect(isNewer('0.10.0', '0.9.0')).toBe(true)
    expect(isNewer('0.1.0', '0.1.0')).toBe(false)
    expect(isNewer('0.1.0', '0.2.0')).toBe(false)
  })
})

describe('versionProblems', () => {
  const base = { staged: ['src/ui/popup.tsx'], oldVersion: '0.2.0', newVersion: '0.2.0', changelog: log('0.2.0') }
  it('refuses a change to the extension without a new version', () => {
    expect(versionProblems(base)[0]).toContain('still 0.2.0')
  })
  it('accepts a bump with its changelog entry', () => {
    expect(versionProblems({ ...base, staged: ['src/ui/popup.tsx', 'package.json'], newVersion: '0.2.1', changelog: log('0.2.1') })).toEqual([])
  })
  it('wants the changelog to say what changed in the new version', () => {
    expect(versionProblems({ ...base, staged: ['src/a.ts', 'package.json'], newVersion: '0.2.1' })[0]).toContain('## [0.2.1]')
  })
  it('refuses going backwards or a broken version', () => {
    expect(versionProblems({ ...base, newVersion: '0.1.0', changelog: log('0.1.0') })).not.toEqual([])
    expect(versionProblems({ ...base, newVersion: 'next' })[0]).toContain('no valid version')
  })
  it('leaves commits that do not change the extension alone', () => {
    expect(versionProblems({ ...base, staged: ['README.md', 'test/e2e/ui.test.ts', 'src/lib/__tests__/x.test.ts'] })).toEqual([])
    expect(versionProblems({ ...base, staged: [] })).toEqual([])
  })
})
