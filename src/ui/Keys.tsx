/** Keyboard keys, drawn the macOS way: sign and name, one cap per key. The real binding comes from the browser. */
import { useEffect, useState } from 'preact/hooks'
import { type KeyCap, describeShortcut, parseShortcut } from '../lib/keys'

export function KeyCaps({ caps }: { caps: KeyCap[] }) {
  return (
    <span class="keys" role="img" aria-label={describeShortcut(caps)}>
      {caps.map((c, i) => (
        <kbd key={i} aria-hidden="true">
          <span class="key-sign">{c.sign}</span>
          {c.name && <span class="key-name">{c.name}</span>}
        </kbd>
      ))}
    </span>
  )
}

/** A fixed combination, such as the search key: `<Keys combo="Command+K" />` */
export function Keys({ combo }: { combo: string }) {
  const caps = parseShortcut(combo)
  return caps ? <KeyCaps caps={caps} /> : null
}

/** The shortcut that is really set for one of the extension's commands (people rebind them, or Chrome leaves them unset) */
export function useShortcut(command: string) {
  const [shortcut, setShortcut] = useState<string>()
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    const read = () =>
      chrome.commands.getAll().then(all => {
        setShortcut(all.find(c => c.name === command)?.shortcut)
        setLoaded(true)
      })
    read()
    // Changed on chrome://extensions/shortcuts in another tab: look again when this one is shown
    document.addEventListener('visibilitychange', read)
    return () => document.removeEventListener('visibilitychange', read)
  }, [command])
  return { shortcut, loaded }
}

export const openShortcutSettings = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })

export function Shortcut({ command }: { command: string }) {
  const { shortcut, loaded } = useShortcut(command)
  if (!loaded) return null
  const caps = parseShortcut(shortcut)
  if (caps) return <KeyCaps caps={caps} />
  return (
    <a href="#" class="unset" onClick={e => (e.preventDefault(), openShortcutSettings())}>
      Not set: choose a shortcut
    </a>
  )
}
