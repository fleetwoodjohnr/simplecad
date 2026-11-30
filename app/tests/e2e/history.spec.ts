// A long session lets go of distant states and rebuilds them from the engine's undo history. With the real engine,
// every point reached that way must show what it showed the first time, and save as that. No window is opened.
import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import path from 'node:path'
import { EngineDocument } from '../../src/engine/document'
import { checkRendererRequest, type ModelResult } from '../../src/shared/engine-protocol'

// A packaged run uses the addon that ships; CI's Linux window job has no other.
const packaged = process.env.SCAD_PACKAGED
const addon = createRequire(__filename)(packaged
  ? path.resolve(path.dirname(packaged), process.platform === 'darwin' ? '../Resources' : 'resources', 'app.asar.unpacked/native/scad_engine.node')
  : path.resolve(__dirname, '../../native/scad_engine.node'))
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

test('undo runs on into the history saved in the file, and an edit made there takes a new branch', () => {
  const before = process.env.SIMPLECAD_HISTORY_WINDOW
  process.env.SIMPLECAD_HISTORY_WINDOW = '1'
  try {
    const move = (doc: EngineDocument, model: ModelResult, y: number) =>
      doc.apply({ body: 0, transform: { kind: 'move', values: ['1', String(y), '0'] } } as any, model.revision)
    // A file with four steps of its own.
    const first = session()
    let model = first.apply({ shapeKind: 'cylinder', values: { radius: '5', height: '9' } } as any, first.model().revision)
    const points = new Map<number, string>()
    const earlier = [shown(model)]
    for (let i = 1; i <= 4; i++) earlier.push(shown(model = move(first, model, i)))
    const file = first.save(model.revision)

    // Opened again: point 0 is the file as saved, the file's own steps are below it, this session's above it.
    const doc = session()
    model = doc.open(file, 'x.scad3', doc.model().revision)
    earlier.forEach((value, i) => points.set(i - 4, value))
    expect(shown(model)).toBe(points.get(0))
    let cursor = 0, last = 0
    const edit = (y: number) => {
      model = move(doc, model, y)
      points.set(++cursor, shown(model))
      last = cursor
    }
    const go = (to: number) => {
      while (cursor !== to) {
        const direction = to > cursor ? 1 : -1
        model = doc.step(direction, model.revision)
        cursor += direction
        expect(shown(model), `point ${cursor} going ${direction}`).toBe(points.get(cursor))
      }
    }
    for (let i = 1; i <= 6; i++) edit(10 + i)
    for (const to of [-4, 6, -2, 3, -3, 6, 2]) go(to)
    // Saved among this session's steps, and back in the file's own.
    for (const at of [2, -2]) {
      go(at)
      const copy = session()
      let reopened = copy.open(doc.save(model.revision), 'y.scad3', copy.model().revision)
      expect(shown(reopened), `saved at ${at}`).toBe(points.get(at))
      while (reopened.canRedo) reopened = copy.step(1, reopened.revision)
      expect(shown(reopened), `redone from ${at}`).toBe(points.get(last))
    }
    expect(shown(session().restore(model.checkpoint, file))).toBe(points.get(cursor))

    // From a point in the file's history, new edits replace what followed it.
    go(-2)
    for (let i = 1; i <= 5; i++) edit(100 + i)
    expect(model.canRedo).toBe(false)
    for (const to of [-4, last, -2, 1, -3, last]) go(to)
    expect(shown(session().restore(model.checkpoint, file))).toBe(points.get(last))
    go(0)
    expect(shown(session().restore(model.checkpoint, file))).toBe(points.get(0))
  } finally {
    if (before === undefined) delete process.env.SIMPLECAD_HISTORY_WINDOW
    else process.env.SIMPLECAD_HISTORY_WINDOW = before
  }
})

