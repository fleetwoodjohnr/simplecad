import { expect, it } from 'vitest'
import { checkRendererRequest } from '@/shared/engine-protocol'

const thread = { designation: 'P30', clearance: 'normal', form: 'printed', from_end: 'top', left_hand: 'false', length: '0 mm', resize: 'false' }
const face = (faceOperation: string, settings: object) =>
  ({ id: 1, revision: 1, op: 'applyFace', body: 0, face: 0, faceOperation, settings })

it('takes a thread depth, and thread edits recorded before there was one', () => {
  for (const extra of [{}, { tooth_depth: '' }, { tooth_depth: '0.7 mm' }]) {
    expect(() => checkRendererRequest(face('thread', { ...thread, ...extra }))).not.toThrow()
    expect(() => checkRendererRequest(face('matching_thread', { ...thread, ...extra }))).not.toThrow()
  }
  expect(() => checkRendererRequest(face('thread', { ...thread, tooth_depth: 7 }))).toThrow()
  // A matching part made from a thread with a set depth carries it.
  expect(() => checkRendererRequest({ id: 1, revision: 1, op: 'createShape', shapeKind: 'matching_nut',
    values: { designation: 'P30', form: 'printed', left_hand: 'false', clearance: 'normal', tooth_depth: '0.7 mm' } })).not.toThrow()
})

it('takes a screw joint with its screw settings, and only a screw joint with them', () => {
  const inputs = { style: 'screw', male: 'a', size: 'medium', retention: 'standard', material: 'petg', clearance: '0.15',
    clearance_preset: 'snug', depth_clearance: '0.3', min_wall: '0.8', lead_in: '0.4', count: 0, spacing: '80', edge_offset: '1',
    seat: false, screw: 'M3', screw_length: '0', counterbore: true }
  const clip = (inputs: object) => ({ id: 1, revision: 1, op: 'applyClipJoint', clipJoint: { faces: [0, 1], inputs } })
  expect(() => checkRendererRequest(clip(inputs))).not.toThrow()
  expect(() => checkRendererRequest(clip({ ...inputs, screw: 'M30' }))).toThrow()
  expect(() => checkRendererRequest(clip({ ...inputs, style: 'peg' }))).toThrow()
  const { screw: _, screw_length: __, counterbore: ___, ...peg } = inputs
  expect(() => checkRendererRequest(clip({ ...peg, style: 'peg' }))).not.toThrow()
})

it('takes a hook joint with its slide direction, and only a hook joint with one', () => {
  const inputs = { style: 'hook', male: 'a', size: 'small', retention: 'standard', material: 'petg', clearance: '0.15',
    clearance_preset: 'snug', depth_clearance: '0.3', min_wall: '0.8', lead_in: '0.4', count: 0, spacing: '80', edge_offset: '1',
    seat: false, turn: '90' }
  const clip = (inputs: object) => ({ id: 1, revision: 1, op: 'applyClipJoint', clipJoint: { faces: [0, 1], inputs } })
  expect(() => checkRendererRequest(clip(inputs))).not.toThrow()
  expect(() => checkRendererRequest(clip({ ...inputs, turn: '45' }))).toThrow()
  expect(() => checkRendererRequest(clip({ ...inputs, style: 'peg' }))).toThrow()
  const { turn: _, ...unturned } = inputs
  expect(() => checkRendererRequest(clip(unturned))).toThrow()
})

it('takes hand-placed joints, a peg’s own sizes and the apart view, only where they make sense', () => {
  const inputs = { style: 'peg', male: 'a', size: 'small', retention: 'standard', material: 'petg', clearance: '0.15',
    clearance_preset: 'snug', depth_clearance: '0.3', min_wall: '0.8', lead_in: '0.4', count: 0, spacing: '80', edge_offset: '1', seat: false }
  const clip = (extra: object) => ({ id: 1, revision: 1, op: 'applyClipJoint', clipJoint: { faces: [0, 1], inputs: { ...inputs, ...extra } } })
  expect(() => checkRendererRequest(clip({ anchors: [[0, 0], [1.5, -2]], apart: true, peg_diameter: '4', peg_length: '6' }))).not.toThrow()
  for (const bad of [{ anchors: [] }, { anchors: [[0]] }, { anchors: [[0, 'x']] }, { anchors: [[0, 1e9]] }, { anchors: Array(65).fill([0, 0]) },
    { apart: 'yes' }, { peg_diameter: '' }, { style: 'snap_tab', peg_diameter: '4' }, { style: 'dovetail', anchors: [[0, 0]] }, { spots: true }]) {
    expect(() => checkRendererRequest(clip(bad)), JSON.stringify(bad)).toThrow()
  }
})

