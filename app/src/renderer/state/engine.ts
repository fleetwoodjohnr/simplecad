// The window's side of the engine port: requests with ids, answers matched back. The port arrives from preload as a
// window message, and again after every engine restart; and requests
// in flight when the engine dies are rejected rather than left waiting forever.

import type { AppearanceEdit, ArrangeEdit, OrganizerEdit, BodyHealth, HoleWall, SnapCandidate, DeletePlan, DeleteTarget, DependentChoice, KeepEdit, ClipJointEdit, ThreadedConnectionEdit, HingeEdit, PlateEdit, Vec3, SectionReplaceEdit, BodyOperationEdit, ConstructionEdit, EdgeFinishEdit, Checkpoint, DisplayShape, EngineResponse, EngineWarning, ExportFormat, FaceEdit, MeasurePick, Measurement, ModelResult, PullEdit, ReferenceRepair, TransformEdit, RendererCommand, SavedStepEdit, ShapeEdit, StackEdit, JoinEdit, Fit, FittedStyle, ModelImport, CopiedParts, LineUpEdit, SwitchFit } from '@/shared/engine-protocol'

import type { SketchDraftEdit, SketchSolidEdit, SketchSolution } from '@/shared/sketch'
import { combine, partsReceived, type PartDisplay } from '@/shared/display'

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void }

let port: MessagePort | null = null
let seq = 0
const pending = new Map<number, Pending>()
let checkpoint: Checkpoint | undefined
// The open file's bytes, so a restarted engine can reopen it and replay the edits.
let source: Uint8Array | undefined
const imports = new Map<string, Uint8Array>()
const listeners = new Set<() => void>()

window.addEventListener('message', (e) => {
  if (e.source !== window || e.data !== 'simplecad:engine-port' || !e.ports?.[0]) return
  port?.close()
  for (const p of pending.values()) p.reject(new Error('The geometry engine restarted.'))
  pending.clear()
  const connection = e.ports[0]
  port = connection
  // A restarted engine has sent this window nothing yet.
  held = new Map()
  connection.addEventListener('close', () => {
    if (port !== connection) return
    port = null
    for (const p of pending.values()) p.reject(new Error('The geometry engine restarted.'))
    pending.clear()
  })
  port.onmessage = (ev: MessageEvent<EngineResponse | EngineWarning>) => {
    const m = ev.data
    if ('warning' in m) return warnings.forEach((f) => f(m))
    const p = pending.get(m.id)
    if (!p) return
    pending.delete(m.id)
    if (m.ok) p.resolve(m.result)
    else p.reject(new Error(m.error ?? 'The geometry engine failed'))
  }
  listeners.forEach((f) => f())
})

const warnings = new Set<(warning: EngineWarning) => void>()
export function onEngineWarning(f: (warning: EngineWarning) => void) {
  warnings.add(f)
  return () => { warnings.delete(f) }
}

/** Called each time a new engine port arrives: the first start and every restart. */
export function onEngineConnected(f: () => void) {
  listeners.add(f)
  if (port) f()
  return () => { listeners.delete(f) }
}

function send<T>(req: RendererCommand): Promise<T> {
  const id = ++seq
  return new Promise<T>((resolve, reject) => {
    if (!port) {
      reject(new Error('The geometry engine is reconnecting.'))
      return
    }
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
    try {
      port.postMessage({ ...req, id })
    } catch (error) {
      pending.delete(id)
      reject(error)
    }
  })
}

/** The parts of the last model, by the engine's shape key: the engine sends only those the window lacks. */
let held = new Map<number, PartDisplay>()
/** The revision of the last model the window was sent. */
let latest: number | undefined
function accept(sent: ModelResult): ModelResult {
  let result = sent
  if (sent.parts) {
    const received = partsReceived(sent.parts, held)
    held = received.held
    const { parts: _, ...rest } = sent
    result = { ...rest, shape: combine(received.parts) }
  }
  checkpoint = result.checkpoint
  latest = result.revision
  const retained = new Set(checkpoint.edits.flatMap((step) => 'importId' in step ? [step.importId] : []))
  for (const id of imports.keys()) if (!retained.has(id)) imports.delete(id)
  return result
}

export const openSession = (restore: boolean) => send<ModelResult>(restore && checkpoint
  ? { op: 'restore', checkpoint, data: checkpoint.source.kind === 'file' ? source : undefined,
    imports: [...imports].map(([importId, data]) => ({ importId, data })) }
  : { op: 'model' }).then(accept)
