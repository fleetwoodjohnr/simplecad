import { describe, expect, it } from 'vitest'
import { addSpot, centreSpots, copySpot, copySpots, faceTargets, lineUp, mirrorSpots, moveTogether, removeSpot, removeSpots, snapSpot, spaceEvenly, spaceTicked, type Spots } from '@/renderer/app/jointSpots'

/** A 30 × 60 mm face from its centre, and a 6.75 mm joint, as the engine reports them. */
const face = { extent: [-15, -30, 15, 30] as [number, number, number, number], footprint: [6.75, 6.75] as [number, number] }
const apart = (spots: Spots) => spots.every((a, i) => spots.every((b, k) => i === k || Math.abs(a[0] - b[0]) >= 7.749 || Math.abs(a[1] - b[1]) >= 7.749))
const onFace = (spots: Spots) => spots.every(([u, v]) => Math.abs(u) <= 15 - 3.874 && Math.abs(v) <= 30 - 3.874)

describe('placing joints by hand', () => {
  it('adds a joint in the middle, or the nearest free place on the face', () => {
    expect(addSpot([], face)).toEqual([[0, 0]])
    let spots: Spots = [[0, 0]]
    for (let i = 0; i < 6; i++) spots = addSpot(spots, face)
    expect(spots).toHaveLength(7)
    expect(apart(spots)).toBe(true)
    expect(onFace(spots)).toBe(true)
  })
  it('copies a joint beside it, clear of the others', () => {
    const spots = copySpot([[0, 20], [0, -20]], 0, face)
    expect(spots).toHaveLength(3)
    expect(apart(spots)).toBe(true)
    expect(Math.hypot(spots[2][0], spots[2][1] - 20)).toBeLessThanOrEqual(7.76)
  })
  it('puts a copy somewhere even when the face is full, for the rating to explain', () => {
    const tiny = { extent: [-4, -4, 4, 4] as [number, number, number, number], footprint: [6.75, 6.75] as [number, number] }
    expect(copySpot([[0, 0]], 0, tiny)).toHaveLength(2)
  })
  it('removes one', () => {
    expect(removeSpot([[0, 0], [1, 1], [2, 2]], 1)).toEqual([[0, 0], [2, 2]])
  })
  it('mirrors each joint across the middle, once', () => {
    expect(mirrorSpots([[5, 10], [0, 3]], 0, face)).toEqual([[5, 10], [0, 3], [-5, 10]])
    expect(mirrorSpots([[5, 10], [5, -10]], 1, face)).toEqual([[5, 10], [5, -10]])
    // Across both middles: the same four about the centre.
    expect(mirrorSpots(mirrorSpots([[5, 10]], 0, face), 1, face)).toEqual([[5, 10], [-5, 10], [5, -10], [-5, -10]])
  })
  it('spaces them evenly on the line from the first to the farthest, keeping their order', () => {
    expect(spaceEvenly([[0, -20], [3, 1], [1, 16], [0, 20]])).toEqual([[0, -20], [0, -6.67], [0, 6.67], [0, 20]])
    expect(spaceEvenly([[0, 20], [4, 9], [0, -20]])).toEqual([[0, 20], [0, 0], [0, -20]])
    expect(spaceEvenly([[1, 1], [5, 5]])).toEqual([[1, 1], [5, 5]])
  })
  it('snaps a dragged joint to the face’s middle lines, and into line with another or its mirror image', () => {
    const others: Spots = [[8, 5]]
    expect(snapSpot([0.4, 12], others, [0.6, 0.6], face)).toEqual([0, 12])
    expect(snapSpot([7.6, -4.7], others, [0.6, 0.6], face)).toEqual([8, -5])
    expect(snapSpot([3, 12], others, [0.6, 0.6], face)).toEqual([3, 12])
    // Nearest wins; with no reach (Shift) nothing snaps.
    expect(snapSpot([0.4, 0], [[0.5, 9]], [1, 1], face)).toEqual([0.5, 0])
    expect(snapSpot([0.4, 0.4], others, [0, 0], face)).toEqual([0.4, 0.4])
  })
  it('works from the middle of where the parts meet, which need not be the middle of the face', () => {
    // The parts share a 12 × 24 area in one corner of the second part's face; its middle is at (-4, 8).
    const corner = { extent: [-10, -4, 2, 20] as [number, number, number, number], footprint: [3, 3] as [number, number] }
    expect(addSpot([], corner)).toEqual([[-4, 8]])
    expect(mirrorSpots([[-7, 15]], 0, corner)).toEqual([[-7, 15], [-1, 15]])
    expect(mirrorSpots([[-7, 15]], 1, corner)).toEqual([[-7, 15], [-7, 1]])
    expect(snapSpot([-3.6, 8.3], [], [0.6, 0.6], corner)).toEqual([-4, 8])
    expect(snapSpot([-1.2, 0.8], [[-7, 15]], [0.6, 0.6], corner)).toEqual([-1, 1])
    // Each direction has its own reach: one seen at a slant takes in more millimetres.
    expect(snapSpot([-4.5, 9.5], [], [0.2, 2], corner)).toEqual([-4.5, 8])
    expect(snapSpot([0.2, 0.2], [], [0.6, 0.6], corner)).toEqual([0.2, 0.2])
  })

  it('offers the parts’ corners, edge middles and circle centres that lie on the face, once each', () => {
    // A face at z = 20 whose U runs along +Y and V along −X.
    const plane = { origin: [10, 5, 20], u: [0, 1, 0], v: [-1, 0, 0], normal: [0, 0, 1], extent: [-6, -2, 6, 10] } as const
    const targets = faceTargets(plane as never, [
      { kind: 'vertex', point: [0, 0, 20] },
      { kind: 'center', point: [8, 9.1234, 20.004] },
      { kind: 'midpoint', point: [8, 9.1234, 20] },
      // In the face's plane but well off it: another part's corner.
      { kind: 'vertex', point: [-40, 5, 20] },
      // Not on the face, or not a point.
      { kind: 'vertex', point: [0, 0, 0] },
      { kind: 'axis', point: [10, 5, 20], end: [10, 5, 0] },
      { kind: 'part', point: [10, 5, 20] }
    ])
    // A centre wins over a midpoint at the same place.
    expect(targets).toEqual([{ kind: 'center', uv: [4.123, 2] }, { kind: 'vertex', uv: [-5, 10] }])
  })

  it('snaps onto a named point within reach in both directions, before lining up with anything', () => {
    const face = { extent: [-20, -15, 20, 15] as [number, number, number, number], middle: [0, 0] as [number, number] }
    expect(snapSpot([19.8, 0.2], [], [0.5, 0.5], face, [[20, 0.4]])).toEqual([20, 0.4])
    // Near in one direction only: the point doesn't catch it; the middle line still does.
    expect(snapSpot([15, 0.2], [], [0.5, 0.5], face, [[20, 0.4]])).toEqual([15, 0])
    // Shift (no reach): where it was dropped.
    expect(snapSpot([19.8, 0.2], [], [0, 0], face, [[20, 0.4]])).toEqual([19.8, 0.2])
  })

  describe('working on several holes at once', () => {
    const spread: Spots = [[2, 1], [8, 1], [14, 4]]
    const about = (spots: Spots) => spots.map(([u, v]) => [Math.round(u * 100) / 100, Math.round(v * 100) / 100])

    it('centres the group on the face’s middle, keeping the spacing and the count', () => {
      // Their box is 12 × 3, about (8, 2.5): it moves by (-8, -2.5).
      expect(about(centreSpots(spread, [0, 1, 2], face))).toEqual([[-6, -1.5], [0, -1.5], [6, 1.5]])
      // Only the ticked ones move, as a group.
      expect(about(centreSpots(spread, [0, 1], face))).toEqual([[-3, 0], [3, 0], [14, 4]])
    })

    it('lines up the ticked holes on their average U or V', () => {
      expect(about(lineUp(spread, [0, 1, 2], 1))).toEqual([[2, 2], [8, 2], [14, 2]])
      // Only the ticked ones: holes 1 and 3 share U 8 (the average of 2 and 14); hole 2 stays.
      expect(about(lineUp(spread, [0, 2], 0))).toEqual([[8, 1], [8, 1], [8, 4]])
    })

    it('spaces only the ticked holes evenly, and copies or removes them as a group', () => {
      const row: Spots = [[0, 0], [1, 0], [10, 0], [3, 5]]
      expect(spaceTicked(row, [0, 1, 2])[1]).toEqual([5, 0])
      expect(spaceTicked(row, [0, 1, 2])[3]).toEqual([3, 5])
      expect(copySpots([[0, 0], [20, 0]], [0, 1], face)).toHaveLength(4)
      expect(removeSpots([[0, 0], [20, 0], [5, 5]], [0, 2])).toEqual([[20, 0]])
      // One is always left.
      expect(removeSpots([[0, 0], [20, 0]], [0, 1])).toEqual([[0, 0], [20, 0]])
    })

    it('moves the ticked holes together by the same step', () => {
      expect(moveTogether(spread, [0, 2], [1.5, -1])).toEqual([[3.5, 0], [8, 1], [15.5, 3]])
    })
  })
})
