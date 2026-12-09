/**
 * Notifications: the pill a page shows when Gambiarra did something for you there ("Link copied", "Tab pinned").
 * How it looks and where it sits is part of the appearance (per computer, storage.local). Pure, no browser APIs:
 * this builds the plain data the page-side renderer (features/shared/toast.ts) draws, so it can be unit tested and
 * handed to `chrome.scripting.executeScript` as an argument.
 */
import { type AccentId, type ThemeId, accents, themes } from './themes'

export const notifyPositions = ['top', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
export type NotifyPosition = (typeof notifyPositions)[number]

export const notifyPositionLabels: Record<NotifyPosition, string> = {
  top: 'Top center',
  bottom: 'Bottom center',
  'top-left': 'Top left',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-right': 'Bottom right',
}

/** `theme` follows the theme chosen for Gambiarra (System: the computer's light or dark) */
export const notifyStyles = ['theme', 'dark', 'light', 'accent'] as const
export type NotifyStyle = (typeof notifyStyles)[number]

export const notifyStyleLabels: Record<NotifyStyle, { label: string; hint: string }> = {
  theme: { label: 'Like Gambiarra', hint: 'The theme and accent you chose above' },
  dark: { label: 'Dark', hint: 'Stands out on most pages' },
  light: { label: 'Light', hint: 'White, with a soft shadow' },
  accent: { label: 'Accent', hint: 'Filled with your accent color' },
}

export const notifyDurations = [1.5, 2.5, 4, 6] as const

export type Notifications = {
  /** Off: only the mark on the toolbar button, as before */
  enabled: boolean
  position: NotifyPosition
  style: NotifyStyle
  /** How long the pill stays, in seconds */
  seconds: number
}

// Function declarations, not arrows: themes.ts and this module import each other, and these are called while themes.ts loads
export function defaultNotifications(): Notifications {
  return { enabled: true, position: 'bottom', style: 'theme', seconds: 2.5 }
}

export function normalizeNotifications(raw: unknown): Notifications {
  const d = defaultNotifications()
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const seconds = Number(r.seconds)
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : d.enabled,
    position: (notifyPositions as readonly unknown[]).includes(r.position) ? (r.position as NotifyPosition) : d.position,
    style: (notifyStyles as readonly unknown[]).includes(r.style) ? (r.style as NotifyStyle) : d.style,
    seconds: Number.isFinite(seconds) ? Math.min(10, Math.max(1, seconds)) : d.seconds,
  }
}

export type ToastTone = 'ok' | 'error' | 'info'

/** The colors of the pill in one scheme: background, text, border, and the mark (✓, ✕) */
export type ToastColors = { bg: string; fg: string; line: string; mark: string; error: string }

/**
 * Everything the page needs to draw one pill, as plain data. Both schemes travel, because only the page knows
 * whether the computer is in dark mode (the worker has no `matchMedia`).
 */
export type ToastSpec = {
  text: string
  tone: ToastTone
  position: NotifyPosition
  ms: number
  light: ToastColors
  dark: ToastColors
}

function colors(theme: Exclude<ThemeId, 'system'>, accent: AccentId, style: NotifyStyle): ToastColors {
  const t = themes[theme]
  const a = accents[accent][t.scheme]
  if (style === 'accent') return { bg: a.color, fg: a.on, line: a.color, mark: a.on, error: a.on }
  return { bg: t.card, fg: t.fg, line: t.line, mark: a.color, error: t.danger }
}

/** The pill for a message, drawn as `appearance` says */
export function toastSpec(text: string, tone: ToastTone, appearance: { theme: ThemeId; accent: AccentId; notifications: Notifications }): ToastSpec {
  const n = appearance.notifications
  const pick = (scheme: 'light' | 'dark'): ToastColors => {
    if (n.style === 'dark') return colors('dark', appearance.accent, 'theme')
    if (n.style === 'light') return colors('light', appearance.accent, 'theme')
    const theme = appearance.theme === 'system' ? scheme : appearance.theme
    return colors(theme, appearance.accent, n.style)
  }
  return { text: text.slice(0, 200), tone, position: n.position, ms: Math.round(n.seconds * 1000), light: pick('light'), dark: pick('dark') }
}

/** The mark on the toolbar button when a pill cannot be shown (browser pages, the new tab page) or notifications are off */
export const badgeFor = (tone: ToastTone) => (tone === 'error' ? '✗' : '✓')