export const openProject = (revision: number, data: Uint8Array, name: string, recovered = false) =>
  send<ModelResult>({ op: 'open', revision, data, name, recovered }).then((result) => {
    source = data
    return accept(result)
  })
export const previewPull = (revision: number, edit: PullEdit) => send<DisplayShape>({ op: 'preview', revision, ...edit })
export const applyPull = (revision: number, edit: PullEdit) => send<ModelResult>({ op: 'apply', revision, ...edit }).then(accept)
export const previewFace = (revision: number, edit: FaceEdit) => send<DisplayShape>({ op: 'previewFace', revision, ...edit })
export const applyFace = (revision: number, edit: FaceEdit) => send<ModelResult>({ op: 'applyFace', revision, ...edit }).then(accept)
export const previewShape = (revision: number, edit: ShapeEdit) => send<DisplayShape>({ op: 'previewShape', revision, ...edit })
export const previewSavedStep = (revision: number, edit: SavedStepEdit) => send<DisplayShape>({ op: 'previewSavedStep', revision, ...edit })
export const editSavedStep = (revision: number, edit: SavedStepEdit) => send<ModelResult>({ op: 'editSavedStep', revision, ...edit }).then(accept)
export const previewTransform = (revision: number, edit: TransformEdit) =>
  send<DisplayShape>({ op: 'previewTransform', revision, ...edit })
export const applyTransform = (revision: number, edit: TransformEdit) =>
  send<ModelResult>({ op: 'applyTransform', revision, ...edit }).then(accept)
export const previewSectionReplace = (revision: number, edit: SectionReplaceEdit) =>
  send<DisplayShape>({ op: 'previewSectionReplace', revision, ...edit })
export const applySectionReplace = (revision: number, edit: SectionReplaceEdit) =>
  send<ModelResult>({ op: 'applySectionReplace', revision, ...edit }).then(accept)
export const previewOrganizer = (revision: number, edit: OrganizerEdit) =>
  send<DisplayShape>({ op: 'previewOrganizer', revision, ...edit })
export const applyOrganizer = (revision: number, edit: OrganizerEdit) =>
  send<ModelResult>({ op: 'applyOrganizer', revision, ...edit }).then(accept)
export const previewArrange = (revision: number, edit: ArrangeEdit) =>
  send<DisplayShape>({ op: 'previewArrange', revision, ...edit })
export const applyArrange = (revision: number, edit: ArrangeEdit) =>
  send<ModelResult>({ op: 'applyArrange', revision, ...edit }).then(accept)
/** After the calibration is saved: later rebuilds use it. */
export const reloadCalibration = () => send<string>({ op: 'calibrate' })
/** The calibration test print, as a STEP of its named pieces, to import. */
export const calibrationModel = () => send<Uint8Array>({ op: 'calibrationModel' })
export const moveBodies = (revision: number, bodies: number[], offset: Vec3) =>
  send<ModelResult>({ op: 'moveBodies', revision, moveBodies: bodies, offset }).then(accept)
export const addThreadGauges = (revision: number) =>
  send<ModelResult>({ op: 'threadGauges', revision, threadGauges: 'P30' }).then(accept)
export const bodyHealth = (revision: number) => send<BodyHealth[]>({ op: 'health', revision })
export const previewConstruction = (revision: number, edit: ConstructionEdit) =>
  send<DisplayShape>({ op: 'previewConstruction', revision, ...edit })
export const applyConstruction = (revision: number, edit: ConstructionEdit) =>
  send<ModelResult>({ op: 'applyConstruction', revision, ...edit }).then(accept)
export const placeOnPlate = (revision: number, plate: PlateEdit['plate']) =>
  send<ModelResult>({ op: 'plate', revision, plate }).then(accept)
export const groupBodies = (revision: number, bodies: number[]) =>
  send<ModelResult>({ op: 'group', revision, group: bodies }).then(accept)
/** Gives parts (display indices) a colour or an opacity, or puts either back (`null`). */
export const setAppearance = (revision: number, edit: AppearanceEdit) =>
  send<ModelResult>({ op: 'appearance', revision, ...edit }).then(accept)
/** Gives a part or group another name. */
export const renameBody = (revision: number, name: string, to: string) =>
  send<ModelResult>({ op: 'rename', revision, rename: name, to }).then(accept)
export const ungroup = (revision: number, name: string) =>
  send<ModelResult>({ op: 'ungroup', revision, ungroup: name }).then(accept)
