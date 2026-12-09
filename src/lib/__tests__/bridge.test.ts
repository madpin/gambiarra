import { describe, expect, it } from 'vitest'
import {
  LOG_LIMIT,
  appendLog,
  capabilities,
  availableCapabilities,
  capabilityFor,
  checkCall,
  checkCallFor,
  clientKey,
  cleanClient,
  describeAccess,
  effectiveCapabilities,
  knownClients,
  describeTarget,
  guardCdp,
  isProtectedTab,
  isProtectedUrl,
  PAGE_GUARD,
  explainLinkError,
  normalizeBridgeConfig,
  permissionsFor,
  summarizeArgs,
  type LogEntry,
} from '../bridge'

describe('checkCall', () => {
  it('denies everything that no enabled capability owns', () => {
    const v = checkCall('bookmarks.getTree', ['tabs'], false)
    expect(v).toMatchObject({ ok: false, reason: 'capability-off', capability: 'bookmarks' })
  })
  it('allows calls of an enabled capability', () => {
    expect(checkCall('tabs.query', ['tabs'], false)).toEqual({ ok: true, capability: 'tabs' })
    expect(checkCall('system.cpu.getInfo', ['system'], false).ok).toBe(true)
  })
  it('refuses APIs the bridge does not know, including the ones that would expose the token', () => {
    for (const path of ['storage.local.get', 'permissions.request', 'runtime.reload', 'ext.nope', 'tabs', '../x', 'tabs.query()', ''])
      expect(checkCall(path, capabilities.map(c => c.id), true)).toMatchObject({ ok: false, reason: 'unknown-api' })
  })
  it('lets the harmless helpers through without a capability', () => {
    expect(checkCall('ext.ping', [], false).ok).toBe(true)
    expect(checkCall('ext.reload', [], false).ok).toBe(true)
  })
  it('gates the page helpers on the page capability', () => {
    expect(checkCall('ext.eval', ['tabs'], false)).toMatchObject({ reason: 'capability-off', capability: 'page' })
    expect(checkCall('ext.eval', ['page'], false).ok).toBe(true)
  })
  it('requires confirm for destructive calls, after the capability check', () => {
    expect(checkCall('tabs.remove', ['tabs'], false)).toMatchObject({ ok: false, reason: 'needs-confirm' })
    expect(checkCall('tabs.remove', ['tabs'], true).ok).toBe(true)
    expect(checkCall('tabs.remove', [], true)).toMatchObject({ reason: 'capability-off' })
    expect(checkCall('privacy.network.webRTCIPHandlingPolicy.set', ['settings'], false)).toMatchObject({ reason: 'needs-confirm' })
    expect(checkCall('privacy.network.webRTCIPHandlingPolicy.get', ['settings'], false).ok).toBe(true)
  })
})

describe('bookmarks organizer for assistants', () => {
  it('belongs to the bookmarks capability', () => {
    for (const h of ['bookmarksReport', 'bookmarksRemoved', 'bookmarksRemove', 'bookmarksRemoveEmptyFolders', 'bookmarksRestore', 'bookmarksSort']) {
      expect(checkCall(`ext.${h}`, ['tabs'], true), h).toMatchObject({ ok: false, reason: 'capability-off', capability: 'bookmarks' })
      expect(checkCall(`ext.${h}`, ['bookmarks'], true).ok, h).toBe(true)
    }
  })
  it('needs a yes to remove, not to report, restore or sort', () => {
    expect(checkCall('ext.bookmarksRemove', ['bookmarks'], false)).toMatchObject({ reason: 'needs-confirm' })
    expect(checkCall('ext.bookmarksRemoveEmptyFolders', ['bookmarks'], false)).toMatchObject({ reason: 'needs-confirm' })
    for (const h of ['bookmarksReport', 'bookmarksRemoved', 'bookmarksRestore', 'bookmarksSort']) expect(checkCall(`ext.${h}`, ['bookmarks'], false).ok, h).toBe(true)
  })
})

describe('capabilities', () => {
  it('own each namespace once', () => {
    const seen = new Set<string>()
    for (const c of capabilities)
      for (const n of c.namespaces) {
        expect(seen.has(n), n).toBe(false)
        seen.add(n)
      }
  })
  it('resolve the owner of a path', () => {
    expect((capabilityFor('windows.getAll') as { id: string }).id).toBe('tabs')
    expect(capabilityFor('ext.ping')).toBe('free')
  })
  it('combine permissions without duplicates', () => {
    const { permissions, origins } = permissionsFor(['cookies', 'history', 'nope'])
    expect(permissions).toEqual(['cookies', 'history', 'topSites', 'sessions'])
    expect(origins).toEqual(['<all_urls>'])
  })
})

