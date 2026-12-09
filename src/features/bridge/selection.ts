/**
 * The text the user has selected in a tab: from the top frame and the frames of the same tab, the first that has
 * some. Used by `ext.selection` (an assistant asks), and by the hand-offs to the inbox (the popup, the shortcut).
 * Never what is selected inside a form field: that is what someone typed, which the page readers never return.
 */
import { TEXT_LIMIT, pickSelection } from '../../lib/inbox'

/** Runs in the page (scripting.executeScript): must not use anything from outside its own body */
function selectedText(limit: number) {
  const active = document.activeElement
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return ''
  const selection = getSelection()
  if (!selection || selection.isCollapsed) return ''
  return String(selection).slice(0, limit)
}

/** Needs access to the page: site access (the "read" capability), or activeTab (the popup, the shortcut) */
export async function readSelection(tabId: number): Promise<string> {
  // A little more than is kept, so that a cut can be told apart from a selection that just fits
  const args: [number] = [TEXT_LIMIT * 2]
  try {
    return pickSelection(await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: selectedText, args }))
  } catch {
    // activeTab reaches the top frame only: some browsers then refuse the whole call
    return pickSelection(await chrome.scripting.executeScript({ target: { tabId }, func: selectedText, args }))
  }
}
