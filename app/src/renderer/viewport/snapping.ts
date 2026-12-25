// Magnetic snapping, as pure functions, used by Measure and the move magnets: the points parts offer, from their exact
// geometry (the engine's `snapPoints` and each face's centre), what a pointer takes among them, and SimpleCAD 0.2.0's
// move magnets and rotate detents (ui/tools/modeling.py `_snap_translation`, ui/viewport/gizmo.py `RotationSnapState`).
import type { DisplayShape, SnapCandidate } from '@/shared/engine-protocol'
import { SNAP_KINDS, type SnapKind } from '@/shared/preferences'

export type Vec3 = [number, number, number]
export type { SnapKind }
/** A point a drag or a measure can snap to; `body`, and its display `edge` or `face`, when it is a part's. */
export interface SnapPoint { point: Vec3; kind: SnapKind; body?: number; edge?: number; face?: number }
/** A straight edge or a cylinder's axis of part `body`. */
export interface Segment { a: Vec3; b: Vec3; body: number; edge?: number; face?: number }
export interface PartSnaps { points: SnapPoint[]; lines: Segment[]; axes: Segment[] }

export const kindLabel: Record<SnapKind, string> = {
  vertex: 'corner', intersection: 'crossing', center: 'centre', reference: 'reference', origin: 'origin', midpoint: 'midpoint',
  face: 'face centre', part: 'part centre', axis: 'axis', edge: 'edge', grid: 'grid', surface: 'surface'
}
/** Which snap wins: each kind's lead, in pixels, over one after it (0.2.0's: a corner beats a midpoint unless the
 * midpoint is more than 20 px nearer). A raw edge or surface point is what is left. */
export const priority: Record<SnapKind, number> = {
  vertex: 40, intersection: 38, center: 30, reference: 26, origin: 25, midpoint: 20, face: 10, part: 8, axis: 6, edge: 0,
  grid: -5, surface: -10
}

/** The low and high corners of part `body`'s display mesh. */
export function bodyBox(shape: DisplayShape, body: number): { low: Vec3; high: Vec3 } | undefined {
  const range = shape.ranges.find((entry) => entry.body === body)
  if (!range) return
  const low: Vec3 = [Infinity, Infinity, Infinity]
  const high: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (let i = range.indices[0]; i < range.indices[1]; i++) {
    const v = shape.indices[i] * 3
    for (let a = 0; a < 3; a++) {
      const value = shape.positions[v + a]
      if (value < low[a]) low[a] = value
      if (value > high[a]) high[a] = value
    }
  }
  return Number.isFinite(low[0]) ? { low, high } : undefined
}

/** The face of a shown part that `moving` was dropped beside: within `reach` mm of it along one axis and level with it
 * along the other two. The nearest such part's largest flat face on that side, and whether they touch already. */