describe('page access', () => {
  it('never reaches the extension itself or the browser pages', () => {
    for (const url of ['chrome-extension://abc/options.html', 'chrome://settings', 'devtools://x', 'view-source:https://a.b', 'file:///etc/passwd', 'about:config', 'moz-extension://x/y', undefined, ''])
      expect(isProtectedUrl(url), String(url)).toBe(true)
    for (const url of ['https://example.com', 'http://127.0.0.1:3000/x', 'about:blank']) expect(isProtectedUrl(url), url).toBe(false)
  })
  it('refuses a tab on its way to a protected page, whatever it still shows', () => {
    expect(isProtectedTab({ url: 'https://example.com/', pendingUrl: 'chrome-extension://abc/ask.html#1' })).toBe(true)
    expect(isProtectedTab({ url: 'chrome-extension://abc/options.html', pendingUrl: 'https://example.com/' })).toBe(true)
    expect(isProtectedTab({ url: 'https://example.com/', pendingUrl: 'https://example.org/' })).toBe(false)
    expect(isProtectedTab({ url: 'https://example.com/' })).toBe(false)
    expect(isProtectedTab({})).toBe(true)
  })
  it('checks again inside the page, in the same turn as the expression', () => {
    const run = (protocol: string, origin: string) => new Function('location', 'self', `${PAGE_GUARD}return 42`)({ protocol }, { origin })
    expect(run('https:', 'https://a.b')).toBe(42)
    expect(run('http:', 'http://127.0.0.1')).toBe(42)
    expect(run('about:', 'null')).toBe(42)
    expect(run('about:', 'https://a.b')).toBe(42)
    expect(() => run('chrome-extension:', 'chrome-extension://abc')).toThrow(/Refused/)
    expect(() => run('chrome:', 'chrome://settings')).toThrow(/Refused/)
    expect(() => run('file:', 'null')).toThrow(/Refused/)
    // about:blank opened by an extension page has the extension's origin
    expect(() => run('about:', 'chrome-extension://abc')).toThrow(/Refused/)
    expect(() => run('blob:', 'chrome-extension://abc')).toThrow(/Refused/)
  })
  it('refuses DevTools methods that reach past the page shown now, and guards code sent to it', () => {
    for (const m of ['Page.addScriptToEvaluateOnNewDocument', 'Page.addScriptToEvaluateOnLoad', 'Runtime.compileScript', 'Runtime.runScript', 'Debugger.setBreakpointByUrl', 'Fetch.enable', 'Target.attachToTarget', 'Storage.clearDataForOrigin', 'Network.setRequestInterception'])
      expect(guardCdp(m, {}), m).toBeNull()
    expect(guardCdp('Page.navigate', { url: 'https://a.b' })).toEqual({ url: 'https://a.b' })
    expect(guardCdp('Runtime.evaluate', { expression: '1' })?.expression).toBe(`${PAGE_GUARD}1`)
    const fn = String(guardCdp('Runtime.callFunctionOn', { functionDeclaration: 'function (n) { return this.v + n }' })?.functionDeclaration)
    const call = (protocol: string, origin: string) => new Function('location', 'self', `return (${fn})`)({ protocol }, { origin }).call({ v: 40 }, 2)
    expect(call('https:', 'https://a.b')).toBe(42)
    expect(() => call('chrome-extension:', 'chrome-extension://abc')).toThrow(/Refused/)
  })
  it('does not expose the raw debugger API', () => {
    expect(checkCall('debugger.getTargets', ['page'], false)).toMatchObject({ ok: false, reason: 'unknown-api' })
  })
})

describe('reading pages', () => {
  it('is its own capability for the content and image helpers', () => {
    expect(checkCall('ext.content', ['tabs'], false)).toMatchObject({ reason: 'capability-off', capability: 'read' })
    expect(checkCall('ext.images', ['read'], false).ok).toBe(true)
  })
  it('puts the page outline under the same capability', () => {
    expect(checkCall('ext.snapshot', ['tabs'], false)).toMatchObject({ reason: 'capability-off', capability: 'read' })
    expect(checkCall('ext.snapshot', ['read'], false).ok).toBe(true)
  })
  it('keeps captureVisibleTab away from callers who may not read pages', () => {
    expect(checkCall('tabs.captureVisibleTab', ['tabs'], false)).toMatchObject({ ok: false, reason: 'capability-off', capability: 'read' })
    expect(checkCall('tabs.captureVisibleTab', ['tabs', 'page'], false).ok).toBe(true)
    expect(checkCall('tabs.captureVisibleTab', ['tabs', 'read'], false).ok).toBe(true)
  })
  it('logs where, without the query', () => {
    expect(describeTarget('https://mybank.com/accounts/1?token=secret#x')).toBe('https://mybank.com/accounts/1')
    expect(describeTarget('chrome://settings/x?y')).toBe('chrome://settings')
    expect(describeTarget(undefined)).toBeUndefined()
    expect(describeTarget('nonsense')).toBeUndefined()
  })
})