export const deletePlan = (revision: number, target: DeleteTarget, choice?: DependentChoice) =>
  send<DeletePlan | null>({ op: 'deletePlan', revision, ...target, ...(choice ? { choice } : {}) })
export const remove = (revision: number, target: DeleteTarget, dependents: DependentChoice) =>
  send<ModelResult>('deleteStepId' in target
    ? { op: 'deleteStep', revision, ...target, dependents }
    : { op: 'deleteBodies', revision, ...target, dependents }).then(accept)
export const previewThreadedConnection = (revision: number, edit: ThreadedConnectionEdit) =>
  send<DisplayShape>({ op: 'previewThreadedConnection', revision, ...edit })
export const applyThreadedConnection = (revision: number, edit: ThreadedConnectionEdit) =>
  send<ModelResult>({ op: 'applyThreadedConnection', revision, ...edit }).then(accept)
export const previewClipJoint = (revision: number, edit: ClipJointEdit) =>
  send<DisplayShape>({ op: 'previewClipJoint', revision, ...edit })
export const applyClipJoint = (revision: number, edit: ClipJointEdit) =>
  send<ModelResult>({ op: 'applyClipJoint', revision, ...edit }).then(accept)
export const previewHinge = (revision: number, edit: HingeEdit) =>
  send<DisplayShape>({ op: 'previewHinge', revision, ...edit })
export const applyHinge = (revision: number, edit: HingeEdit) =>
  send<ModelResult>({ op: 'applyHinge', revision, ...edit }).then(accept)
export const previewEdgeFinish = (revision: number, edit: EdgeFinishEdit) =>
  send<DisplayShape>({ op: 'previewEdgeFinish', revision, ...edit })
export const applyEdgeFinish = (revision: number, edit: EdgeFinishEdit) =>
  send<ModelResult>({ op: 'applyEdgeFinish', revision, ...edit }).then(accept)
export const previewBodyOperation = (revision: number, edit: BodyOperationEdit) =>
  send<DisplayShape>({ op: 'previewBodyOperation', revision, ...edit })
export const applyBodyOperation = (revision: number, edit: BodyOperationEdit) =>
  send<ModelResult>({ op: 'applyBodyOperation', revision, ...edit }).then(accept)
export const readSnapPoints = (revision: number, body: number) => send<SnapCandidate[]>({ op: 'snapPoints', revision, body })
export const readClosestPoint = (revision: number, at: { face?: number; edge?: number }, point: Vec3) =>
  send<Vec3>({ op: 'closestPoint', revision, ...at, point })
export const readSketch = (revision: number, sketchId: string) =>
  send<string>({ op: 'readSketch', revision, sketchId })
export const solveSketch = (revision: number, recipe: string) =>
  send<SketchSolution>({ op: 'solveSketch', revision, recipe })
export const applySketchDraft = (revision: number, edit: SketchDraftEdit) =>
  send<ModelResult>({ op: 'applySketchDraft', revision, ...edit }).then(accept)
export const previewSketchSolid = (revision: number, edit: SketchSolidEdit) =>
  send<DisplayShape>({ op: 'previewSketchSolid', revision, ...edit })
export const applySketchSolid = (revision: number, edit: SketchSolidEdit) =>
  send<ModelResult>({ op: 'applySketchSolid', revision, ...edit }).then(accept)
let stackPreviewRunning = false
let nextStackPreview: { run: () => void; cancel: () => void } | undefined

export function cancelQueuedStackPreview() {
  nextStackPreview?.cancel()
  nextStackPreview = undefined
}

export function previewStack(revision: number, edit: StackEdit | JoinEdit): Promise<DisplayShape | undefined> {
  return new Promise((resolve, reject) => {
    const run = () => {
      stackPreviewRunning = true
      void ('join' in edit ? previewJoin(revision, edit) : send<DisplayShape>({ op: 'previewStack', revision, ...edit })).then(resolve, reject).finally(() => {
        stackPreviewRunning = false
        const next = nextStackPreview
        nextStackPreview = undefined
        next?.run()
      })
    }
    if (stackPreviewRunning) {
      cancelQueuedStackPreview()
      nextStackPreview = { run, cancel: () => resolve(undefined) }
    } else {
      run()
    }
  })
}

