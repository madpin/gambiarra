/** A mark on the toolbar button for a moment (✓ done, ✗ failed), for things done without any window of their own */
export async function flash(tabId: number | undefined, text: string) {
  await chrome.action.setBadgeText({ text, tabId })
  // null, not '': the tab goes back to the badge every tab shows (the bridge's ON), instead of an empty one of its own
  setTimeout(() => chrome.action.setBadgeText({ text: (tabId === undefined ? '' : null) as string, tabId }).catch(() => {}), 1500)
}
