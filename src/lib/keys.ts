/**
 * Keyboard shortcuts, always written the macOS way: each key with its sign and its name, in Apple's order
 * (⌃ Control, ⌥ Option, ⇧ Shift, ⌘ Command, then the key).
 *
 * Chrome describes a shortcut in two ways: `Alt+Shift+G` (manifest, and other systems) and `⌥⇧G` (what
 * `chrome.commands.getAll()` returns on a Mac). Both are read here. As Chrome does on a Mac, `Ctrl` means
 * Command and `MacCtrl` means the Control key.
 */
export type KeyCap = { sign: string; name?: string }

const MODIFIERS: Record<string, KeyCap> = {
  control: { sign: '⌃', name: 'Control' },
  option: { sign: '⌥', name: 'Option' },
  shift: { sign: '⇧', name: 'Shift' },
  command: { sign: '⌘', name: 'Command' },
}
const ORDER = ['control', 'option', 'shift', 'command']
const SYMBOLS: Record<string, string> = { '⌃': 'control', '⌥': 'option', '⇧': 'shift', '⌘': 'command' }

const WORDS: Record<string, string> = {
  ctrl: 'command', command: 'command', cmd: 'command', meta: 'command', search: 'command',
  macctrl: 'control', control: 'control',
  alt: 'option', option: 'option', opt: 'option',
  shift: 'shift',
}

const NAMED: Record<string, KeyCap> = {
  enter: { sign: '↩', name: 'Return' }, return: { sign: '↩', name: 'Return' },
  space: { sign: '␣', name: 'Space' },
  escape: { sign: '⎋', name: 'Esc' }, esc: { sign: '⎋', name: 'Esc' },
  tab: { sign: '⇥', name: 'Tab' },
  backspace: { sign: '⌫', name: 'Delete' }, delete: { sign: '⌦', name: 'Forward Delete' },
  up: { sign: '↑', name: 'Up Arrow' }, down: { sign: '↓', name: 'Down Arrow' }, left: { sign: '←', name: 'Left Arrow' }, right: { sign: '→', name: 'Right Arrow' },
  home: { sign: '↖', name: 'Home' }, end: { sign: '↘', name: 'End' },
  pageup: { sign: '⇞', name: 'Page Up' }, pagedown: { sign: '⇟', name: 'Page Down' },
  insert: { sign: 'Ins' },
  comma: { sign: ',' }, period: { sign: '.' },
}

function keyCap(raw: string): KeyCap {
  const named = NAMED[raw.toLowerCase()]
  if (named) return named
  return { sign: raw.length === 1 ? raw.toUpperCase() : raw }
}

/** The keys of a shortcut, ready to draw; undefined when there is none ("Not set") */
export function parseShortcut(raw: string | undefined): KeyCap[] | undefined {
  const text = (raw ?? '').trim()
  if (!text || /^\++$/.test(text)) return undefined
  const mods = new Set<string>()
  let key = ''

  if (text.includes('+') && text.length > 1) {
    // `Alt+Shift+G`, and a literal plus as the key: `Ctrl+Plus` is written `Ctrl+Plus` by Chrome, never `Ctrl++`
    for (const part of text.split('+').filter(Boolean)) {
      const mod = WORDS[part.toLowerCase()]
      if (mod) mods.add(mod)
      else key = part
    }
  } else {
    // `⌥⇧G`
    let i = 0
    while (i < text.length && SYMBOLS[text[i]]) mods.add(SYMBOLS[text[i++]])
    key = text.slice(i)
    const word = WORDS[key.toLowerCase()]
    if (!mods.size && word) (mods.add(word), (key = ''))
  }
  const caps = ORDER.filter(m => mods.has(m)).map(m => MODIFIERS[m])
  if (key) caps.push(keyCap(key))
  return caps.length ? caps : undefined
}

/** For screen readers: "Option Shift S" */
export const describeShortcut = (caps: KeyCap[]) => caps.map(c => c.name ?? c.sign).join(' ')
