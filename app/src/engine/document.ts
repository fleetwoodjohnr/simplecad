import { createHash, randomUUID } from 'node:crypto'
import type { SketchPlane, SketchDraftEdit, SketchSolidEdit, SketchSolution } from '../shared/sketch'
import { overhangFraction, overhangSeverity } from '../shared/printing'
import { movedDisplay, relativePlacement } from './placement'
import { combine, type PartDisplay } from '../shared/display'
import { MAX_BODIES, MAX_PROJECT_BYTES, SLIDE_STYLES, type CopiedParts, type JointNote, type HoleWall, type RoundNote, TextNote, type AppearanceEdit, type RenameEdit, type BodyInfo, type BodyOperationEdit, type EdgeFinishEdit, type GroupEdit, type PlateEdit, type ThreadGaugeEdit, type MoveBodiesEdit, type HingeEdit, type ClipJointEdit, type ThreadedConnectionEdit, type ConstructionEdit, type ArrangeEdit, type OrganizerEdit, type ArrangementNote, type PlacementNote, type SectionReplaceEdit, type UngroupEdit, type DeleteEdit, type DeleteStepEdit, type DeleteTarget, type DeleteConsequences, DeletePlan, type DependentChoice, type SnapCandidate, type Checkpoint, type DisplayShape, type FaceEdit, type FaceInfo, type FaceOperation, type FacePick, type ImportRef, type ImportRequest, type ImportSource, type KeepEdit, type ModelResult, type MeasurePick, type PullEdit, type ReferenceRepair, type SavedStepEdit, type ShapeEdit, type SwitchFit, type Source, type StackEdit, type StackSettings, type StackStep, type JoinEdit, type JoinStep, type JoinWith, type Fit, type FittedStyle, type LineUpEdit, type LineMovesStep, type Step, type StepInfo, type Transform, type TransformEdit, type Vec3 } from '../shared/engine-protocol'
import { joinSizes } from './joinSizes'
import { lineUpOffsets } from '../shared/lineUp'

/** How many session states either side of the shown one are kept whole, so Undo and Redo near it are immediate.
 * Each holds its own copy of the model (about 9 MB on a 560-step project), so keeping every one ran large sessions
 * out of memory. States further off are let go and rebuilt from the engine's undo history when they are reached.
 * The history itself is never cut. */
const historyWindow = () => Math.max(1, Number(process.env.SIMPLECAD_HISTORY_WINDOW) || 25)
const undoDepth = (state: State) => state.project.historyDepth().undo

/** The build plate and overhang limit of SimpleCAD 0.4's bundled default printer. */
const PLATE = [256, 256]
const MAX_OVERHANG = 50
/** best_print_orientation's six flat lays, as turns about X, Y and Z, in its order. */
const LAYS = [[0, 0, 0], [90, 0, 0], [180, 0, 0], [270, 0, 0], [0, 90, 0], [0, 270, 0]]
const SEVERITY = { ok: 0, note: 1, warning: 2 }

export { combine, type PartDisplay } from '../shared/display'

/** `step` naming the replayed session's steps wherever it named the recorded one's, inside text too. Step IDs are
 * `f` and 32 hex digits. */
const renamed = (step: Step, ids: Map<string, string>): Step =>
  JSON.parse(JSON.stringify(step).replace(/f[0-9a-f]{32}/g, (id) => ids.get(id) ?? id)) as Step

/** A delete as the session records it. */
const deletion = (target: DeleteTarget, dependents?: DependentChoice): DeleteEdit | DeleteStepEdit => 'deleteStepId' in target
  ? { deleteStepId: target.deleteStepId, dependents: dependents! }
  : { deleteBodies: target.deleteBodies, deleteGroup: target.deleteGroup, dependents }

const baseKey = (session: string, source: Source, historyOffset: number, edits: Step[]) =>
  createHash('sha256').update(JSON.stringify([session, source, historyOffset, edits])).digest('hex')

export interface Shape {
  /** The engine's shape behind this wrapper: a step hands back an unchanged body's shape in a new wrapper. */
  readonly key: number
  display(): PartDisplay
  /** The geometry shared with every moved copy of this shape, and its orientation: shapes with the same number differ
   * only by `placement`. */
  partner(): number
  /** Where the shape is placed: its location's 3×4 matrix, row by row. */
  placement(): number[]
  /** The optimal bounding box: min x, y, z then max x, y, z. */
  bounds(): number[]
  /** The geometry's own low and high corner, exact however finely the part is drawn. */
  extents(): number[]
  /** Whether a face is a hole (true) or a shaft (false); null for a face that is not cylindrical. */
  isHole(face: number): boolean | null
  /** Text's frame on flat face `face`: centre, X, Y (nine numbers). */
  textFrame(face: number): number[]
  /** Face `face` as the end of a slide switch's lever (`SwitchFit`, as the addon names its fields). */
  switchFit(face: number, slideOnV?: boolean): Omit<SwitchFit, 'end' | 'normal' | 'slide' | 'axis'> & Record<'end' | 'normal' | 'slide' | 'axis', number[]>
  /** Face `face` as a round hole's wall: its radius and axis. */
  bore(face: number): { radius: number; point: number[]; direction: number[] } | null
  /** Whether some round hole of this radius has its axis along `direction` through `point`. */
  hasBore(radius: number, point: number[], direction: number[]): boolean
  /** Whether some face has this centre and area. */
  hasFace(center: number[], area: number): boolean
  /** The points it offers for snapping, from the exact geometry. */
  snapPoints(): SnapCandidate[]
  /** The point of one of its faces or edges nearest `point`, on the exact geometry. */
  closestPoint(face: number | undefined, edge: number | undefined, point: number[]): number[]
}

/** A body at one point in the history. `shape` is null when the file had no readable geometry for it. */
export interface Body { name: string; shape: Shape | null; id?: string; visible?: boolean }
/** The saved project at one point in the history (the addon's `Project`). */
type StackRequest = Omit<StackSettings, 'view'> & {
  movingName: string; movingFace: number; targetName: string; targetFace: number
  viewDirection?: number[]; viewUp?: number[]
}

export interface Project {
  sketchDraft(id: string): string
  solveSketch(recipe: string): SketchSolution
  applySketchDraft(request: SketchDraftEdit['sketchDraft'], shown: { id?: string; name: string; shape: Shape }[]): State
  applySketchSolid(request: SketchSolidEdit['sketchSolid'], shown: { id?: string; name: string; shape: Shape }[]): State
  addShape(kind: string, values: Record<string, string>, name?: string): { project: Project; name: string; shape: Shape }
  addOffsetPlane(body: string, face: number, distance: string, shown: { id?: string; name: string; shape: Shape }[]): State
  addBodyOperation(kind: string, body: string, inputs: string, shown: { id?: string; name: string; shape: Shape }[]): State
  groups(): { name: string; members: string[] }[]
  addArrangement(bodies: string[], inputs: string, shown: { id?: string; name: string; shape: Shape }[]): State
  editArrangement(stepId: string, inputs: string, shown: { id?: string; name: string; shape: Shape }[]): State
  layOutDrawer(stepId: string | null, layout: string, shown: { id?: string; name: string; shape: Shape }[]): State
  addSectionReplace(target: { body: string; index: number }, replacement: { body: string; index: number }, inputs: string,
    shown: { id?: string; name: string; shape: Shape }[]): State
  addConstruction(kind: string, faces: { body: string; index: number }[], edges: { body: string; index: number }[],
    inputs: string, shown: { id?: string; name: string; shape: Shape }[]): State
  group(members: string[]): Project
  ungroup(name: string): Project
  /** How each part looks, where it was set. */
  appearances(): { name: string; color?: string | null; opacity?: number | null }[]
  setAppearance(change: { names: string[]; color?: string; resetColor: boolean; opacity?: number; resetOpacity: boolean }): Project
  renameBody(old: string, to: string, shown: { id?: string; name: string; shape: Shape }[]): State
  deleteBodies(bodies: string[], group: string | undefined, shown: { id?: string; name: string; shape: Shape }[]): State
  /** The steps that use what goes, without a rebuild: empty where only a rebuild tells, null where nothing would rebuild. */
  deleteUsers(bodies: string[], group: string | undefined, step: string | undefined): string[] | null
  /** One choice carried out on a copy: who uses what goes, what the choice does, and the project after it. */
  deleteChoice(bodies: string[], group: string | undefined, step: string | undefined, keep: boolean,
    shown: { id?: string; name: string; shape: Shape }[]): { users: string[]; does: DeleteConsequences; after: State }
  /** Deletes, deleting the steps that use what goes too, or with `keep` keeping what they built. */
  deleteWith(bodies: string[], group: string | undefined, step: string | undefined, keep: boolean,
    shown: { id?: string; name: string; shape: Shape }[]): State
  addEdgeFinish(kind: string, body: string, edges: number[], value: string, shown: { id?: string; name: string; shape: Shape }[]): State
  addHinge(fixed: string, edge: number, swinging: string, inputs: string, shown: { id?: string; name: string; shape: Shape }[]): State
  addClipJoint(bodyA: string, faceA: number, bodyB: string, faceB: number, inputs: string, shown: { id?: string; name: string; shape: Shape }[]): State
  addThreadedConnection(bodyA: string, faceA: number, bodyB: string, faceB: number, inputs: string, shown: { id?: string; name: string; shape: Shape }[]): State
  importModel(data: Uint8Array, name: string, format: string, limit: number, visible: Shape[]): { project: Project; bodies: Body[] }
  pushPull(body: string, shape: Shape, face: number, distance: number): { project: Project; shape: Shape }
  addFaceFeature(shape: Shape, request: { kind: FaceOperation['faceOperation']; body: string; face: number
    inputs: FaceOperation['settings']; position?: Vec3; target?: { name: string; shape: Shape }; also?: number[] }): { project: Project; shape: Shape; note?: string | null }
  place(moving: Shape, target: Shape, request: StackRequest): { project: Project; shape: Shape; note?: string | null }
  stackContact(parts: Shape[], target: Shape, targetFace: number, concentric: boolean): { part: number; face: number }
  connectFaces(first: Shape, second: Shape, threaded: boolean): number[] | null
  addFittedPart(part: { body: string; index: number }, inputs: string, shown: { id?: string; name: string; shape: Shape }[]): State
  fittedKinds(shape: Shape, face: number): FittedStyle[]
  roundFits(moving: Shape, target: Shape): { moving: number; target: number; flip: boolean; offset: number }[]
  copyParts(items: string[], shown: { id?: string; name: string; shape: Shape }[]): { data: Uint8Array; solid: string[] }
  addStack(request: StackRequest, also: string[], shown: { id?: string; name: string; shape: Shape }[]): State
  transform(body: string, shape: Shape, request: Transform): { project: Project; shape: Shape }
  /** The file, with the newest `undone` steps taken back and kept to redo. */
  save(undone: number): Uint8Array
  steps(): Omit<StepInfo, 'undone'>[]
  /** `steps`, with each that reads the same in `earlier` given as its place in that project's list. */
  stepsAfter(earlier: Project): (number | Omit<StepInfo, 'undone'>)[]
  /** The IDs of the steps this has and `earlier` does not, in order. */
  stepsSince(earlier: Project): string[]
  /** This with the steps recorded since `earlier` made one Undo, called `label`. */
  groupedSince(earlier: Project, label: string): Project
  historyDepth(): { undo: number; redo: number }
  moveHistory(offset: number, shown: { id?: string; name: string; shape: Shape }[]): State
  /** Decodes the saved results a rebuild reuses; changes nothing. */
  warm(shown: { id?: string; name: string; shape: Shape }[]): void
  repairInput(request: { stepId: string; missingId: string; replacementId?: string; replacementName: string; face?: number
    more?: { missingId: string; replacementId?: string; replacementName: string }[] },
    shown: { id?: string; name: string; shape: Shape }[]): State
  editStepSettings(stepId: string, changes: Record<string, string>, shown: { id?: string; name: string; shape: Shape }[]): State
  keepLastGood(stepId: string, shown: { id?: string; name: string; shape: Shape }[]): State
  /** Each body's latest step, and the step to keep or repair before it can change. */
  bodySteps(): { name: string; producer: string; blockedBy?: string | null }[]
}
/** A project as opened: its bodies, which are shown, what could not be read, and what saving edits. */
export interface Opened { bodies: Body[]; visible: boolean[]; notes: string[]; project: Project }
/** One point in the history. */
/** `stepNote`: what a previewed step showed beside its result, as JSON (a face pattern's fit). */
interface State { bodies: Body[]; project: Project; stepNote?: string | null }

