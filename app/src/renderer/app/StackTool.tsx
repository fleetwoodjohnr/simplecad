// Stack & Place: its settings, its panel, and the guides and drag drawn on the target face.
import { useEffect, useState } from 'react'
import type { FaceInfo, PlacementNote, StackSettings, Vec3 } from '@/shared/engine-protocol'
import { displayLength, type DisplayUnit } from '@/shared/preferences'
import { CircleDot, Layers, Crosshair } from 'lucide-react'
import { AnchorGrid, Btn, inputCls, More, Segmented, type Anchor } from '../ui'
import type { TransformView } from '../viewport/transform'
import { format, sideName } from './describe'

export const defaultStack: StackSettings = {
  operation: 'stack', offset: 0, rotation: 0, flip: false, horizontal: 'center', vertical: 'center',
  horizontalGap: 0, verticalGap: 0
}

/** The sides, top first (a Stack's own goes there); `at` is each one's place in the cube laid out flat: row, column. */
const SIDES: { side: string; normal: Vec3; at: [number, number] }[] = [
  { side: 'Top', normal: [0, 0, 1], at: [1, 2] }, { side: 'Left', normal: [-1, 0, 0], at: [2, 1] }, { side: 'Front', normal: [0, -1, 0], at: [2, 2] },
  { side: 'Bottom', normal: [0, 0, -1], at: [3, 2] }, { side: 'Right', normal: [1, 0, 0], at: [2, 3] }, { side: 'Back', normal: [0, 1, 0], at: [2, 4] }
]

/** Horizontal and vertical as one of the nine places on a face, and back. */
const anchorOf = ({ horizontal: h, vertical: v }: StackSettings): Anchor =>
  (h === 'center' && v === 'center' ? 'center' : v === 'center' ? h : h === 'center' ? v : `${v}_${h}`) as Anchor
const sidesOf = (anchor: Anchor): Pick<StackSettings, 'horizontal' | 'vertical'> => {
  const [first, second] = anchor.split('_')
  if (second) return { vertical: first as StackSettings['vertical'], horizontal: second as StackSettings['horizontal'] }
  return first === 'top' || first === 'bottom' ? { vertical: first, horizontal: 'center' }
    : { horizontal: first as StackSettings['horizontal'], vertical: 'center' }
}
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

/** A number field that keeps what is typed ("-", "", "1.") until it reads as a number, and follows changes made
 * elsewhere (a drag sets the gaps). Writing the number straight back turned a half-typed "-" into 0. */
function NumberText({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText((now) => Number(now) === value && now.trim() !== '' ? now : String(value)), [value])
  return <input type="number" step="any" className={`${inputCls} w-full`} value={text}
    onChange={(e) => {
      setText(e.target.value)
      const next = Number(e.target.value)
      if (e.target.value.trim() !== '' && Number.isFinite(next)) onChange(next)
    }} />
}

const number = (settings: StackSettings, onChange: (next: StackSettings) => void, key: 'offset' | 'rotation' | 'horizontalGap' | 'verticalGap', label: string) => (
  <label className="grid min-w-0 gap-1">{label}
    <NumberText value={settings[key]} onChange={(value) => onChange({ ...settings, [key]: value })} />
  </label>
)

const placements: { value: StackSettings['operation']; label: string; icon: typeof Layers; title: string }[] = [
  { value: 'stack', label: 'Stack', icon: Layers, title: 'Set it down on the face' },
  { value: 'center', label: 'Center', icon: Crosshair, title: 'Set it down in the middle of the face' },
  { value: 'concentric', label: 'Concentric', icon: CircleDot, title: 'Line up round faces on one axis' }
]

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
      <p role="status" aria-label="What moves" className="break-words">{!moving.length
        ? 'Click the part to move (Ctrl-click for more), then where it goes.'
        : <>Moving <b>{listed(moving.map((body) => names[body]))}</b>
          {onto ? <> onto <b>{named(onto)}</b></> : '. Click the face to stack onto, or a part in the list.'}</>}</p>
      {onto && settings.operation !== 'concentric' && <div className="flex flex-wrap items-start gap-3">
        <div className="grid gap-1">Side
          {/* The target part's cube laid out flat, so all six sides show: a click on one stacks onto it. */}
          <div role="radiogroup" aria-label="Side to stack onto" className="grid grid-cols-[repeat(4,2.6rem)] grid-rows-[repeat(3,1.6rem)] gap-0.5">
            {sides.map(({ side, normal, face, at: [row, column] }) => {
              const on = along(onto.normal, normal) > 0.99
              return <button key={side} type="button" role="radio" aria-checked={on} aria-label={side} disabled={busy || face === undefined}
                title={face === undefined ? `${names[onto.body]} has no flat face on that side` : side}
                style={{ gridRow: row, gridColumn: column }}
                onClick={() => { if (!on && face !== undefined) onTarget(face) }}
                className={`rounded-[3px] border text-[10px] font-semibold leading-none disabled:opacity-30 ${on ? 'border-accent bg-accent text-white' : 'border-border-strong bg-panel text-text-2 hover:border-accent hover:bg-accent-soft hover:text-accent-ink'}`}>{side}</button>
            })}
          </div>
        </div>
        <div className="grid gap-1">Where on it
          <AnchorGrid label="Where on the face" value={anchorOf(settings)} disabled={busy}
            onChange={(anchor) => onSettings({ ...settings, ...sidesOf(anchor), horizontalGap: 0, verticalGap: 0 })} />
        </div>
      </div>}
      {down && <p className="text-text-2">Setting down {named(down)}{chosen ? '' : ' (chosen for you)'}.
        {chosen && <> <button type="button" className="underline" disabled={busy} onClick={onAutomatic}>Choose for me</button></>}
        {!chosen && ' Click another face of a moving part to use it instead.'}</p>}
      {/* Kept short, so the panel leaves the parts clear on a small window; a drag on the face sets the gaps too. */}
      <More>
        <div className="grid gap-1">Placement
          <Segmented label="Placement" value={settings.operation} onChange={(operation) => onSettings({ ...settings, operation })}
            options={placements.map(({ value, label, icon: Icon, title }) => ({ value, title,
              label: <span className="flex items-center gap-1"><Icon className="size-3.5" aria-hidden />{label}</span> }))} />
        </div>
        {settings.operation !== 'concentric' && <div className="grid grid-cols-2 gap-2">
          {number(settings, onSettings, 'horizontalGap', 'Horizontal gap')}
          {number(settings, onSettings, 'verticalGap', 'Vertical gap')}
        </div>}
        <div className="grid grid-cols-2 gap-2">{number(settings, onSettings, 'offset', 'Offset (mm)')}{number(settings, onSettings, 'rotation', 'Rotation (°)')}</div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={settings.flip}
          onChange={(e) => onSettings({ ...settings, flip: e.target.checked })} />Flip</label>
      </More>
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
    // Only a move across the face counts: an arrow off it would snap back on release.
    // ponytail: on a tilted face all three show and only their part across the face counts; arrows in the face's own
    // axes if that confuses people.
    hideAxis: placeNote.normal.findIndex((component) => Math.abs(component) > 0.999),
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
