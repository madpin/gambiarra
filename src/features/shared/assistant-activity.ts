/**
 * Whether an assistant is driving the browser right now (or just was). Duplicate prevention stays out of its way:
 * an assistant that opens a page to read it, or navigates a tab, must get that tab, not be switched to another one
 * and have its own closed under it. Kept in memory: the bridge keeps the worker awake while it is on.
 */
const GRACE_MS = 5000

let running = 0
let lastEnded = 0

/** Runs an assistant's call, marked as one */
export async function assistantWork<T>(work: () => Promise<T>): Promise<T> {
  running++
  try {
    return await work()
  } finally {
    running--
    lastEnded = Date.now()
  }
}

/** A call is running, or one ended moments ago (its tabs may still be loading) */
export const assistantBusy = (now = Date.now()) => running > 0 || now - lastEnded < GRACE_MS
