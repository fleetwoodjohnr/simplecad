import { useEffect, useRef, useState } from 'react'
import type { BodyInfo, HoleSettings, JointNote, RoundNote, ThreadSettings } from '@/shared/engine-protocol'
import { anyUnfit, JointPositions, type Placing } from './JointPositions'
import type { Spots } from './jointSpots'
import fits from '../../../../data/fits.json'
import metric from '../../../../data/threads/iso_metric.json'
import printed from '../../../../data/threads/printed.json'
import unc from '../../../../data/threads/unc.json'
import unf from '../../../../data/threads/unf.json'
import bsp from '../../../../data/threads/bsp.json'
import npt from '../../../../data/threads/npt.json'
import { Btn, inputCls, useLivePreview, More, firstField } from '../ui'

const threadDefaults: ThreadOptions = {
  designation: '', clearance: 'normal', form: 'printed', from_end: 'top', left_hand: 'false', tooth_depth: ''
}
export const defaultThreadSettings: ThreadSettings = { ...threadDefaults, length: '0 mm', resize: 'false' }
export const defaultHoleSettings: HoleSettings = {
  ...threadDefaults, style: 'simple', depth_mode: 'through', diameter: '6 mm', depth: '10 mm',
  counterbore_diameter: '', counterbore_depth: '', countersink_diameter: '', countersink_angle: '90 °',
  thread_length: '0 mm'
}
export const threadTables = [
  ['Metric', metric.sizes], ['Printed', printed.sizes], ['UNC', unc.sizes],
  ['UNF', unf.sizes], ['BSP', bsp.sizes], ['NPT', npt.sizes]
] as const

type ThreadOptions = Pick<ThreadSettings, 'designation' | 'clearance' | 'form' | 'from_end' | 'left_hand' | 'tooth_depth'>

function ThreadOptionsFields({ options, onChange }: { options: ThreadOptions; onChange: (settings: Partial<ThreadOptions>) => void }) {
  return <>
    <label className="grid gap-1">Thread size
      <select className={inputCls} value={options.designation} onChange={(event) => onChange({ designation: event.target.value })}>
        <option value="">Closest standard size</option>
        {threadTables.map(([name, sizes]) => <optgroup key={name} label={name}>
          {sizes.map(({ designation }) => <option key={designation} value={designation}>{designation}</option>)}
        </optgroup>)}
      </select>
    </label>
    <label className="grid gap-1">Thread clearance
      <select className={inputCls} value={options.clearance}
        onChange={(event) => onChange({ clearance: event.target.value as ThreadSettings['clearance'] })}>
        {Object.entries(fits.thread_clearance).map(([key, fit]) => <option key={key} value={key}>{fit.label} · {fit.clearance} mm</option>)}
      </select>
    </label>
    <div className="grid grid-cols-2 gap-2">
      <label className="grid min-w-0 gap-1">Profile
        <select className={inputCls} value={options.form} onChange={(event) => onChange({ form: event.target.value as ThreadSettings['form'] })}>
          <option value="printed">Printed</option><option value="iso">ISO</option>
        </select>
      </label>
      <label className="grid min-w-0 gap-1">Start at
        <select className={inputCls} value={options.from_end} onChange={(event) => onChange({ from_end: event.target.value as ThreadSettings['from_end'] })}>
          <option value="top">Top</option><option value="bottom">Bottom</option>
        </select>
      </label>
    </div>
    <ExpressionField label="Thread depth" value={options.tooth_depth ?? ''} placeholder="Standard for the size"
      onChange={(tooth_depth) => onChange({ tooth_depth })} />
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={options.left_hand === 'true'} onChange={(event) => onChange({ left_hand: event.target.checked ? 'true' : 'false' })} />
      Left-hand thread
    </label>
  </>
}

function ExpressionField({ label, value, onChange, placeholder, first }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; first?: boolean
}) {
  return <label className="grid gap-1">{label}
    <input className={inputCls} maxLength={255} value={value} placeholder={placeholder} {...(first ? firstField : {})}
      onChange={(event) => onChange(event.target.value)} />
  </label>
}

/** Apply and Cancel; the result previews by itself whenever `live` (the settings and where) changes. `blocked`: it
 * previews, but Apply waits (a hole that can't be drilled). */
