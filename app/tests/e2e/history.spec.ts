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
/** A session on the starter box, which these tests are written on. */
const session = (dropBase?: () => void) =>
  new EngineDocument(() => opened(addon.starterProject()), (data) => opened(addon.openProject(Buffer.from(data))), dropBase)

/** What the engine process keeps beside its autosave, when the newest point is shown. */
function takeBase(doc: EngineDocument) {
  const meta = doc.baseMeta()
  if (!meta) return undefined
  const base = { data: doc.snapshot(), meta }
  doc.keptBase(meta)
  return base
}
/** How many edits a restored session did not replay. */
const startedFrom = (doc: EngineDocument) => doc.keptEdits

/** A restart from the base shows every point of the session as it was first shown. */
function resumes(checkpoint: any, file: Uint8Array | undefined, base: NonNullable<ReturnType<typeof takeBase>>, timeline: string[], cursor: number, label: string) {
  const doc = session()
  let model = doc.restore(checkpoint, file, [], base)
  expect(startedFrom(doc), `${label}: started from the base`).toBe(base.meta.edits)
  expect(shown(model), label).toBe(timeline[cursor])
  for (const to of [0, timeline.length - 1, cursor]) {
    let at = cursor
    while (at !== to) {
      const direction = to > at ? 1 : -1
      model = doc.step(direction, model.revision)
      at += direction
      expect(shown(model), `${label}: point ${at} going ${direction}`).toBe(timeline[at])
    }
    cursor = to
  }
}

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
    const before = takeBase(doc)!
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
    // And from a base kept before that step, whose bodies are read from a saved file.
    const resumed = session()
    expect(shown(resumed.restore(filleted!.checkpoint, undefined, [], before))).toBe(shown(filleted!))
    expect(startedFrom(resumed)).toBe(before.meta.edits)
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
      let base: ReturnType<typeof takeBase>
      const drop = () => { base = undefined }
      let resumedChecks = 0
      let doc = session(drop)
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
        doc = session(drop)
        model = doc.open(file, 'x.scad3', doc.model().revision)
        base = undefined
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
          if (random(3) === 0) base = takeBase(doc) ?? base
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
          // The base still kept is a prefix of this session, however the walk has gone since it was taken.
          if (base) {
            resumes(model.checkpoint, file, base, timeline, cursor, `restart from the base at step ${i}`)
            resumedChecks++
          }
        }
      }
      expect(resumedChecks, 'restarts from a base were checked').toBeGreaterThan(0)
    } finally {
      if (before === undefined) delete process.env.SIMPLECAD_HISTORY_WINDOW
      else process.env.SIMPLECAD_HISTORY_WINDOW = before
    }
  })
}

test('a base that no longer matches the session is dropped, and is not used if it is offered anyway', () => {
  let drops = 0
  const doc = session(() => drops++)
  const add = (model: any, radius: number) => doc.apply({ shapeKind: 'cylinder', values: { radius: String(radius), height: '4' } } as any, model.revision)
  let model = add(add(doc.model(), 5), 6)
  const base = takeBase(doc)!
  expect(base.meta.edits).toBe(2)
  drops = 0
  // Undone and redone, the base still holds; another edit made over a step it covers ends it.
  model = doc.step(1, doc.step(-1, model.revision).revision)
  model = add(model, 7)
  expect(drops).toBe(0)
  model = doc.step(-1, doc.step(-1, model.revision).revision)
  model = add(model, 8)
  expect(drops).toBe(1)
  const check = (offered: typeof base, label: string) => {
    const fresh = session()
    expect(shown(fresh.restore(model.checkpoint, undefined, [], offered)), label).toBe(shown(model))
    expect(startedFrom(fresh), label).toBe(0)
  }
  check(base, 'another branch')
  const current = takeBase(doc)!
  check({ ...current, data: current.data.slice(0, 100) }, 'a damaged file')
  check({ ...current, meta: { ...current.meta, depths: current.meta.depths.map((d) => d - 1) } }, 'another undo depth')
  // The same edits in another document are not this session.
  const other = session()
  let twin = other.model()
  for (const radius of [5, 8]) twin = other.apply({ shapeKind: 'cylinder', values: { radius: String(radius), height: '4' } } as any, twin.revision)
  check(takeBase(other)!, 'another document')
})

