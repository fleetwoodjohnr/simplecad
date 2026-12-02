import { expect, it } from 'vitest'
import { facesMeet } from '@/renderer/app/describe'
import type { FaceInfo } from '@/shared/engine-protocol'

const face = (center: [number, number, number], normal: [number, number, number], planar = true): FaceInfo =>
  ({ planar, center, normal, anchor: center, area: 100, body: 0 })

it('says two faces meet only when they lie against each other', () => {
  const right = face([40, 15, 10], [1, 0, 0])
  expect(facesMeet(face([40, 10, 5], [-1, 0, 0]), right)).toBe(true)
  expect(facesMeet(face([40.04, 10, 5], [-1, 0, 0]), right)).toBe(true)
  expect(facesMeet(face([41, 10, 5], [-1, 0, 0]), right)).toBe(false) // apart
  expect(facesMeet(face([40, 10, 5], [1, 0, 0]), right)).toBe(false) // facing the same way
  expect(facesMeet(face([40, 10, 5], [0, 0, -1]), right)).toBe(false) // square to it
  expect(facesMeet(face([40, 10, 5], [-1, 0, 0], false), right)).toBe(false) // round
})