function initialState({ bodies, visible, project }: Opened): State {
  return { bodies: bodies.map((body, index) => ({ ...body, visible: visible[index] })), project }
}

/** A saved copy of one point of the session, kept so a restarted engine need not replay the edits before it.
 * `data` is the file `snapshot` writes when the newest point is shown. */
export interface Base { data: Uint8Array; meta: BaseMeta }
export interface BaseMeta {
  /** Of the session, its source and the edits the copy holds. */
  key: string
  edits: number
  /** The undo depth of every point up to the copy's own, relative to it. */
  depths: number[]
}

export class EngineDocument {
  /** This opened document, which a restarted engine carries on. */
  private session: string = randomUUID()
  /** How many edits the kept base holds; 0 when none is kept. */
  private based = 0
  private source: Source = { kind: 'box' }
  /** The point where editing began and the points created in this session; those far from the shown one are let go
   * (`trim`). The first and the newest are always kept. */
  private states: (State | undefined)[]
  /** The engine's undo depth of each state let go. One session step can be several engine steps (moving several
   * parts records one for each), so this, not the number of session steps, says how far away it is. */
  private depths: number[] = []
  /** States whose engine redo history leads to steps a later edit replaced. Nothing is rebuilt by redoing from one. */
  private stale = new WeakSet<State>()
  /** The displayed point when moving outside the range of session edits. */
  private inherited?: State
  /** The history point last saved, so the window knows what is unsaved. */
  private saved: number | null = 0
  private edits: Step[] = []
  private imports = new Map<string, Uint8Array>()
  private cursor = 0
  private historyOffset = 0
  private revision = 0
  private notes: string[] = []
  // View overrides follow the saved body's ID, or the session-local name for new shapes.
  private visibility = new Map<string, boolean>()
  /** While `restore` replays a step: the bodies that were hidden when it was made, by index. */
  private replayHidden?: Set<number>
  private savedBodyIds = new Set<string>()
  private previewResult?: { step: Step; state: State }
  /** The two ways of the delete being asked about, already carried out. */
  private planned: { step: Step; state: State }[] = []
  // A shape never changes, so its mesh is made once: undo, redo, previews and showing a body re-mesh only what changed.
  // Kept by the engine's shape, not the wrapper, since every step returns new wrappers; an entry holds its shape, so
  // its key can't be reused while it is kept, and entries no state can show again are dropped as the history moves.
  private displays = new Map<number, { shape: Shape; display: PartDisplay; snaps?: SnapCandidate[] }>()
  /** The latest displays of partner geometries, with their shapes (kept alive, so their numbers are not reused). */
  private partners = new Map<number, { shape: Shape; placement: number[]; display: PartDisplay }>()
  private stepLists = new WeakMap<Project, Omit<StepInfo, 'undone'>[]>()
  private bodyStepLists = new WeakMap<Project, Map<string, { producer: string; blockedBy?: string }>>()

  constructor(
    private newBox: () => Opened,
    private read: (data: Uint8Array) => Opened,
    /** Called when the kept base stops being part of this session. */
    private dropBase: () => void = () => {}
  ) {
    this.states = [initialState(newBox())]
  }

  model(): ModelResult {
    const { bodies } = this.current
    const started = performance.now()
    const looks = new Map(this.current.project.appearances().map((look) => [look.name, look]))
    const parts = this.parts(bodies)
    this.lastParts = parts
    const shape = combine(parts)
    if (process.env.SIMPLECAD_TIMING) console.error(`[timing] engine shown in ${Math.round(performance.now() - started)} ms`)
    return {
      shape,
      bodies: bodies.map((b): BodyInfo => {
        const look = looks.get(b.name)
        return { name: b.name, key: this.visibilityKey(b), visible: this.isVisible(b), empty: !b.shape, ...this.bodySteps().get(b.name),
          ...(look?.color ? { color: look.color } : {}), ...(look?.opacity ? { opacity: look.opacity } : {}) }
      }),
      unsaved: this.unsaved,
      canUndo: this.canStep(-1),
      canRedo: this.canStep(1),
      revision: this.revision,
      checkpoint: this.checkpoint(),
      steps: this.steps(),
      notes: this.notes,
      groups: this.groups()
    }
  }

  /** Each group's bodies by index, a nested group's included (a member may name another group). */
  private groups() {
    const groups = this.current.project.groups()
    const byName = new Map(groups.map((group) => [group.name, group.members]))
    const index = new Map(this.current.bodies.map((body, i) => [body.name, i]))
    const bodiesOf = (members: string[], seen: Set<string>): number[] => members.flatMap((member) => {
      if (index.has(member)) return [index.get(member)!]
      if (seen.has(member) || !byName.has(member)) return []
      return bodiesOf(byName.get(member)!, new Set([...seen, member]))
    })
    return groups.map(({ name, members }) => ({ name, members: bodiesOf(members, new Set([name])) }))
  }

  reset(revision: number): ModelResult {
    this.checkRevision(revision)
    this.install({ kind: 'box' }, this.newBox())
    this.forgetBase()
    return this.model()
  }

  /** After an engine restart: the window's last checkpoint, with the file's bytes when it came from one. */
  restore(checkpoint: Checkpoint, data?: Uint8Array, imported: ImportSource[] = [], kept?: Base): ModelResult {
    const steps = this.replay(checkpoint, data, imported, kept)
    let next
    while (!(next = steps.next()).done);
    return next.value
  }

  /** `restore`, pausing after each replayed edit: states let go are only freed on a later turn of the event loop, so
   * a long replay run in one go held every one of them. */
  *replay(checkpoint: Checkpoint, data?: Uint8Array, imported: ImportSource[] = [], kept?: Base): Generator<void, ModelResult> {
    if (this.revision !== 0) throw new Error('This session is already open.')
    if (checkpoint.source.kind === 'file' && !data) throw new Error('Open the project again to keep editing it.')
    const opened = checkpoint.source.kind === 'box' ? this.newBox() : this.read(data!)
    const { cursor, historyOffset, saved, shown } = checkpoint
    const initial = initialState(opened)
    const base = historyOffset ? this.moveInherited(initial, historyOffset) : initial
    let states: (State | undefined)[] = [base]
    const depths: number[] = []
    // Replay starts at the kept base when it is this session's; the points before it are rebuilt when reached.
    const resumed = kept && this.resume(kept, checkpoint, base)
    const start = resumed ? kept.meta.edits : 0
    if (resumed) {
      states = [base, ...Array<undefined>(start - 1), resumed]
      for (let i = 1; i < start; i++) depths[i] = undoDepth(resumed) + kept.meta.depths[i]
    }
    const sources = new Map(imported.map(({ importId, data }) => [importId, data]))
    const window = historyWindow()
    // Replayed steps get new IDs from the engine, and later edits follow them: old ID to new.
    const renames = new Map<string, string>()
    const replayed: Step[] = []
    for (const recorded of checkpoint.edits.slice(start)) {
      const step = renames.size ? renamed(recorded, renames) : recorded
      this.replayHidden = new Set(step.hidden)
      try {
        const before = states[states.length - 1]!
        const state = this.execute(before, step, sources)
        states.push(state)
        const made = state.project.stepsSince(before.project)
        recorded.made?.forEach((id, i) => { if (made[i] && made[i] !== id) renames.set(id, made[i]!) })
        replayed.push(made.length ? { ...step, made } : step)
      } finally {
        this.replayHidden = undefined
      }
      const old = states.length - 2 - window
      if (old > 0 && states[old]) {
        depths[old] = undoDepth(states[old]!)
        states[old] = undefined
      }
      yield
    }
    let inherited: State | undefined
    if (cursor >= 0 && cursor < states.length) {
      if (!states[cursor]) {
        const newest = states[states.length - 1]!
        states[cursor] = this.moveInherited(newest, depths[cursor] - undoDepth(newest))
      }
    } else inherited = this.moveInherited(base, cursor)
    if (checkpoint.edits.length) this.markStale([base])
    this.install(checkpoint.source, opened)
    this.states = states
    this.depths = depths
    this.inherited = inherited
    this.edits = [...checkpoint.edits.slice(0, start), ...replayed]
    this.cursor = cursor
    this.historyOffset = historyOffset
    this.saved = saved
    this.visibility = new Map(shown)
    this.imports = sources
    this.session = checkpoint.session ?? this.session
    if (resumed) this.based = start
    else this.forgetBase()
    return this.model()
  }