export function faceBeside(shape: DisplayShape, moving: number[], shown: Set<number>, reach = 5): { face: number; touching: boolean } | undefined {
  const boxes = moving.flatMap((body) => bodyBox(shape, body) ?? [])
  if (!boxes.length) return
  const mine = [0, 1, 2].map((axis) => [Math.min(...boxes.map(({ low }) => low[axis])), Math.max(...boxes.map(({ high }) => high[axis]))])
  let nearest: { gap: number; body: number; axis: number; side: number } | undefined
  for (const body of shown) {
    const box = moving.includes(body) ? undefined : bodyBox(shape, body)
    if (!box) continue
    const gaps = mine.map(([low, high], axis) => Math.max(low - box.high[axis], box.low[axis] - high))
    const gap = Math.max(...gaps)
    const axis = gaps.indexOf(gap)
    if (Math.abs(gap) > reach || gaps.some((other, i) => i !== axis && other > -0.01) || (nearest && Math.abs(gap) >= Math.abs(nearest.gap))) continue
    nearest = { gap, body, axis, side: mine[axis][0] - box.high[axis] === gap ? 1 : -1 }
  }
  if (!nearest) return
  const { gap, body, axis, side } = nearest
  const facing = shape.faces.flatMap((face, i) => face.body === body && face.planar && face.normal[axis] * side > 0.99 ? [i] : [])
  facing.sort((a, b) => shape.faces[b].area - shape.faces[a].area)
  return facing.length ? { face: facing[0], touching: Math.abs(gap) < 0.01 } : undefined
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** Part `body`'s snaps from the engine's `candidates` (numbered within the part) and its flat faces' centres,
 * numbered as the shown model's edges and faces are. */
export function partSnaps(shape: Pick<DisplayShape, 'ranges' | 'faces'>, body: number, candidates: SnapCandidate[]): PartSnaps {
  const edges = shape.ranges.find((range) => range.body === body)?.edges[0] ?? 0
  const faces = Math.max(0, shape.faces.findIndex((face) => face.body === body))
  const out: PartSnaps = { points: [], lines: [], axes: [] }
  // One of each kind at a place, looked up by the place rounded to 1e-6 mm: comparing every pair took seconds on a
  // part with tens of thousands of points.
  const held = new Set<string>()
  const add = (snap: SnapPoint) => {
    const at = `${snap.kind} ${snap.point.map((v) => Math.round(v * 1e6)).join(' ')}`
    if (held.has(at)) return
    held.add(at)
    out.points.push(snap)
  }
  for (const { kind, point, end, edge, face } of candidates) {
    const at = { body, ...(edge === undefined ? {} : { edge: edges + edge }), ...(face === undefined ? {} : { face: faces + face }) }
    if (kind === 'line') out.lines.push({ a: point, b: end!, ...at, body })
    else if (kind === 'axis') out.axes.push({ a: point, b: end!, ...at, body })
    else add({ point, kind, ...at })
  }
  shape.faces.forEach((face, index) => {
    if (face.body === body && face.planar) add({ point: face.center, kind: 'face', body, face: index })
  })
  return out
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const along = (a: Vec3, d: Vec3, t: number): Vec3 => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t]

/** The nearest points of two lines through `p` along `u` and `q` along `v`, as their places along them; undefined
 * when they run alongside. */
function nearestOnLines(p: Vec3, u: Vec3, q: Vec3, v: Vec3): [number, number] | undefined {
  const w = sub(p, q)
  const [a, b, c, d, e] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)]
  const spread = a * c - b * b
  if (spread <= 1e-12 * a * c) return
  return [(b * e - c * d) / spread, (a * e - b * d) / spread]
}

/** Where straight edges of different parts really cross: both pass within `tolerance` mm of the point, in space (two
 * edges that only look crossed on screen do not). Curved edges are not tried. */
export function crossings(lines: Segment[], tolerance = 1e-6): SnapPoint[] {
  const found: SnapPoint[] = []
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const [first, second] = [lines[i], lines[j]]
      if (first.body === second.body) continue
      const [u, v] = [sub(first.b, first.a), sub(second.b, second.a)]
      const places = nearestOnLines(first.a, u, second.a, v)
      if (!places || places.some((t) => t < -1e-9 || t > 1 + 1e-9)) continue
      const [one, other] = [along(first.a, u, places[0]), along(second.a, v, places[1])]
      if (distance(one, other) <= tolerance) found.push({ point: one, kind: 'intersection', body: first.body, edge: first.edge })
    }
  }
  return found
}

/** The point of a cylinder's axis nearest the pointer's ray. */
export function onAxis(axis: Segment, origin: Vec3, direction: Vec3): SnapPoint {
  const d = sub(axis.b, axis.a)
  const t = Math.max(0, Math.min(1, nearestOnLines(axis.a, d, origin, direction)?.[0] ?? 0))
  return { point: along(axis.a, d, t), kind: 'axis', body: axis.body, face: axis.face }
}

/** Where the pointer's ray meets the ground grid, at its nearest crossing; undefined off the grid or edge on. */
export function onGrid(origin: Vec3, direction: Vec3, step = 5, half = 100): SnapPoint | undefined {
  if (Math.abs(direction[2]) < 1e-9) return
  const t = -origin[2] / direction[2]
  if (t <= 0) return
  const [x, y] = [0, 1].map((i) => Math.round((origin[i] + direction[i] * t) / step) * step + 0)
  if (Math.abs(x) > half || Math.abs(y) > half) return
  return { point: [x, y, 0], kind: 'grid' }
}

/** One axis's magnet target: a world coordinate, what it is, and whose. */
export interface AxisTarget { value: number; label: string; body: number }
/** A moving selection's references on one axis: its box's low, middle and high. */
const SIDES = ['near edge', 'centre', 'far edge'] as const

/** The values the moving parts' box can line up with, axis by axis: every other part's box low, middle and high,
 * then the named snaps of the parts given points for (0.2.0's eight nearest). */