function FaceActions({ enabled, blocked, live, onPreview, onCancel }: { enabled: boolean; blocked?: boolean; live: string; onPreview: () => void; onCancel: () => void }) {
  useLivePreview(live, enabled, onPreview)
  return <div className="panel-actions flex gap-2">
    <Btn type="submit" size="sm" variant="primary" disabled={!enabled || blocked}>Apply</Btn>
    <Btn type="button" size="sm" onClick={onCancel}>Cancel</Btn>
  </div>
}

interface FacePanelProps {
  preset?: Record<string, string>
  selected: boolean
  /** Where it goes (the picked face and point): a new place previews again. */
  at?: string
  busy: boolean
  onChange: () => void
  onCancel: () => void
}

/** A round side's hole place, as typed or dragged; the clicked (or saved) one where absent. */
export type RoundPlace = Partial<Pick<HoleSettings, 'around' | 'along'>>

export function HolePanel({ bodies, body, preset, initial, selected, at, busy, spots, note, placing, onSpots, ticked, onTicked, curved, round, place, onPlace, onChange, onCancel, onPreview, onApply }: FacePanelProps & {
  bodies: BodyInfo[]; body?: number
  /** The hole is in a round side: it has an angle and a distance along instead of places on a face. */
  curved: boolean
  round?: RoundNote
  place?: RoundPlace
  onPlace: (place: RoundPlace) => void
  /** The holes' places, when moved from where the face's middle (or the saved step) puts them ([]: back to the middle). */
  spots?: Spots
  /** The preview's rating of the places. */
  note?: JointNote
  /** How the places are shown, and which one is being worked on. */
  placing?: Placing
  /** The holes ticked to be worked on together. */
  ticked: number[]
  onTicked: (ticked: number[]) => void
  onSpots: (spots: Spots | undefined) => void
  /** Settings to start from (a threaded hole that matches a thread), under any saved ones. */
  initial?: Partial<HoleSettings>
  onPreview: (settings: HoleSettings, untilBody?: number) => void
  onApply: (settings: HoleSettings, untilBody?: number) => void
}) {
  const [settings, setSettings] = useState<HoleSettings>(() => ({ ...defaultHoleSettings, ...initial, ...preset }))
  const [target, setTarget] = useState<number>()
  const values = (patch: Partial<HoleSettings>) => { setSettings((current) => ({ ...current, ...patch })); onChange() }
  const field = (key: keyof HoleSettings, label: string, placeholder?: string, first = false) =>
    <ExpressionField label={label} value={settings[key] ?? ''} onChange={(value) => values({ [key]: value })} placeholder={placeholder} first={first} />
  const until = settings.depth_mode === 'to_object' ? target : undefined
  const sent: HoleSettings = { ...settings, ...(spots ? { positions: JSON.stringify(spots) } : {}), ...place }
  const enabled = selected && !!settings.diameter.trim() && [sent.around, sent.along].every((value) => value === undefined || !!value.trim()) &&
    (settings.depth_mode !== 'to_object' || !!preset || (until !== undefined && until !== body))
  const placed = spots?.length ? spots : undefined
  const unfit = curved ? round?.status === 'invalid' : !!note && anyUnfit(note, placed)
  const tidy = (value: number) => Math.round(value * 100) / 100
  const roundField = (key: keyof RoundPlace, label: string, shown: string) => <label className="grid min-w-0 gap-1">{label}
    <input className={inputCls} maxLength={255} value={sent[key] ?? shown}
      onChange={(event) => { onPlace({ ...place, [key]: event.target.value }); onChange() }} />
  </label>
  const submit = (run: typeof onApply) => { if (enabled && !busy) run(sent, until) }
  // A dragged hole is rated as it moves, not only once it rests.
  const latest = useRef(() => {})
  latest.current = () => { if (spots || place) submit(onPreview) }
  useEffect(() => latest.current(), [JSON.stringify([spots, place])])
  return <form aria-label="Hole" className="shrink-0 text-xs"
    onSubmit={(event) => { event.preventDefault(); if (!unfit) submit(onApply) }}>
    <fieldset disabled={busy} className="grid gap-2">
      {!selected && <p>Select a flat face or a round side.</p>}
      {field('diameter', 'Diameter', undefined, true)}
      {selected && curved && <>
        <p role="status" aria-label="Hole ratings" className={!round || round.status === 'ok' ? 'text-text-2' : round.status === 'thin' ? 'text-warn' : 'text-danger'}>
          {!round ? 'Checking…' : round.why || '1 hole, aimed at the axis. Drag its dot to slide it along.'}
        </p>
        <div className="grid grid-cols-2 gap-2">
          {roundField('around', 'Angle around (°)', round ? String(tidy(round.around)) : '')}
          {roundField('along', 'Distance along', round ? `${tidy(round.along)} mm` : '')}
        </div>
        <p className="text-text-2">Distance is from the end that was lower when the hole was made. Both turn with the part.</p>
      </>}
      {selected && !curved && note && placing && <JointPositions noun="hole" placing={placing} ticked={ticked} onTicked={onTicked} note={note} spots={placed ?? note.spots.map((spot) => spot.uv)}
        byHand={placed ? placed.length > 1 || placed[0].some((value) => value !== 0) : !spots && note.byHand} busy={busy}
        onChange={(next) => { onSpots(next); onChange() }} />}
      <label className="grid gap-1">Depth mode
        <select className={inputCls} value={settings.depth_mode}
          onChange={(event) => values({ depth_mode: event.target.value as HoleSettings['depth_mode'] })}>
          <option value="through">Through all</option><option value="blind">To a depth</option>
          {(!preset || preset.depth_mode === 'to_object') && <option value="to_object">To another body</option>}
        </select>
      </label>
      {settings.depth_mode === 'blind' && field('depth', 'Depth')}
      {settings.depth_mode === 'to_object' && !preset && <label className="grid gap-1">Stop at body
        <select className={inputCls} value={target ?? ''} onChange={(event) => {
          setTarget(event.target.value === '' ? undefined : Number(event.target.value)); onChange()
        }}>
          <option value="">Select a body</option>
          {bodies.map((part, index) => index !== body && !part.empty ? <option key={index} value={index}>{part.name}</option> : null)}
        </select>
      </label>}
      <More>
      <label className="grid gap-1">Style
        <select className={inputCls} value={settings.style}
          onChange={(event) => values({ style: event.target.value as HoleSettings['style'] })}>
          <option value="simple">Simple</option><option value="counterbore">Counterbore</option>
          <option value="countersink">Countersink</option><option value="threaded">Threaded</option>
        </select>
      </label>
      {settings.style === 'counterbore' && <>
        {field('counterbore_diameter', 'Recess diameter', '1.8 × diameter')}
        {field('counterbore_depth', 'Recess depth', '0.6 × diameter')}
      </>}
      {settings.style === 'countersink' && <>
        {field('countersink_diameter', 'Recess diameter', '2 × diameter')}
        {field('countersink_angle', 'Recess angle')}
      </>}
      {settings.style === 'threaded' && <>
        <ThreadOptionsFields options={settings} onChange={values} />
        {field('thread_length', 'Threaded length')}
      </>}
      </More>
      <FaceActions enabled={enabled && !busy} blocked={unfit} live={JSON.stringify([sent, until, at])} onCancel={onCancel} onPreview={() => submit(onPreview)} />
    </fieldset>
  </form>
}

export function ThreadPanel({ preset, selected, at, busy, onChange, onCancel, onPreview, onApply }: FacePanelProps & {
  onPreview: (settings: ThreadSettings) => void; onApply: (settings: ThreadSettings) => void
}) {
  const [settings, setSettings] = useState<ThreadSettings>(() => ({ ...defaultThreadSettings, ...preset }))
  const values = (patch: Partial<ThreadSettings>) => { setSettings((current) => ({ ...current, ...patch })); onChange() }
  return <form aria-label="Thread" className="shrink-0 text-xs"
    onSubmit={(event) => { event.preventDefault(); if (selected && !busy) onApply(settings) }}>
    <fieldset disabled={busy} className="grid gap-2">
      {!selected && <p>Select a cylindrical face.</p>}
      <ThreadOptionsFields options={settings} onChange={values} />
      <ExpressionField label="Threaded length" value={settings.length} onChange={(length) => values({ length })} />
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={settings.resize === 'true'} onChange={(event) => values({ resize: event.target.checked ? 'true' : 'false' })} />
        Resize to fit
      </label>
      <FaceActions enabled={selected && !busy} live={JSON.stringify([settings, at])} onCancel={onCancel} onPreview={() => onPreview(settings)} />
    </fieldset>
  </form>
}