  private resume({ data, meta }: Base, checkpoint: Checkpoint, first: State): State | undefined {
    try {
      const { session, source, historyOffset, edits } = checkpoint
      if (!session || !(meta.edits > 0 && meta.edits <= edits.length) || meta.depths.length !== meta.edits + 1 ||
          meta.key !== baseKey(session, source, historyOffset, edits.slice(0, meta.edits))) return
      const state = initialState(this.read(data))
      return undoDepth(state) + meta.depths[0] === undoDepth(first) ? state : undefined
    } catch {
      // Unreadable: every edit is replayed instead.
      return
    }
  }

  /** What to keep beside `snapshot()` as a base; nothing unless the newest point of this session is shown. */
  baseMeta(): BaseMeta | undefined {
    const edits = this.edits.length
    if (!edits || this.inherited || this.cursor !== edits) return
    const newest = undoDepth(this.states[edits]!)
    return { key: baseKey(this.session, this.source, this.historyOffset, this.edits), edits,
      depths: Array.from({ length: edits + 1 }, (_, i) => {
        const state = this.states[i]
        return (state ? undoDepth(state) : this.depths[i]) - newest
      }) }
  }

  /** How many edits the base holds; after a restart, how many did not need replaying. */
  get keptEdits() {
    return this.based
  }

  /** The base for `meta` is written. */
  keptBase(meta: BaseMeta) {
    this.based = meta.edits
  }

  private forgetBase() {
    this.based = 0
    this.dropBase()
  }

  /** A recovered file is work never saved: it opens unsaved. */
  open(data: Uint8Array, name: string, revision: number, recovered = false): ModelResult {
    this.checkRevision(revision)
    this.install({ kind: 'file', name }, this.read(data), recovered ? null : 0)
    this.forgetBase()
    return this.model()
  }

  setVisible(body: number, visible: boolean, revision: number): ModelResult {
    this.checkRevision(revision)
    const target = this.current.bodies[body]
    if (!target) throw new Error('There is no such body.')
    this.visibility.set(this.visibilityKey(target), visible)
    this.advance()
    return this.model()
  }

  preview(edit: PullEdit | StackEdit | FaceEdit | SavedStepEdit | TransformEdit | SketchSolidEdit | ShapeEdit | BodyOperationEdit | EdgeFinishEdit | HingeEdit | ClipJointEdit | ThreadedConnectionEdit | ArrangeEdit | OrganizerEdit | SectionReplaceEdit | LineUpEdit | JoinEdit | ConstructionEdit, revision: number): DisplayShape {
    this.checkRevision(revision)
    if ('lineUp' in edit) {
      const step = this.lineMoves(edit)
      const bodies = step.lineMoves.length ? this.prepare(step).bodies : this.current.bodies
      return { ...this.show(bodies), moved: step.lineMoves.map((move) => move.body), meets: this.meeting(edit.lineUp.items, bodies) }
    }
    const step = 'join' in edit ? this.joinStep(edit, edit.apart) :
      'transform' in edit ? { body: edit.body, transform: edit.transform } :
      'bodyOperation' in edit ? this.bodyOperation(edit) :
      'edgeFinish' in edit ? { edgeFinish: edit.edgeFinish, edges: edit.edges, value: edit.value } :
      'hinge' in edit ? { hinge: edit.hinge } :
      'clipJoint' in edit ? this.rated(edit) :
      'threadedConnection' in edit ? { threadedConnection: edit.threadedConnection } :
      'arrange' in edit ? { ...edit, preview: true } as ArrangeEdit :
      'organizer' in edit ? { organizer: edit.organizer, editing: edit.editing } :
      'sectionTarget' in edit ? { sectionTarget: edit.sectionTarget, sectionReplacement: edit.sectionReplacement, inputs: edit.inputs } :
      'editStepId' in edit ? this.rated(this.resolveStepSettings(edit)) :
      'construction' in edit ? { construction: edit.construction, faces: edit.faces, edges: edit.edges, inputs: edit.inputs } :
      'sketchSolid' in edit ? { sketchSolid: edit.sketchSolid } :
      'shapeKind' in edit ? { shapeKind: edit.shapeKind, values: edit.values, turn: edit.turn } : this.ratedHole(this.resolve(edit))
    const state = this.prepare(step)
    const shown = this.show(state.bodies)
    const datum = this.datum(step, state)
    const shape = 'join' in step ? { ...shown, meets: { bodies: step.join.bodies, round: 'thread' in step.join },
      ...(step.place && 'lineMoves' in step.place ? { moved: step.place.lineMoves.map((move) => move.body) } : {}),
      ...(step.place && 'moving' in step.place ? { contact: this.displayFace(step.place.moving, this.current.bodies) } : {}) }
      : 'moving' in step ? { ...shown, contact: this.displayFace(step.moving, state.bodies) } : datum ? { ...shown, datum } : shown
    if (!state.stepNote) return shape
    const parsed = JSON.parse(state.stepNote) as Omit<ArrangementNote, 'marked'> | { placement: PlacementNote } | { joints: JointNote } | { round: RoundNote } | { text: TextNote }
    if ('placement' in parsed) return { ...shape, placement: parsed.placement }
    if ('joints' in parsed) return { ...shape, joints: parsed.joints }
    if ('round' in parsed) return { ...shape, round: parsed.round }
    if ('text' in parsed) return { ...shape, text: parsed.text }
    const note = parsed
    const problems = new Set(note.problems.map((problem) => problem.name))
    const marked = this.shown(state.bodies).flatMap(({ body }) => problems.has(state.bodies[body].name) ? [body] : [])
    return { ...shape, arrangement: { ...note, marked } }
  }

  /** The chosen parts as a copy to paste: a project holding them and their history, with their names, and those that
   * come as solids. */
  copyParts(revision: number, bodies: number[]): CopiedParts {
    this.checkRevision(revision)
    const names = bodies.map((index) => {
      const body = this.current.bodies[index]
      if (!body?.shape) throw new Error('Choose parts with geometry to copy.')
      return body.name
    })
    const { data, solid } = this.current.project.copyParts(names, this.shapes(this.current.bodies))
    return { data, names, solid }
  }

  /** The display faces Connect would join `bodies` on, or null when none can be told. */
  connectFaces(revision: number, bodies: [number, number], threaded: boolean): [number, number] | null {
    this.checkRevision(revision)
    const current = this.current.bodies
    const [first, second] = bodies.map((body) => {
      const shape = current[body]?.shape
      if (!shape) throw new Error('Choose two parts with geometry to connect.')
      return shape
    })
    const found = this.current.project.connectFaces(first, second, threaded)
    if (!found) return null
    const faces = bodies.map((body, i) => this.displayFace({ body, face: found[i] }, current))
    return faces[0] === undefined || faces[1] === undefined ? null : [faces[0], faces[1]]
  }

  /** How parts `moving` could go onto part `target` by what they already are, the likeliest first: a shaft in its hole,
   * then where they touch now. Any flat face is left to the window, which knows which is the top. */
  suggestFits(revision: number, moving: number[], target: number): Fit[] {
    this.checkRevision(revision)
    const { bodies, project } = this.current
    const onto = bodies[target]?.shape
    if (!onto) return []
    const shown = (body: number, found: { moving: number; target: number }) => {
      const [own, there] = [this.displayFace({ body, face: found.moving }, bodies), this.displayFace({ body: target, face: found.target }, bodies)]
      return own === undefined || there === undefined ? undefined : { moving: own, target: there }
    }
    const parts = moving.flatMap((body) => bodies[body]?.shape ? [{ body, shape: bodies[body].shape }] : [])
    const touching = parts.flatMap(({ body, shape }) => [true, false].flatMap((round) => {
      const found = project.connectFaces(shape, onto, round)
      const faces = found && shown(body, { moving: found[0], target: found[1] })
      return faces ? [{ kind: 'touching' as const, round, ...faces }] : []
    }))
    // A shaft already in its hole stays there.
    const round = touching.some((fit) => fit.round) ? [] : parts.flatMap(({ body, shape }) => project.roundFits(shape, onto).flatMap((found) => {
      const faces = shown(body, found)
      return faces ? [{ kind: 'round' as const, flip: found.flip, offset: found.offset, ...faces }] : []
    }))
    return [...round.slice(0, 3), ...touching.slice(0, 1)]
  }

  /** The first two parts of different `items` that meet, and whether as a shaft in a hole. */
  private meeting(items: number[][], bodies: Body[]): DisplayShape['meets'] {
    // ponytail: two items only, as a joint takes two parts; Join does the rest.
    if (items.length !== 2) return undefined
    for (const a of items[0]) for (const b of items[1]) {
      const [first, second] = [bodies[a]?.shape, bodies[b]?.shape]
      if (!first || !second) continue
      for (const round of [true, false]) if (this.current.project.connectFaces(first, second, round)) return { bodies: [a, b], round }
    }
    return undefined
  }

  private joinStep({ join: asked, place }: JoinEdit, apart = false): JoinStep {
    const look = 'clip' in asked && apart ? { [asked.clip.slide ? 'slid_apart' : 'apart']: true } : {}
    const join = 'clip' in asked ? { ...asked, clip: { ...asked.clip, ...look } } : asked
    if (!place) return { join }
    if ('lineUp' in place) {
      const moves = this.lineMoves(place)
      return moves.lineMoves.length ? { join, place: moves } : { join }
    }
    const step = this.resolve(place) as StackStep
    // The face set down may have been chosen here, among several parts.
    return { join: { ...join, bodies: [step.moving.body, step.target.body] }, place: step }
  }