describe('availability', () => {
  it('offers page access only when the build declares debugger', () => {
    expect(availableCapabilities(['tabs']).map(c => c.id)).not.toContain('page')
    expect(availableCapabilities(['tabs', 'debugger']).map(c => c.id)).toContain('page')
  })
})

describe('config', () => {
  it('normalizes bad input to safe defaults', () => {
    expect(normalizeBridgeConfig(undefined)).toEqual({ setUp: false, capabilities: ['tabs'], recipes: [], confirmInBrowser: false, groupAssistantTabs: true, clients: {}, otherClients: 'all' })
    expect(normalizeBridgeConfig({ setUp: true, capabilities: ['page', 'bogus', 'tabs'] })).toEqual({ setUp: true, capabilities: ['tabs', 'page'], recipes: [], confirmInBrowser: false, groupAssistantTabs: true, clients: {}, otherClients: 'all' })
    expect(normalizeBridgeConfig({ setUp: 'yes' }).setUp).toBe(false)
  })
  it('keeps "confirm in the browser" only when it is really on', () => {
    expect(normalizeBridgeConfig({ setUp: true, confirmInBrowser: true }).confirmInBrowser).toBe(true)
    for (const v of ['true', 1, null, undefined]) expect(normalizeBridgeConfig({ setUp: true, confirmInBrowser: v }).confirmInBrowser).toBe(false)
  })
  it('groups assistant tabs unless the user switched it off', () => {
    expect(normalizeBridgeConfig({ setUp: true }).groupAssistantTabs).toBe(true)
    expect(normalizeBridgeConfig({ setUp: true, groupAssistantTabs: false }).groupAssistantTabs).toBe(false)
    expect(normalizeBridgeConfig({ setUp: true, groupAssistantTabs: 'no' }).groupAssistantTabs).toBe(true)
  })
  it('explains why the helper could not start', () => {
    expect(explainLinkError('Specified native messaging host not found.')).toContain('make install-host')
    expect(explainLinkError('Access to the specified native messaging host is forbidden.')).toContain('install-host again')
    expect(explainLinkError(undefined)).toBeTruthy()
  })
})

describe('log', () => {
  const entry = (n: number): LogEntry => ({ time: n, client: 'x', path: 'tabs.query', args: '[]', confirm: false, outcome: 'ok', ms: 1 })
  it('keeps only the latest entries', () => {
    let log: LogEntry[] = []
    for (let i = 0; i < LOG_LIMIT + 5; i++) log = appendLog(log, entry(i))
    expect(log).toHaveLength(LOG_LIMIT)
    expect(log[0].time).toBe(5)
  })
  it('shortens long arguments', () => {
    expect(summarizeArgs([1, 2])).toBe('[1,2]')
    const long = summarizeArgs(['x'.repeat(5000)])
    expect(long.length).toBeLessThan(400)
    expect(long).toContain('chars')
  })
  it('cleans the client label', () => {
    expect(cleanClient('claude-code')).toBe('claude-code')
    expect(cleanClient('a\nb"c')).toBe('abc')
    expect(cleanClient(42)).toBe('unknown')
    expect(cleanClient('\n')).toBe('unknown')
  })
})

