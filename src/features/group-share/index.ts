/**
 * Share tab groups: sending a group is done by the settings page (it builds the link and the email); this worker part
 * only notices a share link being opened, and turns that tab into the page that shows the group and opens it on a click.
 *
 * Share links point to Gambiarra's GitHub page with the group after `#` (see src/lib/group-share.ts). The listener is
 * registered in the worker's first turn with a `webNavigation` URL filter for that one page, so while the feature is on
 * only opening that page wakes the worker (including the click that woke it), and while it is off nothing does.
 * The group itself is not read here: the page decodes and checks it, and shows it before anything is opened.
 */
import type { Feature } from '../../core/runtime'
import { RECEIVED_KEY, findShareCode, sharePageParts } from '../../lib/group-share'

declare const __TEST__: boolean

const page = sharePageParts(__TEST__)
const filter = { url: [{ hostEquals: page.host, pathEquals: page.path }] }

type Navigation = { tabId: number; frameId: number; url: string; transitionQualifiers?: string[]; documentLifecycle?: string }

async function received(details: Navigation) {
  if (details.frameId !== 0 || details.documentLifecycle === 'prerender') return
  // Going back to the GitHub page from the share page should show GitHub, not the group again
  if (details.transitionQualifiers?.includes('forward_back')) return
  const url = new URL(details.url)
  if (!__TEST__ && url.protocol !== 'https:') return
  const code = findShareCode(url.hash)
  if (!code) return
  await chrome.storage.session.set({ [RECEIVED_KEY]: code })
  await chrome.tabs.update(details.tabId, { url: chrome.runtime.getURL('options.html#groups/share?received') })
}

export const groupShare: Feature<'groupShare'> = {
  id: 'groupShare',
  listen({ on }) {
    on(chrome.webNavigation.onCommitted, received, filter)
    // Already on the GitHub page, and only the part after # changed
    on(chrome.webNavigation.onReferenceFragmentUpdated, received, filter)
  },
  deactivate() {
    return chrome.storage.session.remove(RECEIVED_KEY)
  },
}
