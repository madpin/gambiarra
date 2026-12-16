/**
 * Duplicate tabs: find tabs that show the same page and close the extras. The button never watches anything: the
 * popup shows what it found when it opens, and asks the worker to close them when you press it.
 *
 * Optionally ("switch to the open tab"), opening a page that is already open sends you to that tab instead
 * (prevent.ts). Only then does this feature listen to navigations, and only to the ones it acts on.
 */
import type { Feature } from '../../core/runtime'
import { ANY_WEB_PAGE } from '../../lib/duplicates'
import { closeDuplicateTabs } from '../shared/tab-ops'
import { forgetFresh, handleCommit, markFresh, register, unregister } from './prevent'

export const duplicates: Feature<'duplicates'> = {
  id: 'duplicates',
  listen({ onMessage, onWake, settings }) {
    onMessage('close', payload => {
      const windowId = (payload as { windowId?: unknown } | undefined)?.windowId
      return closeDuplicateTabs(settings(), typeof windowId === 'number' ? windowId : undefined)
    })
    // Only until the settings are known: the navigation (or new tab) that woke the worker, which the listeners
    // added in `activate` are too late for. Both check the settings before doing anything.
    onWake(chrome.webNavigation.onCommitted, d => handleCommit(d, settings), ANY_WEB_PAGE)
    onWake(chrome.tabs.onCreated, tab => (settings().prevent && settings().sameTab === 'leave' ? markFresh(tab) : undefined))
  },
  activate: ({ settings }) => register(settings),
  changed: ({ settings }) => register(settings),
  async deactivate() {
    unregister()
    await forgetFresh()
  },
}
