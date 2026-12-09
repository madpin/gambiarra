/**
 * Keyboard shortcut that copies a clean link to the current page.
 * The shortcut itself is declared in the manifest (configurable at
 * chrome://extensions/shortcuts); it costs nothing until it is pressed.
 */
import type { Feature } from '../../core/runtime'
import { formatLink, linkFormatLabels } from '../../lib/links'
import { notify } from '../shared/notify'

export const share: Feature<'share'> = {
  id: 'share',
  listen({ on, settings }) {
    on(chrome.commands.onCommand, async command => {
      if (command !== 'share-page') return
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
      if (!tab?.id || !tab.url) return

      const text = formatLink({ title: tab.title, url: tab.url }, settings())

      let copied = false
      try {
        const [result] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          args: [text],
          func: (value: string) => {
            // execCommand works without the page having transient activation
            const area = document.createElement('textarea')
            area.value = value
            area.style.cssText = 'position:fixed;opacity:0'
            document.documentElement.append(area)
            area.select()
            const ok = document.execCommand('copy')
            area.remove()
            return ok
          },
        })
        copied = result?.result === true
      } catch {
        // A page the extension may not run on: the badge says so (notify falls back to it)
      }
      if (!copied) return notify(tab.id, 'Could not copy the link here', 'error')
      await notify(tab.id, `${linkFormatLabels[settings().format]} copied`)
    })
  },
}
