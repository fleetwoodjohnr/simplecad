import { describe, expect, it } from 'vitest'
import { combine, EngineDocument, type PartDisplay, type Project, type Shape } from '@/engine/document'

/** A stand-in for an OCCT shape: `faces` one-triangle faces; a pull adds `distance` to the volume of that body. */
let shapes = 0
class FakeShape implements Shape {
  readonly key = ++shapes
  pulls: [number, number][] = []
  constructor(readonly volume: number, readonly faces = 2) {}
  bounds() { return [0, 0, 0, 1, 1, 1] }
  extents() { return this.bounds() }
  isHole() { return null }
  textFrame() { return [0, 0, 0, 1, 0, 0, 0, 1, 0] }
  switchFit() { return { lever: [3.9, 3.9], reach: 4.6, end: [0, 0, 0], normal: [0, 0, 1], slide: [1, 0, 0], slideOnV: false, axis: [0, 0, 1], angle: 0 } }
  bore() { return null }
  hasBore() { return false }
  hasFace() { return false }
  snapPoints() { return [] }
  closestPoint(_face?: number, _edge?: number, point: number[] = []) { return point }
  partner() { return this.key }
  placement() { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }
  display(): PartDisplay {
    const n = this.faces
    return {
      volume: this.volume,
      faces: Array.from({ length: n }, () => ({ planar: true, center: [0, 0, 0], anchor: [0, 0, 0], normal: [0, 0, 1], area: 1 })),
      positions: new Float32Array(9 * n),
      normals: new Float32Array(9 * n),
      indices: Uint32Array.from({ length: 3 * n }, (_, i) => i),
      faceTriStart: Uint32Array.from({ length: n + 1 }, (_, i) => i),
      edgePoints: new Float32Array(6),
      edgeStart: new Uint32Array([0, 2])
    }
  }
  pushPull(face: number, distance: number) {
    const next = new FakeShape(this.volume + distance, this.faces)
    next.pulls = [...this.pulls, [face, distance]]
    return next
  }
}

