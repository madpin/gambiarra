/**
 * Sessions: save a window or a tab group under a name, open it again later. No listeners and nothing in the
 * background: the popup and the settings page ask for each thing, through messages the worker answers.
 * (See store.ts for how they are kept.)
 */
import type { Feature } from '../../core/runtime'
import { deleteSession, rename, restoreSession, saveGroup, saveWindow } from './store'

const asObject = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})

export const sessions: Feature<'sessions'> = {
  id: 'sessions',
  listen({ onMessage }) {
    onMessage('save', async payload => {
      const p = asObject(payload)
      const name = typeof p.name === 'string' ? p.name : undefined
      const session =
        typeof p.groupId === 'number' ? await saveGroup(p.groupId, { name, source: 'manual' })
        : typeof p.windowId === 'number' ? await saveWindow(p.windowId, { name, source: 'manual' })
        : undefined
      if (!session) throw new Error('Nothing to save: there is no tab here that can be opened again')
      return { id: session.id, name: session.name, tabs: session.tabs.length }
    })
    onMessage('restore', payload => {
      const p = asObject(payload)
      return restoreSession(String(p.id), p.where === 'here' ? 'here' : 'new', typeof p.windowId === 'number' ? p.windowId : undefined)
    })
    onMessage('remove', payload => deleteSession(String(asObject(payload).id)))
    onMessage('rename', payload => rename(String(asObject(payload).id), String(asObject(payload).name ?? '')))
  },
}
