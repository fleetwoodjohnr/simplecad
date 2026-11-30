// Stack & Place: its settings, its panel, and the guides and drag drawn on the target face.
import type { FaceInfo, PlacementNote, StackSettings, Vec3 } from '@/shared/engine-protocol'
import { displayLength, type DisplayUnit } from '@/shared/preferences'
import { Btn, inputCls } from '../ui'
import type { TransformView } from '../viewport/transform'
import { format } from './describe'

export const defaultStack: StackSettings = {
  operation: 'stack', offset: 0, rotation: 0, flip: false, horizontal: 'center', vertical: 'center',
  horizontalGap: 0, verticalGap: 0
}

function StackOptions({ settings, onChange }: { settings: StackSettings; onChange: (next: StackSettings) => void }) {
  const number = (key: 'offset' | 'rotation' | 'horizontalGap' | 'verticalGap', label: string) => (
    <label className="grid min-w-0 gap-1">{label}
      <input type="number" step="any" className={`${inputCls} w-full`} value={settings[key]}
        onChange={(e) => onChange({ ...settings, [key]: Number(e.target.value) })} />
    </label>
  )
  return <>
    <label className="grid gap-1">Placement
      <select className={inputCls} value={settings.operation}
        onChange={(e) => onChange({ ...settings, operation: e.target.value as StackSettings['operation'] })}>
        <option value="stack">Stack</option><option value="center">Center</option><option value="concentric">Concentric</option>
      </select>
    </label>
    {settings.operation !== 'concentric' && <div className="grid grid-cols-2 gap-2">
      <label className="grid gap-1">Horizontal
        <select className={inputCls} value={settings.horizontal}
          onChange={(e) => onChange({ ...settings, horizontal: e.target.value as StackSettings['horizontal'] })}>
          <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
        </select>
      </label>
      <label className="grid gap-1">Vertical
        <select className={inputCls} value={settings.vertical}
          onChange={(e) => onChange({ ...settings, vertical: e.target.value as StackSettings['vertical'] })}>
          <option value="bottom">Bottom</option><option value="center">Center</option><option value="top">Top</option>
        </select>
      </label>
      {number('horizontalGap', 'Horizontal gap')}
      {number('verticalGap', 'Vertical gap')}
    </div>}
    <div className="grid grid-cols-2 gap-2">{number('offset', 'Offset (mm)')}{number('rotation', 'Rotation (°)')}</div>
    <label className="flex items-center gap-2"><input type="checkbox" checked={settings.flip}
      onChange={(e) => onChange({ ...settings, flip: e.target.checked })} />Flip</label>
  </>
}

export function StackPanel({ faces, movingBody, label, target, onTarget, settings, onSettings, busy, canPlace, onPlace, onCancel }: {
  faces: FaceInfo[]
  /** The part being moved; its own faces can't be the target. */
  movingBody?: number
  label: (face: FaceInfo) => string
  target?: number
  onTarget: (face?: number) => void
  settings: StackSettings
  onSettings: (next: StackSettings) => void
  busy: boolean
  canPlace: boolean
  onPlace: () => void
  onCancel: () => void
}) {
  return (
    <section aria-label="Stack & Place" className="grid max-h-[50%] shrink-0 gap-2 overflow-auto text-xs">
      <label className="grid gap-1">Target face
        <select value={target ?? ''} className={inputCls} disabled={busy}
          onChange={(e) => onTarget(e.target.value === '' ? undefined : Number(e.target.value))}>
          <option value="">Select a target face</option>
          {faces.map((face, i) => face.body === movingBody ? null : <option key={i} value={i}>{label(face)}</option>)}
        </select>
      </label>
      <StackOptions settings={settings} onChange={onSettings} />
      <div className="flex gap-2">
        <Btn size="sm" variant="primary" disabled={!canPlace} onClick={onPlace}>Place</Btn>
        <Btn size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </section>
  )
}

// Stack & Place by face edges (0.2.0's Align guides): the placed part drags on the target face with its arrows and
// the magnets, letting go sets the two gaps, and lines from the face's chosen edges to the part show them.

/** The gap a side keeps when the part's mounting face's centre is at `at` (the engine's rule, the other way round). */
const sideGap = (side: string, at: number, face: [number, number], part: [number, number]) =>
  side === 'left' || side === 'bottom' ? at + part[0] - face[0]
    : side === 'right' || side === 'top' ? face[1] - at - part[1]
    : at - ((face[0] + face[1]) / 2 - (part[0] + part[1]) / 2)

export function stackGuidesOf(placeNote: PlacementNote, stackSettings: StackSettings, unit: DisplayUnit) {
  const onFace = (u: number, v: number): Vec3 =>
    [0, 1, 2].map((i) => placeNote.center[i] + placeNote.u[i] * u + placeNote.v[i] * v + placeNote.normal[i] * 0.05) as Vec3
  const { at: [cu, cv], face_u: fu, face_v: fv, part_u: pu, part_v: pv } = placeNote
  const end = (side: string, face: [number, number], part: [number, number], at: number) =>
    side === 'left' || side === 'bottom' ? [face[0], at + part[0]] : side === 'right' || side === 'top' ? [face[1], at + part[1]]
      : [(face[0] + face[1]) / 2, at + (part[0] + part[1]) / 2]
  const [u0, u1] = end(stackSettings.horizontal, fu, pu, cu)
  const [v0, v1] = end(stackSettings.vertical, fv, pv, cv)
  const name = (side: string) => side === 'center' ? 'Centre' : side[0].toUpperCase() + side.slice(1)
  const mm = (value: number) => `${format.format(displayLength(value, unit))} ${unit}`
  return {
    lines: [[onFace(u0, cv), onFace(u1, cv)], [onFace(cu, v0), onFace(cu, v1)]],
    labels: [
      { at: onFace((u0 + u1) / 2, cv), text: `${name(stackSettings.horizontal)} ${mm(sideGap(stackSettings.horizontal, cu, fu, pu))}` },
      { at: onFace(cu, (v0 + v1) / 2), text: `${name(stackSettings.vertical)} ${mm(sideGap(stackSettings.vertical, cv, fv, pv))}` }
    ]
  }
}

export function stackDragOf(placeNote: PlacementNote, movingBody: number, names: string[], ready: boolean, unit: DisplayUnit,
  setStackSettings: (change: (settings: StackSettings) => StackSettings) => void): TransformView {
  return {
    kind: 'move', body: movingBody, bodies: [movingBody], enabled: ready, snap: 0.25, magnets: names,
    formatLength: (mm) => `${format.format(displayLength(mm, unit))} ${unit}`,
    onCommit: ({ values }) => {
      const delta = values.map(Number)
      const along = (axis: Vec3) => axis[0] * delta[0] + axis[1] * delta[1] + axis[2] * delta[2]
      const [cu, cv] = [placeNote.at[0] + along(placeNote.u), placeNote.at[1] + along(placeNote.v)]
      const round = (value: number) => Math.round(value * 1e6) / 1e6
      setStackSettings((settings) => ({ ...settings,
        horizontalGap: round(sideGap(settings.horizontal, cu, placeNote.face_u, placeNote.part_u)),
        verticalGap: round(sideGap(settings.vertical, cv, placeNote.face_v, placeNote.part_v)) }))
    }
  }
}
