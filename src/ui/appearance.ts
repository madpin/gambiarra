/**
 * Applying and remembering the appearance. It lives in storage.local (a laptop and a desktop can look different)
 * and is mirrored in localStorage, which the boot script reads synchronously before the first paint.
 */
import { useEffect, useState } from 'preact/hooks'
import { type Appearance, cssVariables, defaultAppearance, normalizeAppearance, resolveTheme } from '../lib/themes'

export const APPEARANCE_KEY = 'appearance'
const CACHE_KEY = 'gambiarra:appearance'

const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches

export function applyAppearance(appearance: Appearance, root: HTMLElement = document.documentElement) {
  const theme = resolveTheme(appearance.theme, systemDark())
  for (const [name, value] of Object.entries(cssVariables(theme, appearance.accent))) root.style.setProperty(name, value)
  root.dataset.theme = theme
  root.dataset.mode = appearance.theme
  root.dataset.accent = appearance.accent
}

export function cachedAppearance(): Appearance {
  try {
    return normalizeAppearance(JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null'))
  } catch {
    return defaultAppearance
  }
}

export async function loadAppearance(): Promise<Appearance> {
  return normalizeAppearance((await chrome.storage.local.get(APPEARANCE_KEY))[APPEARANCE_KEY])
}

export async function saveAppearance(appearance: Appearance) {
  localStorage.setItem(CACHE_KEY, JSON.stringify(appearance))
  applyAppearance(appearance)
  await chrome.storage.local.set({ [APPEARANCE_KEY]: appearance })
}

/** Keeps a page in step with the stored appearance, with the computer's light/dark switch, and with other pages */
export function useAppearance() {
  const [appearance, setLocal] = useState<Appearance>(cachedAppearance)
  useEffect(() => {
    const sync = (a: Appearance) => {
      localStorage.setItem(CACHE_KEY, JSON.stringify(a))
      applyAppearance(a)
      setLocal(a)
    }
    loadAppearance().then(sync)
    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && APPEARANCE_KEY in changes) sync(normalizeAppearance(changes[APPEARANCE_KEY].newValue))
    }
    chrome.storage.onChanged.addListener(onStorage)
    const media = matchMedia('(prefers-color-scheme: dark)')
    const onMedia = () => applyAppearance(cachedAppearance())
    media.addEventListener('change', onMedia)
    return () => (chrome.storage.onChanged.removeListener(onStorage), media.removeEventListener('change', onMedia))
  }, [])
  return { appearance, set: (next: Appearance) => (setLocal(next), saveAppearance(next)) }
}
