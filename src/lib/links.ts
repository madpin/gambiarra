/**
 * The text that lands in the clipboard when you copy a link to a page: one place for the share
 * shortcut, the popup and the compass gestures. Pure (no browser APIs), unit tested.
 */
import { cleanUrl } from './closing'

export const linkFormats = ['url', 'markdown', 'text'] as const
export type LinkFormat = (typeof linkFormats)[number]

export const linkFormatLabels: Record<LinkFormat, string> = { url: 'Plain link', markdown: 'Markdown link', text: 'Title and link' }

export type LinkOptions = { stripTracking: boolean; format: LinkFormat }

/** A page title that is safe inside `[ ... ]` and on one line */
const cleanTitle = (title: string) => title.replace(/\s+/g, ' ').replace(/[[\]]/g, '').trim()

export function formatLink(page: { title?: string; url: string }, { stripTracking, format }: LinkOptions): string {
  const url = stripTracking ? cleanUrl(page.url) : page.url
  const title = cleanTitle(page.title ?? '') || url
  if (format === 'markdown') return `[${title}](${url.replace(/\)/g, '%29')})`
  if (format === 'text') return title === url ? url : `${title} — ${url}`
  return url
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * A link that pastes as the page title, linked, where rich text is understood (docs, mail, chat), and as
 * "title — link" everywhere else.
 */
export function richLink(page: { title?: string; url: string }, { stripTracking }: Pick<LinkOptions, 'stripTracking'>): { html: string; text: string } {
  const url = stripTracking ? cleanUrl(page.url) : page.url
  const title = cleanTitle(page.title ?? '') || url
  return { html: `<a href="${escapeHtml(url)}">${escapeHtml(title)}</a>`, text: title === url ? url : `${title} — ${url}` }
}

export const normalizeLinkFormat = (value: unknown): LinkFormat => ((linkFormats as readonly unknown[]).includes(value) ? (value as LinkFormat) : 'url')