  /** `state` with two of its parts joined where they meet, at the largest size that fits there. */
  private joined(state: State, join: JoinWith): State {
    const [first, second] = join.bodies.map((body) => {
      const shape = state.bodies[body]?.shape
      if (!shape) throw new Error('Choose two parts with geometry to join.')
      return { name: state.bodies[body].name, shape }
    })
    const found = state.project.connectFaces(first.shape, second.shape, 'thread' in join)
    if (!found) throw new Error('thread' in join ? 'The shaft doesn’t reach into the hole here.' : 'These parts don’t touch face to face here.')
    const shown = this.shapes(state.bodies)
    if ('thread' in join) {
      return this.rebuiltState(state.project.addThreadedConnection(first.name, found[0], second.name, found[1], JSON.stringify(join.thread), shown))
    }
    const area = Math.min(this.display(first.shape).faces[found[0]].area, this.display(second.shape).faces[found[1]].area)
    let refused: unknown
    for (const inputs of joinSizes(join.clip, area)) {
      try {
        return this.rebuiltState(state.project.addClipJoint(first.name, found[0], second.name, found[1], JSON.stringify(inputs), shown))
      } catch (error) {
        refused = error
      }
    }
    if ((refused as Error).message.includes('cannot be slid apart')) {
      throw new Error('It has nowhere to slide out: that needs an edge of one part level with, or past, an edge of the other.')
    }
    throw refused
  }

  /** What deleting `target` would do to the steps that use it, or null when nothing does. Changes nothing. */
  deletePlan(revision: number, target: DeleteTarget, choice?: DependentChoice): DeletePlan | null {
    this.checkRevision(revision)
    const { bodies, project } = this.current
    const [names, group, step] = 'deleteStepId' in target
      ? [[], undefined, target.deleteStepId] : [this.bodyNames(bodies, target.deleteBodies), target.deleteGroup, undefined]
    if (!choice) {
      this.planned = []
      const users = project.deleteUsers(names, group, step)
      return users && { users }
    }
    const { after, ...plan } = project.deleteChoice(names, group, step, choice === 'keep', this.shapes(bodies))
    // Taking the choice reuses its result: on a large project, working it out again takes seconds.
    this.planned.push({ step: deletion(target, choice), state: this.rebuiltState(after) })
    return plan
  }

  private bodyNames(bodies: Body[], indices: number[]) {
    return indices.map((index) => {
      if (!bodies[index]) throw new Error('Select a body to delete.')
      return bodies[index].name
    })
  }

  /** Part `body`'s points to snap to, worked out once per shape, when the window first points at it. */
  snapPoints(revision: number, body: number): SnapCandidate[] {
    this.checkRevision(revision)
    const shape = this.current.bodies[body]?.shape
    if (!shape) return []
    this.display(shape)
    return this.displays.get(shape.key)!.snaps ??= shape.snapPoints()
  }

  closestPoint(revision: number, face: number | undefined, edge: number | undefined, point: Vec3): Vec3 {
    this.checkRevision(revision)
    const pick: { body: number; face?: number; edge?: number } = face !== undefined ? this.pick(face) : this.pickEdge(edge!)
    const shape = this.current.bodies[pick.body]?.shape
    if (!shape) throw new Error('Select a body with geometry.')
    return shape.closestPoint(pick.face, pick.edge, point) as Vec3
  }

  readSketch(revision: number, id: string) {
    this.checkRevision(revision)
    return this.current.project.sketchDraft(id)
  }

  solveSketch(revision: number, recipe: string) {
    this.checkRevision(revision)
    return this.current.project.solveSketch(recipe)
  }

  measurementPicks(revision: number, selection: MeasurePick[]) {
    this.checkRevision(revision)
    return selection.map((entry) => {
      const pick = entry.kind === 'face' ? this.pick(entry.face) : entry.kind === 'edge' ? this.pickEdge(entry.edge) : entry
      const shape = this.current.bodies[pick.body]?.shape
      if (!shape) throw new Error('Select a body with geometry.')
      return { shape, face: 'face' in pick ? pick.face : undefined, edge: 'edge' in pick ? pick.edge : undefined,
        point: 'point' in pick ? pick.point : undefined }
    })
  }

  /** Which faces are holes (true), shafts (false) or not round (null): the bar offers a threaded pair from it. */
  /** The Hole steps that made the round hole whose wall is `face`: each is tried a little wider, and is the one when the
   * wall is replaced by a wider one on the same axis. Nothing if it isn't a hole's wall, or no Hole step made it. */
  fittedKinds(revision: number, face: number): FittedStyle[] {
    this.checkRevision(revision)
    const pick = this.pick(face)
    const shape = this.current.bodies[pick.body].shape
    return shape ? this.current.project.fittedKinds(shape, pick.face) : []
  }

  holeSteps(revision: number, face: number): HoleWall {
    this.checkRevision(revision)
    const pick = this.pick(face)
    const wall = this.current.bodies[pick.body]?.shape?.bore(pick.face)
    if (!wall) return { steps: [], point: [0, 0, 0], direction: [0, 0, 1] }
    const wider = `${Math.round((2 * wall.radius + 0.004) * 1e6) / 1e6} mm`
    // A rebuild each, and a part with a hole step can take seconds: a step whose size is a plain number can only be the
    // one that made this wall if it is the wall's own (a threaded hole's wall is not its size).
    const plain = (text?: string) => /^\s*\d+(\.\d+)?\s*(mm)?\s*$/.test(text ?? '') ? parseFloat(text!) : undefined
    const candidates = this.steps().filter((step) => !step.undone && step.kind === 'hole' && step.faceSettings).filter((step) => {
      const size = plain(step.faceSettings!.diameter)
      return size === undefined || step.faceSettings!.style === 'threaded' || Math.abs(size / 2 - wall.radius) < 1e-3
    })
    const steps = candidates.filter((step) => {
      try {
        const tried = this.current.project.editStepSettings(step.id, { diameter: wider }, this.shapes(this.current.bodies))
        return tried.bodies.some((body) => body.shape?.hasBore(wall.radius + 0.002, wall.point, wall.direction))
      } catch {
        // A step that can't be tried at that size isn't offered; the others still are.
        return false
      }
    }).map((step) => step.id)
    return { steps, point: wall.point, direction: wall.direction }
  }

  /** Whether Texture step `stepId` made face `face` what it is: the step is tried at another size, and is the one when
   * the face as clicked is no longer there. A step that fails when tried says nothing (steps after it failing is only
   * what depending on it looks like). One step at a time, so the engine isn't held for all of them at once. */
  isTextureOf(revision: number, face: number, stepId: string): boolean {
    this.checkRevision(revision)
    const pick = this.pick(face)
    const shape = this.current.bodies[pick.body]?.shape
    const clicked = shape && this.display(shape).faces[pick.face]
    const step = this.steps().find((each) => each.id === stepId && !each.undone && each.kind === 'face_texture')
    if (!clicked || !step?.faceSettings?.size) return false
    try {
      const tried = this.current.project.editStepSettings(step.id, { size: `(${step.faceSettings.size}) * 1.1` }, this.shapes(this.current.bodies))
      const own = tried.project.steps().find((each) => each.id === step.id)
      if (!own || own.state === 'failed' || own.state === 'needs_attention') return false
      return !tried.bodies.some((body) => body.shape?.hasFace(clicked.center, clicked.area))
    } catch {
      // A step that can't be tried isn't offered; the others still are.
      return false
    }
  }

  /** Each part's exact box, as Align measures it (a mesh's bounds are only near it). */
  extents(revision: number, bodies: number[]) {
    this.checkRevision(revision)
    return bodies.map((body) => this.current.bodies[body]?.shape?.extents() ?? null)
  }

  /** Text's frame on (displayed) face `face`: centre, X and Y, as nine numbers. */
  textFrame(revision: number, face: number) {
    this.checkRevision(revision)
    const pick = this.pick(face)
    const shape = this.current.bodies[pick.body]?.shape
    if (!shape) throw new Error('That part has no geometry.')
    return shape.textFrame(pick.face)
  }

  /** (Displayed) face `face` as the end of a slide switch's lever. */
  switchFit(revision: number, face: number, slideOnV?: boolean): SwitchFit {
    this.checkRevision(revision)
    const pick = this.pick(face)
    const shape = this.current.bodies[pick.body]?.shape
    if (!shape) throw new Error('That part has no geometry.')
    return shape.switchFit(pick.face, slideOnV) as SwitchFit
  }

  roundFaces(revision: number, faces: number[]) {
    this.checkRevision(revision)
    return faces.map((face) => {
      const pick = this.pick(face)
      return this.current.bodies[pick.body]?.shape?.isHole(pick.face) ?? null
    })
  }

  exportShapes(revision: number) {
    this.checkRevision(revision)
    const { bodies } = this.current
    return this.shown(bodies).map(({ body, shape }) => ({ name: bodies[body].name, shape }))
  }

  meshParts(revision: number) {
    // A 3MF carries each part's colour and opacity; the other formats leave them out.
    const looks = new Map(this.current.project.appearances().map((look) => [look.name, look]))
    return this.exportShapes(revision).map(({ name, shape }) => {
      const { positions, indices } = this.display(shape)
      return { name, positions, indices, color: looks.get(name)?.color ?? undefined, opacity: looks.get(name)?.opacity ?? undefined }
    })
  }

  /** The `.scad3` of the shown point of the history, the steps after it kept to redo. Nothing counts as saved until `markSaved`. */
  save(revision: number): Uint8Array {
    this.checkRevision(revision)
    return this.snapshot()
  }

  /** What `save` writes, whatever the window last saw: for autosave. */
  snapshot(): Uint8Array {
    const newest = this.states.length - 1
    const last = this.states[newest]!
    // How far the shown point is behind the newest, in engine steps.
    const behind = () => undoDepth(last) - undoDepth(this.current)
    if (newest > 0 && (this.cursor < 0 || this.edits.slice(this.cursor).some((step) => 'repairStepId' in step || 'keepStepId' in step || 'editStepId' in step || 'sketchDraft' in step || 'sketchSolid' in step))) {
      const offset = -behind()
      return (offset ? this.moveInherited({ ...last, bodies: this.current.bodies }, offset) : last).project.save(0)
    }
    if (this.inherited) return this.current.project.save(0)
    return last.project.save(behind())
  }

  /** Changes with everything that changes the model. */
  get version() {
    return this.revision
  }

  get unsaved() {
    return this.cursor !== this.saved
  }

  /** The file from `save` was written: the shown point of the history is the saved one. */
  markSaved(revision: number): ModelResult {
    this.checkRevision(revision)
    this.saved = this.cursor
    this.advance()
    return this.model()
  }

