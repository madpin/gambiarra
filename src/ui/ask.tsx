/**
 * The ask window: one question from an assistant (a destructive call to confirm, or a question of its own), opened by
 * the worker in a small popup window (features/bridge/ask.ts). The answer is written to storage.session, which only
 * the extension's own pages and worker can write; closing the window, or Escape, answers nothing (the worker takes
 * that as no).
 *
 * The buttons wake up a moment after the window opens, and nothing is focused but No: the window takes the focus
 * while the user may be typing elsewhere, and a stray Enter must not say yes.
 */
import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import './styles.css'
import { ANSWER_KEY, ASK_KEY, type PendingAsk } from '../lib/ask'
import { useAppearance } from './appearance'
import { Icon } from './icons'
import { Notice } from './kit'

const ARM_MS = 700

function Ask() {
  useAppearance()
  const id = location.hash.slice(1)
  const [ask, setAsk] = useState<PendingAsk | null>()
  const [armed, setArmed] = useState(false)
  const [now, setNow] = useState(Date.now())
  const no = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const load = () => chrome.storage.session.get(ASK_KEY).then(r => setAsk((r[ASK_KEY] as PendingAsk | undefined)?.id === id ? (r[ASK_KEY] as PendingAsk) : null))
    load()
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'session' && ASK_KEY in changes && load()
    chrome.storage.onChanged.addListener(onChanged)
    const arm = setTimeout(() => setArmed(true), ARM_MS)
    const tick = setInterval(() => setNow(Date.now()), 1000)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && window.close()
    addEventListener('keydown', onKey)
    return () => (chrome.storage.onChanged.removeListener(onChanged), clearTimeout(arm), clearInterval(tick), removeEventListener('keydown', onKey))
  }, [])

  useEffect(() => void (ask && (document.title = `${ask.client} asks — Gambiarra`)), [ask])
  // The safe answer has the focus, once the buttons work
  useEffect(() => void (armed && no.current?.focus()), [armed, ask])

  if (ask === undefined) return null
  if (ask === null)
    return (
      <div class="ask">
        <p class="ask-question">This question is no longer open.</p>
        <div class="ask-choices"><button onClick={() => window.close()}>Close</button></div>
      </div>
    )

  const answer = (choice: string) => void chrome.storage.session.set({ [ANSWER_KEY]: { id: ask.id, answer: choice } })
  const confirm = ask.kind === 'confirm'
  const left = Math.max(0, Math.ceil((ask.expires - now) / 1000))
  return (
    <div class="ask" role="dialog" aria-labelledby="ask-question">
      <div class="ask-who"><Icon name="bot" size={16} /><span><b>{ask.client}</b> {confirm ? 'wants to close or delete something' : 'asks you'}</span></div>
      <p class="ask-question" id="ask-question">{ask.question}</p>
      {ask.details.length > 0 && (
        <ul class="ask-details" aria-label="Details">
          {ask.details.map((line, i) => <li key={i}>{line}</li>)}
        </ul>
      )}
      {confirm && ask.call && <div class="muted ask-call"><code>{ask.call}</code></div>}
      {confirm && <Notice kind="warn">Only say yes if you asked for this. The assistant cannot see or click this window.</Notice>}
      <div class="ask-choices">
        {confirm ? (
          <>
            <button ref={no} disabled={!armed} onClick={() => answer(ask.choices[1])}>{ask.choices[1]}</button>
            <button class="primary" disabled={!armed} onClick={() => answer(ask.choices[0])}>{ask.choices[0]}</button>
          </>
        ) : (
          ask.choices.map((c, i) => <button key={c} class={i === 0 ? 'primary' : ''} disabled={!armed} onClick={() => answer(c)}>{c}</button>)
        )}
      </div>
      <div class="muted ask-foot"><span class="grow">Closing this window answers {confirm ? 'no' : 'nothing'}.</span><span>{left} s left</span></div>
    </div>
  )
}

render(<Ask />, document.getElementById('app')!)
