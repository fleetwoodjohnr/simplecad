// Stack & Place: its settings, its panel, and the guides and drag drawn on the target face.
import { useEffect, useState, type ReactNode } from 'react'
import type { FaceInfo, Fit, PlacementNote, StackSettings, Vec3 } from '@/shared/engine-protocol'
import { displayLength, type DisplayUnit } from '@/shared/preferences'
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
const anchorOf = ({ horizontal: h, vertical: v }: Pick<StackSettings, 'horizontal' | 'vertical'>): Anchor =>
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

/** The side of `body` facing the moving parts across the ground (a wall, not its top or bottom). */
export function besideFace(faces: FaceInfo[], body: number, moving: number[]) {
  const middle = (bodies: number[]) => {
    const own = faces.filter((face) => bodies.includes(face.body))
    const area = own.reduce((total, face) => total + face.area, 0) || 1
    return [0, 1, 2].map((i) => own.reduce((total, face) => total + face.center[i] * face.area, 0) / area) as Vec3
  }
  const [from, to] = [middle([body]), middle(moving)]
  const flat: Vec3 = [to[0] - from[0], to[1] - from[1], 0]
  const length = Math.hypot(...flat)
  const toward: Vec3 = length > 1e-9 ? [flat[0] / length, flat[1] / length, 0] : [1, 0, 0]
  let best: number | undefined
  faces.forEach((face, i) => {
    if (face.body !== body || !face.planar || Math.abs(face.normal[2]) > 0.1) return
    if (best === undefined || along(face.normal, toward) > along(faces[best].normal, toward) + 1e-6) best = i
  })
  return best
}

/** One way the parts could go together. */
export interface StackFit {
  label: string
  target: number
  /** The face set down, when it matters which; otherwise it is chosen. */
  contact?: number
  settings: Partial<StackSettings>
  /** They already touch, so nothing moves. */
  stay?: 'flat' | 'round'
}

/** The ways `moving` could go onto part `onto`, the likeliest first: a shaft in its hole, where they touch already, then
 * its top and its other flat faces, those nearest in size to what is set down first. `clicked`, a face of it, comes first
 * unless a shaft was found. */
export function stackFits(faces: FaceInfo[], found: Fit[], onto: number, moving: number[], clicked?: number): StackFit[] {
  const flat = (face: number): StackFit => ({ label: `On its ${sideName(faces[face]).toLowerCase()} face`, target: face, settings: {} })
  const round = found.flatMap((fit): StackFit[] => fit.kind !== 'round' ? [] : [{ label: 'Shaft in its hole', target: fit.target, contact: fit.moving,
    settings: { operation: 'concentric', flip: fit.flip, offset: fit.offset } }])
  const touching = found.flatMap((fit): StackFit[] => fit.kind !== 'touching' ? []
    : [{ label: 'Where they are', target: fit.target, contact: fit.moving, settings: {}, stay: fit.round ? 'round' : 'flat' }])
  const chosen: StackFit[] = clicked === undefined ? [] : faces[clicked].planar ? [flat(clicked)]
    : [round.find((fit) => fit.target === clicked) ?? { label: 'On its axis', target: clicked, settings: { operation: 'concentric' } }]
  // The largest flat face of the first moving part stands for what is set down.
  const down = faces.reduce((most, face) => face.body === moving[0] && face.planar ? Math.max(most, face.area) : most, 1)
  const top = stackFace(faces, onto, moving)
  const others = faces.flatMap((face, i) => face.body === onto && face.planar && i !== top ? [i] : [])
    .sort((a, b) => Math.abs(Math.log(faces[a].area / down)) - Math.abs(Math.log(faces[b].area / down)))
  const flats = (top === undefined ? [] : [top]).concat(others).map(flat)
  const all = clicked !== undefined && !faces[clicked].planar ? [...chosen, ...round, ...touching, ...flats] : [...round, ...chosen, ...touching, ...flats]
  const key = ({ target, contact, stay }: StackFit) => `${target} ${contact} ${stay}`
  // ponytail: the first eight; any other face is a click away.
  return all.filter((fit, i) => all.findIndex((other) => key(other) === key(fit)) === i).slice(0, 8)
}