  apply(edit: PullEdit | StackEdit | JoinEdit | FaceEdit | ShapeEdit | ImportRequest | ReferenceRepair | KeepEdit | SavedStepEdit | TransformEdit | SketchDraftEdit | SketchSolidEdit | BodyOperationEdit | EdgeFinishEdit | GroupEdit | PlateEdit | ThreadGaugeEdit | MoveBodiesEdit | HingeEdit | ClipJointEdit | ThreadedConnectionEdit | UngroupEdit | AppearanceEdit | RenameEdit | DeleteEdit | DeleteStepEdit | ConstructionEdit | ArrangeEdit | OrganizerEdit | SectionReplaceEdit | LineUpEdit, revision: number): ModelResult {
    this.checkRevision(revision)
    if (('distance' in edit && edit.distance === 0) || ('editStepId' in edit && !Object.keys(edit.changes).length)) return this.model()
    const fork = this.inherited !== undefined
    let step: Step
    const retained = fork ? [] : this.edits.slice(0, this.cursor)
    const current = this.current
    const sources = new Map<string, Uint8Array>()
    for (const item of retained) {
      if ('importId' in item) sources.set(item.importId, this.imports.get(item.importId)!)
    }
    if ('importName' in edit) {
      if (sources.has(edit.importId)) throw new Error('This import is already in the project history.')
      const bytes = [...sources.values()].reduce((size, data) => size + data.byteLength, edit.data.byteLength)
      if (bytes > MAX_PROJECT_BYTES) throw new Error('This session has too much imported source data. Save and reopen the project to import more.')
      sources.set(edit.importId, edit.data)
      step = { importName: edit.importName, importId: edit.importId, importFormat: edit.importFormat ?? 'step',
        against: this.shown(current.bodies).map(({ body }) => body) }
    } else if ('repairStepId' in edit) {
      const { repairStepId, missingInputId, replacementBody, replacementFace, more } = edit
      const picked = replacementFace === undefined ? undefined : this.pick(replacementFace)
      if (picked && picked.body !== replacementBody) throw new Error('Select a face of the replacement body.')
      step = { repairStepId, missingInputId, replacementBody, replacementFace: picked?.face, ...(more?.length ? { more } : {}) }
    } else if ('keepStepId' in edit) {
      step = { keepStepId: edit.keepStepId }
    } else if ('editStepId' in edit) {
      // Asking how the spots rate, and looking at the parts apart, are only ever a preview's.
      const { apart: _, spots: __, ...changes } = edit.changes
      step = this.resolveStepSettings({ editStepId: edit.editStepId, changes })
    } else if ('sketchDraft' in edit) {
      step = { sketchDraft: edit.sketchDraft }
    } else if ('sketchSolid' in edit) {
      step = { sketchSolid: edit.sketchSolid }
    } else if ('transform' in edit) {
      step = { body: edit.body, transform: edit.transform }
    } else if ('bodyOperation' in edit) {
      step = this.bodyOperation(edit)
    } else if ('hinge' in edit) {
      step = { hinge: edit.hinge }
    } else if ('clipJoint' in edit) {
      const { apart: _, ...inputs } = edit.clipJoint.inputs
      step = { clipJoint: { ...edit.clipJoint, inputs } }
    } else if ('threadedConnection' in edit) {
      step = { threadedConnection: edit.threadedConnection }
    } else if ('edgeFinish' in edit) {
      step = { edgeFinish: edit.edgeFinish, edges: edit.edges, value: edit.value }
    } else if ('group' in edit) {
      step = { group: edit.group }
    } else if ('plate' in edit) {
      step = { plate: edit.plate }
    } else if ('threadGauges' in edit) {
      step = { threadGauges: edit.threadGauges }
    } else if ('moveBodies' in edit) {
      step = { moveBodies: edit.moveBodies, offset: edit.offset }
    } else if ('lineUp' in edit) {
      step = this.lineMoves(edit)
      if (!step.lineMoves.length) throw new Error('Already lined up.')
    } else if ('join' in edit) {
      step = this.joinStep(edit)
    } else if ('sectionTarget' in edit) {
      step = { sectionTarget: edit.sectionTarget, sectionReplacement: edit.sectionReplacement, inputs: edit.inputs }
    } else if ('arrange' in edit) {
      step = { arrange: edit.arrange, inputs: edit.inputs, target: edit.target, contacts: edit.contacts, edges: edit.edges, editing: edit.editing }
    } else if ('organizer' in edit) {
      step = { organizer: edit.organizer, editing: edit.editing }
    } else if ('construction' in edit) {
      step = { construction: edit.construction, faces: edit.faces, edges: edit.edges, inputs: edit.inputs }
    } else if ('ungroup' in edit) {
      step = { ungroup: edit.ungroup }
    } else if ('appearance' in edit) {
      step = { appearance: edit.appearance, color: edit.color, opacity: edit.opacity }
    } else if ('rename' in edit) {
      step = { rename: edit.rename, to: edit.to }
    } else if ('deleteBodies' in edit || 'deleteStepId' in edit) {
      step = deletion(edit, edit.dependents)
    } else {
      step = 'shapeKind' in edit ? { shapeKind: edit.shapeKind, values: edit.values, turn: edit.turn } : this.resolve(edit)
    }
    const state = 'importId' in step ? this.execute(current, step, sources) : this.prepare(step)
    this.markStale([...(fork ? [] : this.states.slice(0, this.cursor)), current])
    this.imports = sources
    // Its edits are about to be replaced: a restart must not start from it, even should the same edits be made again.
    if (retained.length < this.based) this.forgetBase()
    const hidden = current.bodies.flatMap((body, i) => this.isVisible(body) ? [] : [i])
    const made = state.project.stepsSince(current.project)
    this.edits = [...retained, { ...step, ...(hidden.length ? { hidden } : {}), ...(made.length ? { made } : {}) }]
    // The saved point is gone from the history once a new step replaces what followed it.
    if (this.saved !== null && this.saved > this.cursor) this.saved = null
    if (fork) {
      this.states = [current]
      this.historyOffset += this.cursor
      if (this.saved !== null) this.saved -= this.cursor
      this.cursor = 0
      this.inherited = undefined
    }
    this.states = [...this.states.slice(0, this.cursor + 1), state]
    this.cursor++
    this.advance()
    return this.model()
  }

  step(direction: -1 | 1, revision: number): ModelResult {
    this.checkRevision(revision)
    if (this.canStep(direction)) {
      const next = this.cursor + direction
      const started = performance.now()
      if (next >= 0 && next < this.states.length) {
        // A state of this session, rebuilt from the engine's history if it was let go.
        this.states[next] ??= this.rebuild(next)
        this.inherited = undefined
      } else this.inherited = this.moveInherited(this.current, direction)
      if (process.env.SIMPLECAD_TIMING) console.error(`[timing] engine history moved in ${Math.round(performance.now() - started)} ms`)
      this.cursor = next
      this.advance()
    }
    return this.model()
  }

  private checkpoint(): Checkpoint {
    return { session: this.session, source: this.source, edits: this.edits, cursor: this.cursor, historyOffset: this.historyOffset,
      shown: [...this.visibility], saved: this.saved }
  }

  private install(source: Source, opened: Opened, saved: number | null = 0) {
    this.session = randomUUID()
    this.source = source
    this.states = [initialState(opened)]
    this.depths = []
    this.inherited = undefined
    this.saved = saved
    this.edits = []
    this.imports.clear()
    this.cursor = 0
    this.historyOffset = 0
    this.visibility.clear()
    this.savedBodyIds = source.kind === 'file'
      ? new Set(opened.bodies.flatMap(({ id }) => id === undefined ? [] : [id]))
      : new Set()
    this.notes = opened.notes
    this.advance()
  }

  private get current(): State {
    return this.inherited ?? this.states[this.cursor]!
  }

  private canStep(direction: -1 | 1): boolean {
    const next = this.cursor + direction
    if (next >= 0 && next < this.states.length) return true
    if (this.source.kind === 'box' || (direction === 1 && this.edits.length > 0 && this.cursor >= 0)) return false
    const { undo, redo } = this.current.project.historyDepth()
    return (direction < 0 ? undo : redo) > 0
  }

  /** The session state `i`, which was let go, from the engine's history. A state made going forward has nothing to
   * redo, and one rebuilt from it can only redo back to it; the newest can reach every earlier one by undoing. */
  private rebuild(i: number): State {
    let from = this.current
    const ahead = this.depths[i] - undoDepth(from)
    if (ahead > 0 && (this.stale.has(from) || ahead > from.project.historyDepth().redo)) {
      from = this.states[this.states.length - 1]!
    }
    const offset = this.depths[i] - undoDepth(from)
    if (!offset) return from
    const state = this.moveInherited(from, offset)
    if (this.stale.has(from)) this.stale.add(state)
    return state
  }

  /** A new edit is about to follow the shown point: whatever can redo from here or before leads somewhere else now. */
  private markStale(states: (State | undefined)[]) {
    for (const state of states) if (state && state.project.historyDepth().redo > 0) this.stale.add(state)
  }

  private moveInherited({ bodies, project }: State, offset: number): State {
    return this.rebuiltState(project.moveHistory(offset, this.shapes(bodies)))
  }

  /** After a project opens: decode what its first Undo or edit will reuse. Only a cache is filled, so a failure is ignored. */
  warm() {
    try {
      this.current.project.warm(this.shapes(this.current.bodies))
    } catch {
      // The step that needs it reports the problem.
    }
  }

  private shapes(bodies: Body[]) {
    return bodies.flatMap(({ id, name, shape }) => shape ? [{ id, name, shape }] : [])
  }

  private rebuiltState(state: State): State {
    return { ...state, bodies: state.bodies.map((body) => ({ ...body, shape: body.shape ?? null })) }
  }

  /** Each body's latest step, and what blocks it, as the shown model has them. */
  private bodySteps() {
    const project = this.current.project
    let steps = this.bodyStepLists.get(project)
    if (!steps) {
      steps = new Map(project.bodySteps().map(({ name, producer, blockedBy }) => [name, blockedBy ? { producer, blockedBy } : { producer }]))
      this.bodyStepLists.set(project, steps)
    }
    return steps
  }

  /** A project's own steps; read from `like`'s list where they are the same, if that one has been made. */
  private stepList(project: Project, like?: Project) {
    let steps = this.stepLists.get(project)
    if (!steps) {
      const known = like && this.stepLists.get(like)
      steps = known ? project.stepsAfter(like).map((step) => typeof step === 'number' ? known[step]! : step) : project.steps()
      this.stepLists.set(project, steps)
    }
    return steps
  }

