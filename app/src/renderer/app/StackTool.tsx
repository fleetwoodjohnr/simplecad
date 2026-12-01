// Stack & Place: its settings, its panel, and the guides and drag drawn on the target face.
import type { FaceInfo, PlacementNote, StackSettings, Vec3 } from '@/shared/engine-protocol'
import { displayLength, type DisplayUnit } from '@/shared/preferences'
import { Btn, inputCls, More } from '../ui'
import type { TransformView } from '../viewport/transform'
import { format, sideName } from './describe'

export const defaultStack: StackSettings = {
  operation: 'stack', offset: 0, rotation: 0, flip: false, horizontal: 'center', vertical: 'center',
  horizontalGap: 0, verticalGap: 0
}

const SIDES: { side: string; normal: Vec3 }[] = [
  { side: 'Top', normal: [0, 0, 1] }, { side: 'Left', normal: [-1, 0, 0] }, { side: 'Front', normal: [0, -1, 0] },
  { side: 'Bottom', normal: [0, 0, -1] }, { side: 'Right', normal: [1, 0, 0] }, { side: 'Back', normal: [0, 1, 0] }
]
const along = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** The flat face of `body` that faces most nearly `toward` (at least within 8°, unless `any`): of those, the
 * furthest that way, then the largest. */
function faceFacing(faces: FaceInfo[], body: number, toward: Vec3, any = false) {
  const score = (face: FaceInfo) => [Math.round(along(face.normal, toward) * 1000), Math.round(along(face.center, toward) * 1000), face.area]
  let best: number | undefined
  faces.forEach((face, i) => {
    if (face.body !== body || !face.planar || (!any && along(face.normal, toward) < 0.99)) return
    const [a, b] = [score(face), best === undefined ? undefined : score(faces[best])]
    const at = b ? a.findIndex((value, k) => value !== b[k]) : 0
    if (!b || (at >= 0 && a[at] > b[at])) best = i
  })
  return best
}

/** The face of `body` a Stack goes onto when the part, not a face, is chosen: its top, or else the flat face
 * facing most nearly the parts being moved. */
export function stackFace(faces: FaceInfo[], body: number, moving: number[]) {
  const top = faceFacing(faces, body, SIDES[0].normal)
  if (top !== undefined) return top
  const middle = (bodies: number[]) => {
    const own = faces.filter((face) => bodies.includes(face.body))
    const area = own.reduce((total, face) => total + face.area, 0) || 1
    return [0, 1, 2].map((i) => own.reduce((total, face) => total + face.center[i] * face.area, 0) / area) as Vec3
  }
  const [from, to] = [middle([body]), middle(moving)]
  const length = Math.hypot(...to.map((value, i) => value - from[i])) || 1
  return faceFacing(faces, body, to.map((value, i) => (value - from[i]) / length) as Vec3, true)
}

/** "Box2", "Box2 and Box3", "Box2, Box3 and 2 more". */
const listed = (names: string[]) => names.length <= 2 ? names.join(' and ') : `${names[0]}, ${names[1]} and ${names.length - 2} more`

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

export function StackPanel({ faces, names, moving, target, onTarget, contact, chosen, onAutomatic, settings, onSettings, busy, canPlace, onPlace, onCancel }: {
  faces: FaceInfo[]
  /** Part names by index. */
  names: string[]
  /** The parts being moved. */
  moving: number[]
  target?: number
  onTarget: (face: number) => void
  /** The face being set down, as the preview has it. */
  contact?: number
  /** The user picked that face, rather than it being chosen automatically. */
  chosen: boolean
  onAutomatic: () => void
  settings: StackSettings
  onSettings: (next: StackSettings) => void
  busy: boolean
  canPlace: boolean
  onPlace: () => void
  onCancel: () => void
}) {
  const onto = target === undefined ? undefined : faces[target]
  const sides = onto ? SIDES.map((entry) => ({ ...entry, face: faceFacing(faces, onto.body, entry.normal) })) : []
  const down = contact === undefined ? undefined : faces[contact]
  const named = (face: FaceInfo) => `${names[face.body]} · ${sideName(face)}`
  return (
    <section aria-label="Stack & Place" className="grid shrink-0 gap-2 text-xs">
      <p role="status" aria-label="What moves" className="break-words">Moving <b>{listed(moving.map((body) => names[body]))}</b>
        {onto ? <> onto <b>{named(onto)}</b></> : '. Click the face to stack onto, or a part in the list.'}</p>
      {onto && settings.operation !== 'concentric' && <div role="radiogroup" aria-label="Side to stack onto" className="grid grid-cols-3 gap-0.5 rounded-lg bg-hover p-0.5">
        {sides.map(({ side, normal, face }) => {
          const on = along(onto.normal, normal) > 0.99
          return <button key={side} type="button" role="radio" aria-checked={on} disabled={busy || face === undefined}
            title={face === undefined ? `${names[onto.body]} has no flat face on that side` : undefined}
            onClick={() => { if (!on && face !== undefined) onTarget(face) }}
            className={`h-7 rounded-md text-[12px] font-medium text-text-2 disabled:opacity-40 ${on ? 'bg-panel text-text shadow-[0_1px_2px_rgb(0_0_0/0.1)]' : ''}`}>{side}</button>
        })}
      </div>}
      {down && <p className="text-text-2">Setting down {named(down)}{chosen ? '' : ' (chosen for you)'}.
        {chosen && <> <button type="button" className="underline" disabled={busy} onClick={onAutomatic}>Choose for me</button></>}
        {!chosen && ' Click another face of a moving part to use it instead.'}</p>}
      <More><StackOptions settings={settings} onChange={onSettings} /></More>
      <div className="panel-actions flex gap-2">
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

export function stackDragOf(placeNote: PlacementNote, moving: number[], names: string[], ready: boolean, unit: DisplayUnit,
  setStackSettings: (change: (settings: StackSettings) => StackSettings) => void): TransformView {
  return {
    kind: 'move', body: moving[0], bodies: moving, enabled: ready, snap: 0.25, magnets: names,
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
