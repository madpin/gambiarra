/**
 * The building blocks every settings page is made of, so that every feature looks and behaves the same:
 *
 *   PageHeader   icon, title, summary and the page's main actions
 *   Tabs         the sections of one app
 *   Section      a titled card
 *   Row          one setting: its name and explanation on the left, its control on the right
 *   FeatureRow   a Row with an on/off switch; its own settings unfold underneath while it is on
 *   Choice       a row of option buttons (a segmented control)
 *
 * A feature that needs a permission or a wizard before it can be switched on passes its own `onToggle`.
 */
import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { inlineTokens } from '../lib/changelog'
import { Icon, type IconName } from './icons'

/** `**bold**`, `code` and links inside a line of text, as elements (never as HTML) */
/** A line of markdown. A relative `.md` link calls `onLocalLink` (the skill viewer switches documents); without it, it is plain text. */
export function Inline({ text, onLocalLink }: { text: string; onLocalLink?: (href: string) => void }) {
  return (
    <>
      {inlineTokens(text).map((t, i) =>
        t.type === 'bold' ? <strong key={i}>{t.text}</strong>
        : t.type === 'code' ? <code key={i}>{t.text}</code>
        : t.type === 'key' ? <kbd key={i}>{t.text}</kbd>
        : t.type === 'link' && t.local ? (onLocalLink ? <a key={i} href={`#${location.hash.slice(1)}`} onClick={e => (e.preventDefault(), onLocalLink(t.href!))}>{t.text}</a> : t.text)
        : t.type === 'link' ? <a key={i} href={t.href} target="_blank" rel="noreferrer">{t.text}</a>
        : t.text,
      )}
    </>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean, input: HTMLInputElement) => void; label: string }) {
  return (
    <span class="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={e => onChange(e.currentTarget.checked, e.currentTarget)} />
    </span>
  )
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label class="check">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.currentTarget.checked)} />
      {label}
    </label>
  )
}

export function PageHeader({ icon, title, summary, actions }: { icon?: IconName; title: string; summary?: ComponentChildren; actions?: ComponentChildren }) {
  return (
    <header class="page-head">
      {icon && <span class="icon-big" aria-hidden="true"><Icon name={icon} size={26} /></span>}
      <div class="grow">
        <h1>{title}</h1>
        {summary && <p class="muted">{summary}</p>}
      </div>
      {actions && <div class="page-actions">{actions}</div>}
    </header>
  )
}

export function Tabs({ items, current, base }: { items: { id: string; label: string; badge?: string | number }[]; current: string; base: string }) {
  return (
    <nav class="tabs" aria-label="Sections">
      {items.map(t => (
        <a key={t.id} href={`#${base}${t.id === items[0].id ? '' : `/${t.id}`}`} class={current === t.id ? 'active' : ''} aria-current={current === t.id ? 'page' : undefined}>
          {t.label}
          {t.badge !== undefined && <span class="badge">{t.badge}</span>}
        </a>
      ))}
    </nav>
  )
}

/**
 * A titled group of rows. With an `id` it can be folded: the header is a button, and open or closed is remembered.
 * Folded sections stay in the page (hidden), so what is inside keeps its state.
 */
export function Section({ id, title, description, actions, children, defaultOpen = true }: { id?: string; title?: string; description?: ComponentChildren; actions?: ComponentChildren; children: ComponentChildren; defaultOpen?: boolean }) {
  const key = id ? `gambiarra:section:${id}` : undefined
  const [open, setOpen] = useState(() => {
    const saved = key ? localStorage.getItem(key) : null
    return saved ? saved === 'open' : defaultOpen
  })
  const toggle = () => {
    setOpen(!open)
    if (key) localStorage.setItem(key, open ? 'closed' : 'open')
  }
  const body = `${key ?? 'section'}-body`
  return (
    <section class={`section ${id ? 'foldable' : ''} ${open ? '' : 'folded'}`}>
      {(title || actions) && (
        <div class="section-head">
          {id && title ? (
            <button type="button" class="section-toggle grow" aria-expanded={open} aria-controls={body} onClick={toggle}>
              <Icon name={open ? 'chevron-down' : 'chevron-right'} size={18} />
              <span class="section-title">
                <h2>{title}</h2>
                {description && <span class="muted">{description}</span>}
              </span>
            </button>
          ) : (
            <div class="grow">
              {title && <h2>{title}</h2>}
              {description && <p class="muted">{description}</p>}
            </div>
          )}
          {actions}
        </div>
      )}
      <div id={body} class="section-body" hidden={!open}>{children}</div>
    </section>
  )
}

export function Row({ title, description, children, stacked }: { title: ComponentChildren; description?: ComponentChildren; children?: ComponentChildren; stacked?: boolean }) {
  return (
    <div class={`setting ${stacked ? 'stacked' : ''}`}>
      <div class="setting-text">
        <div class="setting-title">{title}</div>
        {description && <div class="muted">{description}</div>}
      </div>
      {children && <div class="setting-control">{children}</div>}
    </div>
  )
}

export function FeatureRow({ title, description, enabled, onToggle, children }: { title: string; description: ComponentChildren; enabled: boolean; onToggle: (on: boolean, input: HTMLInputElement) => void; children?: ComponentChildren }) {
  return (
    <div class={`feature ${enabled ? 'is-on' : ''}`}>
      <Row title={title} description={description}>
        <Switch checked={enabled} onChange={onToggle} label={title} />
      </Row>
      {enabled && children ? <div class="feature-settings">{children}</div> : null}
    </div>
  )
}

export function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div class="choice" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.value} type="button" class={value === o.value ? 'on' : ''} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'warn'; children: ComponentChildren }) {
  return <div class={`notice ${kind}`}>{children}</div>
}

export function CopyCode({ children }: { children: string }) {
  return (
    <div class="row">
      <code class="grow codeblock">{children}</code>
      <button onClick={() => navigator.clipboard.writeText(children)}>Copy</button>
    </div>
  )
}
