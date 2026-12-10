/** Page actions: things you do to the page you are on (the share shortcut, the compass gestures) */
import type { FeatureSettings } from '../core/settings'
import { GestureSettings } from './Gestures'
import { linkFormatLabels, linkFormats } from '../lib/links'
import type { Update } from './hooks'
import { Shortcut } from './Keys'
import { Choice, FeatureRow, PageHeader, Row, Section, Switch } from './kit'
import type { Toggle } from './toggles'

/** Needs a content script on every page: Firefox builds do not offer optional host access */
const gesturesSupported = !!chrome.runtime.getManifest().optional_host_permissions?.length

export function PageActionsApp({ settings: s, update, toggle }: { settings: FeatureSettings; update: Update; toggle: Toggle }) {
  return (
    <>
      <PageHeader icon="sliders" title="Page actions" summary="Act on the page you are on: copy a clean link with a shortcut, or double-click and flick the mouse. Each is off until you switch it on." />
      <Section id="actions-sharing" title="Sharing" description="Getting a page to someone else.">
        <FeatureRow title="Share page shortcut" description={<>Copies a clean link to the current page: <Shortcut command="share-page" /> <span class="muted">(change it in the browser’s shortcut settings)</span></>} enabled={s.share.enabled} onToggle={toggle('share')}>
          <Row title="Remove tracking parameters" description="utm_*, fbclid, gclid and friends"><Switch label="Remove tracking parameters" checked={s.share.stripTracking} onChange={stripTracking => update('share', { stripTracking })} /></Row>
          <Row title="Copy as" description="What lands in your clipboard, from the shortcut, the popup and the “Copy link” gestures">
            <Choice label="Copy as" value={s.share.format} onChange={format => update('share', { format })} options={linkFormats.map(value => ({ value, label: linkFormatLabels[value] }))} />
          </Row>
        </FeatureRow>
      </Section>
      {gesturesSupported && (
        <Section id="actions-gestures" title="Gestures" description="Act on a page without reaching for the toolbar.">
          <FeatureRow title="Compass gestures" description="Double-click an empty part of a page and a compass appears. Move the mouse toward a direction to run its action. Escape or a click closes it. Hold ⌥ Option while double-clicking to open it over text or a picture too. Asks for access to all sites, to show the compass on any page." enabled={s.gestures.enabled} onToggle={toggle('gestures')}>
            <p class="muted small gesture-note">It stays away from fields, links and buttons, and from apps that use double-click themselves (documents, spreadsheets, maps). The browser lets no extension run on its own pages, the Chrome Web Store, the PDF viewer or the new tab page, so it never appears there. Pages that were open before an update get it again by themselves.</p>
            <GestureSettings value={s.gestures.actions} onChange={actions => update('gestures', { actions })} />
          </FeatureRow>
        </Section>
      )}
    </>
  )
}