/** The moving parts' own sides: chosen, or the face's when not. */
export const ownSides = (settings: StackSettings) =>
  ({ horizontal: settings.movingHorizontal ?? settings.horizontal, vertical: settings.movingVertical ?? settings.vertical })

/** The gaps that put the moving parts' chosen point on what was clicked at `point`: a wall facing across the face
 * sets the across gap, one facing up it the up gap, anything else both, at the click. */
export function lineUpTo(note: PlacementNote, settings: StackSettings, clicked: Pick<FaceInfo, 'planar' | 'normal'>, point: Vec3): StackSettings {
  const at = [0, 1, 2].map((i) => point[i] - note.center[i]) as Vec3
  const [pu, pv] = [along(at, note.u), along(at, note.v)]
  const [nu, nv] = [Math.abs(along(clicked.normal, note.u)), Math.abs(along(clicked.normal, note.v))]
  const [setU, setV] = clicked.planar && nu > 0.9 ? [true, false] : clicked.planar && nv > 0.9 ? [false, true] : [true, true]
  const own = ownSides(settings)
  const round = (value: number) => Math.round(value * 1e6) / 1e6
  return { ...settings,
    ...(setU ? { horizontalGap: round(sideGap(settings.horizontal, own.horizontal, pu - sideOf(own.horizontal, note.part_u), note.face_u, note.part_u)) } : {}),
    ...(setV ? { verticalGap: round(sideGap(settings.vertical, own.vertical, pv - sideOf(own.vertical, note.part_v), note.face_v, note.part_v)) } : {}) }
}

/** "Box2", "Box2 and Box3", "Box2, Box3 and 2 more". */
const listed = (names: string[]) => names.length <= 2 ? names.join(' and ') : `${names[0]}, ${names[1]} and ${names.length - 2} more`

/** A number field that keeps what is typed ("-", "", "1.") until it reads as a number, and follows changes made
 * elsewhere (a drag sets the gaps). Writing the number straight back turned a half-typed "-" into 0. */
function NumberText({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText((now) => Number(now) === value && now.trim() !== '' ? now : String(value)), [value])
  return <input type="number" step="any" form="stack-place" className={`${inputCls} w-full`} value={text}
    onChange={(e) => {
      setText(e.target.value)
      const next = Number(e.target.value)
      if (e.target.value.trim() !== '' && Number.isFinite(next)) onChange(next)
    }} />
}

const number = (settings: StackSettings, onChange: (next: StackSettings) => void, key: 'offset' | 'rotation' | 'horizontalGap' | 'verticalGap', label: string) => (
  <label className="grid min-w-0 grid-cols-1 gap-1">{label}
    <NumberText value={settings[key]} onChange={(value) => onChange({ ...settings, [key]: value })} />
  </label>
)

/** What a gap counts from: the side of the face lined up with, as on the model. The middle has two: across and up. */
const gapName = (side: string, up = false) => side === 'center' ? up ? 'Above centre' : 'Right of centre' : `From ${side}`

// Words only: with an icon each, the three were wider than the inspector.
const placements: { value: StackSettings['operation']; label: string; title: string }[] = [
  { value: 'stack', label: 'Stack', title: 'Set it down on the face' },
  { value: 'center', label: 'Center', title: 'Set it down in the middle of the face' },
  { value: 'concentric', label: 'Concentric', title: 'Line up round faces on one axis' }
]