export const applyStack = (revision: number, edit: StackEdit) => send<ModelResult>({ op: 'applyStack', revision, ...edit }).then(accept)
export const previewLineUp = (revision: number, edit: LineUpEdit) => send<DisplayShape>({ op: 'previewLineUp', revision, ...edit })
export const copyParts = (revision: number, bodies: number[]) => send<CopiedParts>({ op: 'copyParts', revision, bodies })
export const connectFaces = (revision: number, bodies: [number, number], threaded: boolean) =>
  send<[number, number] | null>({ op: 'connectFaces', revision, bodies, threaded })
export const suggestFits = (revision: number, bodies: number[], target: number) => send<Fit[]>({ op: 'suggestFits', revision, bodies, target })
export const previewJoin = (revision: number, edit: JoinEdit) => send<DisplayShape>({ op: 'previewJoin', revision, ...edit })
export const applyJoin = (revision: number, edit: JoinEdit) => send<ModelResult>({ op: 'applyJoin', revision, ...edit }).then(accept)
export const applyLineUp = (revision: number, edit: LineUpEdit) => send<ModelResult>({ op: 'applyLineUp', revision, ...edit }).then(accept)
export const createShape = (revision: number, edit: ShapeEdit) => send<ModelResult>({ op: 'createShape', revision, ...edit }).then(accept)
export const repairInput = (revision: number, edit: ReferenceRepair) => send<ModelResult>({ op: 'repairInput', revision, ...edit }).then(accept)
export const keepLastGood = (revision: number, edit: KeepEdit) => send<ModelResult>({ op: 'keepLastGood', revision, ...edit }).then(accept)
export const importModel = (revision: number, edit: ModelImport) => {
  const importId = crypto.randomUUID()
  return send<ModelResult>({ op: 'importModel', revision, importId, ...edit }).then((result) => {
    imports.set(importId, edit.data)
    return accept(result)
  })
}
export const saveModel = (revision: number) => send<Uint8Array>({ op: 'save', revision })
export const measure = (revision: number, picks: MeasurePick[]) =>
  send<Measurement[]>({ op: 'measure', revision, picks })
/** Each part's exact low and high corner, [x0, y0, z0, x1, y1, z1]. */
export const readExtents = (revision: number, bodies: number[]) =>
  send<(number[] | null)[]>({ op: 'extents', revision, bodies })
/** For tests: the parts' boxes in the model as it stands now. */
export const extentsNow = (bodies: number[]) => latest === undefined ? Promise.resolve([]) : readExtents(latest, bodies)
/** Where Text on face `face` measures from: its centre, then the text's X and Y directions. */
export const readTextFrame = (revision: number, face: number) =>
  send<number[]>({ op: 'textFrame', revision, face }).then((v) => ({ center: v.slice(0, 3) as Vec3, x: v.slice(3, 6) as Vec3, y: v.slice(6, 9) as Vec3 }))
export const readSwitchFit = (revision: number, face: number, slideOnV?: boolean) =>
  send<SwitchFit>({ op: 'switchFit', revision, face, slideOnV })
export const roundFaces = (revision: number, faces: number[]) =>
  send<(boolean | null)[]>({ op: 'roundFaces', revision, faces })
export const fittedKinds = (revision: number, face: number) =>
  send<FittedStyle[]>({ op: 'fittedKinds', revision, face })

export const holeSteps = (revision: number, face: number) =>
  send<HoleWall>({ op: 'holeSteps', revision, face })
/** Whether Texture step `step` made face `face` what it is. */
export const isTextureOf = (revision: number, face: number, step: string) =>
  send<string>({ op: 'textureStep', revision, face, step }).then((answer) => answer === 'yes')
export const exportModel = (revision: number, format: ExportFormat) =>
  send<Uint8Array>({ op: 'export', revision, format })
export const markSaved = (revision: number) => send<ModelResult>({ op: 'saved', revision }).then(accept)
export const showBody = (revision: number, body: number, visible: boolean) =>
  send<ModelResult>({ op: 'show', revision, body, visible }).then(accept)
export const resetModel = (revision: number) => send<ModelResult>({ op: 'reset', revision }).then((result) => {
  source = undefined
  return accept(result)
})
export const stepHistory = (revision: number, op: 'undo' | 'redo') => send<ModelResult>({ op, revision }).then(accept)
/** Replace the engine with a new one, which restores this session: what it holds in memory is let go. */
export const restartEngine = () => send<string>({ op: 'restartEngine' })
/** The isolation drill: the engine only obeys it when started for the drill. */
export const crashEngine = () => send<never>({ op: 'crash' })
