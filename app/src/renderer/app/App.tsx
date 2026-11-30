import { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Ellipsis, Eye, EyeOff, Focus, Folder, Redo2, Search, Trash2, Undo2, Ungroup } from 'lucide-react'
import type { ArrangeEdit, BodyHealth, BodyInfo, ClipJointEdit, ThreadedConnectionEdit, HingeEdit, DisplayShape, ExportFormat, FaceInfo, FaceOperation, HoleSettings, MeasurePick, Measurement, ModelResult, StackEdit, StepInfo, StackSettings, Transform, Vec3, ViewFrame, EngineWarning } from '@/shared/engine-protocol'
import { displayLength, type DisplayUnit, type Theme } from '@/shared/preferences'
import { basePlanes, type SketchPlane, type SketchRecipe, type SketchSolidEdit } from '@/shared/sketch'
import type { OfferedProject } from '@/shared/ipc-types'
import { deleteBodies, applySectionReplace, previewSectionReplace, applyArrange, previewArrange, applyConstruction, bodyHealth, groupBodies, placeOnPlate, reloadCalibration, calibrationModel, addThreadGauges, moveBodies, previewHinge, applyHinge, previewClipJoint, applyClipJoint, previewThreadedConnection, applyThreadedConnection, ungroup, applyBodyOperation, previewBodyOperation, applyEdgeFinish, previewEdgeFinish, roundFaces, applySketchDraft, applySketchSolid, previewSketchSolid, previewShape, readSketch, applyFace, applyPull, applyStack, applyTransform, cancelQueuedStackPreview, createShape, editSavedStep, exportModel, importModel, keepLastGood, markSaved, measure, onEngineConnected, onEngineWarning, restartEngine, openProject, openSession, previewFace, previewPull, previewSavedStep, previewStack, previewTransform, repairInput, resetModel, saveModel, showBody, stepHistory } from '../state/engine'
import { Btn, IconBtn, Menu, MenuContent, MenuItem, MenuTrigger, TooltipProvider, inputCls } from '../ui'
import { Ribbon } from './Ribbon'
import { HistoryList, canEdit, keepLabel } from './HistoryList'
import { SelectionMenu, isMenuKey, type MenuEntry } from './SelectionMenu'
import { ContextBar, barLabel, selectionTools, type BarActions, type BarTool, type SelectionKind } from './ContextBar'
import { BodyOperationPanel, bodyOperationLabels, type BodyOperation } from './BodyOperationPanel'
import { EdgeFinishPanel, type EdgeFinish } from './EdgeFinishPanel'
import { ArrangePanel, type ArrangeRole } from './ArrangePanel'
import { SectionReplacePanel } from './SectionReplacePanel'
import { StepSettingsPanel } from './StepSettingsPanel'
import { PrintCheckPanel } from './PrintCheckPanel'
import { FitPanel } from './FitPanel'
import { HingePanel } from './HingePanel'
import { ClipJointPanel } from './ClipJointPanel'
import { DraftPanel, type DraftInputs } from './DraftPanel'
import { ThreadedConnectionPanel } from './ThreadedConnectionPanel'
import { NUDGE_STEP, worldAxes } from './nudge'
import { healthChecks, printChecks } from './printability'
import { ConstructionPanel, constructionLabels, needs, type AxisFrom, type Construction } from './ConstructionPanel'
import { Viewport, snapped, type ModelHandle } from '../viewport/Viewport'
import type { TransformView } from '../viewport/transform'
import { TitleBar } from './TitleBar'
import { CommandSearch } from './CommandSearch'
import { ShapePanel } from './ShapePanel'
import { SketchEditor } from './SketchEditor'
import { profileOperations, SketchSolidPanel } from './SketchSolidPanel'
import { defaultHoleSettings, defaultThreadSettings, HolePanel, ThreadPanel } from './HolePanel'
import { MeasurePanel, type MeasureKind } from './MeasurePanel'
import { MatchingPartPanel } from './MatchingPartPanel'
import { PreferencesDialog } from './PreferencesDialog'
import { usePreferences } from './preferences'
import { TransformPanel } from './TransformPanel'
import { defaultTextSettings, TextPanel } from './TextPanel'
import { defaultOffsetPlane, defaultResize, defaultShell, defaultVent, OffsetPlanePanel, ResizePanel, ShellPanel, VentPanel } from './OffsetPlanePanel'
import { defaultTextureSettings, TexturePanel } from './TexturePanel'
import { commands, matchesShortcut, type CommandActions, type CommandId } from './commands'

function useTheme(chosen: Theme) {
  const [query] = useState(() => window.matchMedia('(prefers-color-scheme: dark)'))
  const [system, setSystem] = useState(query.matches)
  useEffect(() => {
    const update = () => setSystem(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [query])
  const dark = chosen === 'system' ? system : chosen === 'dark'
  useEffect(() => { document.documentElement.classList.toggle('dark', dark) }, [dark])
  return dark
}

const labels = [['Left', 'Right'], ['Front', 'Back'], ['Bottom', 'Top']]
/** The tools that change the chosen part: refused while the step it waits on has lost an input. */
const changesBody: CommandId[] = ['move', 'rotate', 'scale', 'mirror', 'rectangularPattern', 'circularPattern', 'combine', 'split',
  'sectionReplace', 'shell', 'draft', 'vent', 'fillet', 'chamfer', 'hinge', 'clipJoint', 'threadedConnection', 'pushPull', 'hole',
  'thread', 'matchingPart', 'text', 'faceTexture', 'stack', 'arrange']
const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, useGrouping: false })
const defaultStack: StackSettings = {
  operation: 'stack', offset: 0, rotation: 0, flip: false, horizontal: 'center', vertical: 'center',
  horizontalGap: 0, verticalGap: 0
}

function sketchPlane(face: FaceInfo | undefined, point?: Vec3): SketchPlane | undefined {
  if (!face?.planar) return
  const normal = face.normal
  const candidate: Vec3 = Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const alignment = candidate.reduce((sum, component, i) => sum + component * normal[i], 0)
  const projected = candidate.map((component, i) => component - alignment * normal[i])
  const length = Math.hypot(...projected)
  return { origin: point ?? face.center, normal, x_axis: projected.map((component) => component / length) as Vec3 }
}

type ProfileTool = SketchSolidEdit['sketchSolid']['kind']

function faceLabel(face: FaceInfo, bodies: BodyInfo[], unit: DisplayUnit) {
  const axis = face.normal.findIndex((n) => Math.abs(n) > 0.9999)
  const side = !face.planar ? 'Curved' : axis < 0 ? 'Slanted' : labels[axis][Number(face.normal[axis] > 0)]
  const several = bodies.filter((b) => b.visible && !b.empty).length > 1
  return `${several ? `${bodies[face.body].name} · ` : ''}${side} · ${format.format(displayLength(face.area, unit, 2))} ${unit}²`
}

function pickKey(pick: MeasurePick) {
  return pick.kind === 'body' ? `body:${pick.body}` : pick.kind === 'face' ? `face:${pick.face}` :
    pick.kind === 'edge' ? `edge:${pick.edge}` : `vertex:${pick.body}:${pick.point.map((v) => v.toFixed(4))}`
}

function StackOptions({ settings, onChange }: { settings: StackSettings; onChange: (next: StackSettings) => void }) {
  const number = (key: 'offset' | 'rotation' | 'horizontalGap' | 'verticalGap', label: string) => (
    <label className="grid min-w-0 gap-1">{label}
      <input type="number" step="any" className={`${inputCls} w-full`} value={settings[key]}
        onChange={(e) => onChange({ ...settings, [key]: Number(e.target.value) })} />
    </label>
  )
  return <>
    <label className="grid gap-1">Placement
      <select className={inputCls} value={settings.operation}
        onChange={(e) => onChange({ ...settings, operation: e.target.value as StackSettings['operation'] })}>
        <option value="stack">Stack</option><option value="center">Center</option><option value="concentric">Concentric</option>
      </select>
    </label>
    {settings.operation !== 'concentric' && <div className="grid grid-cols-2 gap-2">
      <label className="grid gap-1">Horizontal
        <select className={inputCls} value={settings.horizontal}
          onChange={(e) => onChange({ ...settings, horizontal: e.target.value as StackSettings['horizontal'] })}>
          <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
        </select>
      </label>
      <label className="grid gap-1">Vertical
        <select className={inputCls} value={settings.vertical}
          onChange={(e) => onChange({ ...settings, vertical: e.target.value as StackSettings['vertical'] })}>
          <option value="bottom">Bottom</option><option value="center">Center</option><option value="top">Top</option>
        </select>
      </label>
      {number('horizontalGap', 'Horizontal gap')}
      {number('verticalGap', 'Vertical gap')}
    </div>}
    <div className="grid grid-cols-2 gap-2">{number('offset', 'Offset (mm)')}{number('rotation', 'Rotation (°)')}</div>
    <label className="flex items-center gap-2"><input type="checkbox" checked={settings.flip}
      onChange={(e) => onChange({ ...settings, flip: e.target.checked })} />Flip</label>
  </>
}

/** Two measured points: how far apart, and along each axis, as 0.2.0's point-to-point Measure reported. */
function pointReadings(points: Vec3[]): Measurement[] {
  if (points.length < 2) return []
  const [a, b] = points
  const d = [0, 1, 2].map((i) => Math.abs(b[i] - a[i]))
  return [{ label: 'Distance', values: [Math.hypot(...d)], unit: 'mm' },
    ...d.map((value, i) => ({ label: `Δ${'XYZ'[i]}`, values: [value], unit: 'mm' }))]
}

