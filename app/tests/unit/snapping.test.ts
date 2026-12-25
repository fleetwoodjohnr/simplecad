import { describe, expect, it } from 'vitest'
import { axisTargets, bodyBox, crossings, faceBeside, moveCapture, nearRay, nearestSnap, onAxis, onGrid, partSnaps, snapAngle, snapAxis, type Segment } from '@/renderer/viewport/snapping'
import type { DisplayShape } from '@/shared/engine-protocol'

// Two parts' worth of numbering: part 1's faces start at 2 and its edges at 3.
const shape = {
  positions: new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]),
  normals: new Float32Array(12),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  faces: [
    { planar: true, center: [0, 0, 0], anchor: [0, 0, 0], normal: [0, 0, 1], area: 1, body: 0 },
    { planar: true, center: [1, 1, 1], anchor: [1, 1, 1], normal: [0, 0, 1], area: 1, body: 0 },
    { planar: false, center: [9, 9, 9], anchor: [9, 9, 9], normal: [0, 0, 0], area: 1, body: 1 },
    { planar: true, center: [5, 5, 0], anchor: [5, 5, 0], normal: [0, 0, 1], area: 100, body: 1 }
  ],
  ranges: [{ body: 0, indices: [0, 0], edges: [0, 3] }, { body: 1, indices: [0, 6], edges: [3, 7] }]
} as unknown as DisplayShape

describe('a part\'s snaps', () => {
  it('numbers the engine\'s points as the shown model does, and adds its flat faces\' centres', () => {
    const snaps = partSnaps(shape, 1, [
      { kind: 'vertex', point: [0, 0, 0] }, { kind: 'vertex', point: [0, 0, 0] },
      { kind: 'midpoint', point: [5, 0, 0], edge: 2 }, { kind: 'line', point: [0, 0, 0], end: [10, 0, 0], edge: 0 },
      { kind: 'axis', point: [0, 0, 0], end: [0, 0, 8], radius: 2, face: 0 }
    ])
    expect(snaps.points).toEqual([
      { point: [0, 0, 0], kind: 'vertex', body: 1 }, { point: [5, 0, 0], kind: 'midpoint', body: 1, edge: 5 },
      { point: [5, 5, 0], kind: 'face', body: 1, face: 3 }
    ])
    expect(snaps.lines).toEqual([{ a: [0, 0, 0], b: [10, 0, 0], body: 1, edge: 3 }])
    expect(snaps.axes).toEqual([{ a: [0, 0, 0], b: [0, 0, 8], body: 1, face: 2 }])
  })
  it('takes a part with tens of thousands of points in a moment', () => {
    const many = Array.from({ length: 20_000 }, (_, i) => ({ kind: 'vertex' as const, point: [i, i % 7, 0] as [number, number, number] }))
    const started = performance.now()
    expect(partSnaps(shape, 1, [...many, ...many]).points).toHaveLength(20_001)
    // Comparing points pair by pair took 13 s here (79 ms now); a slow CI Mac took 718 ms.
    expect(performance.now() - started).toBeLessThan(3000)
  })
  it('measures the box', () => {
    expect(bodyBox(shape, 1)).toEqual({ low: [0, 0, 0], high: [10, 10, 0] })
  })
})

describe('a part dropped beside another', () => {
  /** A 10 mm cube with its low corner at x, y, 0, as a mesh of its corners alone; its faces are -x, +x, -z, +z. */
  const cubes = (...at: [number, number][]) => ({
    positions: new Float32Array(at.flatMap(([x, y]) => [x, y, 0, x + 10, y + 10, 10])),
    indices: new Uint32Array(at.flatMap((_, i) => [i * 2, i * 2 + 1, i * 2])),
    faces: at.flatMap((_, body) => [[-1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, 1]].map((normal) => ({ planar: true, normal, area: 100, body }))),
    ranges: at.map((_, body) => ({ body, indices: [body * 3, body * 3 + 3], edges: [0, 0] }))
  }) as unknown as DisplayShape
  const beside = (...at: [number, number][]) => faceBeside(cubes(...at), [0], new Set(at.keys()))
  it('is offered the side that faces it, of the nearest part within 5 mm', () => {
    expect(beside([13, 0], [0, 0])).toEqual({ face: 5, touching: false })
    expect(beside([-10, 2], [0, 0])).toEqual({ face: 4, touching: true })
    expect(beside([13, 0], [0, 0], [25, 0])).toEqual({ face: 8, touching: false })
  })
  it('is offered nothing by parts too far away, or only past a corner', () => {
    expect(beside([16, 0], [0, 0])).toBeUndefined()
    expect(beside([12, 12], [0, 0])).toBeUndefined()
    expect(beside([12, 0])).toBeUndefined()
  })
})

