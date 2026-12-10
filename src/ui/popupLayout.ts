/** Reading and saving what the toolbar popup shows (lib/popup-layout). Per computer, in storage.local. */
import { useEffect, useState } from 'preact/hooks'
import { POPUP_LAYOUT_KEY, type PopupLayout, defaultPopupLayout, normalizePopupLayout } from '../lib/popup-layout'

export { POPUP_LAYOUT_KEY }

export async function loadPopupLayout(): Promise<PopupLayout> {
  return normalizePopupLayout((await chrome.storage.local.get(POPUP_LAYOUT_KEY))[POPUP_LAYOUT_KEY])
}

export const savePopupLayout = (layout: PopupLayout) => chrome.storage.local.set({ [POPUP_LAYOUT_KEY]: layout })

/** The layout, kept in step with other pages; `ready` is false until it was read */
export function usePopupLayout() {
  const [layout, setLayout] = useState<PopupLayout>(defaultPopupLayout)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    loadPopupLayout().then(l => (setLayout(l), setReady(true)))
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && POPUP_LAYOUT_KEY in changes) setLayout(normalizePopupLayout(changes[POPUP_LAYOUT_KEY].newValue))
    }
    chrome.storage.onChanged.addListener(on)
    return () => chrome.storage.onChanged.removeListener(on)
  }, [])
  return { layout, ready, set: (next: PopupLayout) => (setLayout(next), void savePopupLayout(next)) }
}