/** Stands in for the addon's Project: remembers the steps it was given. */
class FakeProject implements Project {
  sketchDraft(): never { throw new Error('Sketches are covered in the packaged app.') }
  solveSketch(): never { throw new Error('Sketch solving is covered in the packaged app.') }
  applySketchDraft(): never { throw new Error('Sketch editing is covered in the packaged app.') }
  applySketchSolid(): never { throw new Error('Sketch modeling is covered in the packaged app.') }
  addOffsetPlane(): never { throw new Error('Construction planes are covered in the packaged app.') }
  addBodyOperation(): never { throw new Error('Body operations are covered in the packaged app.') }
  addHinge(): never { throw new Error('Hinges are covered in the packaged app.') }
  addClipJoint(): never { throw new Error('Clip joints are covered in the packaged app.') }
  addThreadedConnection(): never { throw new Error('Threaded connections are covered in the packaged app.') }
  addEdgeFinish(): never { throw new Error('Edge finishes are covered in the packaged app.') }
  groups() { return [] }
  appearances() { return [] }
  setAppearance(): never { throw new Error('Appearance is covered in the packaged app.') }
  renameBody(): never { throw new Error('Renaming is covered in the packaged app.') }
  group(): never { throw new Error('Groups are covered in the packaged app.') }
  ungroup(): never { throw new Error('Groups are covered in the packaged app.') }
  deleteBodies(): never { throw new Error('Deleting is covered in the packaged app.') }
  deleteUsers(): never { throw new Error('Deleting is covered in the packaged app.') }
  deleteChoice(): never { throw new Error('Deleting is covered in the packaged app.') }
  deleteWith(): never { throw new Error('Deleting is covered in the packaged app.') }
  addConstruction(): never { throw new Error('Construction tools are covered in the packaged app.') }
  addArrangement(): never { throw new Error('Arrangements are covered in the packaged app.') }
  editArrangement(): never { throw new Error('Arrangements are covered in the packaged app.') }
  layOutDrawer(): never { throw new Error('Drawer organizers are covered in the packaged app.') }
  addSectionReplace(): never { throw new Error('Section Replace is covered in the packaged app.') }
  addFaceFeature(): never { throw new Error('Face tools are covered in the packaged app.') }
  constructor(readonly made: string[] = []) {}
  addShape(kind: string) {
    return { project: new FakeProject([...this.made, kind]), name: kind, shape: new FakeShape(3) }
  }
  importModel(_data: Uint8Array, _name: string, _format: string, _limit: number): ReturnType<Project['importModel']> {
    throw new Error('Not a STEP test')
  }
  pushPull(body: string, shape: Shape, face: number, distance: number) {
    const project = new FakeProject([...this.made, `${body} ${face} ${distance}`])
    const next = (shape as FakeShape).pushPull(face, distance)
    this.latest ??= shape
    project.before = { project: this, shape, body }
    project.latest = next
    return { project, shape: next }
  }
  transform(_body: string, shape: Shape, _request: Parameters<Project['transform']>[2]) {
    return { project: this, shape }
  }
  place(...[moving, , request]: Parameters<Project['place']>) {
    const name = `${request.movingName} ${request.movingFace} to ${request.targetName} ${request.targetFace}`
    return { project: new FakeProject([...this.made, name]), shape: moving }
  }
  stackContact(_parts: Shape[], _target: Shape, _targetFace: number, _concentric: boolean) {
    return { part: 0, face: 0 }
  }
  addStack(): never { throw new Error('Stacks of several parts are covered in the engine and the packaged app.') }
  connectFaces(_first: Shape, _second: Shape, _threaded: boolean) { return null }
  roundFits() { return [] }
  addFittedPart(): never { throw new Error('Fitted parts are covered in the engine and the packaged app.') }
  fittedKinds() { return [] }
  copyParts() { return { data: new Uint8Array(), solid: [] } }
  steps() {
    return this.made.map((name, index) => ({ id: String(index), name, kind: 'push_pull', state: 'ok' }))
  }
  stepsAfter(earlier: FakeProject) {
    return this.steps().map((step, index) => earlier.made[index] === step.name ? index : step)
  }
  /** Each pull is one engine step, with the model as it was before it, as the engine's undo history has it. */
  before?: { project: FakeProject; shape: Shape; body: string }
  undone: { project: FakeProject; shape: Shape; body: string }[] = []
  historyDepth() {
    let undo = 0
    for (let at = this.before; at; at = at.project.before) undo++
    return { undo, redo: this.undone.length }
  }
  moveHistory(offset: number): ReturnType<Project['moveHistory']> {
    let project: FakeProject = this
    let shown: { name: string; shape: Shape } | undefined
    for (let step = 0; step < Math.abs(offset); step++) {
      const to = offset < 0 ? project.before : project.undone.at(-1)
      if (!to) throw new Error('There is no such history point.')
      const next = new FakeProject(to.project.made)
      next.before = offset < 0 ? to.project.before : { project, shape: project.latest!, body: to.body }
      next.undone = offset < 0 ? [...project.undone, { project, shape: shown?.shape ?? project.latest!, body: to.body }]
        : project.undone.slice(0, -1)
      next.latest = to.shape
      shown = { name: to.body, shape: to.shape }
      project = next
    }
    return { project, bodies: [{ name: shown!.name, shape: shown!.shape }] }
  }
  /** The shape this point of the history shows. */
  latest?: Shape
  warm() {}
  repairInput(): never { throw new Error('No missing inputs in this fixture.') }
  keepLastGood(): never { throw new Error('No missing inputs in this fixture.') }
  bodySteps() { return [] }
  stepsSince(): string[] { return [] }
  groupedSince(): Project { return this }
  editStepSettings(): never { throw new Error('No face features in this fixture.') }
  save(undone: number) {
    const kept = this.made.length - undone
    return new TextEncoder().encode([...this.made.slice(0, kept), ...this.made.slice(kept).map((s) => `redo ${s}`)].join(';'))
  }
}

describe('combine', () => {
  it('numbers faces, vertices and edges body by body', () => {
    const shown = combine([
      { body: 0, display: new FakeShape(10, 2).display() },
      { body: 2, display: new FakeShape(5, 3).display() }
    ])
    expect(shown.volume).toBe(15)
    expect(shown.faces.map((f) => f.body)).toEqual([0, 0, 2, 2, 2])
    expect(Array.from(shown.faceTriStart)).toEqual([0, 1, 2, 3, 4, 5])
    // The second body's first triangle points at its first vertex, after the first body's 6.
    expect(Array.from(shown.indices.subarray(6, 9))).toEqual([6, 7, 8])
    expect(Array.from(shown.edgeStart)).toEqual([0, 2, 4])
    expect(shown.ranges).toEqual([
      { body: 0, indices: [0, 6], edges: [0, 1] },
      { body: 2, indices: [6, 15], edges: [1, 2] }
    ])
  })
})