// A restart replays the session, and the engine gives replayed steps new IDs: a later step that names one must follow.
test('a restarted engine keeps a step made this session as it last built', () => {
  const doc = session()
  let model = doc.apply({ shapeKind: 'cylinder', values: { radius: '8', height: '12' } } as any, doc.model().revision)
  let filleted: ModelResult | undefined
  for (let edge = 12; !filleted && edge < 15; edge++) {
    try { filleted = doc.apply({ edgeFinish: 'fillet', edges: [edge], value: '1' } as any, model.revision) } catch { /* the seam */ }
  }
  expect(filleted, 'a cylinder edge was filleted').toBeDefined()
  const early = takeBase(doc)!
  // A cylinder thinner than the fillet is round: the fillet can no longer be built.
  const cylinder = filleted!.steps.find((step) => step.kind === 'cylinder')!
  model = doc.apply({ editStepId: cylinder.id, changes: { radius: '0.5' } } as any, filleted!.revision)
  const failed = model.steps.find((step) => step.state !== 'ok')
  expect(failed, JSON.stringify(model.steps)).toBeDefined()
  model = doc.apply({ keepStepId: failed!.id } as any, model.revision)
  expect(model.steps.filter((step) => step.state !== 'ok'), JSON.stringify(model.steps)).toEqual([])

  expect(() => checkRendererRequest({ id: 1, op: 'restore', checkpoint: model.checkpoint })).not.toThrow()
  const restarted = session()
  let replayed = restarted.restore(model.checkpoint)
  expect(shown(replayed)).toBe(shown(model))
  expect(replayed.steps.map((step) => [step.name, step.state])).toEqual(model.steps.map((step) => [step.name, step.state]))
  // And once more: the restarted session's own checkpoint names the IDs it has now.
  const again = session().restore(replayed.checkpoint)
  expect(shown(again)).toBe(shown(model))
  // From a base that still holds the first IDs, and from one the restarted session keeps with its new ones.
  for (const [checkpoint, base] of [[model.checkpoint, early], [replayed.checkpoint, takeBase(restarted)!]] as const) {
    const resumed = session()
    expect(shown(resumed.restore(checkpoint, undefined, [], base))).toBe(shown(model))
    expect(startedFrom(resumed)).toBe(base.meta.edits)
  }
  while (replayed.canUndo) replayed = restarted.step(-1, replayed.revision)
})

test('a restarted engine extrudes the sketch drawn this session again', () => {
  const doc = session()
  const recipe = { name: 'Round', plane: { origin: [0, 0, 20], x_axis: [1, 0, 0], normal: [0, 0, 1] },
    points: [{ id: 'c', x: 0, y: 0 }], entities: [{ id: 'e', kind: 'circle', center: 'c', radius: 5 }], constraints: [] }
  let model = doc.apply({ sketchDraft: { id: '0123456789abcdef0123456789abcdef', creating: true, recipe: JSON.stringify(recipe) } } as any, doc.model().revision)
  const sketch = model.steps.find((step) => step.kind === 'sketch')!
  model = doc.apply({ sketchSolid: { kind: 'extrude', profiles: [sketch.id], inputs: JSON.stringify({ distance: '6' }) } } as any, model.revision)
  const restarted = session().restore(model.checkpoint)
  expect(shown(restarted)).toBe(shown(model))
  expect(shown(session().restore(restarted.checkpoint))).toBe(shown(model))
})

// One action over several parts records several engine steps; they must undo as one, after a save too.
test('an action over several parts is one Undo, in the session and after the file is reopened', () => {
  const doc = session()
  let model = doc.apply({ shapeKind: 'cylinder', values: { radius: '5', height: '9' } } as any, doc.model().revision)
  model = doc.apply({ body: 1, transform: { kind: 'move', values: ['40', '0', '0'] } } as any, model.revision)
  for (const edit of [{ moveBodies: [0, 1], offset: [0, 7, 0] }, { threadGauges: 'P30' }]) {
    const before = shown(model)
    const steps = model.steps.length
    model = doc.apply(edit as any, model.revision)
    const after = shown(model)
    const label = Object.keys(edit)[0]!
    // A file saved now opens in a new session, where each press of Undo takes back one engine step.
    const reopened = session()
    let copy = reopened.open(doc.save(model.revision), 'grouped.scad3', reopened.model().revision)
    expect(shown(copy), label).toBe(after)
    copy = reopened.step(-1, copy.revision)
    expect(shown(copy), `${label}: one Undo after reopening`).toBe(before)
    expect(copy.steps.filter((step) => !step.undone).length, label).toBe(steps)
    copy = reopened.step(1, copy.revision)
    expect(shown(copy), `${label}: one Redo after reopening`).toBe(after)
    // And a restarted engine replays it as one.
    const restarted = session()
    let replayed = restarted.restore(model.checkpoint)
    expect(shown(replayed), `${label}: replayed`).toBe(after)
    replayed = restarted.step(-1, replayed.revision)
    expect(shown(replayed), `${label}: one Undo after a restart`).toBe(before)
    // The next action starts from what the session shows.
  }
})
