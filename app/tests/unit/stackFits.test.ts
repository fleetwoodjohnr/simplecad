import { describe, expect, it } from 'vitest'
import { stackFits } from '@/renderer/app/StackTool'
import type { FaceInfo, Fit } from '@/shared/engine-protocol'

const face = (body: number, normal: number[], area: number, planar = true) => ({ body, normal, area, planar, center: [0, 0, normal[2] * 10] }) as unknown as FaceInfo
// Part 0 (faces 0 to 3): a plate with a top, a bottom, a side and a bore. Part 1 (4, 5): a rod's end and its side.
const faces = [face(0, [0, 0, 1], 400), face(0, [0, 0, -1], 400), face(0, [1, 0, 0], 90), face(0, [0, 0, 0], 200, false),
  face(1, [0, 0, -1], 100), face(1, [0, 0, 0], 300, false)]
const labels = (found: Fit[], clicked?: number) => stackFits(faces, found, 0, [1], clicked).map(({ label, target }) => [label, target])
const round = { kind: 'round', moving: 5, target: 3, flip: true, offset: 2 } as Fit
const touching = { kind: 'touching', moving: 4, target: 0, round: false } as Fit

describe('how parts could go together', () => {
  it('is on top first, then on the faces nearest in size', () => {
    expect(labels([])).toEqual([['On its top face', 0], ['On its right face', 2], ['On its bottom face', 1]])
  })
  it('puts a shaft in its hole first, then leaves parts that touch where they are', () => {
    expect(labels([touching, round]).slice(0, 3)).toEqual([['Shaft in its hole', 3], ['Where they are', 0], ['On its top face', 0]])
    expect(stackFits(faces, [round], 0, [1])[0]).toMatchObject({ contact: 5, settings: { operation: 'concentric', flip: true, offset: 2 } })
  })
  it('puts the face clicked before the others, once', () => {
    expect(labels([touching], 2)).toEqual([['On its right face', 2], ['Where they are', 0], ['On its top face', 0], ['On its bottom face', 1]])
    expect(labels([], 3)[0]).toEqual(['On its axis', 3])
    expect(labels([round], 3).map(([label]) => label)).not.toContain('On its axis')
  })
})
