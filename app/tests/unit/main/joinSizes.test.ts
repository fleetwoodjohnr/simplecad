import { expect, test } from 'vitest'
import { joinSizes } from '@/engine/joinSizes'
import type { ClipJointEdit } from '@/shared/engine-protocol'

const joint: ClipJointEdit['clipJoint']['inputs'] = {
  style: 'peg', male: 'a', size: 'medium', retention: 'standard', material: 'petg', clearance: '0.15', clearance_preset: 'snug', depth_clearance: '0.3',
  min_wall: '0.8', lead_in: '0.4', count: 0, spacing: '80', edge_offset: '1', seat: false
}
const slide = { rails: 2, insertion: '', female_mode: 'auto', stop: true, detent: true, rail_width: '8', rail_height: '3', rail_angle: '15', rail_length: '0' } as const

test('a joint is tried at the size that suits the faces, then smaller', () => {
  const sizes = (area: number) => joinSizes(joint, area).map(({ size }) => size)
  expect([sizes(9000), sizes(1200), sizes(100)]).toEqual([['large', 'medium', 'small'], ['medium', 'small'], ['small']])
  const screws = joinSizes({ ...joint, style: 'screw', screw: 'M3', screw_length: '0', counterbore: true }, 1200)
  expect(screws.map(({ screw }) => screw)).toEqual(['M3', 'M2.5', 'M2'])
  const rails = joinSizes({ ...joint, style: 'dovetail', slide }, 1200)
  expect(rails.map(({ slide: rail }) => [rail!.rail_width, rail!.rails])).toEqual([['8', 2], ['8', 1], ['8', 1], ['8', 1], ['8', 1], ['8', 1], ['5', 1]])
  expect(rails.map(({ slide: rail }) => rail!.insertion)).toEqual(['', '', '+u', '-u', '+v', '-v', ''])
})
