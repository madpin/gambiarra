import { type AccentId, type Appearance, type ThemeId, accentIds, accents, cssVariables, themeIds, themes, type ResolvedTheme } from '../lib/themes'
import { type NotifyPosition, type NotifyStyle, type Notifications, notifyDurations, notifyPositionLabels, notifyPositions, notifyStyleLabels, notifyStyles, toastSpec } from '../lib/notify'
import { showToast } from '../features/shared/toast'
import { Choice, PageHeader, Row, Section, Switch } from './kit'
import { PopupSettings } from './PopupSettings'

/** A screen, with a spot for each place the pill can go */
function PositionPicker({ value, onChange }: { value: NotifyPosition; onChange: (p: NotifyPosition) => void }) {
  return (
    <div class="notify-screen" role="radiogroup" aria-label="Where notifications appear">
      {notifyPositions.map(p => (
        <button key={p} type="button" class={`notify-spot at-${p} ${value === p ? 'on' : ''}`} role="radio" aria-checked={value === p} aria-label={notifyPositionLabels[p]} title={notifyPositionLabels[p]} onClick={() => onChange(p)}>
          <i />
        </button>
      ))}
    </div>
  )
}

function NotificationSettings({ appearance, set }: { appearance: Appearance; set: (a: Appearance) => void }) {
  const n = appearance.notifications
  const change = (patch: Partial<Notifications>, sample = true) => {
    const next = { ...appearance, notifications: { ...n, ...patch } }
    set(next)
    // Show what it will look like, right away
    if (sample && next.notifications.enabled) showToast(toastSpec('Link copied', 'ok', next))
  }
  return (
    <Section title="Notifications" description="The pill a page shows when Gambiarra did something there: a link copied by the shortcut, a gesture, a page sent to assistants.">
      <Row title="Show notifications" description="Off: only a ✓ or ✗ on the toolbar button, for a moment. Browser pages (settings, the new tab page) always get the toolbar mark: no extension may draw on them.">
        <Switch checked={n.enabled} onChange={on => change({ enabled: on })} label="Show notifications" />
      </Row>
      {n.enabled && (
        <>
          <Row title="Where" description={notifyPositionLabels[n.position]}>
            <PositionPicker value={n.position} onChange={position => change({ position })} />
          </Row>
          <Row title="Style" description={notifyStyleLabels[n.style].hint} stacked>
            <Choice<NotifyStyle> label="Notification style" value={n.style} options={notifyStyles.map(s => ({ value: s, label: notifyStyleLabels[s].label }))} onChange={style => change({ style })} />
          </Row>
          <Row title="How long" description="Before the pill fades away">
            <Choice<string> label="How long notifications stay" value={String(n.seconds)} options={notifyDurations.map(d => ({ value: String(d), label: `${d} s` }))} onChange={v => change({ seconds: Number(v) })} />
          </Row>
          <Row title="Try it" description="Shows one on this page, as pages will show it">
            <button type="button" onClick={() => showToast(toastSpec('Link copied', 'ok', appearance))}>Show a sample</button>
          </Row>
        </>
      )}
    </Section>
  )
}

/** A small picture of a theme: its background, a card, some text and the accent */
function Preview({ theme, accent }: { theme: ResolvedTheme; accent: AccentId }) {
  const v = cssVariables(theme, accent)
  return (
    <span class="theme-preview" aria-hidden="true" style={{ background: v['--bg'], borderColor: v['--line'] }}>
      <span class="tp-top" style={{ background: v['--card'], borderColor: v['--line'] }}><i style={{ background: v['--accent'] }} /><b style={{ background: v['--muted'] }} /></span>
      <span class="tp-card" style={{ background: v['--card'], borderColor: v['--line'] }}>
        <b style={{ background: v['--fg'] }} />
        <b style={{ background: v['--muted'], width: '70%' }} />
        <i style={{ background: v['--accent'] }} />
      </span>
    </span>
  )
}

export function AppearanceApp({ appearance, set }: { appearance: Appearance; set: (a: Appearance) => void }) {
  const choose = (theme: ThemeId) => set({ ...appearance, theme })
  const previewTheme = (id: ThemeId): ResolvedTheme => (id === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : id)
  return (
    <>
      <PageHeader icon="palette" title="Appearance" summary="Choose a theme, an accent color, how notifications look, and what the toolbar popup shows. They apply to these settings, the toolbar popup and the notifications pages show, and are kept on this computer." />
      <Section title="Theme" description="System follows your computer's light and dark setting.">
        <div class="themes" role="radiogroup" aria-label="Theme">
          {themeIds.map(id => (
            <button key={id} class={`theme-card ${appearance.theme === id ? 'on' : ''}`} role="radio" aria-checked={appearance.theme === id} onClick={() => choose(id)}>
              <Preview theme={previewTheme(id)} accent={appearance.accent} />
              <span class="theme-name">{id === 'system' ? 'System' : themes[id].label}</span>
              <span class="muted small">{id === 'system' ? 'Matches your computer' : themes[id].description}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Accent color" description="Buttons, switches and highlights. Every combination is checked for readable contrast.">
        <div class="accents" role="radiogroup" aria-label="Accent color">
          {accentIds.map(id => (
            <button key={id} class={`accent-pick ${appearance.accent === id ? 'on' : ''}`} role="radio" aria-checked={appearance.accent === id} onClick={() => set({ ...appearance, accent: id })}>
              <span class="accent-dot" style={{ background: accents[id].light.color }} />
              {accents[id].label}
            </button>
          ))}
        </div>
      </Section>
      <NotificationSettings appearance={appearance} set={set} />
      <PopupSettings />
    </>
  )
}
