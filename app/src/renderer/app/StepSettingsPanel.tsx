import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Btn, inputCls, useLivePreview } from '../ui'
import type { Spots } from './jointSpots'

const labels: Record<string, string> = {
  dx: 'Move X', dy: 'Move Y', dz: 'Move Z', rx: 'Turn about X (°)', ry: 'Turn about Y (°)', rz: 'Turn about Z (°)', angle: 'Turn (°)',
  distance: 'Distance', offset: 'Offset', rotation: 'Rotation (°)', flip: 'Flip', horizontal: 'Horizontal', vertical: 'Vertical',
  horizontal_gap: 'Gap from that side', vertical_gap: 'Gap from top or bottom', moving_horizontal: 'Moving part, across', moving_vertical: 'Moving part, up and down', u: 'Shift sideways', v: 'Shift up or down',
  clearance: 'Clearance', knuckles: 'Knuckles', knuckle_od: 'Knuckle diameter', pin: 'Pin diameter', length: 'Length (0 = whole edge)',
  axial_clearance: 'Gap between knuckles', open_max: 'Opens to (°)', stop: 'Stop at the limit', flex: 'Strip thickness',
  flex_length: 'Bending length', size: 'Size', retention: 'Retention', material: 'Material', depth_clearance: 'Depth clearance',
  min_wall: 'Minimum wall', lead_in: 'Lead-in', spacing: 'Spacing', edge_offset: 'Edge offset', designation: 'Thread size', form: 'Profile',
  tooth_depth: 'Thread depth', peg_diameter: 'Peg diameter (mm)', peg_length: 'Peg length (mm)', turn: 'Slide direction (turned, °)', screw: 'Screw', screw_length: 'Screw length (mm, 0 = shortest that holds)', counterbore: 'Recess the heads', rails: 'Rails', rail_width: 'Rail width', rail_height: 'Rail height', rail_angle: 'Dovetail angle (°)', rail_length: 'Rail length (0 = full)'
}
/** Names that differ by step: a draft's angle is its taper, not a turn. */
const labelsFor: Record<string, Record<string, string>> = {
  draft: { angle: 'Draft angle (°)' },
  matching_thread: { length: 'Threaded length', left_hand: 'Left-hand thread', resize: 'Resize to fit' }
}
/** Choices that differ by step: a threaded pair's clearance is a thread fit, not a part fit. */
const threadChoices = { clearance: ['tight', 'normal', 'loose', 'very_loose'], form: ['printed', 'iso'] }
const choicesFor: Record<string, Record<string, string[]>> = { threaded_connection: threadChoices, matching_thread: threadChoices }
/** Settings that are a checkbox. */
const toggles = ['flip', 'stop', 'left_hand', 'resize', 'counterbore']
/** Settings that are a choice rather than an expression. */
const choices: Record<string, string[]> = { horizontal: ['left', 'center', 'right'], vertical: ['bottom', 'center', 'top'],
  moving_horizontal: ['left', 'center', 'right'], moving_vertical: ['bottom', 'center', 'top'],
  clearance: ['snug', 'sliding', 'loose', 'press'], size: ['small', 'medium', 'large'], retention: ['easy', 'standard', 'firm'],
  screw: ['M2', 'M2.5', 'M3', 'M4'], turn: ['0', '90', '180', '270'],
  material: ['pla', 'petg'] }

interface Props {
  /** The step's type, which decides some of its choices. */
  kind?: string
  /** The step's name, which names the form. */
  name: string
  busy: boolean
  /** The saved settings History can edit, as expressions. */
  preset: Record<string, string>
  onEdit: (changes: Record<string, string>) => void
  onCancel: () => void
  /** A joint step is previewed as it's edited, its spots rated; `anchors` is where they were moved to here ([] for the
   * automatic layout; absent as saved), `positions` the list of them. */
  joint?: { anchors?: Spots; positions?: ReactNode; unfit: boolean; apart: boolean; onApart: (apart: boolean) => void }
  /** `always`: shown even as saved. */
  onPreview: (changes: Record<string, string>, always: boolean) => void
}

/** Edits a saved step's settings in place as one undoable step; what else it was made with stays. */
export function StepSettingsPanel({ kind, name, busy, preset, onEdit, onPreview, onCancel, joint }: Props) {
  const options = { ...choices, ...choicesFor[kind ?? ''] }
  const [values, setValues] = useState(preset)
  const apart = !!joint?.apart
  const changes = {
    ...Object.fromEntries(Object.entries(values).filter(([key, value]) => preset[key] !== value)),
    ...(joint?.anchors ? { anchors: JSON.stringify(joint.anchors) } : {})
  }
  const filled = Object.values(values).every((value) => value.trim())
  const valid = filled && Object.keys(changes).length > 0 && !joint?.unfit
  const preview = () => onPreview({ ...changes, ...(apart ? { apart: 'true' } : {}) }, !!joint)
  useLivePreview(JSON.stringify([changes, apart]), filled && !busy, preview)
  // A dragged joint is rated as it moves.
  const latest = useRef(() => {})
  latest.current = () => { if (joint?.anchors && filled && !busy) preview() }
  useEffect(() => latest.current(), [JSON.stringify(joint?.anchors)])
  return (
    <form aria-label={name} className="grid shrink-0 gap-2 text-xs" onSubmit={(event) => {
      event.preventDefault()
      if (busy) return
      if (valid) onEdit(changes)
      else if (!Object.keys(changes).length) onCancel()
    }}>
      <div className="font-semibold">Edit {name}</div>
      {Object.keys(preset).map((key) => {
        const set = (value: string) => setValues((current) => ({ ...current, [key]: value }))
        if (toggles.includes(key)) {
          return <label key={key} className="flex items-center gap-2">
            <input type="checkbox" checked={values[key] === 'true'} disabled={busy} onChange={(event) => set(String(event.target.checked))} />
            {labelsFor[kind ?? '']?.[key] ?? labels[key]}</label>
        }
        return <label key={key} className="grid gap-1">{labelsFor[kind ?? '']?.[key] ?? labels[key] ?? key}
          {options[key]?.includes(preset[key])
            ? <select className={inputCls} value={values[key]} disabled={busy} onChange={(event) => set(event.target.value)}>
                {options[key].map((option) => <option key={option} value={option}>{option[0].toUpperCase() + option.slice(1)}</option>)}
              </select>
            : <input className={inputCls} value={values[key]} maxLength={255} disabled={busy} onChange={(event) => set(event.target.value)} />}
        </label>
      })}
      {joint?.positions}
      {joint && <label className="flex items-center gap-2">
        <input type="checkbox" checked={apart} disabled={busy} onChange={(event) => joint.onApart(event.target.checked)} />Show the parts apart</label>}
      <div className="panel-actions flex gap-1">
        <Btn type="submit" size="sm" variant="primary" disabled={!valid || busy}>Apply</Btn>
        <Btn type="button" size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </form>
  )
}
