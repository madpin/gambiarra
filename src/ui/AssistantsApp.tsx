import type { FeatureSettings } from '../core/settings'
import { ActivityPanel, BridgePanel, LinkStatus } from './Bridge'
import type { Update } from './hooks'
import { InboxPanel, useInbox } from './Inbox'
import { FeatureRow, PageHeader, Section, Tabs } from './kit'
import { PageApisPanel } from './PageApis'
import { SkillApp } from './SkillApp'
import { useEffect, useState } from 'preact/hooks'
import { BRIDGE_KEY, loadBridgeConfig } from '../features/bridge/store'
import type { Toggle } from './toggles'

export function AssistantsApp({ settings: s, update, toggle, tab, setup, logCount }: { settings: FeatureSettings; update: Update; toggle: Toggle; tab: string; setup: boolean; logCount: number }) {
  const current = tab === 'activity' || tab === 'skill' || tab === 'inbox' || tab === 'apis' ? tab : 'connection'
  const inbox = useInbox()
  const readOn = useReadOn()
  return (
    <>
      <PageHeader icon="bot" title="Assistants" summary="Let code assistants like Claude Code and Codex work with your browser: read a page without its ads, find its images, list your tabs. You decide what they may do, and everything they do is listed in Activity." />
      <Tabs base="assistants" current={current} items={[{ id: 'connection', label: 'Connection' }, { id: 'inbox', label: 'Inbox', badge: inbox?.length || undefined }, { id: 'apis', label: 'Page APIs' }, { id: 'activity', label: 'Activity', badge: logCount || undefined }, { id: 'skill', label: 'Skill' }]} />
      {current === 'connection' ? (
        <>
          <Section>
            <FeatureRow title="Browser bridge" description={<>Starts a small helper while it is on. No password, no server to run. <LinkStatus enabled={s.bridge.enabled} /></>} enabled={s.bridge.enabled} onToggle={toggle('bridge')} />
          </Section>
          <BridgePanel settings={s} update={update} setup={setup} />
        </>
      ) : current === 'skill' ? (
        <SkillApp />
      ) : current === 'apis' ? (
        <PageApisPanel readOn={readOn} />
      ) : current === 'inbox' ? (
        <InboxPanel bridgeOn={s.bridge.enabled} />
      ) : (
        <ActivityPanel />
      )}
    </>
  )
}

/** Whether "Read page content" is ticked, kept current while the page is open */
function useReadOn() {
  const [on, setOn] = useState(true)
  useEffect(() => {
    const refresh = () => loadBridgeConfig().then(c => setOn(c.capabilities.includes('read')))
    refresh()
    const listen = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'local' && BRIDGE_KEY in changes && refresh()
    chrome.storage.onChanged.addListener(listen)
    return () => chrome.storage.onChanged.removeListener(listen)
  }, [])
  return on
}