describe('a long session', () => {
  const box = () => ({ bodies: [{ name: 'Box', shape: new FakeShape(6000, 6) }], visible: [true], notes: [], project: new FakeProject() })

  it('has no history limit, and undoes and redoes all of it past the states it keeps whole', () => {
    process.env.SIMPLECAD_HISTORY_WINDOW = '3'
    try {
      const doc = new EngineDocument(box, box)
      let model = doc.model()
      for (let i = 1; i <= 250; i++) model = doc.apply({ face: 0, distance: 1 }, model.revision)
      expect(model.shape.volume).toBe(6250)
      const kept = () => (doc as unknown as { states: unknown[] }).states.filter(Boolean).length
      expect(kept()).toBeLessThanOrEqual(6)
      const checkpoint = model.checkpoint
      for (let i = 249; i >= 0; i--) {
        model = doc.step(-1, model.revision)
        expect(model.shape.volume).toBe(6000 + i)
      }
      expect(model.canUndo).toBe(false)
      for (let i = 1; i <= 250; i++) {
        model = doc.step(1, model.revision)
        expect(model.shape.volume).toBe(6000 + i)
      }
      expect(model.canRedo).toBe(false)
      expect(kept()).toBeLessThanOrEqual(6)
      // A restarted engine takes the whole session back, and an edit made far back drops what followed it.
      expect(new EngineDocument(box, box).restore(checkpoint).shape.volume).toBe(6250)
      for (let i = 249; i >= 150; i--) {
        model = doc.step(-1, model.revision)
        expect([i, model.shape.volume]).toEqual([i, 6000 + i])
      }
      model = doc.apply({ face: 0, distance: 1000 }, model.revision)
      expect([model.shape.volume, model.canRedo, model.checkpoint.edits.length]).toEqual([7150, false, 151])
    } finally {
      delete process.env.SIMPLECAD_HISTORY_WINDOW
    }
  })
})