  /** The newest state's steps: each step of this session adds one, so those past the cursor are its undone ones. */
  private steps(): StepInfo[] {
    const newest = (this.cursor >= this.states.length ? this.current : this.states[this.states.length - 1]!).project
    const steps = this.stepList(newest, this.states[this.states.length - 2]?.project)
    const activeSteps = this.stepList(this.current.project, newest)
    const shown = new Map(activeSteps.map((step) => [step.id, step]))
    // A step the newest state no longer has (a Delete, undone) is still the active model's: listed where it stands.
    const newer = new Set(steps.map((step) => step.id))
    const merged: StepInfo[] = []
    let at = 0
    const dropped = (until?: string) => {
      for (; at < activeSteps.length && activeSteps[at].id !== until; at++) {
        if (!newer.has(activeSteps[at].id)) merged.push({ ...activeSteps[at], undone: false })
      }
    }
    for (const step of steps) {
      const current = shown.get(step.id)
      if (current) {
        dropped(step.id)
        at++
      }
      merged.push({ ...(current ?? step), undone: current === undefined })
    }
    dropped()
    return merged
  }

  private display(shape: Shape): PartDisplay {
    let entry = this.displays.get(shape.key)
    if (!entry) {
      // A body that only moved (a Move, or its Undo) shows its partner's display moved: measuring and reading back a
      // large imported board's mesh took over a second.
      const partner = shape.partner()
      const placement = shape.placement()
      const known = this.partners.get(partner)
      const relative = known && relativePlacement(known.placement, placement)
      const display = known && relative ? movedDisplay(known.display, relative) : shape.display()
      this.displays.set(shape.key, entry = { shape, display })
      // The latest first: a Redo moves the body that the Undo before it showed, which is no longer live by then.
      this.partners.delete(partner)
      this.partners.set(partner, { shape, placement, display })
      // ponytail: the 32 latest, oldest out; by bytes if huge imports crowd it
      for (const oldest of this.partners.keys()) {
        if (this.partners.size <= 32) break
        this.partners.delete(oldest)
      }
    }
    return entry.display
  }

  /** The bodies that are drawn and can be edited: shown, with geometry. */
  private shown(bodies: Body[]) {
    const visible = (b: Body, i: number) => this.replayHidden ? !this.replayHidden.has(i) : this.isVisible(b)
    return bodies.flatMap((b, i) => visible(b, i) && b.shape ? [{ body: i, shape: b.shape }] : [])
  }

  private visibilityKey(body: Body): string {
    return body.id && this.savedBodyIds.has(body.id) ? body.id : body.name
  }

  private isVisible(body: Body): boolean {
    return this.visibility.get(this.visibilityKey(body)) ?? body.visible ?? true
  }

  private show(bodies: Body[]): DisplayShape {
    return combine(this.parts(bodies))
  }

  /** Each shown body's display, with its shape's key: the window keeps the last model's, so only new ones go to it. */
  private parts(bodies: Body[]) {
    return this.shown(bodies).map(({ body, shape }) => ({ body, key: shape.key, display: this.display(shape) }))
  }

  /** The parts of the model last returned by `model()`. */
  lastParts: { body: number; key: number; display: PartDisplay }[] = []

  /** A body operation as recorded: a Draft's display faces become that body's own face numbers. */
  private bodyOperation({ bodyOperation, body, inputs }: BodyOperationEdit): BodyOperationEdit {
    if (bodyOperation !== 'draft' || !Array.isArray(inputs.faces)) return { bodyOperation, body, inputs }
    const picks = inputs.faces.map((face) => this.pick(face))
    if (picks.some((pick) => pick.body !== body)) throw new Error('Pick the faces to taper on one body.')
    return { bodyOperation, body, inputs: { ...inputs, faces: picks.map((pick) => pick.face) } }
  }

  /** Which body a face of the shown model belongs to, and its number within that body. */
  private resolve(edit: PullEdit | StackEdit | FaceEdit): (FacePick & (PullEdit | FaceEdit)) | StackStep {
    if ('distance' in edit) return { ...this.pick(edit.face), distance: edit.distance }
    if ('faceOperation' in edit) {
      const pick = this.pick(edit.face)
      switch (edit.faceOperation) {
        case 'offset_plane': return { ...pick, faceOperation: 'offset_plane', settings: edit.settings }
        case 'shell': return { ...pick, faceOperation: 'shell', settings: edit.settings }
        case 'fitted_part': return { ...pick, faceOperation: 'fitted_part', settings: edit.settings }
        case 'resize_round': return { ...pick, faceOperation: 'resize_round', settings: edit.settings }
        case 'vent_cut': return { ...pick, faceOperation: 'vent_cut', settings: edit.settings }
        case 'text': return { ...pick, faceOperation: 'text', settings: edit.settings }
        case 'face_texture': return { ...pick, faceOperation: 'face_texture', settings: edit.settings, also: edit.also?.map((face) => {
          // As the window numbers faces, across every shown part: the step keeps each as its own part numbers it.
          const other = this.pick(face)
          if (other.body !== pick.body) throw new Error('Other faces to texture must be on the same part.')
          return other.face
        }) }
        case 'hole': return { ...pick, faceOperation: 'hole', settings: edit.settings, position: edit.position, untilBody: edit.untilBody }
        case 'thread': return { ...pick, faceOperation: 'thread', settings: edit.settings }
        case 'matching_thread': return { ...pick, faceOperation: 'matching_thread', settings: edit.settings }
      }
    }
    const target = this.pick(edit.target)
    if (edit.bodies.includes(target.body)) throw new Error('Pick a face on a part that is not being moved.')
    // The face to set down is settled here, so the recorded step names it and replays the same way.
    const moving = edit.moving === undefined ? this.contact(edit.bodies, target, edit.settings.operation) : this.pick(edit.moving)
    if (!edit.bodies.includes(moving.body)) throw new Error('Pick a face on one of the parts being moved.')
    const also = edit.bodies.filter((body) => body !== moving.body)
    return { moving, target, settings: edit.settings, ...(also.length ? { also } : {}) }
  }

  private contact(moving: number[], target: FacePick, operation: StackSettings['operation']): FacePick {
    const { bodies, project } = this.current
    const shapes = [...moving, target.body].map((body) => {
      const shape = bodies[body]?.shape
      if (!shape) throw new Error('Choose parts with geometry to stack.')
      return shape
    })
    const found = project.stackContact(shapes.slice(0, -1), shapes.at(-1)!, target.face, operation === 'concentric')
    return { body: moving[found.part], face: found.face }
  }

  /** The display face a body's own face is, in the combined buffers of `bodies`. */
  private displayFace(pick: FacePick, bodies: Body[]) {
    let before = 0
    for (const { body, shape } of this.shown(bodies)) {
      if (body === pick.body) return before + pick.face
      before += this.display(shape).faces.length
    }
    return undefined
  }

  /** Align's moves, worked out now from each part's exact extents; a group is one box and moves as one. */
  private lineMoves({ lineUp }: LineUpEdit): LineMovesStep {
    const boxes = lineUp.items.map((members) => {
      const found = members.map((body) => {
        const shape = this.current.bodies[body]?.shape
        if (!shape) throw new Error('Choose parts with geometry to line up.')
        return shape.extents()
      })
      return {
        low: [0, 1, 2].map((i) => Math.min(...found.map((e) => e[i]))) as Vec3,
        high: [0, 1, 2].map((i) => Math.max(...found.map((e) => e[i + 3]))) as Vec3
      }
    })
    const offsets = lineUpOffsets(boxes, lineUp.ops, lineUp.reference, lineUp.gap)
    return { lineMoves: lineUp.items.flatMap((members, i) => offsets[i].every((v) => v === 0) ? []
      : members.map((body) => ({ body, offset: offsets[i] }))) }
  }

  /** A display edge, as its body and that body's own edge index (the order the engine fingerprints them). */
  private pickEdge(edge: number, bodies = this.current.bodies): { body: number; edge: number } {
    let local = edge
    for (const { body, shape } of this.shown(bodies)) {
      const count = this.display(shape).edgeStart.length - 1
      if (local < count) return { body, edge: local }
      local -= count
    }
    throw new Error('Select an edge of the model.')
  }

  private pick(face: number, bodies = this.current.bodies): FacePick {
    let local = face
    for (const { body, shape } of this.shown(bodies)) {
      const count = this.display(shape).faces.length
      if (local < count) return { body, face: local }
      local -= count
    }
    throw new Error('Select a face of the model.')
  }

  /** Where a previewed construction step puts its plane, axis or point. */
  private datum(step: object, state: State): DisplayShape['datum'] {
    const edited = 'editStepId' in step ? step.editStepId : undefined
    if (!edited && !('construction' in step) && !('faceOperation' in step && step.faceOperation === 'offset_plane')) return undefined
    const made = state.project.steps().filter((entry) => !edited || entry.id === edited).at(-1)
    return made?.referencePoint ? { plane: made.constructionPlane as SketchPlane | undefined, axis: made.referenceAxis as Vec3 | undefined,
      point: made.referencePoint as Vec3 } : undefined
  }

  /** A joint's preview asks how each of its spots rates; a sliding joint has rails, not spots. */
  private rated<T extends ClipJointEdit | SavedStepEdit>(edit: T): T {
    if ('clipJoint' in edit) {
      const { faces, inputs } = edit.clipJoint
      return (SLIDE_STYLES as readonly string[]).includes(inputs.style) ? edit
        : { clipJoint: { faces, inputs: { ...inputs, spots: true } } } as unknown as T
    }
    return this.placesJoints(edit.editStepId) ? { ...edit, changes: { ...edit.changes, spots: 'true' } } : edit
  }

  /** A hole's preview asks how each of its places rates, and text's where its letters are. */
  private ratedHole(step: ReturnType<EngineDocument['resolve']>): ReturnType<EngineDocument['resolve']> {
    return 'faceOperation' in step && (step.faceOperation === 'hole' || step.faceOperation === 'text')
      ? { ...step, settings: { ...step.settings, spots: 'true' } } as unknown as typeof step : step
  }

  /** Whether the step places things on a face by hand: a joint's spots (rails have none), a hole's, or text. */
  private placesJoints(stepId: string): boolean {
    const step = this.current.project.steps().find((step) => step.id === stepId)
    return step?.kind === 'hole' || step?.kind === 'text' || (step?.kind === 'clip_joint' && step.faceSettings?.rails === undefined)
  }