describe('crossings, axes and the grid', () => {
  it('passes over points far from the pointer\'s ray before projecting them', () => {
    // A ray down Z from 100 mm up, reaching 0.02 mm per mm of depth: about 2 mm at the ground.
    expect(nearRay([1.9, 0, 0], [0, 0, 100], [0, 0, -1], 0.02)).toBe(true)
    expect(nearRay([2.1, 0, 0], [0, 0, 100], [0, 0, -1], 0.02)).toBe(false)
    expect(nearRay([0, 0, 200], [0, 0, 100], [0, 0, -1], 0.02)).toBe(false)
  })
  const line = (a: [number, number, number], b: [number, number, number], body: number): Segment => ({ a, b, body, edge: body })
  it('finds where straight edges of different parts cross in space, not only on screen', () => {
    const flat = line([0, 0, 0], [10, 0, 0], 0)
    expect(crossings([flat, line([4, -5, 0], [4, 5, 0], 1)]).map((c) => c.point)).toEqual([[4, 0, 0]])
    // Over it by 1 mm: they only look crossed from above.
    expect(crossings([flat, line([4, -5, 1], [4, 5, 1], 1)])).toEqual([])
    // Beyond an end, alongside, or the same part's.
    expect(crossings([flat, line([14, -5, 0], [14, 5, 0], 1)])).toEqual([])
    expect(crossings([flat, line([0, 0, 0], [10, 0, 0], 1)])).toEqual([])
    expect(crossings([flat, line([4, -5, 0], [4, 5, 0], 0)])).toEqual([])
  })
  it('takes the point of an axis nearest the pointer\'s ray, kept between its ends', () => {
    const axis = line([0, 0, 0], [0, 0, 8], 0)
    expect(onAxis(axis, [10, 0, 3], [-1, 0, 0]).point).toEqual([0, 0, 3])
    expect(onAxis(axis, [10, 0, 20], [-1, 0, 0]).point).toEqual([0, 0, 8])
  })
  it('rounds where the ray meets the ground to the grid, on the grid only', () => {
    expect(onGrid([12, -4, 10], [0, 0, -1])?.point).toEqual([10, -5, 0])
    expect(onGrid([12, 0, 10], [0, 0, 1])).toBeUndefined()
    expect(onGrid([500, 0, 10], [0, 0, -1])).toBeUndefined()
  })
})

describe('move magnets', () => {
  // A neighbour whose box runs 20 to 30 along X; the moving part runs 0 to 5.
  const targets = axisTargets([{ body: 1, name: 'Block', box: { low: [20, 0, 0], high: [30, 10, 10] }, points: [] }])
  const from: [number, number, number] = [0, 2.5, 5]
  it('catches within the capture and says what met what', () => {
    // 14.7 mm dragged: the far edge (5) meets Block's near edge (20) at 15.
    const hit = snapAxis(14.7, from, targets[0], 0.5)
    expect(hit?.value).toBe(15)
    expect(hit?.label).toBe('Block: far edge to near edge')
    expect(snapAxis(14.3, from, targets[0], 0.5)).toBeUndefined()
  })
  it('holds a lock until the drag is 1.6 times the capture away', () => {
    const lock = snapAxis(14.7, from, targets[0], 0.5)!.lock
    expect(snapAxis(15.75, from, targets[0], 0.5, lock)?.value).toBe(15)
    expect(snapAxis(15.85, from, targets[0], 0.5, lock)?.value).not.toBe(15)
  })
  it('catches within 10 pixels, never under 0.05 mm', () => {
    expect(moveCapture(0.001)).toBe(0.05)
    expect(moveCapture(0.03)).toBeCloseTo(0.3)
    expect(moveCapture(1)).toBe(10)
  })
})

describe('ring detents', () => {
  it('holds near a step, turns freely between, and 0° is not one', () => {
    expect(snapAngle(88, 90, undefined, false, false)).toEqual({ angle: 90, snapped: true, locked: 90 })
    expect(snapAngle(80, 90, undefined, false, false)).toEqual({ angle: 80, snapped: false })
    expect(snapAngle(2, 90, undefined, false, false)).toEqual({ angle: 2, snapped: false })
    // 15° steps capture 3°, and release past 4.8°.
    expect(snapAngle(92.9, 15, undefined, false, false).angle).toBe(90)
    expect(snapAngle(94.7, 15, 90, false, false).angle).toBe(90)
    expect(snapAngle(94.9, 15, 90, false, false).angle).toBe(94.9)
  })
  it('turns freely with Shift and by whole degrees with Ctrl', () => {
    expect(snapAngle(88.4, 90, undefined, true, false)).toEqual({ angle: 88.4, snapped: false })
    expect(snapAngle(88.4, 90, undefined, false, true)).toEqual({ angle: 88, snapped: true })
  })
})

describe('measure snaps', () => {
  it('prefers a corner unless a midpoint is more than 20 px nearer', () => {
    const corner = { kind: 'vertex' as const, at: [10, 0] as [number, number] }
    const middle = { kind: 'midpoint' as const, at: [2, 0] as [number, number] }
    expect(nearestSnap([corner, middle], [0, 0])).toBe(corner)
    const near = { ...middle, at: [1, 0] as [number, number] }
    expect(nearestSnap([{ ...corner, at: [21.5, 0] as [number, number] }, middle], [0, 0])?.kind).toBe('vertex')
    expect(nearestSnap([{ ...corner, at: [22, 0] as [number, number] }, near], [0, 0])).toBe(near)
    expect(nearestSnap([{ ...corner, at: [30, 0] as [number, number] }], [0, 0])).toBeUndefined()
  })
  it('reaches as far as the radius set, and skips kinds switched off', () => {
    const corner = { kind: 'vertex' as const, at: [9, 0] as [number, number] }
    const middle = { kind: 'midpoint' as const, at: [3, 0] as [number, number] }
    expect(nearestSnap([corner], [0, 0], 8)).toBeUndefined()
    expect(nearestSnap([corner], [0, 0], 10)).toBe(corner)
    expect(nearestSnap([corner, middle], [0, 0], 22, new Set(['vertex']))).toBe(middle)
  })
})
