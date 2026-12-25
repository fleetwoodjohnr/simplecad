import { useEffect, useRef, useState } from 'react'
import { HOOK_TURNS, SCREW_SIZES, SLIDE_STYLES, type ClipJointEdit, type JointNote, type SlideSettings } from '@/shared/engine-protocol'
import { anyUnfit, JointPositions, type Placing } from './JointPositions'
import type { Spots } from './jointSpots'
import { Btn, inputCls, useLivePreview, More } from '../ui'

type Inputs = ClipJointEdit['clipJoint']['inputs']

/** SimpleCAD 0.4's Clip Joint tool defaults: medium PETG snap tabs on the first part at a snug fit, as many as 80 mm
 * spacing gives. */
export const defaultClipJoint: Inputs = {
  style: 'snap_tab', male: 'a', size: 'medium', retention: 'standard', material: 'petg', clearance: '0.15', clearance_preset: 'snug', depth_clearance: '0.3',
  min_wall: '0.8', lead_in: '0.4', count: 0, spacing: '80', edge_offset: '1', seat: true
}
/** Its rails' defaults (`RAIL_DEFAULTS`): two, the way the shared face is longer, in a channel cut if the part is
 * thick enough, with a stop and a detent. */
export const defaultSlide: SlideSettings = {
  rails: 2, insertion: '', female_mode: 'auto', stop: true, detent: true,
  rail_width: '8', rail_height: '3', rail_angle: '15', rail_length: '0'
}
const options = {
  style: [['snap_tab', 'Snap tab'], ['connector', 'Printed connector'], ['tab_slot', 'Tab & slot'], ['hook', 'Hook & slot'], ['peg', 'Peg & hole'], ['screw', 'Screws'],
    ['dovetail', 'Dovetail rail'], ['t_rail', 'T-rail'], ['tongue_groove', 'Tongue & groove']],
  size: [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']],
  retention: [['easy', 'Easy to separate'], ['standard', 'Standard hold'], ['firm', 'Firm hold']],
  material: [['petg', 'PETG'], ['pla', 'PLA']],
  clearance_preset: [['snug', 'Snug fit'], ['sliding', 'Sliding fit'], ['press', 'Press fit'], ['loose', 'Loose fit']]
} as const
const lengths: [keyof Inputs, string][] = [['clearance', 'Clearance (mm, total)'], ['spacing', 'Spacing (mm)'], ['edge_offset', 'Edge offset (mm)'],
  ['depth_clearance', 'Depth clearance (mm)'], ['min_wall', 'Minimum wall (mm)'], ['lead_in', 'Lead-in (mm)']]
const railLengths: [keyof SlideSettings, string][] = [['rail_width', 'Rail width (mm)'], ['rail_height', 'Rail height (mm)'],
  ['rail_angle', 'Dovetail angle (°)'], ['rail_length', 'Rail length (mm, 0 = full)']]
/** Settings a sliding joint has no use for, as 0.4's tool hides them. */
const pushOnly = new Set(['size', 'retention', 'material', 'spacing'])
const screwUnused = new Set(['size', 'retention', 'material', 'clearance_preset', 'clearance', 'depth_clearance', 'lead_in'])

interface Props {
  /** The preview shows the two parts pulled apart. */
  apart: boolean
  onApart: (apart: boolean) => void
  /** The settings a joint chosen in Connect starts with. */
  preset?: Partial<Inputs>
  busy: boolean
  /** The picked faces, as words: the first part's, then the one it meets. */
  picked: string[]
  /** The printer's clearance for each fit, as calibrated. */
  fits?: Record<string, number>
  /** Whether those were measured on this printer, or are the shipped estimates. */
  measured?: boolean
  /** The joints placed by hand; undefined while the automatic layout places them. */
  spots?: Spots
  /** The preview's rating of the joints. */
  /** How the places are shown, and which one is being worked on. */
  placing?: Placing
  note?: JointNote
  onSpots: (spots: Spots | undefined) => void
  onClear: () => void
  onChange: () => void
  onPreview: (inputs: Inputs) => void
  onApply: (inputs: Inputs) => void
  onCancel: () => void
}

/** Two parts held together where they meet: printed connectors in paired sockets, snap tabs or keys on one part in
 * pockets cut into the other, or rails on one part sliding in channels on the other. */
export function ClipJointPanel({ apart, onApart, preset, busy, picked, fits, measured, spots, note, placing, onSpots, onClear, onChange, onPreview, onApply, onCancel }: Props) {
  const [inputs, setInputs] = useState<Inputs>(() => ({ ...defaultClipJoint, ...preset }))
  const [slide, setSlide] = useState(defaultSlide)
  const sliding = (SLIDE_STYLES as readonly string[]).includes(inputs.style)
  const set = (change: Partial<Inputs>) => {
    setInputs((current) => {
      const next = { ...current, ...change }
      if (next.style !== 'peg') { delete next.peg_diameter; delete next.peg_length }
      if (!['snap_tab', 'connector', 'tab_slot'].includes(next.style)) delete next.rotation
      for (const key of ['removal_angle', 'screw', 'screw_length', 'counterbore', 'turn', 'rotation', 'peg_diameter', 'peg_length'] as const) if (next[key] === undefined) delete next[key]
      return next
    })
    onChange()
  }
  const setRails = (change: Partial<SlideSettings>) => { setSlide((current) => ({ ...current, ...change })); onChange() }
  // A fit sets the clearance to what it means on this printer, as the tool does; the field can still be typed.
  useEffect(() => {
    const value = fits?.[inputs.clearance_preset]
    if (value !== undefined) setInputs((current) => ({ ...current, clearance: String(value) }))
  }, [fits, inputs.clearance_preset])
  const screws = inputs.style === 'screw'
  /** The settings a style has no use for aren't shown: a sliding joint's, a screw's, and a snap's for a peg. */
  const hidden = (key: string) => (sliding && pushOnly.has(key)) || (screws && screwUnused.has(key)) ||
    (inputs.style === 'peg' && (key === 'retention' || key === 'material')) ||
    (inputs.style === 'hook' && (key === 'retention' || key === 'material' || key === 'lead_in'))
  // Spacing is the automatic layout's.
  const shownLengths = lengths.filter(([key]) => !hidden(key) && !(spots && !sliding && key === 'spacing'))
  const shownRails = railLengths.filter(([key]) => key !== 'rail_angle' || inputs.style === 'dovetail')
  const ready = picked.length === 2 && shownLengths.every(([key]) => String(inputs[key]).trim()) &&
    (!sliding || shownRails.every(([key]) => String(slide[key]).trim()))
  // A joint the preview says won't fit would only be refused: Apply waits until every one does.
  const unfit = !sliding && !!note && anyUnfit(note, spots)
  const request = (preview: boolean): Inputs => !sliding
    ? { ...inputs, ...(spots ? { anchors: spots } : {}), ...(preview && apart ? { apart: true } : {}) }
    : { ...inputs, slide, ...(preview && apart ? { slid_apart: true } : {}) }
  useLivePreview(JSON.stringify([request(true), picked]), ready && !busy, () => onPreview(request(true)))
  // A dragged joint is rated as it moves, not only once it rests: previews run one at a time, the newest next.
  const latest = useRef(() => {})
  latest.current = () => { if (spots && ready && !busy) onPreview(request(true)) }
  useEffect(() => latest.current(), [JSON.stringify(spots)])
  return (
    <form aria-label="Clip Joint" className="grid shrink-0 gap-2 text-xs" onSubmit={(event) => {
      event.preventDefault()
      if (ready && !busy && !unfit) onApply(request(false))
    }}>
      <div className="font-semibold">Clip Joint</div>
      <div role="status" aria-label="Joined faces" className="text-text-2">
        {picked.length === 0 ? 'Click the face on the first part where the parts meet.'
          : picked.length === 1 ? `${picked[0]}, then click the face it meets on the other part.` : picked.join(' meets ')}
      </div>
      {picked.length > 0 && <Btn type="button" size="sm" className="justify-self-start" disabled={busy} onClick={onClear}>Pick again</Btn>}
      {!sliding && note && placing && picked.length === 2 && <>
        <JointPositions placing={placing} onCount={spots ? undefined : (count) => set({ count })} note={note} spots={spots ?? note.spots.map((spot) => spot.uv)} byHand={!!spots} busy={busy}
          onChange={(next) => { onSpots(next); onChange() }} />
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={apart} disabled={busy} onChange={(event) => { onApart(event.target.checked) }} />
          Show the parts apart
        </label>
      </>}
      {(['style'] as const).map((key) => <label key={key} className="grid gap-1">
        Style
        <select className={inputCls} value={inputs[key]} disabled={busy} onChange={(event) => {
          const value = event.target.value
          // Rails need room to slide: a snug or press fit becomes a sliding one, as 0.4's tool does.
          const slides = (SLIDE_STYLES as readonly string[]).includes(value)
          set({ [key]: value as Inputs['style'], ...(slides && ['snug', 'press'].includes(inputs.clearance_preset) ? { clearance_preset: 'sliding' as const } : {}),
            // A steeper catch belongs to the snap it was chosen with.
            ...(value === 'snap_tab' || value === 'connector' ? {} : { removal_angle: undefined }),
            ...(value === 'screw' ? { screw: 'M3', screw_length: '0', counterbore: true } : { screw: undefined, screw_length: undefined, counterbore: undefined }),
            turn: value === 'hook' ? '0' : undefined })
        }}>
          {options[key].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>)}
      <More>
      {inputs.removal_angle !== undefined && <label className="grid gap-1">Removal ramp angle (°, 10 to 70)
        <input className={inputCls} value={inputs.removal_angle} disabled={busy} onChange={(event) => set({ removal_angle: event.target.value })} />
      </label>}
      {['snap_tab', 'connector', 'tab_slot'].includes(inputs.style) && <label className="grid gap-1">Turn each joint (°, blank = along the edge)
        <input className={inputCls} value={inputs.rotation ?? ''} maxLength={255} disabled={busy}
          onChange={(event) => set({ rotation: event.target.value.trim() ? event.target.value : undefined })} />
      </label>}
      {inputs.style === 'peg' && ([['peg_diameter', 'Peg diameter (mm, blank = standard)'], ['peg_length', 'Peg length (mm, blank = standard)']] as const)
        .map(([key, label]) => <label key={key} className="grid gap-1">{label}
          <input className={inputCls} value={inputs[key] ?? ''} maxLength={255} disabled={busy}
            onChange={(event) => set({ [key]: event.target.value.trim() ? event.target.value : undefined })} />
        </label>)}
      {screws && <>
        <label className="grid gap-1">Screw
          <select aria-label="Screw" className={inputCls} value={inputs.screw} disabled={busy} onChange={(event) => set({ screw: event.target.value as Inputs['screw'] })}>
            {SCREW_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <label className="grid gap-1">Screw length (mm, 0 = shortest that holds)
          <input className={inputCls} value={inputs.screw_length} disabled={busy} onChange={(event) => set({ screw_length: event.target.value })} />
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!inputs.counterbore} disabled={busy}
          onChange={(event) => set({ counterbore: event.target.checked })} />Recess the heads</label>
        <p className="text-text-2">Hole sizes are estimates for self-tapping screws in printed parts; test one first.</p>
      </>}
      {(Object.keys(options) as (keyof typeof options)[]).filter((key) => key !== 'style' && !hidden(key)).map((key) => <label key={key} className="grid gap-1">
        {{ style: 'Style', size: 'Size', retention: 'Retention', material: 'Material', clearance_preset: 'Fit' }[key]}
        <select className={inputCls} value={inputs[key]} disabled={busy} onChange={(event) => set({ [key]: event.target.value } as Partial<Inputs>)}>
          {options[key].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>)}
      {!screws && measured !== undefined && <p className="text-text-2">{measured
        ? 'Fit clearances are the ones measured on your printer.'
        : 'Fit clearances are shipped estimates; Fit & Clearance measures them for your printer.'}</p>}
      {inputs.style === 'hook' && <label className="grid gap-1">Slide direction (turned, °)
        <select aria-label="Slide direction" className={inputCls} value={inputs.turn} disabled={busy}
          onChange={(event) => set({ turn: event.target.value as Inputs['turn'] })}>
          {HOOK_TURNS.map((turn) => <option key={turn} value={turn}>{turn}</option>)}
        </select>
      </label>}
      {inputs.style !== 'connector' && <label className="grid gap-1">{sliding ? 'Rails on' : screws ? 'Screws go through' : inputs.style === 'peg' ? 'Pegs on' : inputs.style === 'hook' ? 'Hooks on' : 'Tabs on'}
        <select className={inputCls} value={inputs.male} disabled={busy} onChange={(event) => set({ male: event.target.value as Inputs['male'] })}>
          <option value="a">The first part</option>
          <option value="b">The second part</option>
        </select>
      </label>}
      {sliding ? <>
        <label className="grid gap-1">Rails
          <input className={inputCls} type="number" min={1} max={4} value={slide.rails} disabled={busy}
            onChange={(event) => setRails({ rails: Math.max(1, Math.min(4, Math.round(Number(event.target.value) || 1))) })} />
        </label>
        <label className="grid gap-1">Slides in
          <select className={inputCls} value={slide.insertion} disabled={busy} onChange={(event) => setRails({ insertion: event.target.value as SlideSettings['insertion'] })}>
            <option value="">Automatic</option>
            <option value="+u">Along the face</option>
            <option value="-u">Along the face, from the other end</option>
            <option value="+v">Across the face</option>
            <option value="-v">Across the face, from the other side</option>
          </select>
        </label>
        <label className="grid gap-1">Channel
          <select className={inputCls} value={slide.female_mode} disabled={busy} onChange={(event) => setRails({ female_mode: event.target.value as SlideSettings['female_mode'] })}>
            <option value="auto">Automatic</option>
            <option value="cut">Cut into the part</option>
            <option value="raised">Raised on the face</option>
          </select>
        </label>
        {shownRails.map(([key, label]) => <label key={key} className="grid gap-1">{label}
          <input className={inputCls} value={String(slide[key])} maxLength={255} disabled={busy} onChange={(event) => setRails({ [key]: event.target.value })} />
        </label>)}
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={slide.stop} disabled={busy} onChange={(event) => setRails({ stop: event.target.checked })} />
          Stop at the end
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={slide.detent} disabled={busy} onChange={(event) => setRails({ detent: event.target.checked })} />
          Detent: clicks home at the stop
        </label>
      </> : !spots && <label className="grid gap-1">Number of joints (0 = as many as the spacing gives)
        <input className={inputCls} type="number" min={0} max={64} value={inputs.count} disabled={busy}
          onChange={(event) => set({ count: Math.max(0, Math.min(64, Math.round(Number(event.target.value) || 0))) })} />
      </label>}
      {shownLengths.map(([key, label]) => <label key={key} className="grid gap-1">{label}
        <input className={inputCls} value={String(inputs[key])} maxLength={255} disabled={busy} onChange={(event) => set({ [key]: event.target.value })} />
      </label>)}
      <label className="flex items-center gap-1.5">
        <input type="checkbox" checked={inputs.seat} disabled={busy} onChange={(event) => set({ seat: event.target.checked })} />
        Bring the parts together
      </label>
      {sliding && <label className="flex items-center gap-1.5">
        <input type="checkbox" checked={apart} disabled={busy} onChange={(event) => { onApart(event.target.checked) }} />
        Preview the first part slid out
      </label>}
      </More>
      <div className="panel-actions flex gap-1">
        <Btn type="submit" size="sm" variant="primary" disabled={!ready || busy || unfit}>Apply</Btn>
        <Btn type="button" size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </form>
  )
}