  private resolveStepSettings({ editStepId, changes }: SavedStepEdit): SavedStepEdit {
    const editable = this.current.project.steps().some((step) => step.id === editStepId && (step.faceSettings || step.shapeSettings))
    if (!editable) throw new Error('This history step has no editable settings.')
    return { editStepId, changes }
  }

  /** The next point of the history: the body pushed or pulled, and the step recorded for saving. */
  private execute({ bodies, project }: State, step: Step, sources = this.imports): State {
    /** The model before this step, to group what an action over several parts records. */
    const start = project
    if ('join' in step) {
      const placed = step.place ? this.execute({ bodies, project }, step.place, sources) : { bodies, project }
      const made = this.joined(placed, step.join)
      return step.place ? { ...made, project: made.project.groupedSince(start, 'lineMoves' in step.place ? 'Align and join' : 'Stack and join'),
        stepNote: placed.stepNote } : made
    }
    if ('sketchDraft' in step) {
      return this.rebuiltState(project.applySketchDraft(step.sketchDraft, this.shapes(bodies)))
    }
    if ('sketchSolid' in step) {
      if (step.sketchSolid.kind !== 'path_pattern' && bodies.length >= MAX_BODIES) throw new Error('This project has reached its body limit.')
      return this.rebuiltState(project.applySketchSolid(step.sketchSolid, this.shapes(bodies)))
    }
    if ('editStepId' in step) return this.rebuiltState(project.editStepSettings(step.editStepId, step.changes, this.shapes(bodies)))
    if ('keepStepId' in step) return this.rebuiltState(project.keepLastGood(step.keepStepId, this.shapes(bodies)))
    if ('repairStepId' in step) {
      const replacement = bodies[step.replacementBody]
      if (!replacement?.shape) throw new Error('Select a replacement body with geometry.')
      const more = step.more?.map(({ missingInputId, replacementBody }) => {
        const body = bodies[replacementBody]
        if (!body?.shape) throw new Error('Select a replacement body with geometry for each missing input.')
        return { missingId: missingInputId, replacementId: body.id, replacementName: body.name }
      })
      return this.rebuiltState(project.repairInput({ stepId: step.repairStepId, missingId: step.missingInputId,
        replacementId: replacement.id, replacementName: replacement.name, face: step.replacementFace, more }, this.shapes(bodies)))
    }
    if ('importId' in step) {
      const data = sources.get(step.importId)
      if (!data) throw new Error('The import source for this recovery step is missing.')
      const against = step.against.map((index) => {
        const shape = bodies[index]?.shape
        if (!shape) throw new Error('An import placement reference is missing.')
        return shape
      })
      const imported = project.importModel(data, step.importName, step.importFormat ?? 'step',
        MAX_BODIES - bodies.length, against)
      for (const body of imported.bodies) if (body.shape) this.display(body.shape)
      return { bodies: [...bodies, ...imported.bodies], project: imported.project }
    }
    if ('shapeKind' in step) {
      if (bodies.length >= MAX_BODIES) throw new Error('This project has reached its body limit.')
      const created = project.addShape(step.shapeKind, step.values)
      if (!step.turn || Math.abs(step.turn.angle) < 1e-9) return { bodies: [...bodies, { name: created.name, shape: created.shape }], project: created.project }
      // Turned about its own place, as one Undo with the shape's own name.
      const pivot = ['x', 'y', 'z'].map((key) => Number(step.values[key] ?? 0)) as Vec3
      const turned = created.project.transform(created.name, created.shape,
        { kind: 'rotate', values: [String(step.turn.angle)], axis: step.turn.axis, pivot })
      return { bodies: [...bodies, { name: created.name, shape: turned.shape }], project: turned.project.groupedSince(start, created.name) }
    }
    if ('sectionTarget' in step) {
      const [target, replacement] = [step.sectionTarget, step.sectionReplacement].map((face) => {
        const pick = this.pick(face, bodies)
        return { body: bodies[pick.body].name, index: pick.face }
      })
      if (target.body === replacement.body) throw new Error('Pick the replacement on a different body from the target.')
      return this.rebuiltState(project.addSectionReplace(target, replacement, JSON.stringify(step.inputs), this.shapes(bodies)))
    }
    if ('organizer' in step) return this.rebuiltState(project.layOutDrawer(step.editing ?? null, JSON.stringify(step.organizer), this.shapes(bodies)))
    if ('arrange' in step) {
      const names = step.arrange.map((index) => {
        if (!bodies[index]?.shape) throw new Error('Choose bodies with geometry to arrange.')
        return bodies[index].name
      })
      if ('mode' in step.inputs) return this.rebuiltState(project.addArrangement(names, JSON.stringify(step.inputs), this.shapes(bodies)))
      // A face pattern's picks, as each body's own face and edge numbers.
      const face = (shown: number) => { const pick = this.pick(shown, bodies); return { body: bodies[pick.body].name, index: pick.face } }
      const inputs: Record<string, unknown> = { ...step.inputs }
      if (step.target === 'plate') inputs.target = 'plate'
      else if (step.target !== undefined) inputs.target_face = face(step.target)
      if (step.contacts) inputs.contact_faces = step.contacts.map(face)
      if (step.edges) {
        inputs.boundary_edges = step.edges.map((shown) => { const pick = this.pickEdge(shown, bodies); return { body: bodies[pick.body].name, index: pick.edge } })
      }
      if ((step as ArrangeEdit & { preview?: boolean }).preview) inputs.preview = true
      const request = JSON.stringify(inputs)
      return this.rebuiltState(step.editing ? project.editArrangement(step.editing, request, this.shapes(bodies))
        : project.addArrangement(names, request, this.shapes(bodies)))
    }
    if ('construction' in step) {
      const named = (pick: { body: number }, index: number) => ({ body: bodies[pick.body].name, index })
      const faces = step.faces.map((face) => { const pick = this.pick(face, bodies); return named(pick, pick.face) })
      const edges = step.edges.map((edge) => { const pick = this.pickEdge(edge, bodies); return named(pick, pick.edge) })
      return this.rebuiltState(project.addConstruction(step.construction, faces, edges, JSON.stringify(step.inputs), this.shapes(bodies)))
    }
    if ('group' in step) {
      const names = step.group.map((index) => {
        if (!bodies[index]) throw new Error('Select bodies of the model.')
        return bodies[index].name
      })
      return { bodies, project: project.group(names) }
    }
    if ('ungroup' in step) return { bodies, project: project.ungroup(step.ungroup) }
    if ('rename' in step) {
      const state = this.rebuiltState(project.renameBody(step.rename, step.to, this.shapes(bodies)))
      // A part that was only known by its name keeps what was set for it (hidden, say) under the new one.
      const was = bodies.find((body) => body.name === step.rename)
      const now = state.bodies.find((body) => body.name === step.to)
      if (was && now) {
        const [before, after] = [this.visibilityKey(was), this.visibilityKey(now)]
        if (before !== after && this.visibility.has(before)) {
          this.visibility.set(after, this.visibility.get(before)!)
          this.visibility.delete(before)
        }
      }
      return state
    }
    if ('appearance' in step) {
      const names = this.bodyNames(bodies, step.appearance)
      return { bodies, project: project.setAppearance({ names, color: step.color ?? undefined, resetColor: step.color === null,
        opacity: step.opacity ?? undefined, resetOpacity: step.opacity === null }) }
    }
    if ('deleteBodies' in step) {
      const names = this.bodyNames(bodies, step.deleteBodies)
      return this.rebuiltState(step.dependents
        ? project.deleteWith(names, step.deleteGroup, undefined, step.dependents === 'keep', this.shapes(bodies))
        // As recorded before 0.7.0, which left the steps using a deleted part asking for repair.
        : project.deleteBodies(names, step.deleteGroup, this.shapes(bodies)))
    }
    if ('deleteStepId' in step) {
      return this.rebuiltState(project.deleteWith([], undefined, step.deleteStepId, step.dependents === 'keep', this.shapes(bodies)))
    }
    if ('plate' in step) return this.onPlate(project, bodies, step.plate)
    if ('lineMoves' in step) {
      let next = bodies
      for (const { body, offset } of step.lineMoves) {
        const shape = next[body]?.shape
        if (!shape) throw new Error('Select bodies with geometry to line up.')
        const moved = project.transform(next[body].name, shape, { kind: 'move', values: [String(offset[0]), String(offset[1]), String(offset[2])] })
        project = moved.project
        next = next.map((b, i) => i === body ? { ...b, shape: moved.shape } : b)
      }
      return { bodies: next, project: project.groupedSince(start, 'Align') }
    }
    if ('moveBodies' in step) {
      let next = bodies
      for (const body of step.moveBodies) {
        const shape = next[body]?.shape
        if (!shape) throw new Error('Select bodies with geometry to move.')
        const moved = project.transform(next[body].name, shape, { kind: 'move', values: [String(step.offset[0]), String(step.offset[1]), String(step.offset[2])] })
        project = moved.project
        next = next.map((b, i) => i === body ? { ...b, shape: moved.shape } : b)
      }
      return { bodies: next, project: project.groupedSince(start, 'Move') }
    }
    if ('threadGauges' in step) {
      // fit_panel.generate_threads: the plug and gauges it adds, with its names, sizes and layout.
      const at = (index: number) => ({ x: String(30 + 55 * (1 + index % 2)), y: String(30 + 55 * Math.floor(index / 2)) })
      const parts: [string, string, Record<string, string>][] = [
        ['matching_bolt', 'P30 calibration plug', { designation: 'P30', length: '10', thread_length: '10', form: 'printed', x: '30', y: '30' }],
        ...[0.4, 0.6, 0.8, 1].map((clearance, index): [string, string, Record<string, string>] => ['matching_nut',
          `P30 gauge ${clearance.toFixed(2)} mm`, { designation: 'P30', height: '10', clearance: String(clearance), form: 'printed', ...at(index) }])
      ]
      if (bodies.length + parts.length > MAX_BODIES) throw new Error('This project has reached its body limit.')
      let next = bodies
      for (const [kind, name, values] of parts) {
        const created = project.addShape(kind, values, name)
        project = created.project
        next = [...next, { name: created.name, shape: created.shape }]
      }
      return { bodies: next, project: project.groupedSince(start, 'Calibration gauges') }
    }
    if ('threadedConnection' in step) {
      const picks = step.threadedConnection.faces.map((face) => this.pick(face, bodies))
      if (picks[0].body === picks[1].body) throw new Error('Select the shaft on one part and its mating hole on the other.')
      const holes = picks.map((pick) => bodies[pick.body].shape?.isHole(pick.face))
      if (holes.some((hole) => hole === null || hole === undefined)) throw new Error('A threaded connection needs a round face on each part.')
      if (holes[0] === holes[1]) throw new Error(`Both selections are ${holes[0] ? 'holes' : 'shafts'}. Pick one shaft and one hole.`)
      let next = bodies
      if (step.threadedConnection.align) {
        // Align & thread: the shaft onto the hole's axis first, so the pair is assembled.
        const [shaft, hole] = holes[0] ? [picks[1], picks[0]] : [picks[0], picks[1]]
        const settings: StackSettings = { operation: 'concentric', offset: 0, rotation: 0, flip: false, horizontal: 'center', vertical: 'center',
          horizontalGap: 0, verticalGap: 0 }
        const placed = this.place(project, bodies, bodies[shaft.body].shape!, { moving: shaft, target: hole, settings })
        project = placed.project
        next = bodies.map((body, index) => index === shaft.body ? { ...body, shape: placed.shape } : body)
      }
      const [a, b] = picks
      return this.rebuiltState(project.addThreadedConnection(next[a.body].name, a.face, next[b.body].name, b.face,
        JSON.stringify(step.threadedConnection.inputs), this.shapes(next)))
    }
    if ('clipJoint' in step) {
      const [a, b] = step.clipJoint.faces.map((face) => this.pick(face, bodies))
      if (a.body === b.body) throw new Error('Joining needs faces on two different parts.')
      return this.rebuiltState(project.addClipJoint(bodies[a.body].name, a.face, bodies[b.body].name, b.face,
        JSON.stringify(step.clipJoint.inputs), this.shapes(bodies)))
    }
    if ('hinge' in step) {
      const pick = this.pickEdge(step.hinge.edge, bodies)
      const swinging = bodies[step.hinge.swinging]
      if (!swinging?.shape || step.hinge.swinging === pick.body) throw new Error('Choose a different part to swing.')
      return this.rebuiltState(project.addHinge(bodies[pick.body].name, pick.edge, swinging.name, JSON.stringify(step.hinge.inputs),
        this.shapes(bodies)))
    }
    if ('edgeFinish' in step) {
      const picks = step.edges.map((edge) => this.pickEdge(edge, bodies))
      const body = picks[0].body
      if (picks.some((pick) => pick.body !== body)) throw new Error('Select edges of one body.')
      return this.rebuiltState(project.addEdgeFinish(step.edgeFinish, bodies[body].name, picks.map((pick) => pick.edge),
        step.value, this.shapes(bodies)))
    }
    if ('bodyOperation' in step) {
      const target = bodies[step.body]
      if (!target?.shape) throw new Error('That body has no geometry to edit.')
      const { tools, ...inputs } = step.inputs
      const named = Array.isArray(tools) ? { tools: tools.map((index) => {
        if (!bodies[index]?.shape) throw new Error('Choose tool bodies with geometry.')
        return bodies[index].name
      }) } : {}
      return this.rebuiltState(project.addBodyOperation(step.bodyOperation, target.name, JSON.stringify({ ...inputs, ...named }), this.shapes(bodies)))
    }
    const body = 'target' in step ? step.moving.body : step.body
    const shape = bodies[body]?.shape
    if (!shape) throw new Error('That body has no geometry to edit.')
    if ('target' in step && step.also?.length) {
      const also = step.also.map((index) => {
        if (!bodies[index]?.shape) throw new Error('Choose parts with geometry to stack.')
        return bodies[index].name
      })
      return this.rebuiltState(project.addStack(this.stackRequest(bodies, step), also, this.shapes(bodies)))
    }
    let next
    let stepNote: string | undefined
    if ('target' in step) {
      const placed = this.place(project, bodies, shape, step)
      next = placed
      // Placed by face edges: the frame the window drags the preview by.
      if (placed.note) stepNote = JSON.stringify({ placement: JSON.parse(placed.note) })
    }
    else if ('transform' in step) {
      next = project.transform(bodies[body].name, shape, step.transform)
    } else if ('faceOperation' in step) {
      if (step.faceOperation === 'offset_plane') {
        return this.rebuiltState(project.addOffsetPlane(bodies[body].name, step.face, step.settings.distance, this.shapes(bodies)))
      }
      if (step.faceOperation === 'fitted_part') {
        return this.rebuiltState(project.addFittedPart({ body: bodies[body].name, index: step.face }, JSON.stringify(step.settings), this.shapes(bodies)))
      }
      const hole = step.faceOperation === 'hole' ? step : undefined
      const target = hole?.untilBody === undefined ? undefined : bodies[hole.untilBody]
      if (hole?.untilBody !== undefined && (!target?.shape || hole.untilBody === body)) {
        throw new Error('Choose a different body to stop drilling at.')
      }
      const made = project.addFaceFeature(shape, { kind: step.faceOperation, body: bodies[body].name, face: step.face,
        inputs: step.settings, position: hole?.position, target: target?.shape ? { name: target.name, shape: target.shape } : undefined,
        also: step.faceOperation === 'face_texture' ? step.also : undefined })
      // A previewed hole rates its places (`{joints}`).
      if (made.note) stepNote = made.note
      next = made
    }
    else next = project.pushPull(bodies[body].name, shape, step.face, step.distance)
    return { bodies: bodies.map((b, i) => i === body ? { ...b, shape: next.shape } : b), project: next.project, stepNote }
  }