export function axisTargets(others: { body: number; name: string; box: { low: Vec3; high: Vec3 }; points: SnapPoint[] }[]): AxisTarget[][] {
  return [0, 1, 2].map((axis) => [
    ...others.flatMap(({ body, name, box }) => [box.low[axis], (box.low[axis] + box.high[axis]) / 2, box.high[axis]]
      .map((value, i) => ({ value, label: `${name}: ${SIDES[i]}`, body }))),
    ...others.flatMap(({ body, name, points }) => points.map((p) => ({ value: p.point[axis], label: `${name}: ${kindLabel[p.kind]}`, body })))
  ])
}

export interface MoveLock { value: number; label: string; body: number }

/** 0.2.0's move magnets on one axis. `raw` is the dragged distance, `from` the moving box's low, middle and high.
 * A lock holds until the drag leaves it by more than 1.6 × `capture`; otherwise the nearest target within `capture`
 * (in mm) catches. Undefined: no magnet, so the drag's own step applies. */
export function snapAxis(raw: number, from: [number, number, number], targets: AxisTarget[], capture: number, lock?: MoveLock):
  { value: number; lock: MoveLock; label: string } | undefined {
  if (lock && Math.abs(raw - lock.value) <= capture * 1.6) return { value: lock.value, lock, label: lock.label }
  let best: { gap: number; lock: MoveLock; label: string } | undefined
  for (const target of targets) {
    for (let i = 0; i < 3; i++) {
      const delta = target.value - from[i]
      // A part never snaps to where it already is.
      if (Math.abs(delta) < 1e-7) continue
      const gap = Math.abs(raw - delta)
      if (gap <= capture && (!best || gap < best.gap)) {
        const label = `${target.label.split(': ')[0]}: ${SIDES[i]} to ${target.label.split(': ')[1]}`
        best = { gap, lock: { value: delta, label, body: target.body }, label }
      }
    }
  }
  return best && { value: best.lock.value, lock: best.lock, label: best.label }
}

/** How far 10 screen pixels reach, never under 0.05 mm. 0.2.0 also held it under 1 mm, which on a large project seen
 * whole was two or three pixels: the part passed the magnet and landed on the step beside it. */
export const moveCapture = (mmPerPixel: number) => Math.max(0.05, mmPerPixel * 10)

/** 0.2.0's ring detents: within min(5°, step / 5) of a step the turn holds there (and stays until it is 1.6 times that
 * away); between them it turns freely. 0° is not a detent. Shift turns freely; Ctrl takes whole degrees. */
export function snapAngle(raw: number, step: number, locked: number | undefined, free: boolean, fine: boolean):
  { angle: number; snapped: boolean; locked?: number } {
  if (free || step <= 0) return { angle: raw, snapped: false }
  if (fine) return { angle: Math.round(raw), snapped: true }
  const capture = Math.min(5, 0.2 * step)
  if (locked !== undefined && Math.abs(raw - locked) <= capture * 1.6) return { angle: locked, snapped: true, locked }
  const nearest = Math.round(raw / step) * step
  if (nearest !== 0 && Math.abs(raw - nearest) <= capture) return { angle: nearest, snapped: true, locked: nearest }
  return { angle: raw, snapped: false }
}

/** Whether a pointer ray from `origin` along the unit `direction` passes near enough to `point` to be worth
 * projecting it: within `reach` mm for each mm of depth. Plain arithmetic: a large part has thousands of points. */
export function nearRay(point: Vec3, origin: Vec3, direction: Vec3, reach: number, slack = 0) {
  const x = point[0] - origin[0], y = point[1] - origin[1], z = point[2] - origin[2]
  const depth = x * direction[0] + y * direction[1] + z * direction[2]
  const limit = reach * (depth + slack) + slack
  return depth + slack > 0 && x * x + y * y + z * z - depth * depth <= limit * limit
}

/** Of the candidates within `radius` window pixels of the pointer, but for kinds switched off, the one with the best
 * priority less distance. */
export function nearestSnap<T extends { kind: SnapKind; at: [number, number] }>(candidates: T[], pointer: [number, number],
  radius = 22, off: ReadonlySet<SnapKind> = new Set()): T | undefined {
  let best: { score: number; candidate: T } | undefined
  for (const candidate of candidates) {
    if (off.has(candidate.kind)) continue
    const d = Math.hypot(candidate.at[0] - pointer[0], candidate.at[1] - pointer[1])
    if (d > radius) continue
    const score = priority[candidate.kind] - d
    if (!best || score > best.score) best = { score, candidate }
  }
  return best?.candidate
}

export { SNAP_KINDS }