export function App() {
  const { preferences, apply: applyPreferences, loaded: preferencesLoaded } = usePreferences()
  const unit = preferences.displayUnit
  const dark = useTheme(preferences.theme)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const toggle = () => applyPreferences({ ...preferences, theme: dark ? 'light' : 'dark' })
  const [model, setModel] = useState<ModelResult>()
  const [fileName, setFileName] = useState('Untitled')
  const [preview, setPreview] = useState<DisplayShape>()
  const [selected, setSelected] = useState<number>()
  const [holePosition, setHolePosition] = useState<Vec3>()
  const [stack, setStack] = useState(false)
  const [measureKind, setMeasureKind] = useState<MeasureKind>()
  /** 0.2.0's point-to-point Measure: the snapped points clicked (a third click starts again). */
  const [measurePoints, setMeasurePoints] = useState<Vec3[]>([])
  const [measurePicks, setMeasurePicks] = useState<MeasurePick[]>([])
  const [measurements, setMeasurements] = useState<Measurement[]>([])
  const [measuring, setMeasuring] = useState(false)
  const [sketchEditor, setSketchEditor] = useState<{ id: string; creating: boolean; recipe: SketchRecipe; facePlane?: SketchPlane }>()
  const [sketchTool, setSketchTool] = useState<ProfileTool>()
  const [matchingPart, setMatchingPart] = useState(false)
  const [shapePanel, setShapePanel] = useState(false)
  const [editingShape, setEditingShape] = useState<string>()
  const [transformKind, setTransformKind] = useState<Transform['kind']>()
  /** A body operation's panel; a Combine opened from the bar starts with its tools and operation. */
  const [bodyTool, setBodyTool] = useState<{ kind: BodyOperation; editing?: string; tools?: number[]; operation?: string }>()
  const [edgeTool, setEdgeTool] = useState<{ kind: EdgeFinish; editing?: string }>()
  const [edgePicks, setEdgePicks] = useState<number[]>([])
  /** The Hinge tool: open or not, its picked edge on the fixed part, and the part that swings. */
  const [hinge, setHinge] = useState(false)
  const [hingeEdge, setHingeEdge] = useState<number>()
  const [hingeSwing, setHingeSwing] = useState<number>()
  /** The Clip Joint tool: open or not, its two picked faces, and the printer's clearance for each fit. */
  const [clip, setClip] = useState(false)
  // Draft: the faces to taper, all of one body; undefined while the tool is closed.
  const [draftPicks, setDraftPicks] = useState<number[]>()
  const [clipPicks, setClipPicks] = useState<number[]>([])
  const [clipFits, setClipFits] = useState<Record<string, number>>()
  /** The Threaded connection tool: open or not, and its two picked round faces. */
  const [threadPair, setThreadPair] = useState(false)
  const [threadPicks, setThreadPicks] = useState<number[]>([])
  /** Arrange's bodies, taken as it opens (or the saved step History is editing), and a face pattern's picks: the
   * target face or the build plate, a face for bodies to stand on (by body), edges to keep the margin from, and how
   * far the pattern was dragged. `repicked`: which saved picks an edit makes again. */
  const [arrange, setArrange] = useState<{
    bodies: number[]; editing?: string; role?: ArrangeRole; target?: number; targetName?: string; plate: boolean
    /** A Grid opened from the selection bar, waiting for the face (or the plate) it goes on. */
    pattern?: 'grid'
    contacts: Record<number, number>; edges: number[]; move: Vec3; repicked: { target?: true; contacts?: true; edges?: true }
  }>()
  /** Section Replace: its picks (the replacement's face, then the target's), or the saved step History is editing. */
  const [section, setSection] = useState<{ editing?: string }>()
  /** A saved Move, Rotate, Pull or placement whose settings History is editing. */
  const [editingMove, setEditingMove] = useState<string>()
  const [sectionPicks, setSectionPicks] = useState<number[]>([])
  const [construction, setConstruction] = useState<{ kind: Construction; editing?: string; axisFrom: AxisFrom }>()
  const [constructPicks, setConstructPicks] = useState<{ faces: number[]; edges: number[]; points: Vec3[] }>({ faces: [], edges: [], points: [] })
  /** Bodies chosen in the view or the Bodies list (Shift, Ctrl or Cmd adds), e.g. to group them. */
  const [chosenBodies, setChosenBodies] = useState<number[]>([])
  /** The faces clicked to choose them, in order: a two-face tool (Clip Joint) starts from them. */
  const [pickedFaces, setPickedFaces] = useState<number[]>([])
  /** An edge clicked in the view (display edge index), and where: it carries a handle that rounds it. */
  /** Clicked edges (Shift adds), and where the last was clicked: the round or bevel handle goes there. */
  const [selectedEdge, setSelectedEdge] = useState<{ edges: number[]; point: Vec3 }>()
  /** The edge bar's finish and typed size. */
  const [edgeFinish, setEdgeFinish] = useState<{ kind: 'fillet' | 'chamfer'; size: string }>({ kind: 'fillet', size: '' })
  /** Split's plane: across which axis, and its offset from the part's middle (mm), dragged in the view or typed. */
  const [split, setSplit] = useState<{ axis: 'x' | 'y' | 'z'; position: string }>({ axis: 'z', position: '0' })
  const splitFrom = useRef<number>(undefined)
  const [transformBody, setTransformBody] = useState<number>()
  const [transformSnap, setTransformSnap] = useState(0)
  const [transformPivot, setTransformPivot] = useState<Vec3>()
  const [faceTool, setFaceTool] = useState<FaceOperation['faceOperation']>()
  const [editingFace, setEditingFace] = useState<string>()
  const [repairing, setRepairing] = useState<string>()
  /** The right-click menu: what was clicked, and where. */
  const [menu, setMenu] = useState<{ x: number; y: number } & ({ face: number } | { body: number } | { step: string } | { view: true })>()
  const [repairBody, setRepairBody] = useState<number>()
  /** Replacements for a Combine's other lost tools, by the lost object's ID. */
  const [moreRepair, setMoreRepair] = useState<Record<string, number>>({})
  const [target, setTarget] = useState<number>()
  const [targetView, setTargetView] = useState<ViewFrame>()
  const readViewFrame = useRef<() => ViewFrame>(undefined)
  const [stackSettings, setStackSettings] = useState(defaultStack)
  const [stackPrepared, setStackPrepared] = useState<{ edit: StackEdit; revision: number }>()
  const [distance, setDistance] = useState('')
  const [showEdges, setShowEdges] = useState(true)
  const [frame, setFrame] = useState(0)
  const [connections, setConnections] = useState(0)
  const [error, setError] = useState('')
  /** A passing word on what just happened outside the model, such as the slicer it was sent to. */
  const [notice, setNotice] = useState('')
  /** What the engine says puts the session's work at risk, by kind; a dismissed one stays away until said again. */
  const [warnings, setWarnings] = useState<Partial<Record<EngineWarning['warning'], string>>>({})
  useEffect(() => onEngineWarning(({ warning, message }) => setWarnings((now) => ({ ...now, [warning]: message }))), [])
  const [printCheck, setPrintCheck] = useState(false)
  /** An arrow-key nudge of bodies in progress; a face's lives in `distance`. */
  const [nudge, setNudge] = useState<{ bodies: number[]; offset: Vec3 }>()
  const [nudgeCommit, setNudgeCommit] = useState(0)
  const faceNudge = useRef(false)
  const nudgeAxes = useRef<[Vec3, Vec3, Vec3]>(undefined)
  const nudgeKeys = useRef(new Set<string>())
  const nudgeTimer = useRef(0)
  const [fitPanel, setFitPanel] = useState(false)
  /** The engine's half of the print check, for the shown model. */
  const [health, setHealth] = useState<BodyHealth[]>()
  const [viewportError, setViewportError] = useState('')
  const [busy, setBusy] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [projectRequested, setProjectRequested] = useState(true)
  /** How long ago a crashed session left unsaved work, while that is on offer. */
  const [recovery, setRecovery] = useState<string>()
  /** Set once the close is allowed, so the unsaved-work guard lets it through. */
  const closing = useRef(false)
  const busyRef = useRef(false)
  const historyList = useRef<HTMLOListElement>(null)
  const distanceField = useRef<HTMLInputElement>(null)
  const connection = useRef(0)
  const repairStep = model?.steps.find((step) => step.id === repairing && !step.undone)
  const missingInput = repairStep?.missingInput
  const moreMissing = repairStep?.moreMissing ?? []
  const faceStep = model?.steps.find((step) => step.id === editingFace && !step.undone)
  const shapeStep = model?.steps.find((step) => step.id === editingShape && !step.undone)
  const savedShape = shapeStep?.shapeSettings ? { kind: shapeStep.kind, name: shapeStep.name, values: shapeStep.shapeSettings } : undefined

  const updateBusy = (active: boolean) => {
    busyRef.current = active
    setBusy(active)
  }
  const closeMeasure = () => {
    setMeasureKind(undefined)
    setMeasurePoints([])
    setMeasurePicks([])
    setMeasurements([])
    setMeasuring(false)
  }
  const pickMeasure = (pick: MeasurePick) => {
    const key = pickKey(pick)
    setMeasurePicks((items) => items.some((entry) => pickKey(entry) === key)
      ? items.filter((entry) => pickKey(entry) !== key) : [...items, pick])
    setError('')
  }
  const select = (face?: number, position?: Vec3) => {
    setSelectedEdge(undefined)
    setSelected(face)
    setHolePosition(position)
    setPreview(undefined)
    setDistance('')
    setError('')
    if (face === undefined) {
      setChosenBodies([])
      setPickedFaces([])
      cancelPlacement()
      closeMeasure()
      setTransformKind(undefined)
      setBodyTool(undefined)
      setEdgeTool(undefined)
      setConstruction(undefined)
      setArrange(undefined)
      setSection(undefined)
      setEditingMove(undefined)
      setShapePanel(false)
      setSketchEditor(undefined)
      setSketchTool(undefined)
      setMatchingPart(false)
      setEditingShape(undefined)
      setFaceTool(undefined)
      setEditingFace(undefined)
      setRepairing(undefined)
    }
  }
  const cancelPlacement = () => {
    setStack(false)
    setTarget(undefined)
    setTargetView(undefined)
    setStackPrepared(undefined)
    setPreview(undefined)
    cancelQueuedStackPreview()
  }
  const pickTarget = (face?: number) => {
    setPreview(undefined)
    setTarget(face)
    setTargetView(face === undefined ? undefined : readViewFrame.current?.())
  }

  useEffect(() => onEngineConnected(() => {
    // A new engine says again what still holds.
    setWarnings({})
    const generation = ++connection.current
    setConnections(generation)
    updateBusy(true)
    setPreview(undefined)
    setSelected(undefined)
    setHolePosition(undefined)
    setDistance('')
    cancelPlacement()
    closeMeasure()
    setTransformKind(undefined)
    setBodyTool(undefined)
    setEdgeTool(undefined)
    setConstruction(undefined)
    setArrange(undefined)
    setSection(undefined)
    setShapePanel(false)
    setEditingShape(undefined)
    setFaceTool(undefined)
    setEditingFace(undefined)
    setRepairing(undefined)
    setError('')
    void openSession(generation > 1).then(
      (next) => {
        if (connection.current !== generation) return
        setModel(next)
        updateBusy(false)
      },
      (failure: Error) => {
        if (connection.current !== generation) return
        setError(failure.message)
        updateBusy(false)
      }
    )
  }), [])

  const value = distance === '' ? NaN : Number(distance)
  const revision = model?.revision
  const placement = useMemo<StackEdit | undefined>(() =>
    stack && selected !== undefined && target !== undefined
      ? { moving: selected, target, settings: { ...stackSettings, view: targetView } }
      : undefined,
  [stack, selected, target, stackSettings, targetView])
  useEffect(() => {
    if (stack || shapePanel || faceTool || transformKind || bodyTool || edgeTool || hinge || clip || threadPair || construction || arrange || section || measureKind || sketchTool || matchingPart) return
    setPreview(undefined)
    if (busy || selected === undefined || revision === undefined || !Number.isFinite(value) || value === 0) return
    let active = true
    const timer = window.setTimeout(() => {
      // A round face is pushed along its radius; a flat one along its normal.
      const round = !model?.shape.faces[selected]?.planar
      void (round
        ? previewFace(revision, { face: selected, faceOperation: 'resize_round', settings: { delta: String(value) } })
        : previewPull(revision, { face: selected, distance: value })).then(
        (next) => { if (active && !busyRef.current) setPreview(next) },
        () => { if (active) setPreview(undefined) }
      )
    }, 48)
    return () => { active = false; window.clearTimeout(timer) }
  }, [busy, selected, revision, value, stack, shapePanel, faceTool, transformKind, bodyTool, edgeTool, hinge, clip, threadPair, construction, arrange, section, measureKind, sketchTool, matchingPart])
  // The edge bar's typed size previews as the pull distance does; Enter or its button applies.
  const edgeSize = Number(edgeFinish.size)
  useEffect(() => {
    if (!selectedEdge) return
    setPreview(undefined)
    if (busy || revision === undefined || !(edgeSize > 0)) return
    let active = true
    const edit = { edgeFinish: edgeFinish.kind, edges: selectedEdge.edges, value: `${edgeSize} mm` }
    const timer = window.setTimeout(() => {
      void previewEdgeFinish(revision, edit).then(
        (next) => { if (active && !busyRef.current) setPreview(next) },
        () => { if (active) setPreview(undefined) }
      )
    }, 48)
    return () => { active = false; window.clearTimeout(timer) }
  }, [busy, selectedEdge, revision, edgeSize, edgeFinish.kind])
  const applyEdge = () => {
    if (!selectedEdge || revision === undefined || !(edgeSize > 0)) return
    const edit = { edgeFinish: edgeFinish.kind, edges: selectedEdge.edges, value: `${edgeSize} mm` }
    mutate(() => applyEdgeFinish(revision, edit))
  }

  useEffect(() => {
    if (!stack) return
    setStackPrepared(undefined)
    if (!placement || busy || revision === undefined) return
    setError('')
    let active = true
    const timer = window.setTimeout(() => {
      void previewStack(revision, placement).then((next) => {
        if (!active || !next) return
        setPreview(next)
        setStackPrepared({ edit: placement, revision })
      }, (failure: Error) => {
        if (!active) return
        setPreview(undefined)
        setError(failure.message)
      })
    }, 48)
    return () => { active = false; window.clearTimeout(timer); cancelQueuedStackPreview() }
  }, [stack, placement, busy, revision])

  useEffect(() => {
    setHealth(undefined)
    if (!printCheck || revision === undefined) return
    let active = true
    void bodyHealth(revision).then((bodies) => { if (active) setHealth(bodies) }, (failure: Error) => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [printCheck, revision])

  useEffect(() => {
    if (!measureKind || revision === undefined || !measurePicks.length) {
      setMeasurements([])
      setMeasuring(false)
      return
    }
    let active = true
    setMeasuring(true)
    void measure(revision, measurePicks).then((values) => {
      if (active) setMeasurements(values)
    }, (failure: Error) => {
      if (active) {
        setMeasurements([])
        setError(failure.message)
      }
    }).finally(() => { if (active) setMeasuring(false) })
    return () => { active = false }
  }, [measureKind, measurePicks, revision])

  /** Run a change; `keep` names the chosen parts to keep chosen after it (a drag keeps its parts, as in 0.2.0). */
  const mutate = (run: () => Promise<ModelResult | undefined>, reframe = false, keep?: number[]) => {
    if (busyRef.current) return
    const kept = keep?.map((body) => model?.bodies[body]?.name)
    // A preview still building is of the model before this change.
    live.current.token++
    live.current.next = undefined
    const generation = connection.current
    updateBusy(true)
    setError('')
    setNotice('')
    void run().then(
      (next) => {
        if (!next || connection.current !== generation) return
        setModel(next)
        select()
        if (kept) setChosenBodies(kept.flatMap((name) => { const index = next.bodies.findIndex((body) => body.name === name); return index >= 0 ? [index] : [] }))
        if (reframe) setFrame((n) => n + 1)
      },
      (failure: Error) => { if (connection.current === generation) setError(failure.message) }
    ).finally(() => { if (connection.current === generation) updateBusy(false) })
  }

  const savedFaceRequest = (operation: FaceOperation) => {
    if (!faceStep?.faceSettings) return
    const defaults = {
      text: defaultTextSettings, face_texture: defaultTextureSettings, hole: defaultHoleSettings, thread: defaultThreadSettings,
      offset_plane: defaultOffsetPlane, shell: defaultShell, resize_round: defaultResize, vent_cut: defaultVent,
      matching_thread: { designation: '', clearance: 'normal', form: 'printed', left_hand: 'false', resize: 'false' }
    }[operation.faceOperation]
    const original: Record<string, string> = { ...defaults, ...faceStep.faceSettings }
    const changes = Object.fromEntries(Object.entries(operation.settings).filter(([key, value]) => original[key] !== value))
    return { editStepId: faceStep.id, changes }
  }

  const clearPreview = () => { live.current.token++; live.current.next = undefined; setPreview(undefined); setError('') }
  /** A tool's setting changed: its last exact preview stays shown until the next one (live) replaces it. */
  const keepPreview = () => setError('')
  /** Live previews: one builds at a time and the newest wanted runs next, so none queue up in the engine; the last
   * exact one stays shown while the next builds, and one made stale by a newer request or a change is dropped. */
  const live = useRef<{ running: boolean; token: number; next?: () => Promise<DisplayShape> }>({ running: false, token: 0 })
  const livePreview = (run: () => Promise<DisplayShape>) => {
    const state = live.current
    state.token++
    state.next = run
    if (state.running) return
    const generation = connection.current
    state.running = true
    void (async () => {
      while (state.next && connection.current === generation) {
        const job = state.next
        state.next = undefined
        const token = state.token
        try {
          const shape = await job()
          if (token === state.token && connection.current === generation) { setPreview(shape); setError('') }
        } catch (failure) {
          if (token === state.token && connection.current === generation) setError((failure as Error).message)
        }
      }
      state.running = false
    })()
  }


  const showFacePreview = (operation: FaceOperation) => {
    if (revision === undefined) return
    const saved = savedFaceRequest(operation)
    if (saved) {
      if (Object.keys(saved.changes).length) livePreview(() => previewSavedStep(revision, saved))
    } else if (selected !== undefined) {
      livePreview(() => previewFace(revision, { face: selected, ...operation }))
    }
  }

  const commitFace = (operation: FaceOperation) => {
    if (revision === undefined) return
    const saved = savedFaceRequest(operation)
    if (saved) {
      mutate(() => editSavedStep(revision, saved))
    } else if (selected !== undefined) {
      mutate(() => applyFace(revision, { face: selected, ...operation }))
    }
  }

  const cancelFaceTool = () => { setFaceTool(undefined); setEditingFace(undefined); clearPreview() }
  const cancelShapePanel = () => { setShapePanel(false); setEditingShape(undefined); clearPreview() }
  const cancelTransform = () => { setTransformKind(undefined); clearPreview() }
  const closeBodyTool = () => { setBodyTool(undefined); clearPreview() }
  const measuredEdges = useMemo(() => measurePicks.flatMap((pick) => pick.kind === 'edge' ? [pick.edge] : []), [measurePicks])
  const hingeEdges = useMemo(() => hingeEdge === undefined ? [] : [hingeEdge], [hingeEdge])
  const closeEdgeTool = () => { setEdgeTool(undefined); setEdgePicks([]); clearPreview() }
  const closeHinge = () => { setHinge(false); setHingeEdge(undefined); setHingeSwing(undefined); clearPreview() }
  const closeClip = () => { setClip(false); setClipPicks([]); clearPreview() }
  const closeDraft = () => { setDraftPicks(undefined); clearPreview() }
  /** Toggle a face to taper; a face of another body starts a new pick, since one draft tapers one body. */
  const pickDraftFace = (face: number) => {
    const body = model?.shape.faces[face]?.body
    if (body === undefined) return
    setSelected(face)
    clearPreview()
    setDraftPicks((picks = []) => picks.includes(face) ? picks.filter((pick) => pick !== face)
      : picks.length && model?.shape.faces[picks[0]]?.body !== body ? [face] : [...picks, face])
  }
  const closeThreadPair = () => { setThreadPair(false); setThreadPicks([]); clearPreview() }
  const pickThreadFace = (face: number) => {
    if (threadPicks.length >= 2 || threadPicks.includes(face)) return
    setSelected(face)
    clearPreview()
    setThreadPicks((picks) => [...picks, face])
  }
  /** Clip Joint takes two faces: the first part's, then the face it meets on another part. */
  const pickClipFace = (face: number) => {
    if (clipPicks.length >= 2 || clipPicks.includes(face)) return
    setSelected(face)
    clearPreview()
    setClipPicks((picks) => [...picks, face])
  }
  /** The body a display edge belongs to. */
  const edgeBody = (edge: number) => model?.shape.ranges.find((range) => edge >= range.edges[0] && edge < range.edges[1])?.body
  /** Toggle an edge; an edge of another body starts a new pick, since one finish rounds one body. */
  const pickEdge = (edge: number) => {
    clearPreview()
    setEdgePicks((picks) => picks.includes(edge) ? picks.filter((pick) => pick !== edge)
      : picks.length && edgeBody(picks[0]) !== edgeBody(edge) ? [edge] : [...picks, edge])
  }
  /** The Hinge tool's edge: on the fixed part, so the part that swings is another one. */
  const pickHingeEdge = (edge: number) => {
    clearPreview()
    setHingeEdge(edge)
    const fixed = edgeBody(edge)
    if (hingeSwing === undefined || hingeSwing === fixed) {
      setHingeSwing(model?.bodies.findIndex((body, index) => index !== fixed && body.visible && !body.empty))
    }
  }
  /** In Measure, an edge itself, or the corner at the end of it nearest the click. */
  /** The end of a display edge nearest a picked point: how a corner is picked. */
  const nearestEnd = (edge: number, point: Vec3) => {
    const shape = model!.shape
    const ends = [shape.edgeStart[edge], shape.edgeStart[edge + 1] - 1].map((p) =>
      [0, 1, 2].map((axis) => shape.edgePoints[p * 3 + axis]) as Vec3)
    const distance = (end: Vec3) => end.reduce((sum, value, axis) => sum + (value - point[axis]) ** 2, 0)
    return distance(ends[0]) <= distance(ends[1]) ? ends[0] : ends[1]
  }
  const pickMeasureEdge = (edge: number, point: Vec3) => {
    const body = edgeBody(edge)
    if (!model || body === undefined) return
    if (measureKind === 'edge') return pickMeasure({ kind: 'edge', edge })
    pickMeasure({ kind: 'vertex', body, point: nearestEnd(edge, point) })
  }
  const need = construction && !construction.editing ? needs(construction.kind, construction.axisFrom) : undefined
  /** A construction tool picks its faces first, then its edges or corners. */
  const constructionPhase = need && (constructPicks.faces.length < need.faces ? 'faces'
    : constructPicks.edges.length < need.edges ? 'edges' : constructPicks.points.length < need.points ? 'points' : undefined)
  const openConstruction = (kind: Construction) => {
    select()
    setConstructPicks({ faces: [], edges: [], points: [] })
    setConstruction({ kind, axisFrom: 'edge' })
  }
  /** Arrange; from the selection bar, as 0.2.0's, a Grid that waits for the face (or the plate) to go on. */
  const openArrange = (fromBar = false) => {
    const shown = model?.bodies.flatMap((body, index) => body.visible && !body.empty ? [index] : []) ?? []
    const bodies = chosenBodies.length >= 2 ? chosenBodies : shown
    select()
    setArrange({ bodies, plate: false, contacts: {}, edges: [], move: [0, 0, 0], repicked: {},
      ...(fromBar ? { pattern: 'grid' as const, role: 'target' as const } : {}) })
  }
  /** Lay the arrangement out on the build plate (or not); a click on empty space while it waits for a face does too. */
  const arrangeOnPlate = (plate: boolean) => {
    clearPreview()
    setArrange((tool) => tool && { ...tool, plate, role: undefined, target: undefined, targetName: undefined, edges: [],
      repicked: { ...tool.repicked, target: true, edges: true } })
  }
  const arrangeRole = (role?: ArrangeRole) => {
    // Picks are of the model as it is, not of a preview.
    clearPreview()
    setArrange((tool) => tool && { ...tool, role })
  }
  const pickArrangeFace = (face: number) => {
    if (!arrange || !model) return
    const info = model.shape.faces[face]
    if (!info) return
    if (arrange.role === 'target') {
      if (arrange.bodies.includes(info.body)) {
        setError("That face is on one of the objects being arranged. Pick another object's face.")
        return
      }
      setError('')
      setSelected(face)
      setArrange({ ...arrange, role: undefined, target: face, targetName: faceLabel(info, model.bodies, unit), plate: false, edges: [],
        repicked: { ...arrange.repicked, target: true, edges: true } })
    } else if (arrange.role === 'contact') {
      if (!arrange.bodies.includes(info.body) || !info.planar) {
        setError('Click a flat face on one of the objects being arranged.')
        return
      }
      setError('')
      setSelected(face)
      const kept = arrange.repicked.contacts ? arrange.contacts : {}
      setArrange({ ...arrange, contacts: { ...kept, [info.body]: face }, repicked: { ...arrange.repicked, contacts: true } })
    }
  }
  const pickArrangeEdge = (edge: number) => {
    if (!arrange || arrange.target === undefined || edgeBody(edge) !== model?.shape.faces[arrange.target]?.body) {
      setError('Only edges of the target face can bound it.')
      return
    }
    setError('')
    const kept = arrange.repicked.edges ? arrange.edges : []
    setArrange({ ...arrange, edges: kept.includes(edge) ? kept.filter((e) => e !== edge) : [...kept, edge],
      repicked: { ...arrange.repicked, edges: true } })
  }
  /** What Arrange asks for: a row of the bodies, or a face pattern with the picks made (an edit sends only those made again). */
  const arrangeRequest = (inputs: ArrangeEdit['inputs']): ArrangeEdit => {
    const tool = arrange!
    if ('mode' in inputs) return { arrange: tool.bodies, inputs }
    const editing = tool.editing
    const request: ArrangeEdit = { arrange: editing ? [] : tool.bodies, inputs, ...(editing ? { editing } : {}) }
    if (tool.plate) request.target = 'plate'
    else if (tool.target !== undefined && (!editing || tool.repicked.target)) request.target = tool.target
    if (!editing || tool.repicked.contacts) request.contacts = Object.values(tool.contacts)
    if (!editing || tool.repicked.edges) request.edges = tool.edges
    return request
  }
  const closeArrange = () => { setArrange(undefined); clearPreview() }
  const closeSection = () => { setSection(undefined); setSectionPicks([]); clearPreview() }
  /** Section Replace takes two faces in order: the replacement's, then the target's. */
  const pickSectionFace = (face: number) => {
    if (sectionPicks.length >= 2 || sectionPicks.includes(face)) return
    setSelected(face)
    clearPreview()
    setSectionPicks((picks) => [...picks, face])
  }
  const closeConstruction = () => { setConstruction(undefined); setConstructPicks({ faces: [], edges: [], points: [] }); clearPreview() }
  const pickConstructionEdge = (edge: number, point: Vec3) => setConstructPicks((picks) => constructionPhase === 'edges'
    ? { ...picks, edges: [...picks.edges, edge] } : { ...picks, points: [...picks.points, nearestEnd(edge, point)] })
  /** Every real edge of the picked body, or of the only visible one. */
  const pickAllEdges = () => {
    const visible = model?.bodies.flatMap((body, index) => body.visible && !body.empty ? [index] : []) ?? []
    const body = edgePicks.length ? edgeBody(edgePicks[0]) : visible.length === 1 ? visible[0] : undefined
    const range = model?.shape.ranges.find((entry) => entry.body === body)
    if (!range || !model) return
    const { edgeStart } = model.shape
    const all: number[] = []
    for (let edge = range.edges[0]; edge < range.edges[1]; edge++) if (edgeStart[edge + 1] - edgeStart[edge] > 1) all.push(edge)
    setEdgePicks(all)
  }

  const pull = (amount: number) => {
    if (stack || shapePanel || faceTool || transformKind || measureKind || missingInput || revision === undefined || selected === undefined || !Number.isFinite(amount) || amount === 0) return
    if (!model?.shape.faces[selected]?.planar) {
      mutate(() => applyFace(revision, { face: selected, faceOperation: 'resize_round', settings: { delta: String(amount) } }))
      return
    }
    mutate(() => applyPull(revision, { face: selected, distance: amount }))
  }
  const dirty = !!model && model.unsaved
  // The newest steps are the ones being worked on: keep them in view.
  const stepCount = model?.steps.length
  useEffect(() => {
    const list = historyList.current
    if (list) list.scrollTop = list.scrollHeight
  }, [stepCount])
  useEffect(() => {
    if (!dirty) return
    const guard = (event: BeforeUnloadEvent) => {
      if (closing.current) return
      event.preventDefault()
      event.returnValue = false
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty])
  const start = () => {
    if (revision === undefined) return
    mutate(async () => {
      if (dirty && !await window.simplecad.confirmDiscard()) return
      // Save must not write the new model over the file open until now.
      await window.simplecad.newFile()
      const next = await resetModel(revision)
      setFileName('Untitled')
      return next
    }, true)
  }

  const open = () => {
    if (revision === undefined) return
    mutate(async () => {
      if (dirty && !await window.simplecad.confirmDiscard()) return
      const file = await window.simplecad.openProject()
      return file ? finishOpen(revision, file) : undefined
    }, true)
  }
  const finishOpen = async (revision: number, file: OfferedProject) => {
    const next = await openProject(revision, file.data, file.name)
    await window.simplecad.acceptProject(file.token)
    setFileName(file.name)
    return next
  }
  useEffect(() => window.simplecad.onProjectRequested(() => setProjectRequested(true)), [])
  useEffect(() => {
    if (busy || revision === undefined || !projectRequested) return
    setProjectRequested(false)
    mutate(async () => {
      const file = await window.simplecad.pendingProject()
      if (!file || (dirty && !await window.simplecad.confirmDiscard())) return
      return finishOpen(revision, file)
    }, true)
  }, [busy, dirty, projectRequested, revision])

  // Marked saved only once the file is written: a cancelled dialog or a failed write leaves the work unsaved.
  const save = (saveAs: boolean, close = false) => {
    if (revision === undefined) return
    mutate(async () => {
      const name = await window.simplecad.saveProject(await saveModel(revision), saveAs)
      if (!name) return
      setFileName(name)
      const next = await markSaved(revision)
      if (close) {
        closing.current = true
        void window.simplecad.windowClose()
      }
      return next
    })
  }
  const saveRef = useRef(save)
  const exportProject = (format: ExportFormat) => {
    if (revision === undefined) return
    mutate(async () => {
      await window.simplecad.saveExport(await exportModel(revision, format), format)
      return undefined
    })
  }
  const importSolid = () => {
    if (revision === undefined) return
    mutate(async () => {
      const file = await window.simplecad.openModel()
      return file ? importModel(revision, file) : undefined
    }, true)
  }
  saveRef.current = save
  // The close box can ask while something is still running, a save included; it waits rather than being dropped.
  const [saveAndClose, setSaveAndClose] = useState(false)
  useEffect(() => window.simplecad.onSaveAndClose(() => setSaveAndClose(true)), [])
  useEffect(() => {
    if (!saveAndClose || busy) return
    setSaveAndClose(false)
    saveRef.current(false, true)
  }, [saveAndClose, busy])

  // Offered once, beside the work rather than in front of it (SimpleCAD 0.4's recovery_bar.py says why).
  useEffect(() => { void window.simplecad.pendingRecovery().then(setRecovery) }, [])
  const recover = () => {
    if (revision === undefined) return
    setRecovery(undefined)
    mutate(async () => {
      if (dirty && !await window.simplecad.confirmDiscard()) return
      const work = await window.simplecad.recoverWork()
      if (!work) return
      const next = await openProject(revision, work.data, work.name, true)
      setFileName('Recovered work')
      return next
    }, true)
  }
  const discardRecovery = () => {
    setRecovery(undefined)
    void window.simplecad.discardRecovery()
  }
  const toggleBody = (body: number, visible: boolean) => {
    if (revision !== undefined) mutate(() => showBody(revision, body, visible))
  }
  const history = (direction: 'undo' | 'redo') => {
    if (revision !== undefined) mutate(() => stepHistory(revision, direction))
  }
  const canUndo = !!model?.canUndo && !busy
  const canRedo = !!model?.canRedo && !busy
  const ready = !!model && !busy
  const movingBody = selected === undefined ? undefined : model?.shape.faces[selected]?.body
  const canStack = ready && !shapePanel && !faceTool && !transformKind && !measureKind && movingBody !== undefined && model.shape.faces.some((face) => face.body !== movingBody)
  // A face pattern's preview drags as one: the move, along the face's U, V and normal, goes into its offsets.
  const arrangeNote = arrange && !arrange.role ? preview?.arrangement : undefined
  const arrangeDrag: TransformView | undefined = arrangeNote && model ? {
    kind: 'move', body: -1, enabled: ready, snap: 0,
    bodies: arrangeNote.order.map((name) => model.bodies.findIndex((body) => body.name === name)).filter((index) => index >= 0),
    formatLength: (mm) => `${format.format(displayLength(mm, unit))} ${unit}`,
    onCommit: ({ values }) => {
      const delta = values.map(Number)
      const along = (axis: Vec3) => axis[0] * delta[0] + axis[1] * delta[1] + axis[2] * delta[2]
      const [u, v, n] = arrangeNote.axes
      setArrange((tool) => tool && { ...tool, move: [tool.move[0] + along(u), tool.move[1] + along(v), tool.move[2] + along(n)] })
    }
  } : undefined
  const canUseFaceTool = ready && !stack && !shapePanel && !faceTool && !transformKind && !bodyTool && !edgeTool && !hinge && !clip && !threadPair && !construction && !arrange && !section && !measureKind && !sketchTool && !sketchEditor && !matchingPart
  const patternBodies = model?.bodies.filter((body) => body.visible && !body.empty).map((body) => body.name) ?? []
  const sketches = model?.steps.filter((step) => !step.undone && step.kind === 'sketch' && step.state === 'ok') ?? []
  const closeSketchTool = () => { setSketchTool(undefined); clearPreview() }
  const closeSketchEditor = () => { setSketchEditor(undefined); setError('') }
  const openSketch = async (id?: string) => {
    if (revision === undefined || busyRef.current) return
    const picked = selected === undefined ? undefined : sketchPlane(model?.shape.faces[selected], holePosition)
    select()
    if (!id) {
      setSketchEditor({ id: crypto.randomUUID().replaceAll('-', ''), creating: true, facePlane: picked,
        recipe: { plane: picked ?? basePlanes.XY, points: [], entities: [], constraints: [] } })
      return
    }
    const generation = connection.current
    updateBusy(true)
    try {
      const recipe = JSON.parse(await readSketch(revision, id)) as SketchRecipe
      if (connection.current === generation) setSketchEditor({ id, creating: false, recipe, facePlane: picked })
    } catch (failure) {
      if (connection.current === generation) setError((failure as Error).message)
    } finally {
      if (connection.current === generation) updateBusy(false)
    }
  }
  const openSketchTool = (kind: ProfileTool) => {
    select()
    setSketchTool(kind)
  }
  const matchable = model?.steps.filter((step) => !step.undone && step.matchingThread) ?? []
  // Two round faces clicked on two parts, a shaft and a hole: the bar leads with Thread together, as 0.2.0's did.
  const [threadable, setThreadable] = useState<string>()
  const roundPair = pickedFaces.length === 2 && revision !== undefined && model &&
    pickedFaces.every((face) => model.shape.faces[face] && !model.shape.faces[face].planar) &&
    model.shape.faces[pickedFaces[0]].body !== model.shape.faces[pickedFaces[1]].body ? `${revision}:${pickedFaces.join(',')}` : undefined
  useEffect(() => {
    if (!roundPair || revision === undefined) return
    let active = true
    void roundFaces(revision, pickedFaces).then((kinds) => {
      if (active && kinds[0] !== null && kinds[1] !== null && kinds[0] !== kinds[1]) setThreadable(roundPair)
    }, () => {})
    return () => { active = false }
  }, [roundPair])
  /** A threaded hole's settings from the thread it matches, for the Hole tool opened by Matching Part on a flat face. */
  const [holeInitial, setHoleInitial] = useState<Partial<HoleSettings>>()
  const closeMatching = () => { setMatchingPart(false); clearPreview() }
  const canTransform = canUseFaceTool && model.bodies.some((body) => body.visible && !body.empty)
  const openTransform = (kind: Transform['kind']) => {
    const visible = model?.bodies.flatMap((body, index) => body.visible && !body.empty ? [index] : [])
    const body = movingBody ?? (chosenBodies.length === 1 ? chosenBodies[0] : visible?.length === 1 ? visible[0] : undefined)
    select()
    setTransformBody(body)
    setTransformSnap(preferences.snap ? kind === 'move' ? preferences.moveStep : preferences.rotationSnap : 0)
    setTransformPivot(undefined)
    setTransformKind(kind)
  }
  const openBodyTool = (kind: BodyOperation) => {
    const visible = model?.bodies.flatMap((body, index) => body.visible && !body.empty ? [index] : [])
    const body = movingBody ?? (chosenBodies.length === 1 ? chosenBodies[0] : visible?.length === 1 ? visible[0] : undefined)
    select()
    setTransformBody(body)
    if (kind === 'split') setSplit({ axis: 'z', position: '0' })
    setBodyTool({ kind })
  }
  /** Combine is open on new parts (not a History edit): the view shows which part is kept and which are the tools. */
  const combining = bodyTool?.kind === 'boolean' && !bodyTool.editing
  /** Subtract, Join or Intersect from the bar: the first chosen part is cut (or kept), the rest are the tools. */
  const openCombine = (operation: string) => {
    const [body, ...tools] = chosenBodies
    select()
    setTransformBody(body)
    setBodyTool({ kind: 'boolean', tools, operation })
  }
  const openFaceTool = (tool: FaceOperation['faceOperation']) => {
    setDistance('')
    clearPreview()
    setEditingFace(undefined)
    setFaceTool(tool)
  }
  const idle = !stack && !shapePanel && !faceTool && !transformKind && !bodyTool && !edgeTool && !hinge && !clip && !threadPair && !construction && !arrange && !section && !measureKind && !sketchTool && !matchingPart && !missingInput
  const selectedFace = selected === undefined ? undefined : model?.shape.faces[selected]
  // A chosen part whose step lost an input keeps its last good shape and refuses changes (as 0.4.4 keeps it in
  // place): what blocks it, said beside it, with the fix.
  const blocked = (() => {
    // Tools act on the selected face's part or on the chosen ones: refused if any of them is blocked.
    const index = [...(selectedFace ? [selectedFace.body] : []), ...chosenBodies].find((b) => model?.bodies[b]?.blockedBy)
    const body = index === undefined ? undefined : model?.bodies[index]
    const step = body && model?.steps.find((entry) => entry.id === body.blockedBy && !entry.undone)
    return body && step ? { body, step } : undefined
  })()
  // The chosen parts carry the arrows and rings while nothing else is open: letting go is one step. Several parts
  // move together (no rings: a turn is one part's).
  const partsDrag: TransformView | undefined = idle && ready && revision !== undefined && !preview && !blocked &&
    chosenBodies.length && chosenBodies.every((b) => model.bodies[b]?.visible && !model.bodies[b]?.empty) ? {
      kind: chosenBodies.length > 1 ? 'move' : undefined, body: chosenBodies[0], bodies: chosenBodies.length > 1 ? chosenBodies : undefined,
      enabled: ready, highlight: true,
      // As 0.2.0, a drag in place snaps unless Shift is held: 0.25 mm and 15° unless Settings chooses steps.
      snap: preferences.snap ? preferences.moveStep : 0.25, angleSnap: preferences.snap ? preferences.rotationSnap : 15,
      formatLength: (mm) => `${format.format(displayLength(mm, unit))} ${unit}`, magnets: model.bodies.map((body) => body.name),
      onCommit: (transform) => mutate(() => chosenBodies.length > 1 && transform.kind === 'move'
        ? moveBodies(revision, chosenBodies, transform.values.map(Number) as Vec3)
        : applyTransform(revision, { body: chosenBodies[0], transform }), false, chosenBodies)
    } : undefined
  // Stack & Place by face edges (0.2.0's Align guides): the placed part drags on the target face with its arrows and
  // the magnets, letting go sets the two gaps, and lines from the face's chosen edges to the part show them.
  const placeNote = stack ? preview?.placement : undefined
  const onFace = (u: number, v: number): Vec3 =>
    [0, 1, 2].map((i) => placeNote!.center[i] + placeNote!.u[i] * u + placeNote!.v[i] * v + placeNote!.normal[i] * 0.05) as Vec3
  /** The gap a side keeps when the part's mounting face's centre is at `at` (the engine's rule, the other way round). */
  const sideGap = (side: string, at: number, face: [number, number], part: [number, number]) =>
    side === 'left' || side === 'bottom' ? at + part[0] - face[0]
      : side === 'right' || side === 'top' ? face[1] - at - part[1]
      : at - ((face[0] + face[1]) / 2 - (part[0] + part[1]) / 2)
  const stackGuides = placeNote ? (() => {
    const { at: [cu, cv], face_u: fu, face_v: fv, part_u: pu, part_v: pv } = placeNote
    const end = (side: string, face: [number, number], part: [number, number], at: number) =>
      side === 'left' || side === 'bottom' ? [face[0], at + part[0]] : side === 'right' || side === 'top' ? [face[1], at + part[1]]
        : [(face[0] + face[1]) / 2, at + (part[0] + part[1]) / 2]
    const [u0, u1] = end(stackSettings.horizontal, fu, pu, cu)
    const [v0, v1] = end(stackSettings.vertical, fv, pv, cv)
    const name = (side: string) => side === 'center' ? 'Centre' : side[0].toUpperCase() + side.slice(1)
    const mm = (value: number) => `${format.format(displayLength(value, unit))} ${unit}`
    return {
      lines: [[onFace(u0, cv), onFace(u1, cv)], [onFace(cu, v0), onFace(cu, v1)]],
      labels: [
        { at: onFace((u0 + u1) / 2, cv), text: `${name(stackSettings.horizontal)} ${mm(sideGap(stackSettings.horizontal, cu, fu, pu))}` },
        { at: onFace(cu, (v0 + v1) / 2), text: `${name(stackSettings.vertical)} ${mm(sideGap(stackSettings.vertical, cv, fv, pv))}` }
      ]
    }
  })() : undefined
  const stackDrag: TransformView | undefined = placeNote && movingBody !== undefined && model ? {
    kind: 'move', body: movingBody, bodies: [movingBody], enabled: ready, snap: 0.25, magnets: model.bodies.map((body) => body.name),
    formatLength: (mm) => `${format.format(displayLength(mm, unit))} ${unit}`,
    onCommit: ({ values }) => {
      const delta = values.map(Number)
      const along = (axis: Vec3) => axis[0] * delta[0] + axis[1] * delta[1] + axis[2] * delta[2]
      const [cu, cv] = [placeNote.at[0] + along(placeNote.u), placeNote.at[1] + along(placeNote.v)]
      const round = (value: number) => Math.round(value * 1e6) / 1e6
      setStackSettings((settings) => ({ ...settings,
        horizontalGap: round(sideGap(settings.horizontal, cu, placeNote.face_u, placeNote.part_u)),
        verticalGap: round(sideGap(settings.vertical, cv, placeNote.face_v, placeNote.part_v)) }))
    }
  } : undefined
  const keepStep = (step: StepInfo) => {
    if (revision !== undefined) mutate(() => keepLastGood(revision, { keepStepId: step.id }))
  }
  // Flat faces move along their normal; round ones along their radius (typed, as they have no single normal).
  const canPullFace = idle && ready && !!selectedFace && !blocked && chosenBodies.length <= 1
  const startStack = () => {
    setStackSettings(defaultStack)
    setDistance('')
    setPreview(undefined)
    setStack(true)
  }
  /** The Bodies list: each group with the bodies not already shown under an earlier group, then the rest. */
  const bodyTree = useMemo(() => {
    const shown = new Set<number>()
    const tree: { group?: string; body: number; members: number[] }[] = []
    for (const { name, members } of model?.groups ?? []) {
      const own = members.filter((body) => !shown.has(body))
      own.forEach((body) => shown.add(body))
      tree.push({ group: name, body: -1, members: own })
    }
    model?.bodies.forEach((_, body) => { if (!shown.has(body)) tree.push({ body, members: [] }) })
    return tree
  }, [model])
  /** A part and the rest of its group: what one click in the view takes. */
  const partOf = (body: number) => model?.groups.find(({ members }) => members.includes(body))?.members ?? [body]
  /** A click in the view, as 0.2.0: the face and its part (a group member: the group, unless a double-click
   * already reached inside it); Shift, Ctrl or Cmd adds the part or takes it away. */
  const clickPart = (face: number | undefined, point: Vec3 | undefined, adding: boolean) => {
    if (face === undefined) {
      if (!adding) select()
      return
    }
    const body = model!.shape.faces[face].body
    const part = chosenBodies.length === 1 && chosenBodies[0] === body ? [body] : partOf(body)
    if (!adding) {
      select(face, point)
      setChosenBodies(part)
      setPickedFaces([face])
      return
    }
    const removing = part.every((b) => chosenBodies.includes(b))
    if (removing) setSelected(undefined)
    else select(face, point)
    setChosenBodies(removing ? chosenBodies.filter((b) => !part.includes(b)) : [...chosenBodies, ...part.filter((b) => !chosenBodies.includes(b))])
    setPickedFaces((faces) => removing ? faces.filter((f) => !part.includes(model!.shape.faces[f]?.body)) : [...faces, face])
  }
  const boxSelect = (bodies: number[], adding: boolean) => {
    const taken = [...new Set(bodies.flatMap(partOf))]
    if (!adding) select()
    setPickedFaces([])
    setChosenBodies((chosen) => adding ? [...chosen, ...taken.filter((b) => !chosen.includes(b))] : taken)
  }
  /** A double-click: inside a chosen group it takes the one part; on a part, it opens the step that made it. */
  const openPart = (body: number) => {
    if (partOf(body).length > 1 && !(chosenBodies.length === 1 && chosenBodies[0] === body)) {
      setChosenBodies([body])
      return
    }
    const step = model?.steps.find((entry) => entry.id === model.bodies[body]?.producer && !entry.undone)
    if (step && canEdit(step)) editHistoryStep(step)
  }
  /** Delete bodies with the steps that make them (or a group with its members); Undo brings them back. */
  const removeBodies = (bodies: number[], group?: string) => {
    if (revision === undefined || !bodies.length) return
    mutate(() => deleteBodies(revision, bodies, group))
  }
  /** A plain click chooses a body, or its whole group; Ctrl- or Shift-click adds or removes one. */
  const chooseBody = (body: number, adding: boolean) => {
    const group = model?.groups.find(({ members }) => members.includes(body))?.members
    setChosenBodies((chosen) => adding ? chosen.includes(body) ? chosen.filter((b) => b !== body) : [...chosen, body]
      : group ?? (chosen.length === 1 && chosen[0] === body ? [] : [body]))
  }
  const bodyRow = (index: number) => {
    const body = model!.bodies[index]
    return (
      <li key={index} className={`flex items-center gap-2 rounded-md px-2 py-1 ${chosenBodies.includes(index) ? 'bg-accent-soft' : body.visible ? 'bg-hover' : 'text-text-3'}`}>
        <Box className="size-4 shrink-0 text-text-2" />
        {measureKind === 'body' && !body.empty
          ? <button type="button" className="min-w-0 flex-1 truncate text-left" aria-pressed={measurePicks.some((pick) => pick.kind === 'body' && pick.body === index)}
              disabled={!ready} onClick={() => pickMeasure({ kind: 'body', body: index })}>{body.name}</button>
          : <button type="button" className="min-w-0 flex-1 truncate text-left" aria-pressed={chosenBodies.includes(index)}
              title={body.empty ? 'No saved geometry' : undefined}
              onClick={(event) => chooseBody(index, event.ctrlKey || event.metaKey || event.shiftKey)}
              onContextMenu={(event) => openBodyMenu(index, event)}
              onKeyDown={(event) => { if (isMenuKey(event)) openBodyMenu(index, event) }}>{body.name}</button>}
        <IconBtn label={`${body.visible ? 'Hide' : 'Show'} ${body.name}`} tip={false} aria-pressed={body.visible}
          disabled={!ready || body.empty} onClick={() => toggleBody(index, !body.visible)}>
          {body.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
        </IconBtn>
        <IconBtn label={`Delete ${body.name}`} tip={false} disabled={!ready || !idle} onClick={() => removeBodies([index])}>
          <Trash2 className="size-3.5" />
        </IconBtn>
      </li>
    )
  }
  /** The middle of the chosen body's display bounds. */
  const bodyBounds = useMemo(() => {
    const range = model?.shape.ranges.find(({ body }) => body === transformBody)
    if (!model || !range) return undefined
    const low = [Infinity, Infinity, Infinity]
    const high = [-Infinity, -Infinity, -Infinity]
    for (let i = range.indices[0]; i < range.indices[1]; i++) {
      const vertex = model.shape.indices[i] * 3
      for (let axis = 0; axis < 3; axis++) {
        low[axis] = Math.min(low[axis], model.shape.positions[vertex + axis])
        high[axis] = Math.max(high[axis], model.shape.positions[vertex + axis])
      }
    }
    return { low, high }
  }, [model, transformBody])
  const bodyCentre = bodyBounds && bodyBounds.low.map((value, axis) => (value + bodyBounds.high[axis]) / 2) as Vec3
  const canPlace = !!placement && revision !== undefined && stackPrepared?.edit === placement && stackPrepared.revision === revision && ready
  const actions: CommandActions = {
    newBox: { enabled: ready, run: start },
    save: { enabled: ready, run: () => save(false) },
    saveAs: { enabled: ready, run: () => save(true) },
    open: { enabled: ready, run: open },
    undo: { enabled: canUndo, run: () => history('undo') },
    redo: { enabled: canRedo, run: () => history('redo') },
    fit: { enabled: !!model, run: () => setFrame((n) => n + 1) },
    clear: { enabled: !busy && (selected !== undefined || selectedEdge !== undefined || chosenBodies.length > 0), run: () => select() },
    // Every part that shows, groups whole, as 0.4.4's Ctrl+A.
    selectAll: { enabled: ready && idle && !!model?.bodies.some((body) => body.visible && !body.empty),
      run: () => {
        select()
        setPickedFaces([])
        setChosenBodies(model!.bodies.flatMap((body, index) => body.visible && !body.empty ? [index] : []))
      } },
    // SimpleCAD 0.4's Delete: the chosen bodies, else the body of the selected face.
    delete: { enabled: ready && idle && (chosenBodies.length > 0 || !!selectedFace), hint: 'Select a body',
      run: () => removeBodies(chosenBodies.length ? chosenBodies : selectedFace ? [selectedFace.body] : []) },
    shape: { enabled: canUseFaceTool, run: () => { select(); setShapePanel(true) } },
    importModel: { enabled: ready, run: () => importSolid() },
    // After whatever opened it (command search) has closed and let the focus go.
    pushPull: { enabled: canPullFace, hint: 'Select a face', run: () => requestAnimationFrame(() => distanceField.current?.focus()) },
    arrange: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1,
      hint: 'Show two or more bodies first', run: () => openArrange() },
    stack: { enabled: canStack && !stack, hint: 'Select a face on the part to move', run: startStack },
    sketch: { enabled: canUseFaceTool, run: () => void openSketch() },
    offsetPlane: { enabled: canUseFaceTool, run: () => openFaceTool('offset_plane') },
    shell: { enabled: canUseFaceTool, run: () => openFaceTool('shell') },
    vent: { enabled: canUseFaceTool, run: () => openFaceTool('vent_cut') },
    extrude: { enabled: canUseFaceTool && sketches.length >= 1, hint: 'Draw a sketch first', run: () => openSketchTool('extrude') },
    revolve: { enabled: canUseFaceTool && sketches.length >= 1, hint: 'Draw a sketch first', run: () => openSketchTool('revolve') },
    sweep: { enabled: canUseFaceTool && sketches.length >= 2, hint: 'Draw a profile and a path', run: () => openSketchTool('sweep') },
    loft: { enabled: canUseFaceTool && sketches.length >= 2, hint: 'Draw two profiles', run: () => openSketchTool('loft') },
    path_pattern: { enabled: canUseFaceTool && sketches.length > 0 && patternBodies.length > 0, run: () => openSketchTool('path_pattern') },
    hole: { enabled: canUseFaceTool, run: () => { setHoleInitial(undefined); openFaceTool('hole') } },
    thread: { enabled: canUseFaceTool, run: () => openFaceTool('thread') },
    // Keeps the selection: a round face picked first is the one a matching thread is cut into.
    matchingPart: { enabled: canUseFaceTool && matchable.length > 0, hint: 'Model a thread first', run: () => {
      // As 0.2.0, it opens on what is selected: a flat face takes a threaded hole that fits the newest outside thread;
      // a round face is threaded; with neither, a bolt or nut.
      const spec = matchable.at(-1)?.matchingThread
      if (selected !== undefined && model?.shape.faces[selected]?.planar && spec?.internal === 'false') {
        setHoleInitial({ style: 'threaded', designation: spec.designation, clearance: (spec.clearance ?? 'normal') as HoleSettings['clearance'],
          form: (spec.form ?? 'printed') as HoleSettings['form'], left_hand: spec.left_hand === 'true' ? 'true' : 'false' })
        openFaceTool('hole')
        return
      }
      setPreview(undefined)
      setMatchingPart(true)
    } },
    measure: { enabled: canUseFaceTool, run: () => {
      // On a selected face, that face; with nothing selected, two points on the model (0.2.0's point-to-point).
      setMeasureKind(selected === undefined ? 'point' : 'face')
      setMeasurePoints([])
      setPreview(undefined)
      setDistance('')
      setError('')
      setMeasurePicks(selected === undefined ? [] : [{ kind: 'face', face: selected }])
    } },
    move: { enabled: canTransform, run: () => openTransform('move') },
    rotate: { enabled: canTransform, run: () => openTransform('rotate') },
    mirror: { enabled: canTransform, hint: 'Show a body first', run: () => openBodyTool('mirror') },
    rectangularPattern: { enabled: canTransform, hint: 'Show a body first', run: () => openBodyTool('rectangular_pattern') },
    circularPattern: { enabled: canTransform, hint: 'Show a body first', run: () => openBodyTool('circular_pattern') },
    scale: { enabled: canTransform, hint: 'Show a body first', run: () => openBodyTool('scale') },
    midplane: { enabled: canTransform, hint: 'Show a body first', run: () => openConstruction('midplane') },
    planeAtAngle: { enabled: canTransform, hint: 'Show a body first', run: () => openConstruction('plane_at_angle') },
    planeThroughPoints: { enabled: canTransform, hint: 'Show a body first', run: () => openConstruction('plane_through_points') },
    tangentPlane: { enabled: canTransform, hint: 'Show a body first', run: () => openConstruction('tangent_plane') },
    axis: { enabled: canTransform, hint: 'Show a body first', run: () => openConstruction('construction_axis') },
    point: { enabled: canTransform, hint: 'Show a body first', run: () => openConstruction('construction_point') },
    fillet: { enabled: canTransform, hint: 'Show a body first', run: () => { select(); setEdgePicks([]); setEdgeTool({ kind: 'fillet' }) } },
    hinge: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1, hint: 'Show the two parts to join',
      run: () => { select(); setHingeEdge(undefined); setHingeSwing(undefined); setHinge(true) } },
    threadedConnection: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1,
      hint: 'Show the two parts to join', run: () => { select(); setThreadPicks([]); setThreadPair(true) } },
    clipJoint: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1, hint: 'Show the two parts to join',
      run: () => {
        select()
        setClipPicks([])
        setClip(true)
        void window.simplecad.readCalibration().then((calibration) => setClipFits(calibration.fits), () => setClipFits(undefined))
      } },
    chamfer: { enabled: canTransform, hint: 'Show a body first', run: () => { select(); setEdgePicks([]); setEdgeTool({ kind: 'chamfer' }) } },
    draft: { enabled: canTransform, hint: 'Show a body first', run: () => { select(); setDraftPicks([]) } },
    sectionReplace: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1,
      hint: 'Show two bodies first', run: () => { select(); setSectionPicks([]); setSection({}) } },
    split: { enabled: canTransform, hint: 'Show a body first', run: () => openBodyTool('split') },
    combine: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1,
      hint: 'Show two bodies first', run: () => openBodyTool('boolean') },
    text: { enabled: canUseFaceTool, run: () => openFaceTool('text') },
    faceTexture: { enabled: canUseFaceTool, run: () => openFaceTool('face_texture') },
    settings: { enabled: preferencesLoaded, run: () => setSettingsOpen(true) },
    printCheck: { enabled: !!model, run: () => setPrintCheck(true) },
    fitClearance: { enabled: true, run: () => setFitPanel(true) },
    slicer: { enabled: ready && !!model?.shape.indices.length, hint: 'Show a body first', run: () => {
      if (revision === undefined) return
      setNotice('')
      mutate(async () => {
        const slicer = await window.simplecad.sendToSlicer(await exportModel(revision, '3mf'))
        setNotice(`Sent to ${slicer}.`)
        return undefined
      })
    } },
    updates: { enabled: true, run: () => void window.simplecad.checkForUpdates().catch((err: Error) => setError(err.message)) }
  }
  if (blocked) {
    for (const id of changesBody) {
      actions[id] = { ...actions[id], enabled: false, hint: `${blocked.body.name} can't change until ${blocked.step.name} is kept or repaired` }
    }
  }

  // What is selected, for the bar: a clicked face (while one part or none is chosen), then the parts.
  const chosenGroup = chosenBodies.length > 1 ? model?.groups.find(({ members }) =>
    members.length === chosenBodies.length && members.every((member) => chosenBodies.includes(member))) : undefined
  const selectionKinds: SelectionKind[] = [
    ...(roundPair && threadable === roundPair ? ['threadPair' as const] : []),
    ...(selectedEdge ? ['edge' as const] : []),
    ...(selectedFace && chosenBodies.length <= 1 ? [selectedFace.planar ? 'face' as const : 'curvedFace' as const] : []),
    ...(matchable.length && selectedFace && chosenBodies.length <= 1 ? ['matchable' as const] : []),
    ...(chosenGroup ? ['group' as const] : chosenBodies.length === 1 ? ['part' as const]
      : chosenBodies.length === 2 ? ['parts' as const] : chosenBodies.length > 2 ? ['manyParts' as const] : [])
  ]
  const several = ready && idle && !blocked && chosenBodies.length >= 2
  const twoFaces = pickedFaces.length === 2 && model?.shape.faces[pickedFaces[0]]?.body !== model?.shape.faces[pickedFaces[1]]?.body
  const barActions: BarActions = {
    ...actions,
    subtract: { enabled: several, hint: 'Choose the part to cut, then the cutter', run: () => openCombine('cut') },
    join: { enabled: several, hint: 'Choose two parts', run: () => openCombine('join') },
    intersect: { enabled: several, hint: 'Choose two parts', run: () => openCombine('intersect') },
    group: { enabled: ready && idle && chosenBodies.length > 1 && !chosenGroup, hint: 'Choose two parts',
      run: () => { if (revision !== undefined) mutate(() => groupBodies(revision, chosenBodies)) } },
    ungroup: { enabled: ready && idle && !!chosenGroup,
      run: () => { if (revision !== undefined && chosenGroup) mutate(() => ungroup(revision, chosenGroup.name)) } },
    hide: { enabled: ready && idle && chosenBodies.length > 0, hint: 'Choose a part',
      run: () => {
        if (revision === undefined) return
        const hiding = [...chosenBodies]
        mutate(async () => {
          let next: ModelResult | undefined
          for (const body of hiding) next = await showBody(next?.revision ?? revision, body, false)
          return next
        })
      } },
    arrange: { ...actions.arrange, run: () => openArrange(true) },
    // The clicked shaft and hole are the pair's two faces.
    threadTogether: { enabled: ready && idle && !blocked, run: () => {
      const faces = [...pickedFaces]
      select()
      setThreadPicks(faces)
      setThreadPair(true)
    } },
    // A clicked edge is the one rounded or bevelled.
    fillet: { ...actions.fillet, run: () => { const edges = selectedEdge?.edges; actions.fillet.run(); if (edges) setEdgePicks(edges) } },
    chamfer: { ...actions.chamfer, run: () => { const edges = selectedEdge?.edges; actions.chamfer.run(); if (edges) setEdgePicks(edges) } },
    // Two clicked faces on two parts are the clip's two faces.
    clipJoint: { ...actions.clipJoint, run: () => {
      const faces = twoFaces ? [...pickedFaces] : []
      actions.clipJoint.run()
      if (faces.length) setClipPicks(faces)
    } }
  }

  // 0.2.0's handles on the model: a clicked edge's round (letting go applies), and Split's plane (it sets the position).
  const lengthText = (mm: number) => `${format.format(displayLength(mm, unit))} ${unit}`
  const modelHandles: ModelHandle[] = []
  if (idle && ready && selectedEdge && revision !== undefined) {
    const { edges } = selectedEdge
    const kind = edgeFinish.kind
    modelHandles.push({
      key: 'round', label: kind === 'fillet' ? 'Drag to round the edge' : 'Drag to bevel the edge', at: [selectedEdge.point],
      reading: (r) => `${kind === 'fillet' ? 'R' : 'C'} ${lengthText(r)}`,
      onDrag: (r, commit) => {
        if (commit) {
          if (r > 0) mutate(() => applyEdgeFinish(revision, { edgeFinish: kind, edges, value: `${r} mm` }))
          else clearPreview()
        } else if (r > 0) livePreview(() => previewEdgeFinish(revision, { edgeFinish: kind, edges, value: `${r} mm` }))
      },
      onCancel: clearPreview
    })
  }
  const splitAxis = ['x', 'y', 'z'].indexOf(split.axis)
  const splitPlane = bodyTool?.kind === 'split' && !bodyTool.editing && bodyBounds && bodyCentre ? (() => {
    const offset = Number(split.position) || 0
    const normal = [0, 1, 2].map((i) => Number(i === splitAxis)) as Vec3
    const centre = bodyCentre.map((v, i) => v + normal[i] * offset) as Vec3
    const [u, v] = [0, 1, 2].filter((i) => i !== splitAxis)
    const size = Math.max(bodyBounds.high[u] - bodyBounds.low[u], bodyBounds.high[v] - bodyBounds.low[v]) * 0.6 + 2
    const along = (i: number, d: number) => centre.map((c, k) => k === i ? c + d : c) as Vec3
    return { centre, normal, size, at: [centre, along(u, size), along(u, -size), along(v, size), along(v, -size)] }
  })() : undefined
  if (splitPlane && bodyBounds && bodyCentre) {
    modelHandles.push({
      key: 'split', label: 'Drag the split plane', at: splitPlane.at, axis: splitPlane.normal,
      reading: (d) => {
        const at = bodyCentre[splitAxis] + (splitFrom.current ?? (Number(split.position) || 0)) + d
        return `${lengthText(at - bodyBounds.low[splitAxis])} | ${lengthText(bodyBounds.high[splitAxis] - at)}`
      },
      onDrag: (d, commit) => {
        splitFrom.current ??= Number(split.position) || 0
        const position = String(snapped(splitFrom.current + d, 0.01))
        setSplit((s) => ({ ...s, position }))
        if (commit) splitFrom.current = undefined
      },
      onCancel: () => {
        const from = splitFrom.current
        splitFrom.current = undefined
        if (from !== undefined) setSplit((s) => ({ ...s, position: String(from) }))
      }
    })
  }

  // SimpleCAD 0.4.4's right-click menu: the actions valid for what was clicked, then what can be done to its part.
  const tool = (id: BarTool): MenuEntry[] => barActions[id].enabled ? [{ label: barLabel(id), run: barActions[id].run }] : []
  /** The bar's tools for a menu; the part's own items (Hide, Group, Delete…) come after, named for it. */
  const menuTools = (kinds: SelectionKind[]) => selectionTools(kinds).filter((id) => !['hide', 'delete', 'group', 'ungroup', 'clear'].includes(id)).flatMap(tool)
  const stepItems = (step: StepInfo): MenuEntry[] => [
    ...(canEdit(step) ? [{ label: `Edit ${step.name}`, run: () => editHistoryStep(step) }] : []),
    ...(!step.undone && (step.missingInput || step.state === 'failed') ? [{ label: keepLabel(step), run: () => keepStep(step) }] : []),
    ...(!step.undone && step.missingInput ? [{ label: 'Repair input', run: () => repairHistoryStep(step) }] : [])
  ]
  const partItems = (index: number): MenuEntry[] => {
    const body = model?.bodies[index]
    if (!body) return []
    const made = model.steps.find((step) => step.id === (body.blockedBy ?? body.producer) && !step.undone)
    const group = model.groups.find(({ members }) => members.includes(index))
    const items: MenuEntry[] = [
      ...(made ? stepItems(made) : []),
      ...(!body.empty ? [{ label: body.visible ? `Hide ${body.name}` : `Show ${body.name}`, run: () => toggleBody(index, !body.visible) }] : []),
      ...(chosenBodies.length > 1 && chosenBodies.includes(index) && revision !== undefined
        ? [{ label: 'Group', run: () => mutate(() => groupBodies(revision, chosenBodies)) }] : []),
      ...(group && revision !== undefined ? [{ label: `Ungroup ${group.name}`, run: () => mutate(() => ungroup(revision, group.name)) }] : []),
      ...(idle ? [{ label: `Delete ${body.name}`, run: () => removeBodies(chosenBodies.includes(index) ? chosenBodies : [index]) }] : [])
    ]
    return items.map((item, i) => i === 0 ? { ...item, group: true } : item)
  }
  const menuFace = menu && 'face' in menu ? model?.shape.faces[menu.face] : undefined
  const menuItems: MenuEntry[] = !menu || !model ? []
    : 'face' in menu ? menuFace ? [...menuTools(selectionKinds), ...partItems(menuFace.body)] : []
    : 'body' in menu ? [...menuTools(selectionKinds), ...partItems(menu.body)]
    : 'view' in menu ? (['selectAll', 'clear', 'fit'] as const).flatMap((id) => actions[id].enabled ? [{ label: commands[id].label, run: actions[id].run }] : [])
    : (() => { const step = model.steps.find((entry) => entry.id === menu.step); return step ? stepItems(step) : [] })()
  const menuLabel = !menu || !model ? '' : 'view' in menu ? 'View'
    : 'face' in menu ? chosenBodies.length > 1 ? `${chosenBodies.length} parts` : `Face of ${model.bodies[menuFace?.body ?? -1]?.name ?? 'part'}`
    : 'body' in menu ? model.bodies[menu.body]?.name ?? '' : model.steps.find((entry) => entry.id === menu.step)?.name ?? ''
  /** Where the menu goes: at the pointer, or beside the row when the keyboard opened it. */
  const menuAt = (event: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => {
    if ('clientX' in event && (event.clientX || event.clientY)) return { x: event.clientX, y: event.clientY }
    const box = event.currentTarget.getBoundingClientRect()
    return { x: box.left + 12, y: box.bottom }
  }
  const openBodyMenu = (index: number, event: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => {
    event.preventDefault()
    if (!ready) return
    if (!chosenBodies.includes(index)) chooseBody(index, false)
    setMenu({ body: index, ...menuAt(event) })
  }

  // SimpleCAD 0.4's arrow-key nudge. Up and Down push or pull a selected face; with bodies chosen, the arrows step
  // them along the world axes nearest the screen's (Ctrl+Up and Down into it). A burst commits as one step
  // 250 ms after the last arrow is let go; Escape drops it.
  const nudgeBlocked = !!(stack || shapePanel || faceTool || transformKind || bodyTool || edgeTool || hinge || clip || threadPair || construction || arrange ||
    section || measureKind || sketchTool || matchingPart || sketchEditor || searchOpen || settingsOpen)
  const cancelNudge = () => {
    window.clearTimeout(nudgeTimer.current)
    nudgeKeys.current.clear()
    nudgeAxes.current = undefined
    if (faceNudge.current) setDistance('')
    faceNudge.current = false
    if (nudge) setPreview(undefined)
    setNudge(undefined)
    setNotice('')
  }
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && (nudge || faceNudge.current)) {
        event.preventDefault()
        cancelNudge()
        return
      }
      const direction = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as Record<string, string>)[event.key]
      if (!direction || event.defaultPrevented || event.isComposing) return
      const typing = event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable=true]')
      if (typing || nudgeBlocked || busy || revision === undefined || document.querySelector('[role="menu"]')) return
      if (event.repeat && !nudgeKeys.current.has(event.key)) return
      const depth = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey
      const plain = !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
      const vertical = direction === 'up' || direction === 'down'
      if (!plain && !(depth && vertical)) return
      const sign = direction === 'right' || direction === 'up' ? 1 : -1
      const step = (value: number, by: number) => Math.round((value + by * NUDGE_STEP) * 1e9) / 1e9
      // A clicked face is chosen with its part: Up and Down still push or pull the face, as in 0.5.1, and Left and
      // Right (or Ctrl+Up/Down) move the part.
      const faceFirst = selected !== undefined && (!chosenBodies.length ||
        (chosenBodies.length === 1 && chosenBodies[0] === model?.shape.faces[selected]?.body))
      if (!nudge && faceFirst && (!chosenBodies.length || (vertical && !depth))) {
        if (depth || !vertical) return
        faceNudge.current = true
        const amount = step(Number(distance) || 0, sign)
        setDistance(String(amount))
        setNotice(`${amount >= 0 ? 'Adding' : 'Removing'} ${Math.abs(amount).toFixed(2)} mm — arrows continue, Esc cancels`)
      } else {
        const bodies = nudge?.bodies ?? chosenBodies
        if (!bodies.length || faceNudge.current) return
        if (!nudgeAxes.current) {
          const view = readViewFrame.current?.()
          if (!view) return
          nudgeAxes.current = worldAxes(view)
        }
        const [right, up, forward] = nudgeAxes.current
        const axis = depth ? forward : vertical ? up : right
        const offset = (nudge?.offset ?? [0, 0, 0]).map((value, i) => step(value, axis[i] * sign)) as Vec3
        setNudge({ bodies, offset })
        setNotice(`Moving ${Math.hypot(...offset).toFixed(2)} mm — arrows continue, Esc cancels`)
      }
      event.preventDefault()
      nudgeKeys.current.add(event.key)
      window.clearTimeout(nudgeTimer.current)
    }
    const up = (event: KeyboardEvent) => {
      if (!nudgeKeys.current.delete(event.key) || nudgeKeys.current.size) return
      nudgeTimer.current = window.setTimeout(() => setNudgeCommit((n) => n + 1), 250)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  })
  useEffect(() => {
    if (!nudge || nudge.bodies.length !== 1 || revision === undefined) return
    let active = true
    const values = nudge.offset.map(String) as [string, string, string]
    const timer = window.setTimeout(() => {
      void previewTransform(revision, { body: nudge.bodies[0], transform: { kind: 'move', values } })
        .then((next) => { if (active) setPreview(next) }, () => { if (active) setPreview(undefined) })
    }, 48)
    return () => { active = false; window.clearTimeout(timer) }
  }, [nudge, revision])
  useEffect(() => {
    if (!nudgeCommit || revision === undefined) return
    if (busyRef.current) {
      nudgeTimer.current = window.setTimeout(() => setNudgeCommit((n) => n + 1), 100)
      return
    }
    if (faceNudge.current) {
      faceNudge.current = false
      const amount = Number(distance)
      if (amount) pull(amount)
      else setDistance('')
      return
    }
    const done = nudge
    nudgeAxes.current = undefined
    setNudge(undefined)
    setPreview(undefined)
    if (!done || done.offset.every((value) => Math.abs(value) < 1e-9)) return setNotice('')
    const values = done.offset.map(String) as [string, string, string]
    mutate(() => done.bodies.length === 1
      ? applyTransform(revision, { body: done.bodies[0], transform: { kind: 'move', values } })
      : moveBodies(revision, done.bodies, done.offset))
  }, [nudgeCommit])

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || sketchEditor) return
      if (matchesShortcut(event, 'Mod-K')) {
        event.preventDefault()
        setSearchOpen((shown) => !shown)
        return
      }
      if (searchOpen || settingsOpen || document.querySelector('[role="menu"]')) return
      if (!busy && (stack || shapePanel || faceTool || transformKind || bodyTool || edgeTool || hinge || clip || threadPair || construction || arrange || section || measureKind || sketchTool || matchingPart) && event.key === 'Escape') {
        event.preventDefault()
        cancelPlacement()
        cancelShapePanel()
        closeSketchTool()
        closeMatching()
        cancelFaceTool()
        cancelTransform()
        closeBodyTool()
        closeEdgeTool()
        closeHinge()
        closeClip()
        closeDraft()
        closeThreadPair()
        closeConstruction()
        closeArrange()
        closeSection()
        closeMeasure()
        setError('')
        return
      }
      const typing = event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable=true]')
      // As 0.2.0's tools: Enter applies the open one, wherever the focus is but a field or a button of its own.
      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !typing &&
        // A segmented choice is a radio: Enter there applies, as it submits a form from a native radio.
        !(event.target instanceof HTMLElement && event.target.matches('button:not([role="radio"]), a, [role="menuitem"], summary'))) {
        const form = document.querySelector<HTMLFormElement>('[data-tool-panel] form')
        if (form) {
          event.preventDefault()
          form.requestSubmit()
          return
        }
      }
      for (const id of ['newBox', 'open', 'save', 'saveAs', 'importModel', 'undo', 'redo', 'fit', 'delete', 'selectAll'] as const) {
        if (!actions[id].enabled || (typing && ['undo', 'redo', 'fit', 'delete', 'selectAll'].includes(id))) continue
        // A Mac's delete key is Backspace.
        const backspace = id === 'delete' && event.key === 'Backspace' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
        if (!backspace && !matchesShortcut(event, commands[id].shortcut)) continue
        event.preventDefault()
        actions[id].run()
        return
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })


  // As the rest of the Simple suite: look for a new release 10 s after start, then hourly; the main process lets one
  // through a day, and shows nothing unless there is an update. Settings turns it off.
  useEffect(() => {
    if (!preferences.updateCheck) return
    const check = () => void window.simplecad.checkForUpdates(true).catch(() => {})
    const first = window.setTimeout(check, 10_000)
    const hourly = window.setInterval(check, 60 * 60 * 1000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(hourly)
    }
  }, [preferences.updateCheck])

  // History rows keep the same handlers across renders, so a row draws again only when its step changes.
  const editStepNow = useRef<(step: StepInfo) => void>(() => {})
  /** A History click made while a step ran: it opens once that step is done, if its own step is still there. */
  const waitingStep = useRef<{ id: string; repair: boolean }>(undefined)
  editStepNow.current = (step) => {
    // History stays enabled while a step runs: what it opens waits for that step.
    if (busyRef.current) {
      waitingStep.current = { id: step.id, repair: false }
      return
    }
    if (step.kind === 'sketch') {
      void openSketch(step.id)
      return
    }
    select()
    if (step.shapeSettings) {
      setEditingShape(step.id)
      setShapePanel(true)
    } else {
      if (step.kind === 'move' || step.kind === 'push_pull' || step.kind === 'align' || step.kind === 'hinge' || step.kind === 'clip_joint' || step.kind === 'threaded_connection' || step.kind === 'draft' || step.kind === 'matching_thread') {
        setEditingMove(step.id)
        return
      }
      if (step.kind === 'section_replace') {
        setSection({ editing: step.id })
        return
      }
      if (step.kind === 'arrange') {
        const settings = step.faceSettings ?? {}
        const names: string[] = settings.bodies ? JSON.parse(settings.bodies) : []
        const pattern = (settings.pattern ?? 'row') !== 'row'
        setArrange({
          bodies: names.map((name) => model?.bodies.findIndex((body) => body.name === name) ?? -1).filter((index) => index >= 0),
          editing: step.id, plate: pattern && !settings.target_body, targetName: settings.target_body ? `a face of ${settings.target_body}` : undefined,
          contacts: {}, edges: [], repicked: {},
          move: [Number(settings.move_x) || 0, Number(settings.move_y) || 0, Number(settings.move_normal) || 0]
        })
        return
      }
      if (step.kind in constructionLabels) {
        setConstruction({ kind: step.kind as Construction, editing: step.id, axisFrom: 'edge' })
        return
      }
      if (step.kind === 'fillet' || step.kind === 'chamfer') {
        setEdgeTool({ kind: step.kind, editing: step.id })
        return
      }
      if (step.kind in bodyOperationLabels) {
        setBodyTool({ kind: step.kind as BodyOperation, editing: step.id })
        return
      }
      setEditingFace(step.id)
      if (step.kind === 'text' || step.kind === 'face_texture' || step.kind === 'hole' || step.kind === 'thread' || step.kind === 'offset_plane' || step.kind === 'shell' || step.kind === 'resize_round' || step.kind === 'vent_cut') {
        setFaceTool(step.kind)
      }
    }
  }
  const repairStepNow = useRef<(step: StepInfo) => void>(() => {})
  repairStepNow.current = (step) => {
    if (busyRef.current) {
      waitingStep.current = { id: step.id, repair: true }
      return
    }
    select(); setRepairing(step.id); setRepairBody(undefined); setMoreRepair({})
  }
  useEffect(() => {
    const waiting = waitingStep.current
    if (busy || !waiting) return
    waitingStep.current = undefined
    const step = model?.steps.find((entry) => entry.id === waiting.id)
    if (step && (waiting.repair ? !step.undone && step.missingInput : canEdit(step))) (waiting.repair ? repairStepNow : editStepNow).current(step)
  }, [busy, model])
  // A large model has thousands of faces: their list is made only while it is open (and once per result), since
  // laying thousands of options out again took UPS Atlas's every step tens of milliseconds.
  const [faceListOpen, setFaceListOpen] = useState(false)
  const manyFaces = (model?.shape.faces.length ?? 0) > 400
  const faceOptions = useMemo(() => !model ? null : !manyFaces || faceListOpen
    ? model.shape.faces.map((face, index) => <option key={index} value={index}>{faceLabel(face, model.bodies, unit)}</option>)
    : selected !== undefined && model.shape.faces[selected]
      ? <option value={selected}>{faceLabel(model.shape.faces[selected], model.bodies, unit)}</option> : null,
  [model, unit, manyFaces, faceListOpen, manyFaces && !faceListOpen ? selected : undefined])
  const editHistoryStep = useMemo(() => (step: StepInfo) => editStepNow.current(step), [])
  const repairHistoryStep = useMemo(() => (step: StepInfo) => repairStepNow.current(step), [])
  const keepStepNow = useRef<(step: StepInfo) => void>(() => {})
  keepStepNow.current = keepStep
  const keepHistoryStep = useMemo(() => (step: StepInfo) => keepStepNow.current(step), [])
  const menuHistoryStep = useMemo(() => (step: StepInfo, at: { x: number; y: number }) => setMenu({ step: step.id, ...at }), [])

  // An open tool's panel: beside what was clicked, in the view (the side panel keeps the Bodies list and History).
  const toolPanels = <>
            {measureKind && model && <MeasurePanel kind={measureKind} displayUnit={unit}
              readings={measureKind === 'point' ? pointReadings(measurePoints) : measurements} loading={measureKind !== 'point' && measuring}
              selections={measureKind === 'point' ? measurePoints.map((point, i) => ({
                key: `point:${i}`, label: `Point ${i + 1} · ${point.map((v) => format.format(displayLength(v, unit))).join(', ')}`
              })) : measurePicks.map((pick) => ({
                key: pickKey(pick), label: pick.kind === 'body' ? model.bodies[pick.body]?.name ?? 'Body' :
                  pick.kind === 'edge' ? `${model.bodies[edgeBody(pick.edge) ?? -1]?.name ?? 'Body'} · Edge ${pick.edge + 1}` :
                  pick.kind === 'vertex' ? `${model.bodies[pick.body]?.name ?? 'Body'} · Corner ${pick.point.map((v) => format.format(displayLength(v, unit))).join(', ')}` :
                  model.shape.faces[pick.face] ? faceLabel(model.shape.faces[pick.face], model.bodies, unit) : 'Face'
              }))}
              onKind={(kind) => { setMeasureKind(kind); setMeasurePoints([]) }}
              onRemove={(key) => key.startsWith('point:') ? setMeasurePoints((points) => points.filter((_, i) => `point:${i}` !== key))
                : setMeasurePicks((picks) => picks.filter((pick) => pickKey(pick) !== key))}
              onClose={closeMeasure} />}
            {stack && model && (
              <section aria-label="Stack & Place" className="grid max-h-[50%] shrink-0 gap-2 overflow-auto text-xs">
                <label className="grid gap-1">Target face
                  <select value={target ?? ''} className={inputCls} disabled={busy}
                    onChange={(e) => pickTarget(e.target.value === '' ? undefined : Number(e.target.value))}>
                    <option value="">Select a target face</option>
                    {model.shape.faces.map((face, i) => face.body === movingBody ? null : <option key={i} value={i}>{faceLabel(face, model.bodies, unit)}</option>)}
                  </select>
                </label>
                <StackOptions settings={stackSettings} onChange={setStackSettings} />
                <div className="flex gap-2">
                  <Btn size="sm" variant="primary" disabled={!canPlace} onClick={() => {
                    if (canPlace) mutate(() => applyStack(revision, placement))
                  }}>Place</Btn>
                  <Btn size="sm" disabled={busy} onClick={() => { cancelPlacement(); setError('') }}>Cancel</Btn>
                </div>
              </section>
            )}
            {model && transformKind && revision !== undefined && <TransformPanel key={transformKind}
              kind={transformKind} body={transformBody} bodies={model.bodies} busy={busy}
              snap={transformSnap} onSnap={setTransformSnap}
              preferredSnap={transformKind === 'move' ? preferences.moveStep : preferences.rotationSnap} onPivot={setTransformPivot}
              onBody={(body) => { clearPreview(); setTransformBody(body) }}
              onChange={keepPreview} onPreview={(body, transform) => livePreview(() => previewTransform(revision, { body, transform }))}
              onApply={(body, transform) => mutate(() => applyTransform(revision, { body, transform }))}
              onCancel={cancelTransform} />}
            {model && printCheck && <PrintCheckPanel findings={[...printChecks(model.shape), ...healthChecks(health ?? [])]}
              busy={busy} onPlate={(how) => { if (revision !== undefined) mutate(() => placeOnPlate(revision, how)) }}
              onFit={() => setFitPanel(true)} onClose={() => setPrintCheck(false)} />}
            {fitPanel && <FitPanel busy={busy} onClose={() => setFitPanel(false)} onTestPrint={() => {
              if (revision === undefined) return
              mutate(async () => {
                setNotice('Building the calibration model…')
                const next = await importModel(revision, { importName: 'Calibration model', data: await calibrationModel(), importFormat: 'step' })
                setNotice('8 test fits at 0.05–0.50 mm on a 10 mm pin. Print both pieces, then enter the first clearance that fits.')
                return next
              }, true)
            }} onThreadGauges={() => {
              if (revision === undefined) return
              mutate(async () => {
                setNotice('Building the P30 plug and 0.40/0.60/0.80/1.00 mm gauges…')
                const next = await addThreadGauges(revision)
                setNotice('Print the P30 plug and gauges axis-up, and save the smallest value that turns freely as Normal.')
                return next
              }, true)
            }} onSave={async (measured) => {
              try {
                await window.simplecad.saveCalibration(measured)
                await reloadCalibration()
                setNotice('Saved. Fits and threads rebuilt from now on use these clearances.')
              } catch (failure) {
                setError((failure as Error).message)
              }
            }} />}
            {model && editingMove && revision !== undefined && (() => {
              const step = model.steps.find((entry) => entry.id === editingMove && !entry.undone)
              return step?.faceSettings && <StepSettingsPanel key={step.id} kind={step.kind} name={step.name} busy={busy} preset={step.faceSettings}
                onCancel={() => setEditingMove(undefined)}
                onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: step.id, changes }))} />
            })()}
            {model && section && revision !== undefined && <SectionReplacePanel key={section.editing ?? 'new'} busy={busy}
              picked={sectionPicks.map((face) => model.shape.faces[face] ? faceLabel(model.shape.faces[face], model.bodies, unit) : 'Face')}
              preset={model.steps.find((step) => step.id === section.editing && !step.undone)?.faceSettings}
              onClear={() => { setSectionPicks([]); setSelected(undefined); clearPreview() }} onChange={keepPreview} onCancel={closeSection}
              onPreview={(inputs) => livePreview(() => previewSectionReplace(revision,
                { sectionReplacement: sectionPicks[0], sectionTarget: sectionPicks[1], inputs }))}
              onApply={(inputs) => mutate(() => applySectionReplace(revision,
                { sectionReplacement: sectionPicks[0], sectionTarget: sectionPicks[1], inputs }))}
              onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: section.editing!, changes }))} />}
            {model && arrange && revision !== undefined && (() => {
              const preset = model.steps.find((step) => step.id === arrange.editing && !step.undone)?.faceSettings
              const saved = (key: string) => arrange.editing ? Number(preset?.[key]) || 0 : 0
              return <ArrangePanel key={arrange.editing ?? 'new'} busy={busy}
                names={arrange.bodies.map((body) => model.bodies[body]?.name ?? '')} preset={preset}
                target={arrange.targetName} plate={arrange.plate} role={arrange.role} note={preview?.arrangement} move={arrange.move}
                contacts={arrange.repicked.contacts ? Object.keys(arrange.contacts).length : saved('contact_faces')}
                edges={arrange.repicked.edges ? arrange.edges.length : saved('boundary_edges')}
                onRole={arrangeRole}
                onPlate={arrangeOnPlate} pattern={arrange.pattern}
                onReset={() => { clearPreview(); setArrange({ ...arrange, move: [0, 0, 0] }) }}
                onChange={keepPreview} onCancel={closeArrange}
                onPreview={(inputs) => livePreview(() => previewArrange(revision, arrangeRequest(inputs)))}
                onApply={(inputs) => mutate(async () => {
                  const next = await applyArrange(revision, arrangeRequest(inputs))
                  closeArrange()
                  return next
                })}
                onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: arrange.editing!, changes }))} />
            })()}
            {model && construction && revision !== undefined && <ConstructionPanel key={`${construction.kind}:${construction.editing ?? 'new'}`}
              kind={construction.kind} busy={busy} axisFrom={construction.axisFrom}
              picked={{ faces: constructPicks.faces.length, edges: constructPicks.edges.length, points: constructPicks.points.length }}
              preset={model.steps.find((step) => step.id === construction.editing && !step.undone)?.faceSettings}
              onAxisFrom={(axisFrom) => setConstruction({ ...construction, axisFrom })}
              onClear={() => { setSelected(undefined); setConstructPicks({ faces: [], edges: [], points: [] }) }} onCancel={closeConstruction}
              onApply={(values) => mutate(() => applyConstruction(revision, { construction: construction.kind,
                faces: constructPicks.faces, edges: constructPicks.edges,
                inputs: construction.kind === 'plane_through_points' ? { ...values, points: constructPicks.points } : values }))}
              onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: construction.editing!, changes }))} />}
            {model && threadPair && revision !== undefined && (() => {
              const request = (inputs: ThreadedConnectionEdit['threadedConnection']['inputs'], align: boolean) =>
                ({ threadedConnection: { faces: [threadPicks[0], threadPicks[1]] as [number, number], align, inputs } })
              return <ThreadedConnectionPanel busy={busy}
                picked={threadPicks.map((face) => model.shape.faces[face] ? faceLabel(model.shape.faces[face], model.bodies, unit) : 'Face')}
                onClear={() => { setThreadPicks([]); setSelected(undefined); clearPreview() }} onChange={keepPreview} onCancel={closeThreadPair}
                onPreview={(inputs, align) => livePreview(() => previewThreadedConnection(revision, request(inputs, align)))}
                onApply={(inputs, align) => mutate(async () => {
                  const next = await applyThreadedConnection(revision, request(inputs, align))
                  closeThreadPair()
                  return next
                })} />
            })()}
            {model && clip && revision !== undefined && (() => {
              const request = (inputs: ClipJointEdit['clipJoint']['inputs']) => ({ clipJoint: { faces: [clipPicks[0], clipPicks[1]] as [number, number], inputs } })
              return <ClipJointPanel busy={busy} fits={clipFits}
                picked={clipPicks.map((face) => model.shape.faces[face] ? faceLabel(model.shape.faces[face], model.bodies, unit) : 'Face')}
                onClear={() => { setClipPicks([]); setSelected(undefined); clearPreview() }} onChange={keepPreview} onCancel={closeClip}
                onPreview={(inputs) => livePreview(() => previewClipJoint(revision, request(inputs)))}
                onApply={(inputs) => mutate(async () => {
                  const next = await applyClipJoint(revision, request(inputs))
                  closeClip()
                  return next
                })} />
            })()}
            {model && draftPicks && revision !== undefined && (() => {
              const body = model.shape.faces[draftPicks[0]]?.body ?? 0
              const request = (inputs: DraftInputs) => ({ bodyOperation: 'draft' as const, body, inputs: { ...inputs, faces: draftPicks } })
              return <DraftPanel busy={busy}
                picked={draftPicks.map((face) => model.shape.faces[face] ? faceLabel(model.shape.faces[face], model.bodies, unit) : 'Face')}
                onClear={() => { setDraftPicks([]); setSelected(undefined); clearPreview() }} onChange={keepPreview} onCancel={closeDraft}
                onPreview={(inputs) => livePreview(() => previewBodyOperation(revision, request(inputs)))}
                onApply={(inputs) => mutate(async () => {
                  const next = await applyBodyOperation(revision, request(inputs))
                  closeDraft()
                  return next
                })} />
            })()}
            {model && hinge && revision !== undefined && (() => {
              const fixed = hingeEdge === undefined ? undefined : edgeBody(hingeEdge)
              const request = (inputs: HingeEdit['hinge']['inputs']) => ({ hinge: { edge: hingeEdge!, swinging: hingeSwing!, inputs } })
              return <HingePanel busy={busy} edge={fixed === undefined ? undefined : `Along an edge of ${model.bodies[fixed]?.name}, which stays fixed.`}
                parts={model.bodies.flatMap((body, index) => body.visible && !body.empty && index !== fixed ? [{ index, name: body.name }] : [])}
                swinging={hingeSwing === -1 ? undefined : hingeSwing} onSwinging={setHingeSwing} onChange={keepPreview} onClose={closeHinge}
                onPreview={(inputs) => livePreview(() => previewHinge(revision, request(inputs)))}
                onApply={(inputs) => mutate(async () => {
                  const next = await applyHinge(revision, request(inputs))
                  closeHinge()
                  return next
                })} />
            })()}
            {model && edgeTool && revision !== undefined && <EdgeFinishPanel key={`${edgeTool.kind}:${edgeTool.editing ?? 'new'}`} at={edgePicks.join(',')}
              kind={edgeTool.kind} busy={busy} picked={edgePicks.length}
              body={edgePicks.length ? model.bodies[edgeBody(edgePicks[0]) ?? -1]?.name : undefined}
              preset={model.steps.find((step) => step.id === edgeTool.editing && !step.undone)?.faceSettings}
              onAll={pickAllEdges} onClear={() => setEdgePicks([])} onChange={keepPreview} onCancel={closeEdgeTool}
              onPreview={(value) => livePreview(() => previewEdgeFinish(revision, { edgeFinish: edgeTool.kind, edges: edgePicks, value }))}
              onApply={(value) => mutate(() => applyEdgeFinish(revision, { edgeFinish: edgeTool.kind, edges: edgePicks, value }))}
              onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: edgeTool.editing!, changes }))} />}
            {model && bodyTool && revision !== undefined && <BodyOperationPanel key={`${bodyTool.kind}:${bodyTool.editing ?? 'new'}`}
              kind={bodyTool.kind} bodies={model.bodies} body={transformBody} busy={busy} centre={bodyCentre}
              tools={bodyTool.tools} operation={bodyTool.operation}
              onTools={bodyTool.kind === 'boolean' && !bodyTool.editing ? (tools) => { clearPreview(); setBodyTool((tool) => tool && { ...tool, tools }) } : undefined}
              onOperation={(operation) => setBodyTool((tool) => tool && { ...tool, operation })}
              split={bodyTool.kind === 'split' ? { ...split, onAxis: (axis) => setSplit((s) => ({ ...s, axis })), onPosition: (position) => setSplit((s) => ({ ...s, position })) } : undefined}
              preset={model.steps.find((step) => step.id === bodyTool.editing && !step.undone)?.faceSettings}
              onBody={(body) => { clearPreview(); setTransformBody(body) }} onChange={keepPreview} onCancel={closeBodyTool}
              onPreview={(edit) => livePreview(() => previewBodyOperation(revision, edit))}
              onApply={(edit) => mutate(() => applyBodyOperation(revision, edit))}
              onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: bodyTool.editing!, changes }))} />}
            {shapePanel && revision !== undefined && <ShapePanel key={editingShape ?? 'new'} busy={busy} saved={savedShape}
              onApply={(edit) => shapeStep
                ? mutate(() => editSavedStep(revision, { editStepId: shapeStep.id, changes: edit.values }))
                : mutate(() => createShape(revision, edit), true)}
              onPreview={(edit) => {
                if (shapeStep) livePreview(() => previewSavedStep(revision, { editStepId: shapeStep.id, changes: edit.values }))
              }}
              onChange={keepPreview} onCancel={cancelShapePanel} />}
            {sketchTool && revision !== undefined && <SketchSolidPanel key={sketchTool} kind={sketchTool} sketches={sketches} bodies={patternBodies}
              busy={busy} onChange={keepPreview} onClose={closeSketchTool}
              onPreview={(edit) => livePreview(() => previewSketchSolid(revision, edit))}
              onApply={(edit) => mutate(() => applySketchSolid(revision, edit), true)} />}
            {matchingPart && revision !== undefined && <MatchingPartPanel threads={matchable} busy={busy}
              roundFace={selected !== undefined && !model?.shape.faces[selected]?.planar} at={String(selected)}
              onThread={(settings) => selected !== undefined && mutate(() => applyFace(revision, { face: selected, faceOperation: 'matching_thread', settings }))}
              onPreviewThread={(settings) => selected !== undefined && livePreview(() => previewFace(revision, { face: selected, faceOperation: 'matching_thread', settings }))}
              onChange={keepPreview} onClose={closeMatching}
              onPreview={(edit) => livePreview(() => previewShape(revision, edit))}
              onApply={(edit) => mutate(() => createShape(revision, edit), true)} />}
            {faceTool === 'text' && <TextPanel key={editingFace ?? 'new'} busy={busy} at={JSON.stringify([selected, holePosition])} preset={faceStep?.faceSettings}
              planar={!!faceStep || (selected !== undefined && !!model?.shape.faces[selected]?.planar)}
              onChange={keepPreview} onCancel={cancelFaceTool}
              onPreview={(settings) => void showFacePreview({ faceOperation: 'text', settings })}
              onApply={(settings) => commitFace({ faceOperation: 'text', settings })} />}
            {faceTool === 'vent_cut' && <VentPanel key={editingFace ?? 'new'} busy={busy}
              planar={!!faceStep || (selected !== undefined && !!model?.shape.faces[selected]?.planar)}
              preset={faceStep?.faceSettings} onChange={keepPreview} onCancel={cancelFaceTool}
              onApply={(settings) => commitFace({ faceOperation: 'vent_cut', settings })} />}
            {faceTool === 'resize_round' && <ResizePanel key={editingFace ?? 'new'} busy={busy}
              planar={!!faceStep || selected !== undefined}
              preset={faceStep?.faceSettings} onChange={keepPreview} onCancel={cancelFaceTool}
              onApply={(settings) => commitFace({ faceOperation: 'resize_round', settings })} />}
            {faceTool === 'shell' && <ShellPanel key={editingFace ?? 'new'} busy={busy}
              planar={!!faceStep || selected !== undefined}
              preset={faceStep?.faceSettings} onChange={keepPreview} onCancel={cancelFaceTool}
              onApply={(settings) => commitFace({ faceOperation: 'shell', settings })} />}
            {faceTool === 'offset_plane' && <OffsetPlanePanel key={editingFace ?? 'new'} busy={busy}
              planar={!!faceStep || (selected !== undefined && !!model?.shape.faces[selected]?.planar)}
              preset={faceStep?.faceSettings} onChange={keepPreview} onCancel={cancelFaceTool}
              onApply={(settings) => commitFace({ faceOperation: 'offset_plane', settings })} />}
            {faceTool === 'face_texture' && <TexturePanel key={editingFace ?? 'new'} busy={busy} at={String(selected)} preset={faceStep?.faceSettings}
              selected={!!faceStep || selected !== undefined}
              onChange={keepPreview} onCancel={cancelFaceTool}
              onPreview={(settings) => void showFacePreview({ faceOperation: 'face_texture', settings })}
              onApply={(settings) => commitFace({ faceOperation: 'face_texture', settings })} />}
            {model && faceTool === 'hole' && <HolePanel key={editingFace ?? 'new'} busy={busy} at={JSON.stringify([selected, holePosition])}
              bodies={model.bodies} body={movingBody} preset={faceStep?.faceSettings} initial={holeInitial}
              selected={!!faceStep || (selected !== undefined && !!model.shape.faces[selected]?.planar)}
              onChange={keepPreview} onCancel={cancelFaceTool}
              onPreview={(settings, untilBody) => showFacePreview({ faceOperation: 'hole', settings, untilBody, position: holePosition })}
              onApply={(settings, untilBody) => commitFace({ faceOperation: 'hole', settings, untilBody, position: holePosition })} />}
            {model && faceTool === 'thread' && <ThreadPanel key={editingFace ?? 'new'} busy={busy} at={String(selected)}
              preset={faceStep?.faceSettings}
              selected={!!faceStep || (selected !== undefined && !model.shape.faces[selected]?.planar)}
              onChange={keepPreview} onCancel={cancelFaceTool}
              onPreview={(settings) => showFacePreview({ faceOperation: 'thread', settings })}
              onApply={(settings) => commitFace({ faceOperation: 'thread', settings })} />}
            {model && repairStep && missingInput && <form aria-label={`Repair ${repairStep.name}`} className="grid gap-2 text-xs"
              onSubmit={(event) => {
                event.preventDefault()
                const body = missingInput.face && selected !== undefined ? model.shape.faces[selected]?.body : repairBody
                if (body === undefined || revision === undefined || moreMissing.some(({ objectId }) => moreRepair[objectId] === undefined)) return
                const more = moreMissing.map(({ objectId }) => ({ missingInputId: objectId, replacementBody: moreRepair[objectId] }))
                mutate(() => repairInput(revision, { repairStepId: repairStep.id, missingInputId: missingInput.objectId,
                  replacementBody: body, replacementFace: missingInput.face ? selected : undefined, ...(more.length ? { more } : {}) }))
              }}>
              <div className="font-semibold">Repair {repairStep.name}</div>
              {missingInput.face ? <p>Pick a target face to replace {missingInput.name}.</p> :
                [missingInput, ...moreMissing].map((input, i) => {
                  const value = i === 0 ? repairBody : moreRepair[input.objectId]
                  return <label key={input.objectId} className="grid gap-1">
                    {moreMissing.length ? `Replacement for ${input.name}` : 'Replacement tool'}
                    <select value={value ?? ''} className={inputCls} disabled={busy} onChange={(event) => {
                      const chosen = event.target.value === '' ? undefined : Number(event.target.value)
                      if (i === 0) setRepairBody(chosen)
                      else setMoreRepair(({ [input.objectId]: _, ...rest }) => chosen === undefined ? rest : { ...rest, [input.objectId]: chosen })
                    }}>
                      <option value="">Select a body</option>
                      {model.bodies.map((body, b) => body.empty ? null : <option key={b} value={b}>{body.name}</option>)}
                    </select>
                  </label>
                })}
              <div className="flex gap-2">
                <Btn size="sm" variant="primary" type="submit" disabled={busy || (missingInput.face ? selected === undefined
                  : repairBody === undefined || moreMissing.some(({ objectId }) => moreRepair[objectId] === undefined))}>Apply repair</Btn>
                <Btn size="sm" type="button" disabled={busy} onClick={() => { setRepairing(undefined); setError('') }}>Cancel</Btn>
              </div>
            </form>}
  </>
  const toolOpen = !idle || !!draftPicks || !!editingMove || printCheck || fitPanel

  return (
    <TooltipProvider>
      {menu && menuItems.length > 0 && <SelectionMenu at={menu} label={menuLabel} items={menuItems} onClose={() => setMenu(undefined)} />}
      <main className="flex h-screen flex-col bg-bg text-text">
        <TitleBar dark={dark} onToggleTheme={toggle} project={fileName} dirty={dirty} />
        <div role="toolbar" aria-label="Modeling tools" className="@container flex shrink-0 items-stretch gap-1 overflow-x-auto border-b border-border bg-panel px-2 py-1">
          <Menu>
            <MenuTrigger asChild><Btn variant="primary" size="sm" className="self-center">File</Btn></MenuTrigger>
            <MenuContent>
              {(['newBox', 'open', 'save', 'saveAs', 'slicer', 'settings', 'updates'] as CommandId[]).map((id) => {
                const command = commands[id]
                return <MenuItem key={id} disabled={!actions[id].enabled} onSelect={actions[id].run}
                  shortcut={'shortcut' in command ? command.shortcut : undefined}>{command.label}</MenuItem>
              })}
              <MenuItem disabled={!ready} onSelect={importSolid}>Import model</MenuItem>
              {(['step', 'stl', 'obj', '3mf'] as const).map((format) =>
                <MenuItem key={format} disabled={!ready || (format === 'step'
                  ? !model?.bodies.some((body) => body.visible && !body.empty)
                  : !model?.shape.indices.length)}
                  onSelect={() => exportProject(format)}>Export {format.toUpperCase()}</MenuItem>)}
            </MenuContent>
          </Menu>
          <Ribbon actions={actions} active={{
            shape: shapePanel, move: transformKind === 'move', rotate: transformKind === 'rotate', stack, arrange: !!arrange, sectionReplace: !!section, measure: !!measureKind, printCheck,
            hole: faceTool === 'hole', thread: faceTool === 'thread', text: faceTool === 'text', faceTexture: faceTool === 'face_texture',
            offsetPlane: faceTool === 'offset_plane', shell: faceTool === 'shell', matchingPart, mirror: bodyTool?.kind === 'mirror',
            rectangularPattern: bodyTool?.kind === 'rectangular_pattern', circularPattern: bodyTool?.kind === 'circular_pattern',
            scale: bodyTool?.kind === 'scale', combine: bodyTool?.kind === 'boolean', split: bodyTool?.kind === 'split',
            fillet: edgeTool?.kind === 'fillet', chamfer: edgeTool?.kind === 'chamfer', hinge, clipJoint: clip, threadedConnection: threadPair
          }} />
          <IconBtn label={commands.undo.label} shortcut={commands.undo.shortcut} disabled={!actions.undo.enabled} onClick={actions.undo.run}><Undo2 className="size-4" /></IconBtn>
          <IconBtn label={commands.redo.label} shortcut={commands.redo.shortcut} disabled={!actions.redo.enabled} onClick={actions.redo.run}><Redo2 className="size-4" /></IconBtn>
          <div className="ml-auto flex items-center">
            <IconBtn label={commands.fit.label} shortcut={commands.fit.shortcut} disabled={!actions.fit.enabled} onClick={actions.fit.run}><Focus className="size-4" /></IconBtn>
            <IconBtn label="Command search" shortcut="Mod-K" onClick={() => setSearchOpen(true)}><Search className="size-4" /></IconBtn>
          </div>
        </div>
        {recovery && (
          <section aria-label="Unsaved work from last time" className="flex shrink-0 items-center gap-2 border-b border-border bg-panel px-3 py-1.5 text-xs">
            <span className="min-w-0 flex-1">SimpleCAD closed unexpectedly. There is unsaved work from {recovery}.</span>
            <Btn variant="primary" size="sm" disabled={!ready} onClick={recover}>Recover</Btn>
            <Btn size="sm" onClick={discardRecovery}>Discard</Btn>
          </section>
        )}
        <div className="flex min-h-0 flex-1">
          <Viewport
            hint={model && !model.bodies.length && !preview ? 'Add a shape, draw a sketch or import a model to begin.' : undefined}
            shape={model?.shape} shown={preview} selected={selected} showEdges={showEdges} frame={frame}
            readViewFrame={readViewFrame}
            placingBody={stack ? movingBody : undefined}
            transform={transformKind && transformBody !== undefined && revision !== undefined ? {
              kind: transformKind, body: transformBody, enabled: ready, snap: transformSnap, pivot: transformPivot,
              formatLength: (mm) => `${format.format(displayLength(mm, unit))} ${unit}`, magnets: model?.bodies.map((body) => body.name),
              onCommit: (transform) => mutate(() => applyTransform(revision, { body: transformBody, transform }))
            } : arrangeDrag ?? stackDrag ?? partsDrag}
            outline={arrange ? preview?.arrangement?.boundary : stackGuides?.lines}
            labels={stackGuides?.labels}
            marked={arrange ? preview?.arrangement?.marked : undefined}
            canPull={canPullFace}
            onContextMenu={(face, x, y) => {
              if (!ready || !idle) return
              // Empty space: what can be done to the view and the selection, which stays.
              if (face === undefined) {
                setMenu({ view: true, x, y })
                return
              }
              // As 0.4.4's select_under: a part outside the selection replaces it; one inside keeps every chosen
              // part, so two parts get Subtract and Join.
              if (!chosenBodies.includes(model!.shape.faces[face].body)) clickPart(face, undefined, false)
              setMenu({ face, x, y })
            }}
            onPickEdge={arrange?.role === 'edges' && ready ? pickArrangeEdge
              : edgeTool && !edgeTool.editing && ready ? pickEdge
              : hinge && ready ? pickHingeEdge
              : (measureKind === 'edge' || measureKind === 'vertex') && ready ? pickMeasureEdge
              : (constructionPhase === 'edges' || constructionPhase === 'points') && ready ? pickConstructionEdge : undefined}
            pickedEdges={arrange ? arrange.edges : edgeTool ? edgePicks : hinge ? hingeEdges : measureKind ? measuredEdges : selectedEdge ? selectedEdge.edges : measuredEdges}
            toolOverlay={toolOpen && (arrange || transformKind || stack) ? 'dock' : toolOpen}
            overlay={toolOpen ? <section aria-label="Tool" data-tool-panel="" className="grid w-72 gap-2 overflow-y-auto rounded-xl border border-border bg-elev/95 p-3 text-xs shadow-lg backdrop-blur [&>form]:max-h-none">{toolPanels}</section>
              : idle && model && (selectedFace || selectedEdge || chosenBodies.length || blocked) ? <div className="grid justify-items-start gap-1.5">
              {blocked && <section aria-label="Part can't change" className="max-w-sm rounded-xl border border-border bg-elev/95 p-2 text-xs shadow-lg backdrop-blur">
                <p><strong>{blocked.body.name}</strong> can't change until <strong>{blocked.step.name}</strong> is kept as it is or repaired.
                  {blocked.step.message ? ` ${blocked.step.message}` : ''}</p>
                <div className="mt-1.5 flex gap-1.5">
                  <Btn size="sm" variant="primary" disabled={!ready} onClick={() => keepStep(blocked.step)}>{keepLabel(blocked.step)}</Btn>
                  {blocked.step.missingInput && <Btn size="sm" disabled={!ready} onClick={() => repairHistoryStep(blocked.step)}>Repair input</Btn>}
                </div>
              </section>}
              {error && <p data-testid="selection-error" className="max-w-sm rounded-md bg-elev/95 px-2 py-1 text-xs text-danger shadow">{error}</p>}
              {selectionKinds.length > 0 && !blocked && <ContextBar actions={barActions} kinds={selectionKinds}
                pull={selectedFace && chosenBodies.length <= 1 ? { distance, canPull: canPullFace, distanceRef: distanceField, onPull: () => pull(value),
                  onDistance: (next) => { setDistance(next); setError('') } } : undefined}
                edge={selectedEdge ? { kind: edgeFinish.kind, size: edgeFinish.size, count: selectedEdge.edges.length, canApply: ready && edgeSize > 0,
                  onKind: (kind) => setEdgeFinish((finish) => ({ ...finish, kind })),
                  onSize: (size) => { setEdgeFinish((finish) => ({ ...finish, size })); setError('') }, onApply: applyEdge } : undefined} />}
            </div> : undefined}
            onBoxSelect={idle && ready ? boxSelect : undefined}
            onSelectEdge={idle && ready ? (edge, point, adding) => {
              // Shift, Ctrl or Cmd adds an edge, or takes it away again; a plain click starts over with this one.
              const kept = adding ? selectedEdge?.edges ?? [] : []
              const edges = kept.includes(edge) ? kept.filter((e) => e !== edge) : [...kept, edge]
              select()
              setEdgeFinish((finish) => ({ ...finish, size: adding ? finish.size : '' }))
              setSelectedEdge(edges.length ? { edges, point } : undefined)
            } : undefined}
            handles={modelHandles.length ? modelHandles : undefined}
            plane={splitPlane && { centre: splitPlane.centre, normal: splitPlane.normal, size: splitPlane.size }}
            onOpenBody={idle && ready ? openPart : undefined}
            chosen={combining && transformBody !== undefined ? [transformBody] : chosenBodies}
            measurePoints={measureKind === 'point' && ready ? { points: measurePoints, format: (mm) => `${format.format(displayLength(mm, unit))} ${unit}`,
              onPick: (point) => setMeasurePoints((points) => points.length >= 2 ? [point] : [...points, point]) } : undefined}
            roles={combining ? { kept: transformBody, tools: (bodyTool.tools ?? []).filter((tool) => tool !== transformBody), operation: bodyTool.operation ?? 'join' } : undefined}
            onSelect={(face, point, adding) => {
              if (!ready || shapePanel || sketchTool) return
              if (matchingPart) {
                if (face !== undefined) { clearPreview(); setSelected(face) }
                return
              }
              if (arrange?.role) {
                if (face !== undefined) pickArrangeFace(face)
                else if (arrange.role === 'target') arrangeOnPlate(true)
                return
              }
              if (section) {
                if (face !== undefined && !section.editing) pickSectionFace(face)
                return
              }
              if (clip) {
                if (face !== undefined) pickClipFace(face)
                return
              }
              if (draftPicks) {
                if (face !== undefined) pickDraftFace(face)
                return
              }
              if (threadPair) {
                if (face !== undefined) pickThreadFace(face)
                return
              }
              if (construction) {
                if (face !== undefined && constructionPhase === 'faces') {
                  setSelected(face)
                  setConstructPicks((picks) => ({ ...picks, faces: [...picks.faces, face] }))
                }
                return
              }
              if (measureKind) {
                if (face !== undefined) {
                  if (measureKind === 'body') pickMeasure({ kind: 'body', body: model.shape.faces[face].body })
                  else {
                    setSelected(face)
                    pickMeasure({ kind: 'face', face })
                  }
                }
              } else if (bodyTool?.kind === 'boolean' && !bodyTool.editing) {
                // As 0.2.0's Combine: the first part clicked is kept; each other part clicked is added as a tool, or
                // taken away again. The model is picked under a preview too.
                if (face === undefined) return
                const body = model.shape.faces[face].body
                clearPreview()
                if (transformBody === undefined) setTransformBody(body)
                else if (body !== transformBody) {
                  const tools = bodyTool.tools ?? []
                  setBodyTool({ ...bodyTool, tools: tools.includes(body) ? tools.filter((tool) => tool !== body) : [...tools, body] })
                }
              } else if (transformKind || bodyTool) {
                if (face !== undefined) {
                  clearPreview()
                  setTransformBody(model.shape.faces[face]?.body)
                }
              } else if (!stack) clickPart(face, point, !!adding)
              else if (face !== undefined && face !== target && model.shape.faces[face]?.body !== movingBody) {
                pickTarget(face)
              }
            }}
            onDrag={(next, commit) => {
              setDistance(String(next))
              if (commit) pull(next)
            }}
            onDragCancel={() => setDistance('')}
            onError={setViewportError}
          />
          <aside aria-label="Model inspector" className="flex min-h-0 w-56 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border bg-panel p-3">
            <div className="flex items-center justify-between border-b border-border pb-2 text-xs font-semibold">Bodies</div>
            <ul aria-label="Bodies" className="grid max-h-[40%] min-h-16 shrink-0 auto-rows-min gap-1 overflow-auto">
              {bodyTree.map((entry) => entry.group === undefined ? bodyRow(entry.body) : (
                <li key={`group:${entry.group}`} className="grid gap-1">
                  <div className="flex items-center gap-2 px-2 py-1 font-medium">
                    <Folder className="size-4 shrink-0 text-text-2" />
                    <span className="min-w-0 flex-1 truncate">{entry.group}</span>
                    <IconBtn label={`Ungroup ${entry.group}`} disabled={!ready} onClick={() => {
                      if (revision !== undefined) mutate(() => ungroup(revision, entry.group!))
                    }}><Ungroup className="size-3.5" /></IconBtn>
                    <IconBtn label={`Delete ${entry.group}`} disabled={!ready || !idle}
                      onClick={() => removeBodies(model?.groups.find((group) => group.name === entry.group)?.members ?? [], entry.group)}>
                      <Trash2 className="size-3.5" />
                    </IconBtn>
                  </div>
                  <ul aria-label={entry.group} className="ml-4 grid gap-1">{entry.members.map(bodyRow)}</ul>
                </li>
              ))}
            </ul>
            {/* Faces are picked in the view; this list is the keyboard's way, shown only while it has the focus. */}
            <label className="sr-only grid gap-1 text-xs text-text-2 focus-within:not-sr-only">
              Planar face
              <select value={selected ?? ''} disabled={!ready || stack || !!transformKind} className={`${inputCls} w-full`}
                onFocus={() => setFaceListOpen(true)} onPointerDown={() => setFaceListOpen(true)} onBlur={() => setFaceListOpen(false)}
                onChange={(e) => {
                  const face = e.target.value === '' ? undefined : Number(e.target.value)
                  if (arrange?.role === 'target' || arrange?.role === 'contact') {
                    if (face !== undefined) pickArrangeFace(face)
                  } else if (section) {
                    if (face !== undefined && !section.editing) pickSectionFace(face)
                  } else if (clip) {
                    if (face !== undefined) pickClipFace(face)
                  } else if (draftPicks) {
                    if (face !== undefined) pickDraftFace(face)
                  } else if (threadPair) {
                    if (face !== undefined) pickThreadFace(face)
                  } else if (construction) {
                    if (face !== undefined && constructionPhase === 'faces') {
                      setSelected(face)
                      setConstructPicks((picks) => ({ ...picks, faces: [...picks.faces, face] }))
                    }
                  } else if (measureKind === 'face') {
                    setSelected(face)
                    if (face !== undefined) pickMeasure({ kind: 'face', face })
                  } else clickPart(face, undefined, false)
                }}>
                <option value="">Select a face</option>
                {faceOptions}
              </select>
            </label>
            <div className="border-b border-border pb-2 pt-2 text-xs font-semibold">History</div>
            <HistoryList ref={historyList} steps={model?.steps ?? []} repairing={repairing}
              editing={[editingFace, editingShape, bodyTool?.editing, edgeTool?.editing, construction?.editing, arrange?.editing, section?.editing, editingMove]}
              onEdit={editHistoryStep} onRepair={repairHistoryStep} onKeep={keepHistoryStep} onMenu={menuHistoryStep} />
          </aside>
        </div>
        {Object.entries(warnings).map(([kind, message]) => message && (
          <div key={kind} role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border bg-panel px-2 py-1.5 text-xs text-danger">
            <span className="min-w-0 flex-1">{message}</span>
            <Btn size="sm" disabled={busy} onClick={() => saveRef.current(false)}>Save now</Btn>
            {kind === 'memory' && <Btn size="sm" disabled={busy} onClick={() => void restartEngine().catch((failure: Error) => setError(failure.message))}>Restart engine</Btn>}
            <Btn size="sm" onClick={() => setWarnings((now) => ({ ...now, [kind]: '' }))}>Dismiss</Btn>
          </div>
        ))}
        <footer className="grid shrink-0 grid-cols-[1fr_auto] items-center gap-2 border-t border-border bg-panel px-2 py-1">
          <div className="min-w-0 text-xs text-text-2">
            <span data-testid="engine-status" role="status" data-preview={preview ? 'shown' : ''}>
              {model ? `Engine ready · ${format.format(displayLength(model.shape.volume, unit, 3))} ${unit}³` : 'Starting the geometry engine…'}
            </span>
            {model?.notes.map((note) => <div key={note}>{note}</div>)}
            {viewportError && <div className="text-danger" role="alert">{viewportError}</div>}
            {error && <div className="text-danger" role="alert">{error}</div>}
            {notice && <div role="status" aria-label="Notice">{notice}</div>}
            <span data-testid="engine-connections" className="sr-only">{connections}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Menu>
              <MenuTrigger asChild><IconBtn label="More actions" tip={false}><Ellipsis className="size-4" /></IconBtn></MenuTrigger>
              <MenuContent side="top" align="end">
                <MenuItem onSelect={() => setShowEdges((v) => !v)}>{showEdges ? 'Hide edges' : 'Show edges'}</MenuItem>
                <MenuItem disabled={!actions.fit.enabled} onSelect={actions.fit.run}>{commands.fit.label}</MenuItem>
                <MenuItem disabled={!actions.selectAll.enabled} onSelect={actions.selectAll.run}>{commands.selectAll.label}</MenuItem>
                <MenuItem disabled={!actions.clear.enabled} onSelect={actions.clear.run}>{commands.clear.label}</MenuItem>
              </MenuContent>
            </Menu>
          </div>
        </footer>
        {sketchEditor && revision !== undefined && <SketchEditor key={sketchEditor.id} revision={revision}
          initial={sketchEditor.recipe} facePlane={sketchEditor.facePlane} error={error} busy={busy} onClose={closeSketchEditor}
          constructionPlanes={model?.steps.flatMap((step) => !step.undone && step.constructionPlane
            ? [{ id: `construction:${step.id}`, name: step.name, plane: step.constructionPlane }] : []) ?? []}
          onApply={(recipe) => mutate(() => applySketchDraft(revision, { sketchDraft: {
            id: sketchEditor.id, creating: sketchEditor.creating, recipe: JSON.stringify(recipe)
          } }))} />}
        {settingsOpen && <PreferencesDialog current={preferences} onClose={() => setSettingsOpen(false)}
          onApply={(next) => { applyPreferences(next); setSettingsOpen(false) }} />}
        {searchOpen && <CommandSearch actions={{ ...barActions, ...actions }} close={() => setSearchOpen(false)} />}
      </main>
    </TooltipProvider>
  )
}
