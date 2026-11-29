// A long session lets go of distant states and rebuilds them from the engine's undo history. With the real engine,
// every point reached that way must show what it showed the first time, and save as that. No window is opened.
import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import path from 'node:path'
import { EngineDocument } from '../../src/engine/document'
import type { ModelResult } from '../../src/shared/engine-protocol'

const addon = createRequire(__filename)(path.resolve(__dirname, '../../native/scad_engine.node'))
const opened = ({ bodies, notes, project }: any) => ({
  bodies: bodies.map((b: any) => ({ id: b.id, name: b.name, shape: b.shape ?? null })),
  visible: bodies.map((b: any) => b.visible), notes, project
})
const session = () => new EngineDocument(() => opened(addon.newProject()), (data) => opened(addon.openProject(Buffer.from(data))))

/** What the window shows: each body with its bounds. */
function shown(model: ModelResult) {
  return JSON.stringify(model.shape.ranges.map(({ body, indices }) => {
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
    for (let i = indices[0]; i < indices[1]; i++) for (let axis = 0; axis < 3; axis++) {
      const value = model.shape.positions[model.shape.indices[i] * 3 + axis]
      low[axis] = Math.min(low[axis], value)
      high[axis] = Math.max(high[axis], value)
    }
    return [model.bodies[body].name, ...[...low, ...high].map((n) => Math.round(n * 1000) / 1000)]
  }).concat([[Math.round(model.shape.volume) as never]]))
}

test('states let go come back exactly, through steps of several engine entries, saves and a restart', () => {
  const before = process.env.SIMPLECAD_HISTORY_WINDOW
  process.env.SIMPLECAD_HISTORY_WINDOW = '1'
  try {
    const doc = session()
    let model = doc.model()
    const points = [shown(model)]
    const apply = (edit: any) => {
      model = doc.apply(edit, model.revision)
      points.push(shown(model))
    }
    apply({ shapeKind: 'cylinder', values: { radius: '8', height: '12' } })
    // One session step, two engine steps.
    apply({ moveBodies: [0, 1], offset: [3, 0, 0] })
    for (let i = 0; i < 6; i++) apply({ body: i % 2, transform: { kind: 'move', values: ['0', String(i + 1), '0'] } })
    apply({ group: [0, 1] })
    apply({ moveBodies: [0, 1], offset: [0, 0, 5] })
    apply({ ungroup: model.groups[0].name })
    apply({ deleteBodies: [1] })
    apply({ body: 0, transform: { kind: 'move', values: ['1', '0', '0'] } })
    const last = points.length - 1
    let cursor = last
    const go = (to: number) => {
      while (cursor !== to) {
        const direction = to > cursor ? 1 : -1
        model = doc.step(direction, model.revision)
        cursor += direction
        expect(shown(model), `point ${cursor} going ${direction}`).toBe(points[cursor])
      }
    }
    // Down and up, then back and forth across the middle, so states are rebuilt from every kind of neighbour.
    for (const to of [0, last, 3, 9, 1, 8, 7, 8, 0, 5, last]) go(to)
    expect([model.canRedo, model.canUndo]).toEqual([false, true])

    // A file saved part way back opens at that point, and redoes to the end.
    for (const to of [last, 2, 9]) {
      go(to)
      const copy = session()
      let reopened = copy.open(doc.save(model.revision), 'x.scad3', copy.model().revision)
      expect(shown(reopened), `saved at ${to}`).toBe(points[to])
      while (reopened.canRedo) reopened = copy.step(1, reopened.revision)
      expect(shown(reopened), `redone from ${to}`).toBe(points[last])
    }

    // A restarted engine replays the session and lands on the same point.
    go(4)
    expect(shown(session().restore(model.checkpoint))).toBe(points[4])
    go(last)
  } finally {
    if (before === undefined) delete process.env.SIMPLECAD_HISTORY_WINDOW
    else process.env.SIMPLECAD_HISTORY_WINDOW = before
  }
})
