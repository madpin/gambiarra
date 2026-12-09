/**
 * Debounced per-window work for features that move tabs around
 * (keeping groups first, sorting the tabs of a group).
 *
 * Ported from the original extension, including its hard-won guards:
 *  - retry while the user is dragging a tab,
 *  - retry (a few times) when the layout changed between reading and moving,
 *  - ignore the move events caused by our own moves.
 */
import { reportError } from '../../core/runtime'

/** Windows in which some feature is moving things right now; their move events are ours */
export const movingWindows = new Set<number>()

const SORT_DEBOUNCE_MS = 250
const DRAG_RETRY_MS = 500
const MAX_LAYOUT_RETRIES = 3

export function createWindowScheduler(work: (windowId: number) => Promise<void>) {
  const pending = new Set<number>()
  const layoutRetries = new Map<number, number>()
  let timer: ReturnType<typeof setTimeout> | undefined

  function schedule(windowId: number | undefined, delay = SORT_DEBOUNCE_MS) {
    if (windowId === undefined || windowId < 0) return
    pending.add(windowId)
    clearTimeout(timer)
    timer = setTimeout(flush, delay)
  }

  /** For move events: skip the ones we caused ourselves */
  function scheduleOnMove(windowId: number | undefined) {
    if (windowId !== undefined && movingWindows.has(windowId)) return
    schedule(windowId)
  }

  async function flush() {
    const windowIds = [...pending]
    pending.clear()

    for (const windowId of windowIds) {
      movingWindows.add(windowId)
      try {
        await work(windowId)
        layoutRetries.delete(windowId)
      } catch (error) {
        const message = String(error)
        if (message.includes('user may be dragging')) {
          schedule(windowId, DRAG_RETRY_MS)
        } else if (/middle of another group|No (tab|group) with id/.test(message)) {
          const attempts = (layoutRetries.get(windowId) ?? 0) + 1
          layoutRetries.set(windowId, attempts)
          if (attempts <= MAX_LAYOUT_RETRIES) schedule(windowId, DRAG_RETRY_MS)
          else reportError(error)
        } else if (!message.includes('No window with id')) {
          reportError(error)
        }
      } finally {
        movingWindows.delete(windowId)
      }
    }
  }

  async function scheduleAll() {
    for (const window of await chrome.windows.getAll({ windowTypes: ['normal'] })) {
      schedule(window.id)
    }
  }

  /** Cancel everything that's pending, used when the feature is switched off */
  function cancel() {
    clearTimeout(timer)
    pending.clear()
    layoutRetries.clear()
  }

  return { schedule, scheduleOnMove, scheduleAll, cancel }
}
