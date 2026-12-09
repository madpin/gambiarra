/**
 * The compass gestures' settings: the eight directions laid out as the compass you will see, presets, and a pad
 * to try it right here. The pad draws the same compass with the same direction rule (`directionOf`), and only says
 * what would run: the real compass is a content script, and the browser runs none on the extension's own pages.
 */
import { useEffect, useRef, useState } from 'preact/hooks'
import { type ActionId, DEAD_ZONE, type Direction, type GestureActions, actionGroups, actions, compassLayout, defaultGestureActions, directionNames, directionOf, directions, gesturePresets, matchingPreset, repeatedDirections } from '../lib/gestures'

const RADIUS = 78
const OFFSETS: Record<Direction, [number, number]> = { n: [0, -1], ne: [0.7071, -0.7071], e: [1, 0], se: [0.7071, 0.7071], s: [0, 1], sw: [-0.7071, 0.7071], w: [-1, 0], nw: [-0.7071, -0.7071] }
const ARROWS: Record<Direction, string> = { n: '↑', ne: '↗', e: '→', se: '↘', s: '↓', sw: '↙', w: '←', nw: '↖' }

function ActionSelect({ dir, value, onChange }: { dir: Direction; value: ActionId; onChange: (a: ActionId) => void }) {
  return (
    <select aria-label={`Action for ${directionNames[dir]}`} value={value} onChange={e => onChange(e.currentTarget.value as ActionId)}>
      <option value="none">{actions.none.label}</option>
      {actionGroups.map(g => <optgroup key={g.label} label={g.label}>{g.ids.map(id => <option key={id} value={id}>{actions[id].label}</option>)}</optgroup>)}
    </select>
  )
}

/** Double-click inside, move toward a direction: it says what would run */
function TryPad({ chosen, onPoint }: { chosen: GestureActions; onPoint: (dir: Direction | undefined) => void }) {
  const pad = useRef<HTMLDivElement>(null)
  const [origin, setOrigin] = useState<{ x: number; y: number }>()
  const [pointed, setPointed] = useState<Direction>()
  const [result, setResult] = useState<string>()

  const close = () => {
    setOrigin(undefined)
    setPointed(undefined)
    onPoint(undefined)
  }
  useEffect(() => {
    if (!origin) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [origin])

  const local = (e: MouseEvent) => {
    const r = pad.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }
  }
  const onDouble = (e: MouseEvent) => {
    const { x, y, w, h } = local(e)
    getSelection()?.removeAllRanges()
    // Kept inside the pad, as the real one is kept on screen
    setOrigin({ x: Math.min(Math.max(x, RADIUS + 26), w - RADIUS - 26), y: Math.min(Math.max(y, RADIUS + 26), h - RADIUS - 26) })
    setResult(undefined)
  }
  const onMove = (e: MouseEvent) => {
    if (!origin) return
    const { x, y } = local(e)
    const dir = directionOf(x - origin.x, y - origin.y, DEAD_ZONE)
    setPointed(dir)
    onPoint(dir)
    if (dir && chosen[dir] !== 'none') {
      setResult(`${ARROWS[dir]} ${directionNames[dir]}: ${actions[chosen[dir]].label}`)
      close()
    }
  }

  return (
    <div ref={pad} class={`try-pad ${origin ? 'open' : ''}`} onDblClick={onDouble} onMouseMove={onMove} onMouseDown={() => origin && close()} onMouseLeave={() => origin && close()} role="application" aria-label="Try the compass: double-click here, then move the mouse toward a direction">
      {!origin && (
        <div class="try-hint">
          {result ? <><span class="muted small">That would run</span><b>{result}</b><span class="muted small">Double-click to try again</span></> : <><b>Try it here</b><span class="muted small">Double-click, then move the mouse toward a direction. Nothing runs; it says what would.</span></>}
        </div>
      )}
      {origin && (
        <div class="try-compass" style={{ left: `${origin.x}px`, top: `${origin.y}px` }} aria-hidden="true">
          <span class="try-dot" />
          {directions.map(dir => (
            <span key={dir} class={`try-dir ${chosen[dir] === 'none' ? 'off' : ''} ${pointed === dir ? 'on' : ''}`} style={{ left: `${OFFSETS[dir][0] * RADIUS}px`, top: `${OFFSETS[dir][1] * RADIUS}px` }} title={actions[chosen[dir]].label}>
              {actions[chosen[dir]].icon}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export function GestureSettings({ value, onChange }: { value: GestureActions; onChange: (actions: GestureActions) => void }) {
  const [pointed, setPointed] = useState<Direction>()
  const preset = matchingPreset(value)
  const repeated = repeatedDirections(value)
  const set = (dir: Direction, action: ActionId) => onChange({ ...value, [dir]: action })
  return (
    <div class="gestures">
      <div class="setting stacked">
        <div class="setting-text">
          <div class="setting-title">Start from a set</div>
          <div class="muted">{preset ? gesturePresets.find(p => p.id === preset)!.summary : 'Your own set. Pick one to start over.'}</div>
        </div>
        <div class="row wrap">
          <div class="choice" role="group" aria-label="Gesture presets">
            {gesturePresets.map(p => (
              <button key={p.id} type="button" class={preset === p.id ? 'on' : ''} aria-pressed={preset === p.id} title={p.summary} onClick={() => onChange({ ...p.actions })}>{p.label}</button>
            ))}
          </div>
          {preset !== 'browse' && <button type="button" onClick={() => onChange(defaultGestureActions())}>Reset to default</button>}
        </div>
      </div>
      <div class="compass-layout">
        <div class="compass-cells">
          {compassLayout.map(cell =>
            cell === 'center' ? (
              <div key="center" class="compass-cell center" aria-hidden="true"><span class="compass-rose">✛</span><span class="muted small">double-click</span></div>
            ) : (
              <label key={cell} class={`compass-cell ${value[cell] === 'none' ? 'empty' : ''} ${pointed === cell ? 'pointed' : ''} ${repeated.includes(cell) ? 'repeated' : ''}`}>
                <span class="compass-cell-head">
                  <span class="compass-icon" aria-hidden="true">{actions[value[cell]].icon || '·'}</span>
                  <span class="compass-dir">{ARROWS[cell]} {directionNames[cell]}</span>
                </span>
                <ActionSelect dir={cell} value={value[cell]} onChange={a => set(cell, a)} />
                {actions[value[cell]].hint && <span class="muted small">{actions[value[cell]].hint}</span>}
                {repeated.includes(cell) && <span class="small warn-text">Also on {repeated.filter(d => d !== cell && value[d] === value[cell]).map(d => directionNames[d]).join(', ')}</span>}
              </label>
            ),
          )}
        </div>
        <TryPad chosen={value} onPoint={setPointed} />
      </div>
    </div>
  )
}
