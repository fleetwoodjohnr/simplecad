// Placing joints by hand (brief §6.4): adding, copying, mirroring and spacing the spots on the second part's face. The
// engine rates each one, so these only have to put them somewhere sensible.
import { MAX_SPOTS, type JointNote, type SnapCandidate } from '@/shared/engine-protocol'

export type Spots = [number, number][]
type Face = Pick<JointNote, 'extent' | 'middle' | 'footprint'>

const rounded = (value: number) => Math.round(value * 100) / 100 || 0

/** A named point of some part that lies on the face, as a place on it. */
export interface FaceTarget { uv: [number, number]; kind: 'center' | 'vertex' | 'midpoint' }
const TARGET_KINDS = ['center', 'vertex', 'midpoint'] as const

/** The circle centres, corners and edge middles (from the parts' exact geometry) that lie on the face, one at a place,
 * in that order. */
export function faceTargets({ origin, u, v, normal, extent }: Pick<JointNote, 'origin' | 'u' | 'v' | 'normal' | 'extent'>,
  candidates: SnapCandidate[]): FaceTarget[] {
  const found = new Map<string, FaceTarget>()
  for (const kind of TARGET_KINDS) {
    for (const candidate of candidates) {
      if (candidate.kind !== kind) continue
      const from = candidate.point.map((value, i) => value - origin[i])
      const along = (axis: number[]) => Math.round((from[0] * axis[0] + from[1] * axis[1] + from[2] * axis[2]) * 1000) / 1000 || 0
      if (Math.abs(along(normal)) > 0.01) continue
      const uv: [number, number] = [along(u), along(v)]
      // A millimetre's grace around the face's box.
      if (uv[0] < extent[0] - 1 || uv[0] > extent[2] + 1 || uv[1] < extent[1] - 1 || uv[1] > extent[3] + 1) continue
      if (!found.has(uv.join())) found.set(uv.join(), { uv, kind })
    }
  }
  return [...found.values()]
}
/** The middle of the area where the parts meet. Positions are saved from the middle of the second part's face, which
 * needn't be there: the parts may only share a corner of it. */
export const middleOf = ({ extent, middle }: Pick<JointNote, 'extent' | 'middle'>): [number, number] =>
  middle ?? [rounded((extent[0] + extent[2]) / 2), rounded((extent[1] + extent[3]) / 2)]
/** The same place: a rating belongs to a joint only while it is where it was rated. */
export const sameSpot = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6

/** The place on the face nearest `from` that is clear of `spots`, a footprint (and a little) from each; beside `from`
 * when there is none, where the engine's rating says what's wrong. */
function freeSpot(spots: Spots, from: [number, number], { extent, footprint }: Face): [number, number] {
  // The footprint turns with the seam, so its longer side is the room it needs either way.
  const size = Math.max(...footprint)
  const [step, margin] = [size + 1, size / 2 + 0.5]
  const steps = Array.from({ length: 33 }, (_, i) => (i - 16) * step)
  const places = steps.flatMap((du) => steps.map((dv): [number, number] => [from[0] + du, from[1] + dv]))
  const free = places.filter(([u, v]) => u >= extent[0] + margin && u <= extent[2] - margin &&
    v >= extent[1] + margin && v <= extent[3] - margin &&
    spots.every(([a, b]) => Math.abs(a - u) >= step - 1e-3 || Math.abs(b - v) >= step - 1e-3))
  const distance = ([u, v]: [number, number]) => Math.hypot(u - from[0], v - from[1])
  free.sort((a, b) => distance(a) - distance(b) || b[0] - a[0] || b[1] - a[1])
  const [u, v] = free[0] ?? [from[0] + step, from[1]]
  return [rounded(u), rounded(v)]
}

/** A dragged joint catches on a named point (`points`), else on the shared area's middle line, or in line with another
 * joint or that joint's mirror image across it, within `reach` mm along each of the face's two directions. */
export function snapSpot(spot: [number, number], others: Spots, reach: [number, number], face: Pick<JointNote, 'extent' | 'middle'>,
  points: Spots = []): [number, number] {
  // How far off a point is, as a share of the reach each way: up to 1 catches.
  const off = ([u, v]: [number, number]) => Math.hypot((u - spot[0]) / reach[0], (v - spot[1]) / reach[1])
  const caught = reach[0] > 0 && reach[1] > 0 ? points.filter((point) => off(point) <= 1).sort((a, b) => off(a) - off(b))[0] : undefined
  if (caught) return [caught[0], caught[1]]
  const middle = middleOf(face)
  const catches = (axis: 0 | 1) => {
    const lines = [middle[axis], ...others.flatMap((other) => [other[axis], rounded(2 * middle[axis] - other[axis])])]
    const near = lines.reduce((best, line) => Math.abs(line - spot[axis]) < Math.abs(best - spot[axis]) ? line : best, Infinity)
    return reach[axis] > 0 && Math.abs(near - spot[axis]) <= reach[axis] ? near || 0 : spot[axis]
  }
  return [catches(0), catches(1)]
}

