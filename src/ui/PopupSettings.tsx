/** Choosing what the toolbar popup shows: a preset, the sections in order, and the quick actions. On the Appearance page. */
import { useEffect, useRef } from 'preact/hooks'
import { type PopupLayout, applyPreset, currentPreset, moveSection, popupActionChoices, popupPresets, popupSections, toggleSection } from '../lib/popup-layout'
import { Icon } from './icons'
import { Check, Choice, Row, Section, Switch } from './kit'
import { usePopupLayout } from './popupLayout'

export function PopupSettings() {
  const { layout, ready, set } = usePopupLayout()
  const anchor = useRef<HTMLDivElement>(null)
  // The popup's "Customize" link lands here
  useEffect(() => void (ready && location.hash.includes('popup') && anchor.current?.scrollIntoView({ block: 'start' })), [ready])
  if (!ready) return null

  const preset = currentPreset(layout)
  const setActions = (actions: string[]) => set({ ...layout, actions })
  const actionsOn = layout.sections.some(s => s.id === 'actions' && s.on)
  return (
    <div ref={anchor} id="popup-settings">
      <Section title="Toolbar popup" description="What you see when you click Gambiarra’s button in the toolbar, and in which order. Sections about a feature only show while that feature is on. Kept on this computer.">
        <Row title="Start from" description={preset ? popupPresets.find(p => p.id === preset)!.description : 'Your own choice of sections'} stacked>
          <Choice<string> label="Popup preset" value={preset ?? ''} options={popupPresets.map(p => ({ value: p.id, label: p.title }))} onChange={id => set(applyPreset(layout, id))} />
        </Row>
        {layout.sections.map((s, i) => (
          <Row key={s.id} title={popupSections[s.id].title} description={popupSections[s.id].description}>
            <div class="row">
              <button class="icon quiet" aria-label={`Move ${popupSections[s.id].title} up`} disabled={i === 0} onClick={() => set(moveSection(layout, s.id, -1))}><Icon name="chevron-up" size={18} /></button>
              <button class="icon quiet" aria-label={`Move ${popupSections[s.id].title} down`} disabled={i === layout.sections.length - 1} onClick={() => set(moveSection(layout, s.id, 1))}><Icon name="chevron-down" size={18} /></button>
              <Switch label={`Show ${popupSections[s.id].title} in the popup`} checked={s.on} onChange={on => set(toggleSection(layout, s.id, on))} />
            </div>
          </Row>
        ))}
        {actionsOn && <QuickActionPicker layout={layout} setActions={setActions} />}
      </Section>
    </div>
  )
}

function QuickActionPicker({ layout, setActions }: { layout: PopupLayout; setActions: (a: string[]) => void }) {
  return (
    <Row title="Quick actions" description="The buttons in the Quick actions section, in the order you tick them. Ones that cannot run on a page (or need a feature that is off) are left out there." stacked>
      <div class="popup-action-picks">
        {popupActionChoices.map(a => (
          <Check key={a.id} label={a.title} checked={layout.actions.includes(a.id)} onChange={on => setActions(on ? [...layout.actions, a.id] : layout.actions.filter(x => x !== a.id))} />
        ))}
      </div>
    </Row>
  )
}