it('takes a History edit of many hand-placed joints, and never saves what only a preview asks', () => {
  const edit = (op: string, changes: object) => ({ id: 1, revision: 1, op, editStepId: 'step', changes })
  const anchors = JSON.stringify(Array.from({ length: 64 }, (_, i) => [i * 10.25, -i * 3.75]))
  expect(anchors.length).toBeGreaterThan(256)
  expect(() => checkRendererRequest(edit('editSavedStep', { anchors }))).not.toThrow()
  expect(() => checkRendererRequest(edit('previewSavedStep', { anchors, apart: 'true' }))).not.toThrow()
  expect(() => checkRendererRequest(edit('editSavedStep', { spacing: 'x'.repeat(257) }))).toThrow()
  expect(() => checkRendererRequest(edit('editSavedStep', { spots: 'true' }))).toThrow()
  expect(() => checkRendererRequest(edit('editSavedStep', { apart: 'true' }))).toThrow()
})

it('takes a joint made with a placement, only between two parts and only what a joint saves', () => {
  const inputs = { style: 'peg', male: 'a', size: 'small', retention: 'standard', material: 'petg', clearance: '0.15',
    clearance_preset: 'snug', depth_clearance: '0.3', min_wall: '0.8', lead_in: '0.4', count: 0, spacing: '80', edge_offset: '1', seat: false }
  const place = { lineUp: { items: [[0], [1]], reference: 'first', ops: [{ axis: 0, side: 'min' }] } }
  const join = (join: object, rest: object = {}, op = 'applyJoin') => ({ id: 1, revision: 1, op, join, ...rest })
  expect(() => checkRendererRequest(join({ bodies: [0, 1], clip: inputs }))).not.toThrow()
  expect(() => checkRendererRequest(join({ bodies: [0, 1], clip: inputs }, { place, apart: true }, 'previewJoin'))).not.toThrow()
  for (const [bad, rest] of [[{ bodies: [0], clip: inputs }], [{ bodies: [0, 0], clip: inputs }], [{ bodies: [0, 1] }], [{ bodies: [0, 1], clip: { ...inputs, apart: true } }],
    [{ bodies: [0, 1], clip: { ...inputs, anchors: [[0, 0]] } }], [{ bodies: [0, 1], clip: null }], [{ bodies: [0, 1], clip: inputs }, { place: null }],
    [{ bodies: [0, 1], clip: inputs }, { place: {} }], [{ bodies: [0, 1], clip: inputs }, { apart: 'yes' }]] as [object, object?][]) {
    expect(() => checkRendererRequest(join(bad, rest)), JSON.stringify([bad, rest])).toThrow()
  }
  const fits = (bodies: number[], target: number) => ({ id: 1, revision: 1, op: 'suggestFits', bodies, target })
  expect(() => checkRendererRequest(fits([0, 2], 1))).not.toThrow()
  expect(() => checkRendererRequest(fits([0, 1], 1))).toThrow()
  expect(() => checkRendererRequest(fits([], 1))).toThrow()
})

it('takes a fitted part of a known kind, pulled apart only in a preview', () => {
  const settings = { style: 'lid', thickness: '2 mm', depth: '5 mm', wall: '2 mm', clearance: '0.3', clearance_preset: 'sliding' }
  const fitted = (changes: object, op = 'applyFace') => ({ id: 1, revision: 1, op, face: 3, faceOperation: 'fitted_part', settings: { ...settings, ...changes } })
  expect(() => checkRendererRequest(fitted({}))).not.toThrow()
  expect(() => checkRendererRequest(fitted({ apart: true }, 'previewFace'))).not.toThrow()
  for (const bad of [{ apart: true }, { style: 'hat' }, { depth: '' }, { clearance_preset: 'tight' }, { wall: 2 }]) {
    expect(() => checkRendererRequest(fitted(bad)), JSON.stringify(bad)).toThrow()
  }
  expect(() => checkRendererRequest({ id: 1, revision: 1, op: 'fittedKinds', face: 3 })).not.toThrow()
  expect(() => checkRendererRequest({ id: 1, revision: 1, op: 'fittedKinds', face: -1 })).toThrow()
})