/** The places of those ticked (all, when none are), as a group's own box: its low and high corner. */
const boxOf = (spots: Spots, picked: number[]) => {
  const chosen = (picked.length ? picked : spots.map((_, i) => i)).filter((i) => spots[i])
  const along = (axis: 0 | 1) => chosen.map((i) => spots[i][axis])
  return { chosen, low: [Math.min(...along(0)), Math.min(...along(1))], high: [Math.max(...along(0)), Math.max(...along(1))] }
}

/** The ticked holes (all, when none are) moved together so their box is about the middle, keeping their spacing. */
export function centreSpots(spots: Spots, picked: number[], face: Pick<JointNote, 'extent' | 'middle'>): Spots {
  const { chosen, low, high } = boxOf(spots, picked)
  const middle = middleOf(face)
  const by = [0, 1].map((axis) => middle[axis] - (low[axis] + high[axis]) / 2)
  return spots.map((spot, i): [number, number] => chosen.includes(i) ? [rounded(spot[0] + by[0]), rounded(spot[1] + by[1])] : spot)
}

/** The ticked holes (all, when none are) given the same U (axis 0) or V (axis 1): their average. */
export function lineUp(spots: Spots, picked: number[], axis: 0 | 1): Spots {
  const { chosen } = boxOf(spots, picked)
  const average = rounded(chosen.reduce((sum, i) => sum + spots[i][axis], 0) / chosen.length)
  return spots.map((spot, i): [number, number] => chosen.includes(i) ? (axis ? [spot[0], average] : [average, spot[1]]) : spot)
}

/** `spaceEvenly` among the ticked holes (all, when none are); the rest stay. */
export function spaceTicked(spots: Spots, picked: number[]): Spots {
  const { chosen } = boxOf(spots, picked)
  const spaced = spaceEvenly(chosen.map((i) => spots[i]))
  return spots.map((spot, i) => spaced[chosen.indexOf(i)] ?? spot)
}

/** The ticked holes all moved by the same step. */
export const moveTogether = (spots: Spots, picked: number[], [du, dv]: [number, number]): Spots =>
  spots.map((spot, i): [number, number] => picked.includes(i) ? [rounded(spot[0] + du), rounded(spot[1] + dv)] : spot)

export const addSpot = (spots: Spots, face: Face): Spots => spots.length >= MAX_SPOTS ? spots : [...spots, freeSpot(spots, middleOf(face), face)]
export const copySpot = (spots: Spots, index: number, face: Face): Spots =>
  spots.length >= MAX_SPOTS ? spots : [...spots, freeSpot(spots, spots[index], face)]
export const removeSpot = (spots: Spots, index: number): Spots => spots.filter((_, i) => i !== index)
/** Each ticked hole copied to the nearest free place beside it. */
export function copySpots(spots: Spots, picked: number[], face: Face): Spots {
  let all = spots
  for (const index of picked) all = copySpot(all, index, face)
  return all
}
/** The ticked holes removed; one is always left. */
export const removeSpots = (spots: Spots, picked: number[]): Spots => {
  const rest = spots.filter((_, i) => !picked.includes(i))
  return rest.length ? rest : spots
}

/** Each joint's mirror image across the shared area's middle line (`axis` 0 flips u, 1 flips v), where there isn't
 * one. */
export function mirrorSpots(spots: Spots, axis: 0 | 1, face: Pick<JointNote, 'extent' | 'middle'>): Spots {
  const middle = middleOf(face)[axis]
  const flipped = (value: number) => rounded(2 * middle - value)
  const all = [...spots]
  for (const spot of spots) {
    const image: [number, number] = [axis === 0 ? flipped(spot[0]) : spot[0], axis === 1 ? flipped(spot[1]) : spot[1]]
    if (all.length < MAX_SPOTS && all.every(([u, v]) => Math.hypot(u - image[0], v - image[1]) > 0.5)) all.push(image)
  }
  return all
}

/** On a straight line from the first joint to the one farthest from it, evenly, in the order they lie along it. */
export function spaceEvenly(spots: Spots): Spots {
  if (spots.length < 3) return spots
  const [first] = spots
  const distance = (spot: [number, number]) => Math.hypot(spot[0] - first[0], spot[1] - first[1])
  const end = spots.reduce((best, spot, i) => distance(spot) > distance(spots[best]) ? i : best, 0)
  const along = [spots[end][0] - first[0], spots[end][1] - first[1]]
  const position = (spot: [number, number]) => (spot[0] - first[0]) * along[0] + (spot[1] - first[1]) * along[1]
  const between = spots.map((_, i) => i).filter((i) => i !== 0 && i !== end).sort((a, b) => position(spots[a]) - position(spots[b]))
  const result = [...spots]
  between.forEach((index, rank) => {
    const share = (rank + 1) / (between.length + 1)
    result[index] = [rounded(first[0] + along[0] * share), rounded(first[1] + along[1] * share)]
  })
  return result
}