export function StackPanel({ faces, names, moving, target, onTarget, contact, chosen, onAutomatic, settings, onSettings, busy, canPlace, onPlace, onCancel, lining, onLining, fit, stay, onNextFit, join }: {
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
  /** Waiting for a click in the view to line up with; undefined while it can't (no placement shown yet). */
  lining?: boolean
  onLining: (on: boolean) => void
  /** The suggestion shown, of how many. */
  fit?: { label: string; at: number; of: number }
  /** The parts already touch, and stay where they are. */
  stay: boolean
  onNextFit: () => void
  /** The joints offered where they meet. */
  join?: ReactNode
}) {
  const onto = target === undefined ? undefined : faces[target]
  const sides = onto ? SIDES.map((entry) => ({ ...entry, face: faceFacing(faces, onto.body, entry.normal) })) : []
  const top = sides[0]?.face
  const beside = onto && moving.length ? besideFace(faces, onto.body, moving) : undefined
  const direction = onto && onto.normal[2] > 0.99 ? 'top' : onto && Math.abs(onto.normal[2]) < 0.1 ? 'beside' : 'other'
  const own = ownSides(settings)
  const linked = settings.movingHorizontal === undefined && settings.movingVertical === undefined
  const down = contact === undefined ? undefined : faces[contact]
  const named = (face: FaceInfo) => `${names[face.body]} · ${sideName(face)}`
  return (
    <section aria-label="Stack & Place" className="grid shrink-0 gap-2 text-xs">
      <p role="status" aria-label="What moves" className="break-words">{!moving.length
        ? 'Click the part to move (Ctrl-click for more), then where it goes.'
        : stay && onto ? <><b>{listed(moving.map((body) => names[body]))}</b> already touches <b>{names[onto.body]}</b>. Choose a joint, or Next fit to move it.</>
        : <>Moving <b>{listed(moving.map((body) => names[body]))}</b>
          {onto ? <> onto <b>{named(onto)}</b></> : '. Click the face to stack onto, or a part in the list.'}</>}</p>
      {fit && <div role="group" aria-label="Suggested fit" className="flex items-center gap-2 rounded-lg bg-accent-soft px-2 py-1.5 text-accent-ink">
        <span className="min-w-0 flex-1 font-semibold">{fit.label}</span>
        {fit.of > 1 && <Btn size="sm" disabled={busy} title="Show the next way they could go together" onClick={onNextFit}>Next fit</Btn>}
        {fit.of > 1 && <span className="tabular-nums" aria-label={`Fit ${fit.at + 1} of ${fit.of}`}>{fit.at + 1}/{fit.of}</span>}
      </div>}
      {join}
      <More label="Adjust">
        <div className="grid gap-1">Placement
          <Segmented label="Placement" value={settings.operation} onChange={(operation) => onSettings({ ...settings, operation })}
            options={placements} />
        </div>
        {onto && settings.operation !== 'concentric' && <div className="grid gap-1">Direction
          <Segmented label="Stack direction" value={direction}
            onChange={(next) => { const face = next === 'top' ? top : beside; if (face !== undefined && face !== target) onTarget(face) }}
            options={[{ value: 'beside', label: 'Beside', title: 'Next to the part: its side facing the moving part (or click a side)' },
              { value: 'top', label: 'On top', title: 'On the part\'s top face (or click another face)' }]} />
        </div>}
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
                  className={`rounded-[3px] border text-[10px] font-semibold leading-none disabled:opacity-30 ${on ? 'border-accent bg-accent text-accent-fg' : 'border-border-strong bg-panel text-text-2 hover:border-accent hover:bg-accent-soft hover:text-accent-ink'}`}>{side}</button>
              })}
            </div>
          </div>
          <div className="grid gap-1">Where on it
            <AnchorGrid label="Where on the face" value={anchorOf(settings)} disabled={busy}
              onChange={(anchor) => onSettings({ ...settings, ...sidesOf(anchor), horizontalGap: 0, verticalGap: 0 })} />
          </div>
          <div className="grid gap-1">
            <span className="flex items-baseline gap-1.5">Moving part's point
              {!linked && <button type="button" className="text-[11px] text-accent-ink underline" disabled={busy}
                onClick={() => onSettings({ ...settings, movingHorizontal: undefined, movingVertical: undefined, horizontalGap: 0, verticalGap: 0 })}>Same</button>}
            </span>
            {/* Which of the moving part's edges (or its middle) goes on the place chosen on the face; until chosen,
                the same as the face's. */}
            <AnchorGrid label="Moving part's point" value={anchorOf(own)} disabled={busy}
              onChange={(anchor) => {
                const sides = sidesOf(anchor)
                onSettings({ ...settings, movingHorizontal: sides.horizontal, movingVertical: sides.vertical, horizontalGap: 0, verticalGap: 0 })
              }} />
          </div>
        </div>}
        {onto && settings.operation !== 'concentric' && <div className="grid grid-cols-2 gap-2">
          {number(settings, onSettings, 'horizontalGap', gapName(settings.horizontal))}
          {number(settings, onSettings, 'verticalGap', gapName(settings.vertical, true))}
        </div>}
        {onto && settings.operation !== 'concentric' && <div className="flex items-center gap-2">
          <Btn size="sm" variant={lining ? 'primary' : 'secondary'} disabled={busy || lining === undefined} aria-pressed={!!lining}
            onClick={() => onLining(!lining)}>Line up with a click</Btn>
          {lining && <span className="text-text-2">Click a face of another part: the moving part's point lines up with it.</span>}
        </div>}
        {down && <p className="text-text-2">Setting down {named(down)}{chosen ? '' : ' (chosen for you)'}.
          {chosen && <> <button type="button" className="underline" disabled={busy} onClick={onAutomatic}>Choose for me</button></>}
          {!chosen && ' Click another face of a moving part to use it instead.'}</p>}
        <div className="grid grid-cols-2 gap-2">{number(settings, onSettings, 'offset', 'Offset (mm)')}{number(settings, onSettings, 'rotation', 'Rotation (°)')}</div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={settings.flip}
          onChange={(e) => onSettings({ ...settings, flip: e.target.checked })} />Flip</label>
      </More>
      <form id="stack-place" className="panel-actions flex gap-2" onSubmit={(event) => { event.preventDefault(); if (canPlace) onPlace() }}>
        <Btn type="submit" size="sm" variant="primary" disabled={!canPlace}>Place</Btn>
        <Btn type="button" size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
      </form>
    </section>
  )
}

