// Align: line parts up along X, Y or Z, or space them out, as 0.2.0's Align did (kernel/align.py `align_offsets` and
// `distribute_offsets`). A group is one item.
import type { Vec3 } from './engine-protocol'
import type { LineUpOp, LineUpReference } from './engine-protocol'

/** An item's low and high corner. */
export type Box = { low: Vec3; high: Vec3 }

const side = ({ low, high }: Box, axis: number, which: 'min' | 'centre' | 'max') =>
  which === 'min' ? low[axis] : which === 'max' ? high[axis] : (low[axis] + high[axis]) / 2

/** How far each box moves along `axis` so that side lines up: with that side of all of them together, or with the
 * first or last one, which then stays put. */
export function alignOffsets(boxes: Box[], axis: number, which: 'min' | 'centre' | 'max', reference: LineUpReference): number[] {
  if (!boxes.length) return []
  const all: Box = {
    low: [0, 1, 2].map((i) => Math.min(...boxes.map((box) => box.low[i]))) as Vec3,
    high: [0, 1, 2].map((i) => Math.max(...boxes.map((box) => box.high[i]))) as Vec3
  }
  const target = side(reference === 'first' ? boxes[0] : reference === 'last' ? boxes.at(-1)! : all, axis, which)
  return boxes.map((box) => target - side(box, axis, which))
}

/** How far each box moves along `axis` so the clear gaps between them are equal, in the order they are in now.
 * Without `gap` the outermost two stay put and the space is shared (three or more); with it the first stays put and
 * the rest follow at that clearance (two or more). */
export function distributeOffsets(boxes: Box[], axis: number, gap?: number): number[] {
  const offsets = boxes.map(() => 0)
  if (boxes.length < 2 || (gap === undefined && boxes.length < 3)) return offsets
  const order = boxes.map((_, i) => i).sort((a, b) => side(boxes[a], axis, 'centre') - side(boxes[b], axis, 'centre') || a - b)
  const sizes = order.map((i) => boxes[i].high[axis] - boxes[i].low[axis])
  const start = boxes[order[0]].low[axis]
  const clearance = gap ?? (boxes[order.at(-1)!].high[axis] - start - sizes.reduce((a, b) => a + b, 0)) / (boxes.length - 1)
  let cursor = start
  order.forEach((index, at) => {
    offsets[index] = cursor - boxes[index].low[axis]
    cursor += sizes[at] + clearance
  })
  return offsets
}

/** Each box's move for `ops` taken one after the other (centring on all three axes is three). Differences under a
 * ten-thousandth of a millimetre count as already lined up: the geometry is only that exact. */
export function lineUpOffsets(boxes: Box[], ops: LineUpOp[], reference: LineUpReference, gap?: number): Vec3[] {
  const offsets = boxes.map(() => [0, 0, 0] as Vec3)
  for (const { axis, side: which } of ops) {
    const moved = boxes.map((box, i) => ({
      low: box.low.map((v, k) => v + offsets[i][k]) as Vec3, high: box.high.map((v, k) => v + offsets[i][k]) as Vec3
    }))
    let by = which === 'spread' ? distributeOffsets(moved, axis, gap) : alignOffsets(moved, axis, which, reference)
    // Spaced out with First or Last chosen, that part stays put and the others space out from it.
    if (which === 'spread' && reference !== 'all') {
      const kept = by[reference === 'first' ? 0 : by.length - 1]
      by = by.map((distance) => distance - kept)
    }
    by.forEach((distance, i) => { offsets[i][axis] += distance })
  }
  // Rounded to a millionth, past the extents' own tolerance, so a Move's settings read -60 rather than -59.9999999.
  return offsets.map((offset) => offset.map((v) => Math.abs(v) < 1e-4 ? 0 : Math.round(v * 1e6) / 1e6) as Vec3)
}

/** The single side or centre that lines the boxes up with the least movement; undefined when every one already does. */
export function smallestLineUp(boxes: Box[], reference: LineUpReference): { op: LineUpOp; distance: number } | undefined {
  let best: { op: LineUpOp; distance: number } | undefined
  for (const axis of [0, 1, 2] as const) for (const which of ['centre', 'min', 'max'] as const) {
    const op = { axis, side: which }
    const distance = lineUpOffsets(boxes, [op], reference).reduce((sum, offset) => sum + Math.hypot(...offset), 0)
    if (distance > 0 && (!best || distance < best.distance - 1e-6)) best = { op, distance }
  }
  return best
}