// Some steps hold faces and edges by their numbers on screen, which depend on the bodies there and shown then.
for (const hidden of [false, true]) {
  test(`a restarted engine finds the same edges again${hidden ? ', picked while another part was hidden' : ' on a part made this session'}`, () => {
    const doc = session()
    let model = doc.apply({ shapeKind: 'cylinder', values: { radius: '8', height: '12' } } as any, doc.model().revision)
    model = doc.apply({ body: 1, transform: { kind: 'move', values: ['40', '0', '0'] } } as any, model.revision)
    if (hidden) model = doc.setVisible(0, false, model.revision)
    // The first edge of the cylinder that takes a fillet; with the box hidden the numbering starts at the cylinder.
    const first = hidden ? 0 : 12
    let filleted: ModelResult | undefined
    for (let edge = first; !filleted && edge < first + 3; edge++) {
      try { filleted = doc.apply({ edgeFinish: 'fillet', edges: [edge], value: '1' } as any, model.revision) } catch { /* the seam */ }
    }
    expect(filleted, 'a cylinder edge was filleted').toBeDefined()
    // Showing the box again afterwards must not change what the earlier step meant.
    if (hidden) filleted = doc.setVisible(0, true, filleted!.revision)
    // The window's checkpoint passes the engine's check of what the window may send.
    expect(() => checkRendererRequest({ id: 1, op: 'restore', checkpoint: filleted!.checkpoint })).not.toThrow()
    expect(shown(session().restore(filleted!.checkpoint))).toBe(shown(filleted!))
  })
}

// Edits after undos leave the engine's older states able to redo down branches that no longer exist, so this walks
// at random, from a new project and from a file saved part way back, and checks every point against a plain list.
for (const window of [1, 2, 5]) for (const seed of [1, 2, 3]) {
  test(`random edits, undos and redos always show what that point showed (window ${window}, seed ${seed})`, () => {
    const before = process.env.SIMPLECAD_HISTORY_WINDOW
    process.env.SIMPLECAD_HISTORY_WINDOW = String(window)
    try {
      let state = seed * 2654435761 >>> 0
      const random = (n: number) => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0, (state >>> 8) % n)
      let serial = 0
      const move = (doc: EngineDocument, model: ModelResult) =>
        doc.apply({ body: 0, transform: { kind: 'move', values: [String(++serial % 37 + 1), String(serial), '0'] } } as any, model.revision)
      let doc = session()
      let model = doc.model()
      let timeline = [shown(model)], cursor = 0
      let file: Uint8Array | undefined
      if (seed > 1) {
        // Saved part way back, so the opened point has steps of the file's own to redo.
        for (let i = 0; i < 5; i++) timeline.push(shown(model = move(doc, model)))
        for (let i = 0; i < 2; i++) model = doc.step(-1, model.revision)
        file = doc.save(model.revision)
        // In a saved file the starting box is a step too: undone, nothing is left.
        timeline = [JSON.stringify([[0]]), ...timeline]
        doc = session()
        model = doc.open(file, 'x.scad3', doc.model().revision)
        cursor = 4
        expect(shown(model)).toBe(timeline[cursor])
      }
      const log: string[] = []
      for (let i = 0; i < 200; i++) {
        const choice = random(10)
        if (choice < 3 && model.bodies.length) {
          model = move(doc, model)
          timeline = [...timeline.slice(0, ++cursor), shown(model)]
          log.push('edit')
        } else {
          const direction = choice < 7 ? -1 : 1
          // A run of steps, so the walk reaches past the window.
          for (let n = random(8) + 1; n > 0; n--) {
            if (!(direction < 0 ? model.canUndo : model.canRedo)) break
            model = doc.step(direction, model.revision)
            cursor += direction
            log.push(direction < 0 ? 'undo' : 'redo')
            expect(shown(model), `step ${i}: …${log.slice(-12).join(' ')}`).toBe(timeline[cursor])
          }
        }
        expect([model.canUndo, model.canRedo], `step ${i}: …${log.slice(-12).join(' ')}`).toEqual([cursor > 0, cursor < timeline.length - 1])
        if (i % 40 === 39) {
          const copy = session()
          let reopened = copy.open(doc.save(model.revision), 'y.scad3', copy.model().revision)
          expect(shown(reopened), `saved at step ${i}`).toBe(timeline[cursor])
          for (let at = cursor + 1; at < timeline.length; at++) {
            reopened = copy.step(1, reopened.revision)
            expect(shown(reopened), `redo of the file saved at step ${i}`).toBe(timeline[at])
          }
          expect(shown(session().restore(model.checkpoint, file)), `restart at step ${i}`).toBe(timeline[cursor])
        }
      }
    } finally {
      if (before === undefined) delete process.env.SIMPLECAD_HISTORY_WINDOW
      else process.env.SIMPLECAD_HISTORY_WINDOW = before
    }
  })
}