describe('EngineDocument', () => {
  const box = () => ({ bodies: [{ name: 'Box', shape: new FakeShape(6000, 6) }], visible: [true], notes: [], project: new FakeProject(['new']) })
  // A, then a hidden C, then B; and one body the file had no geometry for.
  const opened = () => ({
    bodies: [{ name: 'A', shape: new FakeShape(10, 2) }, { name: 'C', shape: new FakeShape(100, 1) },
      { name: 'B', shape: new FakeShape(5, 3) }, { name: 'Empty', shape: null }],
    visible: [true, false, true, true],
    notes: ['"Empty" could not be read from this file.'],
    project: new FakeProject()
  })

  it('numbers faces across the shown bodies only, and undoes and redoes', () => {
    const doc = new EngineDocument(box, opened)
    let model = doc.open(new Uint8Array(1), 'Atlas.scad3', doc.model().revision)
    expect(model.bodies).toEqual([
      { name: 'A', key: 'A', visible: true, empty: false }, { name: 'C', key: 'C', visible: false, empty: false },
      { name: 'B', key: 'B', visible: true, empty: false }, { name: 'Empty', key: 'Empty', visible: true, empty: true }])
    expect(model.shape.volume).toBe(15)
    expect(model.notes).toHaveLength(1)
    // Face 3 of the shown model is B's second face.
    model = doc.apply({ face: 3, distance: 2 }, model.revision)
    expect(model.shape.volume).toBe(17)
    expect(model.checkpoint.edits).toEqual([{ body: 2, face: 1, distance: 2, hidden: [1] }])
    model = doc.step(-1, model.revision)
    expect(model.shape.volume).toBe(15)
    model = doc.step(1, model.revision)
    expect(model.shape.volume).toBe(17)
    expect(() => doc.apply({ face: 5, distance: 1 }, model.revision)).toThrow('Select a face')
    expect(() => doc.apply({ face: 0, distance: 1 }, model.revision - 1)).toThrow('The model changed')
  })

  it('shows a hidden body without touching the history, and renumbers the faces', () => {
    const doc = new EngineDocument(box, opened)
    let model = doc.open(new Uint8Array(1), 'Atlas.scad3', doc.model().revision)
    model = doc.setVisible(1, true, model.revision)
    expect(model.shape.volume).toBe(115)
    expect(model.shape.faces.map((f) => f.body)).toEqual([0, 0, 1, 2, 2, 2])
    expect(model.checkpoint.edits).toEqual([])
    expect(model.checkpoint.shown).toEqual([['C', true]])
  })

  it('places the current shape after undo, and replays the accepted placement after restart', () => {
    const doc = new EngineDocument(box, opened)
    let model = doc.open(new Uint8Array(1), 'Atlas.scad3', doc.model().revision)
    model = doc.apply({ face: 0, distance: 3 }, model.revision)
    model = doc.step(-1, model.revision)
    // No moving face: the engine chooses it, and the recorded step names it.
    const edit = {
      bodies: [0] as number[], target: 2, settings: {
        operation: 'stack', horizontal: 'center', vertical: 'center',
        horizontalGap: 0, verticalGap: 0, offset: 0, rotation: 0, flip: false
      }
    } as const
    expect(doc.preview(edit, model.revision).volume).toBe(15)
    expect(() => doc.apply(edit, model.revision - 1)).toThrow('The model changed')
    model = doc.apply(edit, model.revision)
    expect(model.steps.map((s) => s.name)).toEqual(['A 0 to B 0'])
    const restored = new EngineDocument(box, opened).restore(model.checkpoint, new Uint8Array(1))
    expect(restored.steps.map((s) => s.name)).toEqual(['A 0 to B 0'])
  })

  it('replays a checkpoint after a restart, whatever has been shown or hidden since', () => {
    const doc = new EngineDocument(box, opened)
    let model = doc.open(new Uint8Array(1), 'Atlas.scad3', doc.model().revision)
    model = doc.apply({ face: 3, distance: 2 }, model.revision)
    model = doc.setVisible(0, false, model.revision)
    const checkpoint = model.checkpoint
    expect(() => new EngineDocument(box, opened).restore(checkpoint)).toThrow('Open the project again')
    const restored = new EngineDocument(box, opened).restore(checkpoint, new Uint8Array(1))
    // A hidden, B pulled 2: only B's 7 is shown.
    expect(restored.shape.volume).toBe(7)
    expect(restored.bodies[0].visible).toBe(false)
  })

  it('saves the shown point of the history, with every step on the way to it', () => {
    const doc = new EngineDocument(box, opened)
    let model = doc.apply({ face: 1, distance: 3 }, doc.model().revision)
    expect(new TextDecoder().decode(doc.save(model.revision))).toBe('new;Box 1 3')
    model = doc.open(new Uint8Array(1), 'Atlas.scad3', model.revision)
    expect(model.unsaved).toBe(false)
    model = doc.apply({ face: 3, distance: 2 }, model.revision)
    model = doc.apply({ face: 0, distance: -1 }, model.revision)
    expect(model.unsaved).toBe(true)
    model = doc.step(-1, model.revision)
    expect(model.steps.map((s) => [s.name, s.undone])).toEqual([['B 1 2', false], ['A 0 -1', true]])
    expect(new TextDecoder().decode(doc.save(model.revision))).toBe('B 1 2;redo A 0 -1')
    // Handing over the file is not saving it: the window says when it was written.
    expect(doc.model().unsaved).toBe(true)
    model = doc.markSaved(model.revision)
    expect(model.unsaved).toBe(false)
    model = doc.step(1, model.revision)
    expect(model.unsaved).toBe(true)
  })
})

describe('parts sent to the window', async () => {
  const { combine, partsReceived, partsToSend } = await import('../../../src/shared/display')
  const part = (z: number) => ({
    volume: 1, faces: [{ planar: true, center: [0, 0, z] as [number, number, number], anchor: [0, 0, z] as [number, number, number], normal: [0, 0, 1] as [number, number, number], area: 1 }],
    positions: new Float32Array([0, 0, z, 1, 0, z, 0, 1, z]), normals: new Float32Array(9), indices: new Uint32Array([0, 1, 2]),
    faceTriStart: new Uint32Array([0, 1]), edgePoints: new Float32Array(), edgeStart: new Uint32Array([0])
  })
  it('sends only the parts the window lacks, and the window puts the same model together', () => {
    const [a, b, c] = [part(0), part(1), part(2)]
    let engine = new Set<number>()
    let window: ReturnType<typeof partsReceived>['held'] = new Map()
    for (const model of [[{ body: 0, key: 1, display: a }, { body: 1, key: 2, display: b }], [{ body: 0, key: 1, display: a }, { body: 1, key: 3, display: c }]]) {
      const out = partsToSend(model, engine)
      engine = out.held
      const back = partsReceived(out.sent, window)
      window = back.held
      expect(combine(back.parts)).toEqual(combine(model))
      if (model[1].key === 3) expect(out.sent.map((p) => 'display' in p)).toEqual([false, true])
    }
    expect([...window.keys()]).toEqual([1, 3])
    expect(() => partsReceived([{ body: 0, key: 9 }], window)).toThrow(/lost part/)
  })
})
