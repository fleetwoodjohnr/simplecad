import { useState } from 'react'
import { Btn, inputCls, useLivePreview } from '../ui'

export const defaultOffsetPlane = { distance: '10 mm' }
export const defaultShell = { thickness: '2 mm' }
export const defaultResize = { delta: '1' }

interface Props {
  busy: boolean
  planar: boolean
  /** The face it is on: another one previews again. */
  at?: string
  preset?: Record<string, string>
  onApply: (settings: { distance: string }) => void
  onPreview: (settings: { distance: string }) => void
  onChange: () => void
  onCancel: () => void
}

export function OffsetPlanePanel(props: Props) {
  return <FaceValuePanel {...props} name="Offset Plane" label="Distance" field="distance" initial={defaultOffsetPlane.distance}
    hint="Select a planar face." onApply={(value) => props.onApply({ distance: value })} onPreview={(value) => props.onPreview({ distance: value })} />
}

export function ShellPanel(props: Omit<Props, 'onApply' | 'onPreview'> & Record<'onApply' | 'onPreview', (settings: { thickness: string }) => void>) {
  return <FaceValuePanel {...props} name="Shell" label="Wall thickness" field="thickness" initial={defaultShell.thickness}
    hint="Select the face to open." onApply={(value) => props.onApply({ thickness: value })} onPreview={(value) => props.onPreview({ thickness: value })} />
}

/** History's edit of a round Push/Pull: how far the round face moves along its radius, in millimetres. */
export function ResizePanel(props: Omit<Props, 'onApply' | 'onPreview'> & Record<'onApply' | 'onPreview', (settings: { delta: string }) => void>) {
  return <FaceValuePanel {...props} name="Resize" label="Radius change (mm)" field="delta" initial={defaultResize.delta}
    hint="Select a round face." onApply={(value) => props.onApply({ delta: value })} onPreview={(value) => props.onPreview({ delta: value })} />
}

/** One expression on a picked face: an offset plane's distance, a shell's wall. */
function FaceValuePanel({ busy, planar, at, preset, onApply, onPreview, onChange, onCancel, name, label, field, initial, hint }: Omit<Props, 'onApply' | 'onPreview'> & {
  name: string; label: string; field: string; initial: string; hint: string
} & Record<'onApply' | 'onPreview', (value: string) => void>) {
  const [distance, setDistance] = useState(preset?.[field] ?? initial)
  const enabled = !busy && planar && !!distance.trim()
  useLivePreview(JSON.stringify([distance, at]), enabled, () => onPreview(distance))
  return <form aria-label={name} className="grid gap-2 text-xs" onSubmit={(event) => {
    event.preventDefault()
    if (enabled) onApply(distance)
  }}>
    {!planar && <p>{hint}</p>}
    <label className="grid gap-1">{label}
      <input className={inputCls} value={distance} maxLength={256} disabled={busy}
        onChange={(event) => { setDistance(event.target.value); onChange() }} />
    </label>
    <div className="panel-actions flex gap-1">
      <Btn type="submit" size="sm" variant="primary" disabled={!enabled}>Apply</Btn>
      <Btn type="button" size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
    </div>
  </form>
}

export const defaultVent = { across_flats: '5 mm', wall: '1.2 mm', margin: '2 mm' }
const ventFields = [['across_flats', 'Hole size'], ['wall', 'Wall'], ['margin', 'Border']] as const

/** Hexagonal vent holes through the selected flat face, as SimpleCAD 0.4's Vent tool makes them. */
export function VentPanel({ busy, planar, at, preset, onApply, onPreview, onChange, onCancel }: Omit<Props, 'onApply' | 'onPreview'> &
  Record<'onApply' | 'onPreview', (settings: typeof defaultVent) => void>) {
  const [values, setValues] = useState({ ...defaultVent, ...preset })
  const enabled = !busy && planar && ventFields.every(([key]) => values[key].trim())
  useLivePreview(JSON.stringify([values, at]), enabled, () => onPreview(values))
  return <form aria-label="Vent" className="grid gap-2 text-xs" onSubmit={(event) => {
    event.preventDefault()
    if (enabled) onApply(values)
  }}>
    {!planar && <p>Select the flat face to vent.</p>}
    {ventFields.map(([key, label]) => <label key={key} className="grid gap-1">{label}
      <input className={inputCls} value={values[key]} maxLength={256} disabled={busy}
        onChange={(event) => { setValues((current) => ({ ...current, [key]: event.target.value })); onChange() }} />
    </label>)}
    <div className="panel-actions flex gap-1">
      <Btn type="submit" size="sm" variant="primary" disabled={!enabled}>Apply</Btn>
      <Btn type="button" size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
    </div>
  </form>
}
