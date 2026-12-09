/**
 * Duplicate tabs: find tabs that show the same page and close the extras. It never watches anything: the popup
 * shows what it found when it opens, and asks the worker to close them when you press the button.
 */
import type { Feature } from '../../core/runtime'
import { closeDuplicateTabs } from '../shared/tab-ops'

export const duplicates: Feature<'duplicates'> = {
  id: 'duplicates',
  listen({ onMessage, settings }) {
    onMessage('close', payload => {
      const windowId = (payload as { windowId?: unknown } | undefined)?.windowId
      const { ignoreHash, allWindows } = settings()
      return closeDuplicateTabs({ ignoreHash, allWindows }, typeof windowId === 'number' ? windowId : undefined)
    })
  },
}
