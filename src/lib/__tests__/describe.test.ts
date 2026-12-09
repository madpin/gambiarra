import { describe, expect, it } from 'vitest'
import { COMMANDS, EXIT_CODES, classifyCall } from '../../../bridge/describe.mjs'
import { capabilities, capabilityFor, checkCall, needsConfirm } from '../bridge'

/** Every API the policy knows, with the usual methods: the classification must agree with the policy on each */
const methods = ['get', 'getAll', 'query', 'search', 'create', 'update', 'remove', 'removeTree', 'move', 'deleteUrl', 'deleteAll', 'erase', 'removeFile', 'setEnabled', 'uninstall', 'removeEntry']
const paths = [
  ...capabilities.flatMap(c => c.namespaces.flatMap(ns => methods.map(m => `${ns}.${m}`))),
  ...capabilities.flatMap(c => (c.helpers ?? []).map(h => `ext.${h}`)),
  'browsingData.removeCookies', 'privacy.network.webRTCIPHandlingPolicy.set', 'contentSettings.cookies.clear',
]

describe('gambiarra describe', () => {
  it('calls "destructive" exactly what the extension refuses without confirm', () => {
    for (const path of paths) expect(classifyCall(path) === 'destructive', path).toBe(needsConfirm(path))
  })
  it('never calls a change a read', () => {
    for (const path of ['tabs.create', 'tabs.update', 'bookmarks.create', 'ext.eval', 'ext.configSet', 'ext.recipeRun', 'windows.create', 'tabGroups.update'])
      expect(classifyCall(path), path).toBe('change')
  })
  it('names the capability the policy really asks for, for every command that calls the browser', () => {
    for (const c of COMMANDS as { command: string; rpc: string | null; capability: string | null }[]) {
      if (!c.rpc || c.rpc.startsWith('<')) continue
      const owner = capabilityFor(c.rpc)
      expect(owner === 'free' ? null : owner?.id, c.command).toBe(c.capability)
    }
  })
  it('says what else a command needs, as the policy does', () => {
    type Entry = { command: string; rpc: string; capability: string; also?: string[]; alsoOneOf?: string[] }
    for (const c of COMMANDS as Entry[]) {
      if (c.also) {
        expect(checkCall(c.rpc, [c.capability], false).ok, c.command).toBe(false)
        expect(checkCall(c.rpc, [c.capability, ...c.also], false).ok, c.command).toBe(true)
      }
      if (c.alsoOneOf) {
        expect(checkCall(c.rpc, [c.capability], false).ok, c.command).toBe(false)
        for (const other of c.alsoOneOf) expect(checkCall(c.rpc, [c.capability, other], false).ok, `${c.command} + ${other}`).toBe(true)
      }
    }
  })
  it('lists the sources of a combined command by the capability each one needs', () => {
    const find = (COMMANDS as { command: string; rpc: string; anyOf?: string[] }[]).find(c => c.command === 'find')!
    const calls = find.rpc.replace(/[<>]/g, '').split(',').map(s => s.trim())
    expect(calls.map(path => (capabilityFor(path) as { id: string }).id)).toEqual(find.anyOf)
    for (const path of calls) expect(classifyCall(path), path).toBe('read')
  })
  it('lists the commands that only look as reads, and every exit code the commands use', () => {
    for (const name of ['tabs', 'find', 'screenshot', 'wait-signin']) expect((COMMANDS as { command: string; effect: string }[]).find(c => c.command === name)?.effect, name).toBe('read')
    expect(classifyCall('ext.waitSignin')).toBe('read')
    expect(Object.keys(EXIT_CODES)).toEqual(expect.arrayContaining(['8', '9', '10']))
  })
  it('lists the selection as a read, and taking from the inbox as a change', () => {
    const find = (name: string) => (COMMANDS as { command: string; effect: string; capability: string }[]).find(c => c.command === name)
    expect(find('selection')).toMatchObject({ effect: 'read', capability: 'read' })
    expect(find('inbox')).toMatchObject({ effect: 'read', capability: 'inbox' })
    expect(find('inbox --take')).toMatchObject({ effect: 'change', capability: 'inbox' })
    expect(find('inbox done')).toMatchObject({ effect: 'change', capability: 'inbox' })
    expect(classifyCall('ext.selection')).toBe('read')
    // `call ext.inbox '[{"take":true}]'` removes what it returns: never classified as a read
    expect(classifyCall('ext.inbox')).toBe('change')
    expect(classifyCall('ext.inboxDone')).toBe('change')
  })
  it('lists asking the user as a read of its own capability', () => {
    expect((COMMANDS as { command: string; effect: string; capability: string }[]).find(c => c.command === 'ask')).toMatchObject({ effect: 'read', capability: 'ask' })
    expect(classifyCall('ext.ask')).toBe('read')
  })
  it('lists the bookmarks organizer commands: removals are destructive, restoring and sorting are not', () => {
    const find = (name: string) => (COMMANDS as { command: string; effect: string; capability: string }[]).find(c => c.command === name)
    expect(find('bookmarks report')).toMatchObject({ effect: 'read', capability: 'bookmarks' })
    expect(find('bookmarks removed')).toMatchObject({ effect: 'read', capability: 'bookmarks' })
    expect(find('bookmarks remove')).toMatchObject({ effect: 'destructive', capability: 'bookmarks' })
    expect(find('bookmarks remove-empty')).toMatchObject({ effect: 'destructive', capability: 'bookmarks' })
    expect(find('bookmarks restore')).toMatchObject({ effect: 'change', capability: 'bookmarks' })
    expect(find('bookmarks sort')).toMatchObject({ effect: 'read' })
    expect(find('bookmarks sort --apply')).toMatchObject({ effect: 'change', capability: 'bookmarks' })
    expect(classifyCall('ext.bookmarksRestore')).toBe('change')
    expect(classifyCall('ext.bookmarksSort')).toBe('change')
  })
  it('lists structured data and page APIs under "read", and finding a page\'s own API under "page"', () => {
    const find = (name: string) => (COMMANDS as { command: string; effect: string; capability: string; also?: string[] }[]).find(c => c.command === name)
    expect(find('data')).toMatchObject({ effect: 'read', capability: 'read' })
    expect(find('data --url')).toMatchObject({ effect: 'read', capability: 'read', also: ['tabs'] })
    expect(find('api')).toMatchObject({ effect: 'read', capability: 'read', also: ['tabs'] })
    expect(find('api list')).toMatchObject({ effect: 'read', capability: 'read' })
    expect(find('api save')).toMatchObject({ effect: 'change', capability: 'read' })
    expect(find('api delete')).toMatchObject({ effect: 'change', capability: 'read' })
    expect(find('api discover')).toMatchObject({ effect: 'change', capability: 'page' })
    expect(find('api fetch')).toMatchObject({ effect: 'read', capability: 'page' })
    for (const p of ['ext.data', 'ext.pageApis', 'ext.pageApi', 'ext.pageApiTry', 'ext.pageFetch']) expect(classifyCall(p), p).toBe('read')
    for (const p of ['ext.pageApiSave', 'ext.pageApiDelete', 'ext.apiDiscover']) expect(classifyCall(p), p).toBe('change')
    // Running a page API opens a tab: reading pages is not enough
    expect(checkCall('ext.pageApi', ['read'], false).ok).toBe(false)
    expect(checkCall('ext.pageApiSave', ['read'], false).ok).toBe(true)
    expect(checkCall('ext.pageApiTry', ['read'], false).ok).toBe(false)
    expect(find('api try')).toMatchObject({ also: ['tabs'] })
    expect(checkCall('ext.apiDiscover', ['read', 'tabs'], false).ok).toBe(false)
  })
  it('lists what a client may do as a free read, and says what a per assistant limit means', () => {
    expect((COMMANDS as { command: string; effect: string; rpc: string; capability: string | null }[]).find(c => c.command === 'capabilities')).toMatchObject({ effect: 'read', rpc: 'ext.capabilities', capability: null })
    expect(capabilityFor('ext.capabilities')).toBe('free')
    expect(classifyCall('ext.capabilities')).toBe('read')
    expect((EXIT_CODES as Record<string, string>)[6]).toContain('limited')
  })
})
