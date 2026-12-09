/**
 * Shows one question from an assistant in a small window of the extension (ask.html) and waits for the user's
 * answer. See lib/ask.ts for what it is for and why it is safe.
 *
 * Only while the bridge is on, and only during one call: the listeners below are added when a question opens and
 * removed when it ends, whichever way (answered, window closed, timed out, bridge switched off). One question at a
 * time: a second one while the first is open is refused, so an assistant cannot bury the user in windows.
 */
import { ANSWER_KEY, ASK_KEY, CONFIRM_CHOICES, type PendingAsk, type Strikes, addStrike, cooldownLeft, isAnswer } from '../../lib/ask'

/** A refusal the command line turns into an exit code: `declined` (no, closed, timed out), `busy` (another question is open) */
export class AskError extends Error {
  constructor(
    readonly code: 'declined' | 'busy',
    message: string,
  ) {
    super(message)
  }
}

let open: { cancel: () => void } | undefined
/** Declines in a row, per client (lib/ask cooldownMs). In memory: a restarted worker forgets them, which only shortens a wait. */
const strikes = new Map<string, Strikes>()

/** Closes the open question, if any, as dismissed (the bridge was switched off) */
export function cancelAsk() {
  open?.cancel()
}

type Outcome = { why: 'answered'; answer: string } | { why: 'dismissed' | 'timeout' }

/** Resolves with the chosen answer; throws AskError when there is none */
export async function askUser(question: Omit<PendingAsk, 'id' | 'expires'>, seconds: number): Promise<string> {
  if (open) throw new AskError('busy', 'Another question is already open in the browser. Wait until the user has answered it, then ask again.')
  const wait = cooldownLeft(strikes.get(question.client), Date.now())
  if (wait > 0) throw new AskError('busy', `The user turned down your last questions: wait ${Math.ceil(wait / 1000)} s before asking again, and do not repeat what they said no to.`)
  const ask: PendingAsk = { ...question, id: crypto.randomUUID(), expires: Date.now() + seconds * 1000 }
  let settle: (o: Outcome) => void = () => {}
  const done = new Promise<Outcome>(resolve => (settle = resolve))
  open = { cancel: () => settle({ why: 'dismissed' }) }
  let windowId: number | undefined
  // The answer is accepted only as the ask page writes it: storage.session, which no web page and no assistant can write
  const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== 'session' || !(ANSWER_KEY in changes)) return
    const value = changes[ANSWER_KEY].newValue
    if (isAnswer(ask, value)) settle({ why: 'answered', answer: value.answer })
  }
  const onRemoved = (id: number) => id === windowId && settle({ why: 'dismissed' })
  const timer = setTimeout(() => settle({ why: 'timeout' }), seconds * 1000)
  chrome.storage.onChanged.addListener(onChanged)
  chrome.windows.onRemoved.addListener(onRemoved)
  try {
    await chrome.storage.session.remove(ANSWER_KEY)
    await chrome.storage.session.set({ [ASK_KEY]: ask })
    const win = await chrome.windows.create({ type: 'popup', focused: true, width: 480, height: 420, url: chrome.runtime.getURL(`ask.html#${ask.id}`) })
    windowId = win?.id
    const outcome = await done
    // A no to a confirmation, a closed window or no answer counts against this client; an answer clears its count
    if (outcome.why === 'answered' && !(question.kind === 'confirm' && outcome.answer !== CONFIRM_CHOICES[0])) strikes.delete(question.client)
    else strikes.set(question.client, addStrike(strikes.get(question.client), Date.now()))
    if (outcome.why === 'answered') return outcome.answer
    throw new AskError('declined', outcome.why === 'timeout' ? `The user did not answer within ${seconds} s.` : 'The user closed the question without answering.')
  } finally {
    clearTimeout(timer)
    chrome.storage.onChanged.removeListener(onChanged)
    chrome.windows.onRemoved.removeListener(onRemoved)
    open = undefined
    await chrome.storage.session.remove([ASK_KEY, ANSWER_KEY]).catch(() => {})
    if (windowId !== undefined) await chrome.windows.remove(windowId).catch(() => {})
  }
}
