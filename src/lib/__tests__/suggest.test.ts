import { describe, expect, it } from 'vitest'
import { compileGroups, findMatch } from '../match'
import { exportSteps, isOriginalExtension, originalFlavor, patternPresets, pickOriginal, registrableDomain, suggestGroupTitle, suggestPatterns } from '../suggest'

describe('suggestPatterns', () => {
  it('goes from the site to the registrable domain to a section to the page', () => {
    const s = suggestPatterns('https://docs.github.com/en/actions?x=1')
    expect(s.map(x => x.patterns[0])).toEqual(['docs.github.com', '*.github.com', 'docs.github.com/en/*', 'https://docs.github.com/en/actions?x=1'])
  })
  it('handles IP addresses, ports and www', () => {
    expect(suggestPatterns('http://192.168.1.20:8080/ui').map(x => x.patterns[0]).slice(0, 3)).toEqual(['192.168.1.20:8080', '192.168.1.*', '192.168.*'])
    expect(suggestPatterns('http://localhost:3000/').map(x => x.patterns[0])).toEqual(['localhost:3000'])
    expect(suggestPatterns('https://www.example.com/').map(x => x.patterns[0])).toEqual(['example.com', '*.example.com'])
  })
  it('suggests patterns that actually match the URL', () => {
    for (const url of ['https://docs.github.com/en/actions', 'http://192.168.1.20:8080/ui/page', 'chrome://settings/privacy']) {
      for (const s of suggestPatterns(url)) {
        const hit = findMatch(compileGroups([{ id: 'g', title: 'x', color: 'blue', options: {} as never, matchers: s.patterns }]), url)
        expect(hit, `${s.id} for ${url}`).toBeDefined()
      }
    }
  })
  it('copes with non-web pages and garbage', () => {
    expect(suggestPatterns('chrome://settings/privacy').map(x => x.patterns[0])).toContain('chrome://settings')
    expect(suggestPatterns('not a url')).toEqual([])
  })
  it('knows public suffixes like co.uk', () => {
    expect(registrableDomain('news.bbc.co.uk')).toBe('bbc.co.uk')
    expect(suggestGroupTitle('https://news.bbc.co.uk/x')).toBe('Bbc')
    expect(suggestGroupTitle('http://10.0.0.1')).toBe('Local network')
  })
})

describe('presets', () => {
  it('are valid and match what they promise', () => {
    const group = (p: (typeof patternPresets)[number]) => compileGroups([{ id: p.id, title: p.title, color: 'blue', options: {} as never, matchers: p.patterns }])
    const hit = (id: string, url: string) => !!findMatch(group(patternPresets.find(p => p.id === id)!), url)
    expect(hit('local-network', 'http://172.20.1.2:80/x')).toBe(true)
    expect(hit('local-network', 'http://172.40.1.2/x')).toBe(false)
    expect(hit('local-network', 'http://192.168.0.5')).toBe(true)
    expect(hit('localhost', 'http://localhost:5173/')).toBe(true)
    expect(hit('browser', 'chrome://extensions')).toBe(true)
  })
})

describe('finding the original extension', () => {
  const orig = { id: 'a', name: 'Auto-Group Tabs', type: 'extension', enabled: false }
  it('matches by name or homepage, never itself or other extensions', () => {
    expect(isOriginalExtension(orig, 'me')).toBe(true)
    expect(isOriginalExtension({ id: 'b', name: 'Tabs', homepageUrl: 'https://github.com/madpin/auto-group-tabs' }, 'me')).toBe(true)
    expect(isOriginalExtension({ id: 'c', name: 'Whatever', homepageUrl: 'https://loilo.de' }, 'me')).toBe(true)
    expect(isOriginalExtension({ id: 'me', name: 'Auto-Group Tabs' }, 'me')).toBe(false)
    expect(isOriginalExtension({ id: 'd', name: 'Gambiarra (full)' }, 'me')).toBe(false)
    expect(isOriginalExtension({ id: 'e', name: 'Auto-Group Tabs', type: 'theme' }, 'me')).toBe(false)
  })
  it('prefers the enabled copy', () => {
    expect(pickOriginal([orig, { ...orig, id: 'z', enabled: true }], 'me')?.id).toBe('z')
    expect(pickOriginal([], 'me')).toBeUndefined()
  })
})

describe('where the original exports from', () => {
  it('tells the fork from loilo\'s original', () => {
    expect(originalFlavor({ homepageUrl: 'https://github.com/madpin/auto-group-tabs' })).toBe('fork')
    expect(originalFlavor({ homepageUrl: 'https://loilo.de' })).toBe('loilo')
    expect(originalFlavor({})).toBe('unknown')
    expect(exportSteps.loilo).toContain('Transfer Configuration')
    expect(exportSteps.fork).toContain('More actions')
    for (const steps of Object.values(exportSteps)) expect(steps).toContain('Save grouping rules to file')
  })
})
