/**
 * Bookmarks organizer. No listeners and nothing in the background: the settings page reads the bookmarks when it
 * opens, checks links when you press the button, and asks the worker to remove, move or restore what you chose.
 * The work itself is in ./store.ts, shared with the browser bridge.
 */
import type { Feature } from '../../core/runtime'
import { forgetRemoved, moveToFolders, removeBookmarks, removeEmptyFolders, restore, strings } from './store'

export { REMOVED_KEY, loadRemoved } from './store'

const ids = (payload: unknown) => strings((payload as { ids?: unknown } | undefined)?.ids)

export const bookmarks: Feature<'bookmarks'> = {
  id: 'bookmarks',
  listen({ onMessage }) {
    onMessage('remove', async payload => ({ removed: (await removeBookmarks(ids(payload))).removed }))
    onMessage('removeFolders', payload => removeEmptyFolders(ids(payload)))
    onMessage('restore', payload => restore(ids(payload)))
    onMessage('forget', () => forgetRemoved())
    onMessage('sort', moveToFolders)
  },
}
