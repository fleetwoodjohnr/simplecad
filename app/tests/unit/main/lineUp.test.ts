// 0.2.0's alignment arithmetic (tests/test_align_arrange_v030.py), on the same boxes.
import { describe, expect, it } from 'vitest'
import { alignOffsets, distributeOffsets, lineUpOffsets, type Box } from '@/engine/lineUp'

const box = (low: [number, number, number], high: [number, number, number]): Box => ({ low, high })
const BOXES = [box([0, 0, 0], [10, 10, 10]), box([20, 5, 0], [25, 15, 4]), box([50, 0, 0], [60, 2, 2])]
const close = (got: number[], want: number[]) => got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 9))

describe('Align', () => {
  it.each([['min', [0, -20, -50]], ['centre', [25, 7.5, -25]], ['max', [50, 35, 0]]] as const)(
    'lines up the %s side of all of them', (side, want) => close(alignOffsets(BOXES, 0, side, 'all'), [...want]))

  it('leaves the first or last alone', () => {
    close(alignOffsets(BOXES, 2, 'max', 'first'), [0, 6, 8])
    close(alignOffsets(BOXES, 2, 'max', 'last'), [-8, -2, 0])
  })

  it('keeps the outermost two for equal gaps', () => {
    const offsets = distributeOffsets(BOXES, 0)
    expect(offsets[0]).toBe(0)
    expect(offsets[2]).toBeCloseTo(0, 9)
    expect(offsets[1]).toBeCloseTo(7.5, 9) // 35 mm free, two gaps of 17.5
  })

  it('works a fixed gap from the first, with two or more', () => {
    close(distributeOffsets(BOXES, 0, 5), [0, -5, -25])
    close(distributeOffsets(BOXES.slice(0, 2), 0, 3), [0, -7])
    expect(distributeOffsets(BOXES.slice(0, 2), 0)).toEqual([0, 0]) // equal gaps need three
  })

  it('spaces by where they are, not the order chosen', () => {
    close(distributeOffsets([BOXES[2], BOXES[0], BOXES[1]], 0, 5), [-25, 0, -5])
  })

  it('spaces out from the first or last chosen, which stays put', () => {
    const spread = [{ axis: 0 as const, side: 'spread' as const }]
    close(lineUpOffsets(BOXES, spread, 'all', 5).map((move) => move[0]), [0, -5, -25])
    close(lineUpOffsets(BOXES, spread, 'last', 5).map((move) => move[0]), [25, 20, 0])
    close(lineUpOffsets([BOXES[2], BOXES[0], BOXES[1]], spread, 'first', 5).map((move) => move[0]), [0, 25, 20])
  })

  it('centres on all three axes, and takes tiny differences as lined up', () => {
    const moves = lineUpOffsets(BOXES.slice(0, 2), [{ axis: 0, side: 'centre' }, { axis: 1, side: 'centre' }, { axis: 2, side: 'centre' }], 'first')
    expect(moves[0]).toEqual([0, 0, 0])
    close(moves[1], [-17.5, -5, 3])
    expect(lineUpOffsets([BOXES[0], box([1e-6, 0, 0], [10, 10, 10])], [{ axis: 0, side: 'min' }], 'all')[1]).toEqual([0, 0, 0])
  })
})