// Stack & Place by face edges (0.2.0's Align guides): the placed part drags on the target face with its arrows and
// the magnets, letting go sets the two gaps, and lines from the face's chosen edges to the part show them.

/** Where a side is in a span: its low end, high end or middle. */
const sideOf = (side: string, span: [number, number]) =>
  side === 'left' || side === 'bottom' ? span[0] : side === 'right' || side === 'top' ? span[1] : (span[0] + span[1]) / 2

/** The gap the face's `side` keeps when the part's mounting face's centre is at `at` and the part's `own` side is what
 * lines up with it (the engine's rule, the other way round). */
function sideGap(side: string, own: string, at: number, face: [number, number], part: [number, number]) {
  const placed = at + sideOf(own, part)
  return side === 'right' || side === 'top' ? face[1] - placed : placed - sideOf(side, face)
}

export function stackGuidesOf(placeNote: PlacementNote, stackSettings: StackSettings, unit: DisplayUnit) {
  const onFace = (u: number, v: number): Vec3 =>
    [0, 1, 2].map((i) => placeNote.center[i] + placeNote.u[i] * u + placeNote.v[i] * v + placeNote.normal[i] * 0.05) as Vec3
  const { at: [cu, cv], face_u: fu, face_v: fv, part_u: pu, part_v: pv } = placeNote
  const own = ownSides(stackSettings)
  const [u0, u1] = [sideOf(stackSettings.horizontal, fu), cu + sideOf(own.horizontal, pu)]
  const [v0, v1] = [sideOf(stackSettings.vertical, fv), cv + sideOf(own.vertical, pv)]
  const mm = (value: number) => `${format.format(displayLength(value, unit))} ${unit}`
  return {
    lines: [[onFace(u0, cv), onFace(u1, cv)], [onFace(cu, v0), onFace(cu, v1)]],
    labels: [
      { at: onFace((u0 + u1) / 2, cv), text: `${gapName(stackSettings.horizontal)} ${mm(sideGap(stackSettings.horizontal, own.horizontal, cu, fu, pu))}` },
      { at: onFace(cu, (v0 + v1) / 2), text: `${gapName(stackSettings.vertical, true)} ${mm(sideGap(stackSettings.vertical, own.vertical, cv, fv, pv))}` }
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
        horizontalGap: round(sideGap(settings.horizontal, ownSides(settings).horizontal, cu, placeNote.face_u, placeNote.part_u)),
        verticalGap: round(sideGap(settings.vertical, ownSides(settings).vertical, cv, placeNote.face_v, placeNote.part_v)) }))
    }
  }
}