  /** SimpleCAD 0.4's place_on_plate and center_on_plate, on its default printer's plate: one offset for everything shown, keeping its layout. */
  private onPlate(project: Project, bodies: Body[], how: PlateEdit['plate']) {
    if (!this.shown(bodies).length) throw new Error('There is nothing on the plate yet.')
    let next = [...bodies]
    if (how === 'orient') {
      // printing.best_print_orientation: of the six flat lays, the one with the least overhang, then the lowest.
      let turned = 0
      for (const { body, shape } of this.shown(bodies)) {
        let best: { lay: number[]; score: number } | undefined
        for (const lay of LAYS) {
          const candidate = lay.some(Boolean) ? project.transform(bodies[body].name, shape, { kind: 'rotate', values: lay.map(String) as [string, string, string] }).shape : shape
          const { positions, indices } = candidate.display()
          const box = candidate.bounds()
          const score = SEVERITY[overhangSeverity(overhangFraction(positions, indices, MAX_OVERHANG))] + (box[5] - box[2]) / 1000
          if (!best || score < best.score) best = { lay, score }
        }
        if (best!.lay.some(Boolean)) {
          const moved = project.transform(next[body].name, next[body].shape!, { kind: 'rotate', values: best!.lay.map(String) as [string, string, string] })
          project = moved.project
          next = next.map((b, i) => i === body ? { ...b, shape: moved.shape } : b)
          turned++
        }
      }
      if (!turned) throw new Error('Every part is already in the best of its six flat lays.')
      const offset = this.plateOffset(next, 'drop')
      if (offset.some((value) => Math.abs(value) >= 1e-9)) for (const { body } of this.shown(next)) moveBy(body, offset)
      return { bodies: next, project }
    }
    const offset = this.plateOffset(next, how)
    if (offset.every((value) => Math.abs(value) < 1e-9)) {
      throw new Error(how === 'drop' ? 'Everything already sits on the plate.' : 'Everything is already centred on the plate.')
    }
    for (const { body } of this.shown(next)) moveBy(body, offset)
    return { bodies: next, project }

    function moveBy(body: number, offset: number[]) {
      const moved = project.transform(next[body].name, next[body].shape!, { kind: 'move', values: [String(offset[0]), String(offset[1]), String(offset[2])] })
      project = moved.project
      next = next.map((b, i) => i === body ? { ...b, shape: moved.shape } : b)
    }
  }

  /** place_on_plate's or center_on_plate's one offset for everything shown, keeping its layout. */
  private plateOffset(bodies: Body[], how: 'drop' | 'center') {
    const low = [Infinity, Infinity, Infinity]
    const high = [-Infinity, -Infinity, -Infinity]
    for (const { shape } of this.shown(bodies)) {
      const box = shape.bounds()
      for (let axis = 0; axis < 3; axis++) {
        low[axis] = Math.min(low[axis], box[axis])
        high[axis] = Math.max(high[axis], box[axis + 3])
      }
    }
    return how === 'drop' ? [0, 0, -low[2]] : [0, 1].map((axis) => PLATE[axis] / 2 - (low[axis] + high[axis]) / 2).concat(-low[2])
  }

  private place(project: Project, bodies: Body[], shape: Shape, step: StackStep) {
    const target = bodies[step.target.body]
    if (!target?.shape) throw new Error('The target body has no geometry to place against.')
    return project.place(shape, target.shape, this.stackRequest(bodies, step))
  }

  private stackRequest(bodies: Body[], step: StackStep): StackRequest {
    const target = bodies[step.target.body]
    if (!target) throw new Error('The target body is gone.')
    const { view, ...settings } = step.settings
    return {
      ...settings, movingName: bodies[step.moving.body].name, movingFace: step.moving.face,
      targetName: target.name, targetFace: step.target.face, viewDirection: view?.direction, viewUp: view?.up
    }
  }

  /** Let go of the states far from the shown one. */
  private trim() {
    const window = historyWindow()
    for (let i = 1; i < this.states.length - 1; i++) {
      const state = this.states[i]
      if (state && Math.abs(i - this.cursor) > window) {
        this.depths[i] = undoDepth(state)
        this.states[i] = undefined
      }
    }
  }

  private advance() {
    this.trim()
    this.revision++
    this.previewResult = undefined
    this.planned = []
    const live = new Set<number>()
    for (const state of [...this.states, this.inherited]) for (const body of state?.bodies ?? []) if (body.shape) live.add(body.shape.key)
    for (const key of this.displays.keys()) if (!live.has(key)) this.displays.delete(key)
  }

  private checkRevision(revision: number) {
    if (revision !== this.revision) throw new Error('The model changed. Select the face again.')
  }

  private prepare(step: Exclude<Step, ImportRef>): State {
    const wanted = JSON.stringify(step)
    const cached = [this.previewResult, ...this.planned].find((entry) => entry && JSON.stringify(entry.step) === wanted)
    if (cached) return cached.state
    const state = this.execute(this.current, step)
    this.previewResult = { step, state }
    return state
  }
}