describe('per assistant limits', () => {
  const config = (patch: object = {}) => normalizeBridgeConfig({ setUp: true, capabilities: ['tabs', 'read', 'recipes'], ...patch })

  it('keeps only valid rules, keyed by the cleaned lowercase client name', () => {
    const c = config({ clients: { 'Claude-Code': ['tabs', 'bogus', 'history'], '\n': ['tabs'], codex: 'tabs', CODEX: ['read'] }, otherClients: ['read', 'nope'] })
    expect(c.clients).toEqual({ 'claude-code': ['tabs', 'history'], codex: ['read'] })
    expect(c.otherClients).toEqual(['read'])
    expect(config({ otherClients: 'everything' }).otherClients).toBe('all')
    expect(config({ clients: ['tabs'] }).clients).toEqual({})
    expect(clientKey(' Claude Code ')).toBe(' claude code ')
  })
  it('is never wider than the global ticks', () => {
    const c = config({ clients: { limited: ['tabs', 'history'] } })
    expect(effectiveCapabilities(c, 'limited')).toEqual({ capabilities: ['tabs'], limitedByRule: true, ownRule: true })
    expect(effectiveCapabilities(c, 'LIMITED')).toMatchObject({ capabilities: ['tabs'] })
    expect(effectiveCapabilities(c, 'other')).toEqual({ capabilities: ['tabs', 'read', 'recipes'], limitedByRule: false, ownRule: false })
    expect(effectiveCapabilities(config({ otherClients: ['read', 'cookies'] }), 'other')).toEqual({ capabilities: ['read'], limitedByRule: true, ownRule: false })
    // An empty rule allows nothing (but the free helpers)
    expect(effectiveCapabilities(config({ clients: { none: [] } }), 'none').capabilities).toEqual([])
  })
  it('says when a refusal comes from the client rule, with the same code', () => {
    const c = config({ clients: { limited: ['tabs'] } })
    expect(checkCallFor('tabs.query', c, 'limited', false).ok).toBe(true)
    expect(checkCallFor('ext.content', c, 'other', false).ok).toBe(true)
    const refused = checkCallFor('ext.content', c, 'Limited', false)
    expect(refused).toMatchObject({ ok: false, reason: 'capability-off', capability: 'read' })
    expect(!refused.ok && refused.message).toContain('The user limited Limited to "Tabs and windows"')
    // Off globally: the usual message, the rule is not the reason
    const off = checkCallFor('history.search', c, 'limited', false)
    expect(!off.ok && off.message).toContain('capability is off')
    // A rule for the others names them
    const others = checkCallFor('ext.content', config({ otherClients: [] }), 'codex', false)
    expect(!others.ok && others.message).toContain('assistants without a rule of their own (like codex) to nothing')
    expect(checkCallFor('ext.capabilities', config({ otherClients: [] }), 'codex', false).ok).toBe(true)
    expect(checkCallFor('tabs.remove', c, 'limited', false)).toMatchObject({ ok: false, reason: 'needs-confirm' })
  })
  it('offers rules for the clients with one and those in the log', () => {
    const log = [{ client: 'Claude-Code' }, { client: 'e2e' }, { client: 'unknown' }, { client: 'claude-code' }]
    expect(knownClients({ clients: { zed: [] } }, log)).toEqual(['claude-code', 'e2e', 'zed'])
  })
  it('is not fooled by client names that are also object properties', () => {
    const c = config({ clients: JSON.parse('{"constructor":["tabs"],"__proto__":["read"],"toString":["read"]}') })
    expect(c.clients).toEqual({ constructor: ['tabs'], tostring: ['read'] })
    expect(Object.getPrototypeOf(c.clients)).toBe(Object.prototype)
    expect(effectiveCapabilities(c, 'constructor').capabilities).toEqual(['tabs'])
    expect(effectiveCapabilities(config(), 'constructor')).toMatchObject({ capabilities: ['tabs', 'read', 'recipes'], ownRule: false })
    expect(effectiveCapabilities(config(), '__proto__')).toMatchObject({ capabilities: ['tabs', 'read', 'recipes'], ownRule: false })
    expect(effectiveCapabilities(config(), 'hasOwnProperty').ownRule).toBe(false)
    expect(knownClients({ clients: {} }, [{ client: '__proto__' }, { client: 'constructor' }])).toEqual(['constructor'])
  })
  it('tells a client what it may do, and nothing about the others', () => {
    const c = config({ clients: { limited: ['tabs'], secret: ['read'] }, confirmInBrowser: true, recipes: [{ name: 'Tidy', steps: [{ kind: 'regroup' }] }] })
    const mine = describeAccess(c, 'limited')
    expect(mine).toMatchObject({ client: 'limited', limitedByRule: true, confirmInBrowser: true })
    expect(mine.capabilities.filter(x => x.on).map(x => x.id)).toEqual(['tabs'])
    expect(mine.capabilities.find(x => x.id === 'read')).toEqual({ id: 'read', title: 'Read page content', on: false })
    expect('recipes' in mine).toBe(false)
    expect(JSON.stringify(mine)).not.toContain('secret')
    const other = describeAccess(c, 'other')
    expect(other).toMatchObject({ limitedByRule: false, recipes: 1 })
    expect(other.capabilities.filter(x => x.on).map(x => x.id)).toEqual(['tabs', 'read', 'recipes'])
    expect('confirmInBrowser' in describeAccess(config(), 'x')).toBe(false)
  })
})
