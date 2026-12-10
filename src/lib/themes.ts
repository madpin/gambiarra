/**
 * Appearance: themes and accents as plain tokens. They are applied as CSS variables (ui/appearance.ts), and a test
 * checks the contrast of every theme and accent pair, so a new theme cannot ship unreadable.
 */
import { type Notifications, defaultNotifications, normalizeNotifications } from './notify'

/** Where the appearance is kept, in storage.local (per computer) */
export const APPEARANCE_KEY = 'appearance'

export const themeIds =['system', 'light', 'paper', 'dark', 'graphite', 'midnight'] as const
export type ThemeId = (typeof themeIds)[number]
export type ResolvedTheme = Exclude<ThemeId, 'system'>

export const accentIds = ['indigo', 'blue', 'teal', 'green', 'violet', 'rose', 'amber', 'slate'] as const
export type AccentId = (typeof accentIds)[number]

/** `notifications`: the pill pages show when Gambiarra did something there (lib/notify) */
export type Appearance = { theme: ThemeId; accent: AccentId; notifications: Notifications }
export const defaultAppearance: Appearance = { theme: 'system', accent: 'indigo', notifications: defaultNotifications() }

export type ThemeTokens = {
  label: string
  description: string
  scheme: 'light' | 'dark'
  bg: string
  card: string
  fg: string
  muted: string
  line: string
  danger: string
  ok: string
  warn: string
}

export const themes: Record<ResolvedTheme, ThemeTokens> = {
  light: { label: 'Light', description: 'Clean and bright', scheme: 'light', bg: '#f5f6fa', card: '#ffffff', fg: '#1a1d24', muted: '#586070', line: '#e3e6ee', danger: '#b3261e', ok: '#17703e', warn: '#8f5400' },
  paper: { label: 'Paper', description: 'Warm, easy on the eyes', scheme: 'light', bg: '#f6f2ea', card: '#fffdf8', fg: '#2a2620', muted: '#645c4f', line: '#e6dfd0', danger: '#a8281d', ok: '#17703e', warn: '#85500a' },
  dark: { label: 'Dark', description: 'Low light', scheme: 'dark', bg: '#101218', card: '#191c26', fg: '#eceef4', muted: '#a3aabb', line: '#2a2f3c', danger: '#ff8f84', ok: '#5bd994', warn: '#ffc766' },
  graphite: { label: 'Graphite', description: 'Neutral gray, no blue', scheme: 'dark', bg: '#141414', card: '#1e1e1f', fg: '#ececec', muted: '#a6a6a8', line: '#323234', danger: '#ff9187', ok: '#63dc99', warn: '#ffc866' },
  midnight: { label: 'Midnight', description: 'Deep navy', scheme: 'dark', bg: '#0b1020', card: '#121a30', fg: '#e6ebf8', muted: '#9fabc8', line: '#222d4a', danger: '#ff9187', ok: '#5ddc97', warn: '#ffc766' },
}

/** One accent in a light theme and in a dark one, with the text color that goes on top of it */
export type AccentTokens = { label: string; light: { color: string; on: string }; dark: { color: string; on: string } }

export const accents: Record<AccentId, AccentTokens> = {
  indigo: { label: 'Indigo', light: { color: '#3b4fd6', on: '#ffffff' }, dark: { color: '#a5b4ff', on: '#0b1030' } },
  blue: { label: 'Blue', light: { color: '#1760c4', on: '#ffffff' }, dark: { color: '#8ab4f8', on: '#08203f' } },
  teal: { label: 'Teal', light: { color: '#0a6f68', on: '#ffffff' }, dark: { color: '#4fd1c5', on: '#04211e' } },
  green: { label: 'Green', light: { color: '#17703e', on: '#ffffff' }, dark: { color: '#5fd48c', on: '#05230f' } },
  violet: { label: 'Violet', light: { color: '#6a3bcc', on: '#ffffff' }, dark: { color: '#bba2ff', on: '#1a0a3d' } },
  rose: { label: 'Rose', light: { color: '#b81f56', on: '#ffffff' }, dark: { color: '#ff93b4', on: '#3d0716' } },
  amber: { label: 'Amber', light: { color: '#9a4a07', on: '#ffffff' }, dark: { color: '#fbbf24', on: '#2b1c00' } },
  slate: { label: 'Slate', light: { color: '#46546a', on: '#ffffff' }, dark: { color: '#cbd5e1', on: '#0f172a' } },
}

export const isTheme = (v: unknown): v is ThemeId => (themeIds as readonly unknown[]).includes(v)
export const isAccent = (v: unknown): v is AccentId => (accentIds as readonly unknown[]).includes(v)

export function normalizeAppearance(raw: unknown): Appearance {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  return {
    theme: isTheme(r.theme) ? r.theme : defaultAppearance.theme,
    accent: isAccent(r.accent) ? r.accent : defaultAppearance.accent,
    notifications: normalizeNotifications(r.notifications),
  }
}

/** "System" is whichever of light and dark the computer is using */
export const resolveTheme = (theme: ThemeId, systemDark: boolean): ResolvedTheme => (theme === 'system' ? (systemDark ? 'dark' : 'light') : theme)

/** The CSS variables for a theme and an accent: everything the stylesheet colors itself with */
export function cssVariables(theme: ResolvedTheme, accent: AccentId): Record<string, string> {
  const t = themes[theme]
  const a = accents[accent][t.scheme]
  const dark = t.scheme === 'dark'
  return {
    '--bg': t.bg,
    '--card': t.card,
    '--fg': t.fg,
    '--muted': t.muted,
    '--line': t.line,
    '--danger': t.danger,
    '--ok': t.ok,
    '--warn': t.warn,
    '--accent': a.color,
    '--on-accent': a.on,
    '--accent-soft': `color-mix(in srgb, ${a.color} ${dark ? 14 : 9}%, transparent)`,
    '--warn-soft': `color-mix(in srgb, ${t.warn} 14%, transparent)`,
    '--top': `color-mix(in srgb, ${t.bg} 88%, transparent)`,
    '--shadow': dark ? '0 1px 2px #0008' : '0 1px 2px #1a1d2410, 0 6px 18px #1a1d240a',
    'color-scheme': t.scheme,
  }
}
