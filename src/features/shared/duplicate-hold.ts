/**
 * "Opening several pages on purpose, do not switch away from them": restoring a session or opening a shared group
 * must bring back every tab, even one whose page is already open elsewhere. Kept in storage.session, because the
 * code that opens them runs in the worker (sessions) or in an extension page (a shared group).
 */
const KEY = 'duplicates:holdUntil'

/** Leave new tabs alone for a while: long enough for `count` tabs to load */
export async function holdDuplicatePrevention(count: number) {
  await chrome.storage.session.set({ [KEY]: Date.now() + 5000 + 500 * Math.min(count, 100) })
}

export async function duplicatePreventionHeld(now = Date.now()) {
  const until = (await chrome.storage.session.get(KEY))[KEY]
  return typeof until === 'number' && now < until
}
