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
