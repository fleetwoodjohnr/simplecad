import { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Ellipsis, Eye, EyeOff, Focus, Folder, PanelRightClose, PanelRightOpen, Search, SquareSplitHorizontal, Trash2, Ungroup, X } from 'lucide-react'
import { FITTED_STYLES } from '@/shared/engine-protocol'
import { defaultPrinter } from '@/shared/printing'
import { isDrawer, itemFor, MAX_ITEMS, newDrawer, placed, problemsOf, turned, type Drawer, type DrawerItem } from '@/shared/organizer'
import type { Fit, FittedStyle, JoinEdit, HoleWall, SwitchFit, SnapCandidate, DeleteTarget, DependentChoice, ArrangeEdit, ConstructionEdit, BodyHealth, ClipJointEdit, ThreadedConnectionEdit, HingeEdit, DisplayShape, FaceOperation, HoleSettings, MeasurePick, Measurement, ModelResult, StackEdit, StepInfo, TextNote, TextSettings, Transform, Vec3, ViewFrame, EngineWarning } from '@/shared/engine-protocol'
import { cleanColour, displayLength, MOST_RECENT_COLOURS } from '@/shared/preferences'
import { basePlanes, type SketchPlane, type SketchRecipe } from '@/shared/sketch'
import { readTextFrame } from '../state/engine'
import { deletePlan, fittedKinds, holeSteps, isTextureOf, renameBody, setAppearance, remove, copyParts, readClosestPoint, readSnapPoints, applySectionReplace, readExtents, previewSectionReplace, applyArrange, previewArrange, applyOrganizer, previewOrganizer, applyConstruction, previewConstruction, bodyHealth, groupBodies, placeOnPlate, reloadCalibration, calibrationModel, addThreadGauges, moveBodies, previewHinge, applyHinge, previewClipJoint, applyClipJoint, previewThreadedConnection, applyThreadedConnection, ungroup, applyBodyOperation, previewBodyOperation, applyEdgeFinish, previewEdgeFinish, roundFaces, applySketchDraft, applySketchSolid, previewSketchSolid, previewShape, readSwitchFit, readSketch, applyFace, applyPull, applyStack, suggestFits, previewJoin, applyJoin, previewLineUp, applyLineUp, connectFaces, applyTransform, cancelQueuedStackPreview, createShape, editSavedStep, exportModel, importModel, keepLastGood, measure, onEngineConnected, onEngineWarning, restartEngine, openSession, previewFace, previewPull, previewSavedStep, previewStack, previewTransform, repairInput, showBody, stepHistory } from '../state/engine'
import { Btn, IconBtn, Menu, MenuContent, MenuItem, MenuTrigger, TooltipProvider, inputCls, previewPace } from '../ui'
import { ToolRail, UndoRedo, railTools } from './ToolRail'
import { HistoryList, canEdit, keepLabel } from './HistoryList'
import { DeleteDialog, type DeleteQuestion } from './DeleteDialog'
import { PreviewBar, ProjectView, SectionBar, ViewCorner, ViewMenu, type Section } from './ViewBar'
import { faceBeside, type SnapPoint } from '../viewport/snapping'
import { defaultMode, effectiveModes, initialViews, viewLabels, viewMenuLabels, withParts } from '../viewport/display'
import { SelectionMenu, isMenuKey, type MenuEntry } from './SelectionMenu'
import { ContextBar, barLabel, selectionTools, type BarActions, type BarTool, type SelectionKind } from './ContextBar'
import { BodyOperationPanel, bodyOperationLabels, type BodyOperation } from './BodyOperationPanel'
import { EdgeFinishPanel } from './EdgeFinishPanel'
import { ArrangePanel, type ArrangeRole } from './ArrangePanel'
import { OrganizerPanel } from './OrganizerPanel'
import { OrganizerPlan } from './OrganizerPlan'
import { SectionReplacePanel } from './SectionReplacePanel'
import { StepSettingsPanel } from './StepSettingsPanel'
import type { Box as LineUpBox } from '@/shared/lineUp'
import { LineUpPanel } from './LineUpPanel'
import { ConnectPanel, type Joint } from './ConnectPanel'
import { PrintCheckPanel } from './PrintCheckPanel'
import { FitPanel } from './FitPanel'
import { HingePanel } from './HingePanel'
import { ClipJointPanel } from './ClipJointPanel'
import { anyUnfit, Coordinate, JointPositions, type Placing } from './JointPositions'
import { directions, halfBox, halfSize, middleAt, movedTo, onFace, placeOf, sameText, settingsAt, sizedTo, turnedTo, type TextPlace } from './textPlacing'
import { distances, faceTargets, moveTogether, originsOf, placeAt, sameSpot, sidesSeen, snapSpot, type Spots } from './jointSpots'
import { ColourPanel, type LookDraft } from './ColourPanel'
import { DraftPanel, type DraftInputs } from './DraftPanel'
import { ThreadedConnectionPanel } from './ThreadedConnectionPanel'
import { healthChecks, printChecks } from './printability'
import { ConstructionPanel, constructionLabels, needs, type Construction } from './ConstructionPanel'
import { Viewport, snapped, type ModelHandle } from '../viewport/Viewport'
import type { TransformView } from '../viewport/transform'
import { TitleBar } from './TitleBar'
import { CommandSearch } from './CommandSearch'
import { ShapePanel } from './ShapePanel'
import { SketchEditor } from './SketchEditor'
import { SketchSolidPanel } from './SketchSolidPanel'
import { defaultHoleSettings, defaultThreadSettings, type RoundPlace } from './HolePanel'
import { MeasurePanel } from './MeasurePanel'
import { MatchingPartPanel } from './MatchingPartPanel'
import { PreferencesDialog } from './PreferencesDialog'
import { ShortcutSheet } from './ShortcutSheet'
import { SizePanel } from './SizePanel'
import { StartScreen } from './StartScreen'
import { usePreferences, useTheme } from './preferences'
import { blocksPull, keptOnRestart, keptOnSelect, leavesIdle, makesNothing, toolOf, type ActiveTool, type ProfileTool, type ToolOf, type ToolType } from './activeTool'
import { faceLabel, format, pickKey, pointReadings, sketchPlane, facesMeet } from './describe'
import { defaultStack, lineUpTo, StackPanel, stackDragOf, stackFits, stackGuidesOf, type StackFit } from './StackTool'
import { JoinRow, joinsFor, joinWith } from './JoinRow'
import { useNudge, usePlaceNudge } from './useNudge'
import { toolForm, useShortcuts } from './useShortcuts'
import { useProjectFiles } from './useProjectFiles'
import { TransformPanel } from './TransformPanel'
import { defaultTextSettings } from './TextPanel'
import { defaultOffsetPlane, defaultResize, defaultShell, defaultVent } from './OffsetPlanePanel'
import { defaultTextureSettings, MOST_FACES } from './TexturePanel'
import { FaceToolPanels } from './FaceToolPanels'
import { RepairForm } from './RepairForm'
import { commands, COMMAND_IDS, DEFAULT_SHORTCUTS, type CommandActions, type CommandId } from './commands'
import { effectiveMouse, effectiveShortcuts } from '@/shared/controls'

/** The commands that open a tool: with another open, that one is finished first. */
const startsTool = ['shape', 'organizer', 'arrange', 'stack', 'connect', 'lineUp', 'sketch', 'offsetPlane', 'shell', 'vent', 'extrude', 'revolve', 'sweep', 'loft',
  'path_pattern', 'hole', 'thread', 'matchingPart', 'measure', 'move', 'rotate', 'mirror', 'rectangularPattern', 'circularPattern', 'scale',
  'midplane', 'planeAtAngle', 'planeThroughPoints', 'tangentPlane', 'axis', 'point', 'fillet', 'chamfer', 'hinge', 'threadedConnection', 'clipJoint',
  'draft', 'sectionReplace', 'split', 'combine', 'text', 'faceTexture'] as const satisfies readonly CommandId[]
/** The tools that change the chosen part: refused while the step it waits on has lost an input. */
const changesBody: CommandId[] = ['move', 'rotate', 'scale', 'mirror', 'rectangularPattern', 'circularPattern', 'combine', 'split',
  'sectionReplace', 'shell', 'draft', 'vent', 'fillet', 'chamfer', 'hinge', 'clipJoint', 'threadedConnection', 'pushPull', 'hole',
  'thread', 'matchingPart', 'text', 'faceTexture', 'stack', 'lineUp', 'arrange']

export function App() {
  const { preferences, apply: applyPreferences, loaded: preferencesLoaded } = usePreferences()
  const unit = preferences.displayUnit
  const dark = useTheme(preferences.theme)
  // Open, and on which tab: the shortcut sheet's button goes straight to Controls.
  const [settingsOpen, setSettingsOpen] = useState<false | 'general' | 'controls'>(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  /** The right-hand panel (parts, History, the size); it shows anyway while a tool is open, whose settings are there. */
  const [inspectorShown, setInspectorShown] = useState(true)
  /** The model revision a sketch just saved made: until anything else changes or is chosen, the bar offers Extrude. */
  const [sketchedAt, setSketchedAt] = useState<number>()
  /** The revision a drag of the chosen parts made. */
  const [droppedAt, setDroppedAt] = useState<number>()
  /** Section view: not saved, and it changes no part. */
  const [sectionView, setSectionView] = useState<Section>()
  /** A delete waiting for the user to choose what happens to the steps that use what goes. */
  const [deleteAsk, setDeleteAsk] = useState<{ what: string; target: DeleteTarget; revision: number } & DeleteQuestion>()
  const toggle = () => applyPreferences({ ...preferences, theme: dark ? 'light' : 'dark' })
  const [model, setModel] = useState<ModelResult>()
  const [preview, setPreview] = useState<DisplayShape>()
  const [selected, setSelected] = useState<number>()
  const [holePosition, setHolePosition] = useState<Vec3>()
  /** The open tool and what it was opened with; its picks are kept apart. */
  const [tool, setTool] = useState<ActiveTool>()
  const stackTool = toolOf(tool, 'stack')
  const stack = !!stackTool
  const lineUp = tool?.type === 'lineUp'
  /** The chosen parts were clicked one by one, so Align has a first and a last. A box selection has no order. */
  const [orderKnown, setOrderKnown] = useState(true)
  const shapePanel = tool?.type === 'shape'
  const editingShape = toolOf(tool, 'shape')?.editing
  const faceTool = toolOf(tool, 'face')?.op
  const editingFace = toolOf(tool, 'face')?.editing
  // Text on the clicked face: where its offsets are measured from (the engine's own frame), the offsets as they
  // stand, and where a drag of its handle started.
  const [textFrame, setTextFrame] = useState<{ face: number; center: Vec3; x: Vec3; y: Vec3 }>()
  /** Text's settings as changed in its panel or on the model, and what its last preview said of where it is. */
  const [textDraft, setTextDraft] = useState<TextSettings>()
  const [textNote, setTextNote] = useState<TextNote>()
  const textDrag = useRef<{ place: TextPlace; settings: TextSettings }>(undefined)
  /** The joint or hole whose numbers show, and what they count from. */
  const [spotChosen, setSpotChosen] = useState(0)
  const [measureFrom, setMeasureFrom] = useState('sides')
  const textOpenedAt = useRef<Vec3>(undefined)
  const transformKind = toolOf(tool, 'transform')?.kind
  const bodyTool = toolOf(tool, 'body')
  const edgeTool = toolOf(tool, 'edgeFinish')
  const hinge = tool?.type === 'hinge'
  const clip = tool?.type === 'clip'
  const draftPicks = toolOf(tool, 'draft')?.picks
  const threadPair = tool?.type === 'threadPair'
  const construction = toolOf(tool, 'construction')
  const arrange = toolOf(tool, 'arrange')
  const organizer = toolOf(tool, 'organizer')
  const section = toolOf(tool, 'section')
  const measureKind = toolOf(tool, 'measure')?.kind
  const sketchTool = toolOf(tool, 'sketchSolid')?.kind
  const matchingPart = tool?.type === 'matchingPart'
  const editingMove = toolOf(tool, 'stepSettings')?.step
  /** A tool that takes over the view's clicks and the keys is open. */
  const toolEngaged = !!tool && !leavesIdle(tool)
  /** Closes the open tool if it is this one. */
  const closeTool = (type: ToolType) => setTool((open) => open?.type === type ? undefined : open)
  /** Changes the open tool's settings if it is this one. */
  const updateTool = <T extends ToolType>(type: T, change: (open: ToolOf<T>) => Partial<ToolOf<T>>) =>
    setTool((open) => open?.type === type ? { ...open, ...change(open as ToolOf<T>) } : open)
  /** 0.2.0's point-to-point Measure: the snapped points clicked (a third click starts again). */
  const [measurePoints, setMeasurePoints] = useState<Vec3[]>([])
  const [measurePicks, setMeasurePicks] = useState<MeasurePick[]>([])
  const [measurements, setMeasurements] = useState<Measurement[]>([])
  const [measuring, setMeasuring] = useState(false)
  const [sketchEditor, setSketchEditor] = useState<{ id: string; creating: boolean; recipe: SketchRecipe; facePlane?: SketchPlane }>()
  const [edgePicks, setEdgePicks] = useState<number[]>([])
  /** The Hinge tool's picked edge on the fixed part, and the part that swings. */
  const [hingeEdge, setHingeEdge] = useState<number>()
  const [hingeSwing, setHingeSwing] = useState<number>()
  /** Clip Joint's two picked faces, and the printer's clearance for each fit. */
  const [clipPicks, setClipPicks] = useState<number[]>([])
  /** The joints placed by hand, in the open Clip tool and in History's edit of a joint ([] there: automatic). */
  const [clipSpots, setClipSpots] = useState<Spots>()
  const [stepSpots, setStepSpots] = useState<Spots>()
  /** The Hole tool's places, once moved. */
  const [holeSpots, setHoleSpots] = useState<Spots>()
  const [holePlace, setHolePlace] = useState<RoundPlace>()
  /** The holes ticked to be worked on together. */
  const [holeTicked, setHoleTicked] = useState<number[]>([])
  /** A round side's hole being slid along it: where it started, to go back to if the drag is cancelled. */
  const holeSlide = useRef<{ from: number; before?: RoundPlace }>(undefined)
  const spotDrag = useRef<{ before?: Spots; from: Spots } | undefined>(undefined)
  /** Dropped: the places that moved, where they went, and where they were. */
  const spotDrop = useRef<{ indices: number[]; spots: Spots; before?: Spots } | undefined>(undefined)
  const [clipFits, setClipFits] = useState<Record<string, number>>()
  const [fitsMeasured, setFitsMeasured] = useState<boolean>()
  /** The Threaded connection's two picked round faces. */
  const [threadPicks, setThreadPicks] = useState<number[]>([])
  const [sectionPicks, setSectionPicks] = useState<number[]>([])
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
  const sectionFrom = useRef<number>(undefined)
  const [transformBody, setTransformBody] = useState<number>()
  const [transformSnap, setTransformSnap] = useState(0)
  const [transformPivot, setTransformPivot] = useState<Vec3>()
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
  const [stackPrepared, setStackPrepared] = useState<{ edit: StackEdit | JoinEdit; revision: number }>()
  /** How the parts could go together, the likeliest first, and which is shown. */
  const [fits, setFits] = useState<{ list: StackFit[]; at: number }>()
  /** Counts what Stack was last asked for, so suggestions that come after something else was picked are dropped. */
  const asked = useRef(0)
  /** The two parts of a joint, shown pulled apart. */
  const [apart, setApart] = useState(false)
  /** The joint Stack makes with the placement, the one pointed at, and why that can't be made. */
  const [joining, setJoining] = useState<{ chosen?: Joint; pointed?: Joint; refused?: string }>({})
  const [distance, setDistance] = useState('')
  /** How parts are drawn: view settings only, kept while the project is open. */
  const [views, setViews] = useState(initialViews)
  /** The part or group whose name is being typed over in the Bodies list. */
  const [renaming, setRenaming] = useState<string>()
  useEffect(() => setViews((now) => ({ ...initialViews, opacity: now.opacity })), [model?.checkpoint.session])
  const [frame, setFrame] = useState(0)
  /** A Fit selection: the parts framed, for that frame only. */
  const [fitting, setFitting] = useState<{ frame: number; bodies: number[] }>()
  /** A standard view asked for: the side to look from. */
  const [look, setLook] = useState<{ key: number; from: Vec3 }>()
  const [connections, setConnections] = useState(0)
  const [error, setError] = useState('')
  /** A passing word on what just happened outside the model, such as the slicer it was sent to. */
  const [notice, setNotice] = useState('')
  /** What the engine says puts the session's work at risk, by kind; a dismissed one stays away until said again. */
  const [warnings, setWarnings] = useState<Partial<Record<EngineWarning['warning'], string>>>({})
  useEffect(() => onEngineWarning(({ warning, message }) => setWarnings((now) => ({ ...now, [warning]: message }))), [])
  const [printCheck, setPrintCheck] = useState(false)
  const [fitPanel, setFitPanel] = useState(false)
  /** The engine's half of the print check, for the shown model. */
  const [health, setHealth] = useState<BodyHealth[]>()
  const [viewportError, setViewportError] = useState('')
  const [busy, setBusy] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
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
    closeTool('measure')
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
      setSketchedAt(undefined)
      cancelPlacement()
      closeMeasure()
      setTool((open) => keptOnSelect(open) ? open : undefined)
      setSketchEditor(undefined)
      setRepairing(undefined)
    }
  }
  const cancelPlacement = () => {
    closeTool('stack')
    setTarget(undefined)
    setTargetView(undefined)
    setStackPrepared(undefined)
    setPreview(undefined)
    setFits(undefined)
    setJoining({})
    asked.current++
    cancelQueuedStackPreview()
  }
  /** Shows suggestion `at` of `list`. */
  const showFit = (list: StackFit[], at: number) => {
    const { target, contact, settings, stay } = list[at]
    setPreview(undefined)
    setError('')
    setFits({ list, at })
    setStackSettings({ ...defaultStack, ...settings })
    setTarget(target)
    setTargetView(readViewFrame.current?.())
    setTool((open) => open?.type === 'stack' ? { type: 'stack', bodies: open.bodies, contact, stay } : open)
  }
  /** The joint made last, which is likely to be wanted again. */
  const lastJoint = useRef<string>(undefined)
  /** Shows how `moving` could go onto part `onto`: the likeliest first, with `clicked` the face of it that was clicked.
   * To `join` them, parts that touch already start with the joint made last. */
  const suggest = (moving: number[], onto: number, clicked?: number, join = false) => {
    if (!model || revision === undefined) return
    const mine = ++asked.current
    const show = (found: Fit[]) => {
      if (asked.current !== mine) return
      const list = stackFits(model.shape.faces, found, onto, moving, clicked)
      if (!list.length) return setError(`${model.bodies[onto].name} has no face to go on.`)
      showFit(list, 0)
      const joints = joinsFor(list[0].stay === 'round')
      if (join && list[0].stay) setJoining({ chosen: joints.find(({ id }) => id === lastJoint.current) ?? joints[0] })
    }
    // Without suggestions its faces are still offered.
    suggestFits(revision, moving, onto).then(show, () => show([]))
  }
  const pickTarget = (face?: number) => {
    asked.current++
    setFits(undefined)
    setPreview(undefined)
    // The gaps a drag set were measured on the old face.
    setStackSettings((settings) => ({ ...settings, horizontalGap: 0, verticalGap: 0 }))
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
    setTool((open) => keptOnRestart(open) ? open : undefined)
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
  const asking = deleteAsk && deleteAsk.revision === revision ? deleteAsk : undefined
  // The question shows at once; what each choice would do follows, one at a time, while it is open.
  useEffect(() => {
    const choice = !asking ? undefined : !asking.delete ? 'delete' : !asking.keep ? 'keep' : undefined
    if (!asking || !choice) return
    let active = true
    const told = (found: DeleteQuestion['keep']) => { if (active) setDeleteAsk((now) => now && { ...now, [choice]: found }) }
    void deletePlan(asking.revision, asking.target, choice).then((plan) => told(plan!.does), (failure: Error) => told(failure.message))
    return () => { active = false }
  }, [asking])
  const placement = useMemo<StackEdit | undefined>(() =>
    stackTool && stackTool.bodies.length && target !== undefined && !stackTool.stay
      ? { bodies: stackTool.bodies, ...(stackTool.contact === undefined ? {} : { moving: stackTool.contact }), target,
          settings: { ...stackSettings, view: targetView } }
      : undefined,
  [stackTool, target, stackSettings, targetView])
  /** How the parts meet as placed, which says what joints go there. */
  const meeting = stackTool?.stay ?? (!placement ? undefined : stackSettings.operation === 'concentric' ? 'round' : stackSettings.offset === 0 ? 'flat' : undefined)
  const stackJoint = joining.pointed ?? joining.chosen
  /** What Stack previews and Place applies: the placement, the joint, or both as one step. */
  const stackEdit = useMemo<StackEdit | JoinEdit | undefined>(() => {
    if (!stackTool || target === undefined || !stackJoint || (stackJoint.tool === 'thread') !== (meeting === 'round') || !meeting) return placement
    const own = stackTool.contact === undefined ? stackTool.bodies[0] : model!.shape.faces[stackTool.contact].body
    return { join: joinWith(stackJoint, [own, model!.shape.faces[target].body], clipFits), ...(placement ? { place: placement } : {}), ...(apart ? { apart } : {}) }
  }, [placement, stackJoint, meeting, stackTool, target, clipFits, apart])
  useEffect(() => {
    if (toolEngaged) return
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
  }, [busy, selected, revision, value, toolEngaged ? tool : undefined])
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
    setJoining((now) => now.refused ? { ...now, refused: undefined } : now)
    if (busy || revision === undefined) return
    if (!stackEdit) {
      setPreview(undefined)
      return
    }
    setError('')
    let active = true
    const show = (edit: StackEdit | JoinEdit) => previewStack(revision, edit).then((next) => {
      if (!active || !next) return
      setPreview(next)
      if (edit === stackEdit) setStackPrepared({ edit, revision })
    }, (failure: Error) => {
      if (!active) return
      setPreview(undefined)
      if (!('join' in edit)) return setError(failure.message)
      // A joint that can't be made here says why, over the parts as placed.
      setJoining((now) => ({ ...now, refused: failure.message }))
      if (edit.place && 'target' in edit.place) void show(edit.place)
    })
    const timer = window.setTimeout(() => void show(stackEdit), 48)
    return () => { active = false; window.clearTimeout(timer); cancelQueuedStackPreview() }
  }, [stack, stackEdit, busy, revision])
  useEffect(() => { if (stack || lineUp) readFits() }, [stack || lineUp])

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
  const mutate = (run: () => Promise<ModelResult | undefined>, reframe = false, keep?: number[], choose?: (next: ModelResult) => number[]) => {
    if (busyRef.current) return
    const kept = keep?.map((body) => model?.bodies[body]?.name)
    // A preview still building is of the model before this change.
    live.current.token++
    live.current.next = undefined
    setBuilding(false)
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
        if (choose) setChosenBodies(choose(next))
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
      fitted_part: {} as Record<string, string>, matching_thread: { designation: '', clearance: 'normal', form: 'printed', left_hand: 'false', resize: 'false' }
    }[operation.faceOperation]
    const original: Record<string, string> = { ...defaults, ...faceStep.faceSettings }
    const changes = Object.fromEntries(Object.entries(operation.settings).filter(([key, value]) => original[key] !== value))
    return { editStepId: faceStep.id, changes }
  }

  /** The preview shown is of settings since changed: the exact one is on its way. */
  const [building, setBuilding] = useState(false)
  useEffect(() => { if (!tool) setApart(false) }, [!tool])
  const showApart = (on: boolean) => { setApart(on); keepPreview() }
  const clearPreview = () => { live.current.token++; live.current.next = undefined; setPreview(undefined); setBuilding(false); setError('') }
  /** A tool's setting changed: its last exact preview stays shown until the next one (live) replaces it. */
  const keepPreview = () => { setBuilding(true); setError('') }
  /** Live previews: one builds at a time and the newest wanted runs next, so none queue up in the engine; the last
   * exact one stays shown while the next builds, and one made stale by a newer request or a change is dropped. */
  const live = useRef<{ running: boolean; token: number; next?: () => Promise<DisplayShape> }>({ running: false, token: 0 })
  // How long each tool's own previews took: a thread's seconds aren't started on because the shape before was quick.
  const paces = useRef<Record<string, number>>({})
  const paceKey = useRef('')
  const openKey = tool ? [tool.type, 'kind' in tool && tool.kind, 'op' in tool && tool.op].join() : ''
  if (paceKey.current !== openKey) {
    paceKey.current = openKey
    previewPace.ms = paces.current[openKey] ?? 250
  }
  const livePreview = (run: () => Promise<DisplayShape>) => {
    // Asked while a change is applied (a button it dims loses the focus), it is of the model before that change.
    if (busyRef.current) return
    const state = live.current
    state.token++
    state.next = run
    setBuilding(true)
    if (state.running) return
    const generation = connection.current
    state.running = true
    void (async () => {
      while (state.next && connection.current === generation) {
        const job = state.next
        state.next = undefined
        const token = state.token
        const from = performance.now()
        const latest = () => token === state.token && connection.current === generation
        try {
          const shape = await job()
          if (latest()) { setPreview(shape); setError('') }
        } catch (failure) {
          if (latest()) setError((failure as Error).message)
        }
        if (latest()) setBuilding(false)
        paces.current[paceKey.current] = previewPace.ms = Math.max(50, Math.min(250, performance.now() - from))
      }
      state.running = false
    })()
  }


  /** History's edit of a step, as it would be; with nothing changed, the model as it is. */
  const previewStep = (editStepId: string, changes: Record<string, string>, always = false) => {
    if (revision === undefined) return
    if (always || Object.keys(changes).length) livePreview(() => previewSavedStep(revision, { editStepId, changes }))
    else clearPreview()
  }

  const showFacePreview = (operation: FaceOperation) => {
    if (revision === undefined) return
    const saved = savedFaceRequest(operation)
    if (saved) {
      // A hole's or text's edit is previewed even unchanged: that says where its handles go.
      previewStep(saved.editStepId, saved.changes, faceStep?.kind === 'hole' || faceStep?.kind === 'text')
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

  const cancelFaceTool = () => { closeTool('face'); clearPreview() }
  const cancelShapePanel = () => { closeTool('shape'); clearPreview() }
  // A knob cap or guard fitted to a switch: the lever's end, measured, and whether the next click picks it. The preview
  // stands aside meanwhile: it would cover the lever.
  const [leverFit, setLeverFit] = useState<{ face: number; fit: SwitchFit }>()
  const [pickingLever, setPickingLever] = useState(false)
  useEffect(() => { if (!shapePanel) { setLeverFit(undefined); setPickingLever(false) } }, [shapePanel])
  const fitLever = (face: number, slideOnV?: boolean) => {
    if (revision === undefined) return
    void readSwitchFit(revision, face, slideOnV).then((fit) => { setError(''); setLeverFit({ face, fit }); setPickingLever(false) },
      (failure: Error) => setError(failure.message))
  }
  const cancelTransform = () => { closeTool('transform'); clearPreview() }
  const closeBodyTool = () => { closeTool('body'); clearPreview() }
  const measuredEdges = useMemo(() => measurePicks.flatMap((pick) => pick.kind === 'edge' ? [pick.edge] : []), [measurePicks])
  const hingeEdges = useMemo(() => hingeEdge === undefined ? [] : [hingeEdge], [hingeEdge])
  const closeEdgeTool = () => { closeTool('edgeFinish'); setEdgePicks([]); clearPreview() }
  const closeHinge = () => { closeTool('hinge'); setHingeEdge(undefined); setHingeSwing(undefined); clearPreview() }
  const closeClip = () => { closeTool('clip'); setClipPicks([]); clearPreview() }
  const closeDraft = () => { closeTool('draft'); clearPreview() }
  // The Colour panel's parts, and what it would give them (shown in the view before it is applied).
  const colourTool = toolOf(tool, 'appearance')
  const [lookDraft, setLookDraft] = useState<LookDraft>({})
  const closeColour = () => { closeTool('appearance'); setLookDraft({}) }
  useEffect(() => { if (!colourTool) setLookDraft({}) }, [!colourTool])
  /** Toggle a face to taper; a face of another body starts a new pick, since one draft tapers one body. */
  const pickDraftFace = (face: number) => {
    const body = model?.shape.faces[face]?.body
    if (body === undefined) return
    setSelected(face)
    clearPreview()
    updateTool('draft', ({ picks }) => ({ picks: picks.includes(face) ? picks.filter((pick) => pick !== face)
      : picks.length && model?.shape.faces[picks[0]]?.body !== body ? [face] : [...picks, face] }))
  }
  const closeThreadPair = () => { closeTool('threadPair'); setThreadPicks([]); clearPreview() }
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
      const other = toolOf(tool, 'hinge')?.connect?.find((body) => body !== fixed)
      setHingeSwing(other ?? model?.bodies.findIndex((body, index) => index !== fixed && body.visible && !body.empty))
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
    setTool({ type: 'construction', kind, axisFrom: 'edge' })
  }
  /** Arrange; from the selection bar, as 0.2.0's, a Grid that waits for the face (or the plate) to go on. */
  const openArrange = (fromBar = false) => {
    const shown = model?.bodies.flatMap((body, index) => body.visible && !body.empty ? [index] : []) ?? []
    const bodies = chosenBodies.length >= 2 ? chosenBodies : shown
    select()
    setTool({ type: 'arrange', bodies, plate: false, contacts: {}, edges: [], move: [0, 0, 0], repicked: {},
      ...(fromBar ? { pattern: 'grid' as const, role: 'target' as const } : {}) })
  }
  /** Lay the arrangement out on the build plate (or not); a click on empty space while it waits for a face does too. */
  const arrangeOnPlate = (plate: boolean) => {
    clearPreview()
    updateTool('arrange', (open) => ({ plate, role: undefined, target: undefined, targetName: undefined, edges: [],
      repicked: { ...open.repicked, target: true, edges: true } }))
  }
  const arrangeRole = (role?: ArrangeRole) => {
    // Picks are of the model as it is, not of a preview.
    clearPreview()
    updateTool('arrange', () => ({ role }))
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
      updateTool('arrange', () => ({ role: undefined, target: face, targetName: faceLabel(info, model.bodies, unit), plate: false, edges: [],
        repicked: { ...arrange.repicked, target: true, edges: true } }))
    } else if (arrange.role === 'contact') {
      if (!arrange.bodies.includes(info.body) || !info.planar) {
        setError('Click a flat face on one of the objects being arranged.')
        return
      }
      setError('')
      setSelected(face)
      const kept = arrange.repicked.contacts ? arrange.contacts : {}
      updateTool('arrange', () => ({ contacts: { ...kept, [info.body]: face }, repicked: { ...arrange.repicked, contacts: true } }))
    }
  }
  const pickArrangeEdge = (edge: number) => {
    if (!arrange || arrange.target === undefined || edgeBody(edge) !== model?.shape.faces[arrange.target]?.body) {
      setError('Only edges of the target face can bound it.')
      return
    }
    setError('')
    const kept = arrange.repicked.edges ? arrange.edges : []
    updateTool('arrange', () => ({ edges: kept.includes(edge) ? kept.filter((e) => e !== edge) : [...kept, edge],
      repicked: { ...arrange.repicked, edges: true } }))
  }
  /** What Arrange asks for: a row of the bodies, or a face pattern with the picks made (an edit sends only those made again). */
  const arrangeRequest = (inputs: ArrangeEdit['inputs']): ArrangeEdit => {
    const picked = arrange!
    if ('mode' in inputs) return { arrange: picked.bodies, inputs }
    const editing = picked.editing
    const request: ArrangeEdit = { arrange: editing ? [] : picked.bodies, inputs, ...(editing ? { editing } : {}) }
    if (picked.plate) request.target = 'plate'
    else if (picked.target !== undefined && (!editing || picked.repicked.target)) request.target = picked.target
    if (!editing || picked.repicked.contacts) request.contacts = Object.values(picked.contacts)
    if (!editing || picked.repicked.edges) request.edges = picked.edges
    return request
  }
  const closeArrange = () => { closeTool('arrange'); clearPreview() }
  /** A new organizer put away unmade: the next one opens with it. */
  const putAway = useRef<Drawer>(undefined)
  /** The part whose double-click opened a saved organizer, chosen in its plan. */
  const openedFrom = useRef<string>(undefined)
  const openOrganizer = () => { select(); setTool({ type: 'organizer', drawer: putAway.current ?? newDrawer, past: [], future: [] }) }
  const closeOrganizer = () => {
    if (organizer && !organizer.editing) putAway.current = organizer.drawer.items.length ? organizer.drawer : undefined
    closeTool('organizer')
    clearPreview()
  }
  const chooseItem = (chosen?: string) => updateTool('organizer', () => ({ chosen }))
  /** The plan's layout changed, as one step of its own Undo. */
  const layOut = (drawer: Drawer, chosen = organizer?.chosen) => {
    updateTool('organizer', (open) => ({ drawer, chosen, past: [...open.past, open.drawer].slice(-200), future: [] }))
    keepPreview()
  }
  const setItem = (item: DrawerItem) => organizer && layOut({ ...organizer.drawer, items: organizer.drawer.items.map((each) => each.id === item.id ? item : each) }, item.id)
  const addItem = (item: DrawerItem) => {
    if (!organizer) return
    const next = organizer.drawer.items.length < MAX_ITEMS ? placed(organizer.drawer, item) : undefined
    if (next) layOut(next, item.id)
    else setNotice(`There is no free room in the drawer for ${item.label}. Move or shrink something first.`)
  }
  const stepLayout = (back: boolean) => {
    updateTool('organizer', ({ drawer, past, future }) => back ? { drawer: past.at(-1)!, past: past.slice(0, -1), future: [drawer, ...future] }
      : { drawer: future[0], past: [...past, drawer], future: future.slice(1) })
    keepPreview()
  }
  const chosenItem = organizer?.drawer.items.find((item) => item.id === organizer.chosen)
  const layoutProblems = useMemo(() => organizer ? problemsOf(organizer.drawer) : new Map<string, string>(), [organizer?.drawer])
  /** The drawer's own edges, drawn round what is in it. */
  const drawerLines = useMemo<Vec3[][] | undefined>(() => {
    if (!organizer) return
    const { width: w, depth: d, height: h } = organizer.drawer
    const loop = (z: number): Vec3[] => [[0, 0, z], [w, 0, z], [w, d, z], [0, d, z], [0, 0, z]]
    return [loop(0), loop(h), ...[[0, 0], [w, 0], [w, d], [0, d]].map(([x, y]): Vec3[] => [[x, y, 0], [x, y, h]])]
  }, [organizer?.drawer.width, organizer?.drawer.depth, organizer?.drawer.height])
  // The view shows the whole drawer as it is opened or given another size, and an empty project as it was once it is closed.
  useEffect(() => { if (organizer || (model && !model.bodies.length)) setFrame((n) => n + 1) }, [drawerLines])
  const closeSection = () => { closeTool('section'); setSectionPicks([]); clearPreview() }
  /** Section Replace takes two faces in order: the replacement's, then the target's. */
  const pickSectionFace = (face: number) => {
    if (sectionPicks.length >= 2 || sectionPicks.includes(face)) return
    setSelected(face)
    clearPreview()
    setSectionPicks((picks) => [...picks, face])
  }
  const closeConstruction = () => { closeTool('construction'); setConstructPicks({ faces: [], edges: [], points: [] }); clearPreview() }
  const pickConstructionEdge = (edge: number, point: Vec3) => setConstructPicks((picks) => constructionPhase === 'edges'
    ? { ...picks, edges: [...picks.edges, edge] } : { ...picks, points: [...picks.points, nearestEnd(edge, point)] })
  const constructionEdit = (values: Record<string, string>): ConstructionEdit => ({ construction: construction!.kind,
    faces: constructPicks.faces, edges: constructPicks.edges,
    inputs: construction!.kind === 'plane_through_points' ? { ...values, points: constructPicks.points } : values })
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
    if (blocksPull(tool) || missingInput || revision === undefined || selected === undefined || !Number.isFinite(amount) || amount === 0) return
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
  const { fileName, start, open, openRecent, save, saveRef, exportProject, importSolid, recovery, recover, discardRecovery } =
    useProjectFiles({ busy, dirty, revision, mutate })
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
  // Stack moves the chosen parts, or the part of the chosen face; there must be somewhere else to put them.
  const stackPick = chosenBodies.length ? chosenBodies : movingBody === undefined ? [] : [movingBody]
  /** The part Stack puts the others onto, once its face is picked. */
  const targetBody = target === undefined ? undefined : model?.shape.faces[target]?.body
  const shownParts = new Set(model?.shape.faces.map((face) => face.body))
  /** What the open tool has made and not yet applied: its exact preview, one still being built, or an error in its way. */
  const made = !tool || makesNothing(tool) || !model ? undefined : error ? 'error'
    : stackTool ? stackEdit && (joining.refused ? 'error' : stackPrepared?.edit === stackEdit && stackPrepared.revision === revision ? 'ready' : 'building')
    : tool.type === 'appearance' ? Object.keys(lookDraft).length ? 'ready' : undefined
    : building && (preview || live.current.running) ? 'building' : preview ? 'ready' : undefined
  /** Only an error keeps the next tool waiting: otherwise starting one finishes the one before. */
  const toolStuck = !!tool && made === 'error'
  // Connect joins two parts: those of two clicked faces, the two chosen, or the only two shown.
  const clicked = pickedFaces.map((face) => model?.shape.faces[face]?.body)
  const twoFaces = pickedFaces.length === 2 && clicked[0] !== undefined && clicked[1] !== undefined && clicked[0] !== clicked[1]
  const chosenShown = chosenBodies.filter((body) => shownParts.has(body))
  const connectBodies: [number, number] | undefined = twoFaces ? [clicked[0]!, clicked[1]!]
    : chosenShown.length === 2 ? [chosenShown[0], chosenShown[1]]
    : !chosenBodies.length && shownParts.size === 2 ? [...shownParts] as [number, number] : undefined
  // With nothing chosen it opens and asks for the part to move first.
  const canStack = ready && !toolStuck && (!stackPick.length ? shownParts.size > 1
    : stackPick.some((body) => shownParts.has(body)) &&
      (stackPick.length > 1 ? shownParts.size > 1 : [...shownParts].some((body) => body !== stackPick[0])))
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
      updateTool('arrange', ({ move }) => ({ move: [move[0] + along(u), move[1] + along(v), move[2] + along(n)] }))
    }
  } : undefined
  const canUseFaceTool = ready && !toolStuck && !sketchEditor
  /** Why a tool that works on what is shown is dimmed: the engine, or another tool still open; else there's nothing shown. */
  const waitHint = !model || busy ? 'Wait for the engine' : toolStuck || sketchEditor ? 'Finish or cancel the open tool first' : undefined
  const showHint = waitHint ?? 'Show a body first'
  const patternBodies = model?.bodies.filter((body) => body.visible && !body.empty).map((body) => body.name) ?? []
  const sketches = model?.steps.filter((step) => !step.undone && step.kind === 'sketch' && step.state === 'ok') ?? []
  const closeSketchTool = () => { closeTool('sketchSolid'); clearPreview() }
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
    setTool({ type: 'sketchSolid', kind })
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
  // Whether the chosen curved face is a cylinder, which a hole can go in the side of (not a ball or a cone).
  const [cylinderFace, setCylinderFace] = useState<string>()
  const curvedPick = selected !== undefined && revision !== undefined && model && !model.shape.faces[selected]?.planar
    ? `${revision}:${selected}` : undefined
  useEffect(() => {
    if (!curvedPick || revision === undefined || selected === undefined) return
    let active = true
    // A face that can't be asked about isn't offered for a hole.
    void roundFaces(revision, [selected]).then(([kind]) => { if (active && kind !== null) setCylinderFace(curvedPick) }, () => {})
    return () => { active = false }
  }, [curvedPick])
  const onCylinder = !!curvedPick && cylinderFace === curvedPick
  // What a click on a face leads back to (a hole's step, a texture's) takes a rebuild a step, so it is only asked while
  // nothing else is open: a tool's own preview would wait behind it.
  const askingAbout = !toolEngaged && !missingInput
  // The Hole steps behind the chosen round face, when it is a hole's wall: asked once per face.
  const [wallOf, setWallOf] = useState<{ key: string } & HoleWall>()
  useEffect(() => {
    if (!askingAbout || !onCylinder || !curvedPick || revision === undefined || selected === undefined) return
    let active = true
    void holeSteps(revision, selected).then((wall) => { if (active) setWallOf({ key: curvedPick, ...wall }) }, () => {})
    return () => { active = false }
  }, [curvedPick, onCylinder, askingAbout])
  // What could be made to fit the chosen face (a lid on a rim, a base under a part): asked once per face.
  const [fittedTo, setFittedTo] = useState<{ key: string; kinds: FittedStyle[] }>()
  const fittedPick = (askingAbout || faceTool === 'fitted_part') && selected !== undefined && revision !== undefined ? `${revision}:${selected}` : undefined
  useEffect(() => {
    if (!fittedPick || fittedTo?.key === fittedPick) return
    let active = true
    void fittedKinds(revision!, selected!).then((kinds) => { if (active) setFittedTo({ key: fittedPick, kinds }) }, () => {})
    return () => { active = false }
  }, [fittedPick])
  const fitsFace = fittedPick && fittedTo?.key === fittedPick ? fittedTo.kinds : undefined
  const holeOfWall = askingAbout && onCylinder && wallOf?.key === curvedPick ? wallOf.steps : []
  // The Texture steps behind the chosen face, when it was textured: asked once per face, and only if the project has any.
  const [texturedBy, setTexturedBy] = useState<{ key: string; steps: string[] }>()
  const texturePick = askingAbout && selected !== undefined && revision !== undefined && model?.steps.some((step) => !step.undone && step.kind === 'face_texture')
    ? `${revision}:${selected}` : undefined
  useEffect(() => {
    if (!texturePick || revision === undefined || selected === undefined || !model) return
    let active = true
    // A pause first, so passing over faces asks nothing; then one step at a time, the newest first, until one is it.
    // Choosing another face stops the rest: each is a rebuild.
    const timer = setTimeout(() => {
      void (async () => {
        for (const step of model.steps.filter((each) => !each.undone && each.kind === 'face_texture').reverse()) {
          if (!active) return
          if (await isTextureOf(revision, selected, step.id)) {
            if (active) setTexturedBy({ key: texturePick, steps: [step.id] })
            return
          }
        }
        if (active) setTexturedBy({ key: texturePick, steps: [] })
      })().catch(() => {})
    }, 300)
    return () => { active = false; clearTimeout(timer) }
  }, [texturePick])
  const textureOfFace = texturePick && texturedBy?.key === texturePick ? texturedBy.steps : []
  /** The axis of the wall clicked to edit its hole: its dot is ticked once the editor shows them. */
  const holeFocus = useRef<{ step: string; point: number[]; direction: number[] }>(undefined)
  /** A threaded hole's settings from the thread it matches, for the Hole tool opened by Matching Part on a flat face. */
  const [holeInitial, setHoleInitial] = useState<Partial<HoleSettings>>()
  const closeMatching = () => { closeTool('matchingPart'); clearPreview() }
  const canTransform = canUseFaceTool && model.bodies.some((body) => body.visible && !body.empty)
  const openTransform = (kind: Transform['kind']) => {
    const visible = model?.bodies.flatMap((body, index) => body.visible && !body.empty ? [index] : [])
    const body = movingBody ?? (chosenBodies.length === 1 ? chosenBodies[0] : visible?.length === 1 ? visible[0] : undefined)
    select()
    setTransformBody(body)
    setTransformSnap(preferences.snap ? kind === 'move' ? preferences.moveStep : preferences.rotationSnap : 0)
    setTransformPivot(undefined)
    setTool({ type: 'transform', kind })
  }
  const openBodyTool = (kind: BodyOperation) => {
    const visible = model?.bodies.flatMap((body, index) => body.visible && !body.empty ? [index] : [])
    const body = movingBody ?? (chosenBodies.length === 1 ? chosenBodies[0] : visible?.length === 1 ? visible[0] : undefined)
    select()
    setTransformBody(body)
    if (kind === 'split') setSplit({ axis: 'z', position: '0' })
    setTool({ type: 'body', kind })
  }
  /** Combine is open on new parts (not a History edit): the view shows which part is kept and which are the tools. */
  const combining = bodyTool?.kind === 'boolean' && !bodyTool.editing
  /** Subtract, Join or Intersect from the bar: the first chosen part is cut (or kept), the rest are the tools. */
  const openCombine = (operation: string) => {
    const [body, ...tools] = chosenBodies
    select()
    setTransformBody(body)
    setTool({ type: 'body', kind: 'boolean', tools, operation })
  }
  const openFitted = (style?: FittedStyle) => {
    clearPreview()
    readFits()
    setTool({ type: 'face', op: 'fitted_part', style })
  }
  const openFaceTool = (op: FaceOperation['faceOperation']) => {
    setDistance('')
    clearPreview()
    setTool({ type: 'face', op })
  }
  const idle = !toolEngaged && !missingInput
  /** Nothing is deleted while any tool, a History step's settings, a repair or the sketch editor is open: each may be
   * working on what would go. */
  const canDelete = ready && !tool && !missingInput && !sketchEditor
  const selectedFace = selected === undefined ? undefined : model?.shape.faces[selected]
  /** What Fit selection frames: the parts chosen, or the part of the chosen face. */
  const fitTargets = chosenBodies.length ? chosenBodies : selectedFace ? [selectedFace.body] : []
  const showSide = (from: Vec3) => setLook((now) => ({ key: (now?.key ?? 0) + 1, from }))
  /** What F2 renames: the one part chosen, or the group whose parts are all chosen. */
  const renameTarget = chosenBodies.length === 1 ? model?.bodies[chosenBodies[0]]?.name
    : model?.groups.find(({ members }) => members.length === chosenBodies.length && members.every((member) => chosenBodies.includes(member)))?.name
  /** What the Colour tool would colour: the parts chosen, else the chosen face's part, else the only part there is. */
  const colourTargets = chosenBodies.length ? chosenBodies : selectedFace ? [selectedFace.body]
    : model && model.bodies.filter((body) => body.visible && !body.empty).length === 1 ? [model.bodies.findIndex((body) => body.visible && !body.empty)] : []
  // A chosen part whose step lost an input keeps its last good shape and refuses changes (as 0.4.4 keeps it in
  // place): what blocks it, said beside it, with the fix.
  const blocked = (() => {
    // Tools act on the selected face's part or on the chosen ones: refused if any of them is blocked.
    const index = [...(selectedFace ? [selectedFace.body] : []), ...chosenBodies].find((b) => model?.bodies[b]?.blockedBy)
    const body = index === undefined ? undefined : model?.bodies[index]
    const step = body && model?.steps.find((entry) => entry.id === body.blockedBy && !entry.undone)
    return body && step ? { body, step } : undefined
  })()
  /** The chosen parts moved (or the one chosen turned) as a drag let go of says. */
  const movePartsBy = async (at: number, transform: Transform) => {
    const next = await (chosenBodies.length > 1 && transform.kind === 'move'
      ? moveBodies(at, chosenBodies, transform.values.map(Number) as Vec3)
      : applyTransform(at, { body: chosenBodies[0], transform }))
    if (transform.kind === 'move') setDroppedAt(next.revision)
    return next
  }
  // The chosen parts carry the arrows and rings while nothing else is open: letting go is one step. Several parts
  // move together (no rings: a turn is one part's).
  const partsDrag: TransformView | undefined = idle && ready && revision !== undefined && !preview && !blocked &&
    chosenBodies.length && chosenBodies.every((b) => model.bodies[b]?.visible && !model.bodies[b]?.empty) ? {
      kind: chosenBodies.length > 1 ? 'move' : undefined, body: chosenBodies[0], bodies: chosenBodies.length > 1 ? chosenBodies : undefined,
      enabled: ready, highlight: true,
      // As 0.2.0, a drag in place snaps unless Shift is held: 0.25 mm and 15° unless Settings chooses steps.
      snap: preferences.snap ? preferences.moveStep : 0.25, angleSnap: preferences.snap ? preferences.rotationSnap : 15,
      formatLength: (mm) => `${format.format(displayLength(mm, unit))} ${unit}`, magnets: model.bodies.map((body) => body.name),
      toMm: (value) => value / displayLength(1, unit),
      onCommit: (transform) => mutate(() => movePartsBy(revision, transform), false, chosenBodies),
      // The move just made, done again by the distance typed beside the part: one step, not two.
      onRetype: (transform) => mutate(async () => movePartsBy((await stepHistory(revision, 'undo')).revision, transform), false, chosenBodies)
    } : undefined
  const placeNote = stack ? preview?.placement : undefined
  const stackGuides = placeNote && stackGuidesOf(placeNote, stackSettings, unit)
  const stackDrag: TransformView | undefined = placeNote && stackTool && model
    ? stackDragOf(placeNote, stackTool.bodies, model.bodies.map((body) => body.name), ready, unit, setStackSettings) : undefined
  const keepStep = (step: StepInfo) => {
    if (revision !== undefined) mutate(() => keepLastGood(revision, { keepStepId: step.id }))
  }
  // Flat faces move along their normal; round ones along their radius (typed, as they have no single normal).
  const canPullFace = idle && ready && !!selectedFace && !blocked && chosenBodies.length <= 1
  /** What Align lines up, in the order chosen: each part, or a whole group when all of it is chosen. */
  const lineUpItems = (() => {
    const items: number[][] = []
    const taken = new Set<number>()
    for (const body of chosenBodies) {
      if (taken.has(body) || !shownParts.has(body)) continue
      const group = model?.groups.find(({ members }) => members.includes(body))?.members
      // A whole group is one item, hidden members included: they move with it rather than stay behind.
      const members = group && group.every((b) => chosenBodies.includes(b)) ? group : [body]
      members.forEach((b) => taken.add(b))
      items.push(members)
    }
    return items
  })()
  const [lineUpBoxes, setLineUpBoxes] = useState<LineUpBox[]>()
  useEffect(() => {
    setLineUpBoxes(undefined)
    const bodies = lineUpItems.flat()
    if (!lineUp || revision === undefined || lineUpItems.length < 2) return
    let live = true
    // One box for each item, round all of its parts.
    readExtents(revision, bodies).then((found) => {
      if (!live) return
      const of = (members: number[], corner: 0 | 3, most: (...values: number[]) => number) => [0, 1, 2].map((axis) =>
        most(...members.flatMap((body) => found[bodies.indexOf(body)]?.[corner + axis] ?? []))) as Vec3
      setLineUpBoxes(lineUpItems.map((members) => ({ low: of(members, 0, Math.min), high: of(members, 3, Math.max) })))
    }, () => {})
    return () => { live = false }
  }, [lineUp, revision, JSON.stringify(lineUpItems)])
  const lineUpNames = model ? lineUpItems.map((members) => (members.length > 1
    ? model.groups.find(({ members: all }) => all.includes(members[0]))?.name : undefined) ?? model.bodies[members[0]].name) : []
  const closeLineUp = () => {
    if (!lineUp) return
    clearPreview()
    setTool(undefined)
  }
  const closeConnect = () => {
    if (tool?.type !== 'connect') return
    clearPreview()
    setTool(undefined)
  }
  const readFits = () => void window.simplecad.readCalibration()
    .then((calibration) => { setClipFits(calibration.fits); setFitsMeasured(calibration.calibrated) }, () => setClipFits(undefined))
  /** Opens the joint chosen in Connect on its two parts, with the faces already clicked, or found where the parts
   * touch (a shaft in a hole for Threaded). */
  const chooseJoint = (choice: Joint, bodies: [number, number], picked?: [number, number]) => {
    if (revision === undefined) return
    const open = (faces: number[]) => {
      setSelected(undefined)
      if (choice.tool === 'hinge') {
        setHingeEdge(undefined)
        setHingeSwing(undefined)
        setTool({ type: 'hinge', entry: bodies, connect: bodies, hingeType: choice.type })
      } else if (choice.tool === 'thread') {
        setThreadPicks(faces)
        setTool({ type: 'threadPair', entry: bodies, connect: bodies })
      } else {
        setClipPicks(faces)
        // Faces that already meet, found or clicked, leave the parts where they are; otherwise the first part is seated
        // on the second.
        const met = faces.length === 2 && !!model && facesMeet(model.shape.faces[faces[0]], model.shape.faces[faces[1]])
        setTool({ type: 'clip', entry: bodies, connect: bodies, preset: { ...choice.inputs, ...(met ? { seat: false } : {}) } })
        readFits()
      }
    }
    clearPreview()
    if (picked || choice.tool === 'hinge') {
      open(picked ?? [])
      return
    }
    // Nothing opens if the user has moved on while the faces were being found.
    const asked = live.current.token
    void connectFaces(revision, bodies, choice.tool === 'thread').then((found) => {
      if (live.current.token !== asked) return
      open(found ?? [])
      if (!found) setNotice(choice.tool === 'thread' ? 'No shaft sits in a hole yet: click the shaft, then its hole.'
        : 'No flat faces of these parts meet closely enough for a joint: click the face on each where they should join.')
    }, (failure: Error) => setError(failure.message))
  }
  /** Connect opened short of two parts: the part clicked is the next, with the face it was clicked on. */
  const pickConnectPart = (body: number, face?: number) => {
    if (tool?.type !== 'connect' || tool.bodies.includes(body)) return
    const faces = face === undefined || (tool.bodies.length && !tool.faces?.length) ? [] : [...tool.faces ?? [], face]
    setTool({ ...tool, bodies: [...tool.bodies, body], faces })
  }
  const backToJoints = (bodies: [number, number]) => {
    closeClip()
    closeHinge()
    closeThreadPair()
    setSelected(undefined)
    setTool({ type: 'connect', bodies })
  }
  const startStack = (join = false) => {
    if (!model) return
    // A group moves whole, its hidden members too (left behind, it would come apart); other hidden parts stay put.
    let moving = stackPick.filter((body) => partOf(body).some((b) => shownParts.has(b) && stackPick.includes(b)))
    // Parts chosen one by one go onto the last chosen (0.2.0's first, then target), a group as one. Chosen all at once
    // (Select all, a box) they have no last: with nothing left to put them on, they are clicked instead.
    const lastShown = [...moving].reverse().find((body) => shownParts.has(body))
    const last = moving.length > 1 && orderKnown && lastShown !== undefined ? partOf(lastShown) : undefined
    const onto = last && moving.some((body) => !last.includes(body)) ? lastShown : undefined
    if (onto !== undefined) moving = moving.filter((body) => !last!.includes(body))
    else if (moving.filter((body) => shownParts.has(body)).length === shownParts.size) moving = []
    openStack(moving, onto, undefined, join)
  }
  /** Stack, showing how `moving` go onto part `onto` (its face `face` first), or waiting for a click on where. */
  const openStack = (moving: number[], onto?: number, face?: number, join = false) => {
    setStackSettings(defaultStack)
    setDistance('')
    setPreview(undefined)
    setTarget(undefined)
    setTargetView(undefined)
    setFits(undefined)
    setJoining({})
    setTool({ type: 'stack', bodies: moving })
    if (onto !== undefined) suggest(moving, onto, face, join)
  }
  /** Puts them on face `face`, clicked or chosen: the first click on a part may mean a hole in it. */
  const aimAt = (face: number) => {
    if (!stackTool || !model) return
    const { body, planar } = model.shape.faces[face]
    if (target === undefined || planar === (stackSettings.operation === 'concentric')) return suggest(stackTool.bodies, body, face)
    pickTarget(face)
    if (stackTool.stay) setTool({ type: 'stack', bodies: stackTool.bodies })
  }
  /** While Stack is open, a face of a moving part is the one to set down; any other is where to put them. Opened with
   * nothing chosen, the first part clicked is the one that moves; Ctrl or Shift adds a part to those moving, or takes it
   * away again. */
  const pickStackFace = (face: number, adding = false, point?: Vec3) => {
    if (!stackTool || !model) return
    const body = model.shape.faces[face].body
    // Line up with a click: the gaps put the moving part's chosen point on the face clicked.
    const note = preview?.placement
    // Picked from the face list (no click point), the face's centre.
    if (stackTool.lining && note && !stackTool.bodies.includes(body)) {
      const at = point ?? model.shape.faces[face].center
      setStackSettings((settings) => lineUpTo(note, settings, model.shape.faces[face], at))
      setTool({ ...stackTool, lining: false })
      return
    }
    if (!stackTool.bodies.length || (adding && body !== targetBody)) {
      toggleMoving(partOf(body), stackTool.bodies.length > 0)
      return
    }
    if (stackTool.bodies.includes(body)) {
      setPreview(undefined)
      setFits(undefined)
      setTool({ ...stackTool, contact: face, stay: undefined })
    } else if (face !== target) aimAt(face)
  }
  /** Adds parts to those Stack moves, or takes them away (`toggle`) when they already are. */
  const toggleMoving = (part: number[], toggle: boolean) => {
    if (!stackTool) return
    const moving = toggle && part.every((b) => stackTool.bodies.includes(b))
      ? stackTool.bodies.filter((b) => !part.includes(b)) : [...stackTool.bodies, ...part.filter((b) => !stackTool.bodies.includes(b))]
    setPreview(undefined)
    if (target !== undefined && moving.includes(model!.shape.faces[target]?.body)) pickTarget(undefined)
    setTool({ type: 'stack', bodies: moving })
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
    if (!adding || !chosenBodies.length) setOrderKnown(true)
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
    setOrderKnown(false)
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
    if (step && canEdit(step)) {
      openedFrom.current = model?.bodies[body].name
      editHistoryStep(step)
    }
  }
  /** Deletes `target` straight away when nothing else uses it, and otherwise asks first; `done` is said after. */
  const askOrDelete = async (what: string, target: DeleteTarget, done = '') => {
    if (revision === undefined) return undefined
    let plan = await deletePlan(revision, target)
    if (plan && !plan.users.length) {
      // Only a rebuild tells, which on a large project takes seconds.
      setNotice(`Checking what uses ${what}…`)
      plan = await deletePlan(revision, target, 'delete')
    }
    if (!plan?.users.length) return remove(revision, target, 'delete').then((next) => { setNotice(done); return next })
    setNotice('')
    setDeleteAsk({ what, target, revision, users: plan.users, delete: plan.does })
    return undefined
  }
  /** Delete parts, a group or a History step; Undo brings it all back. When other steps use what goes, ask first. */
  const requestDelete = (what: string, target: DeleteTarget) => {
    if (revision !== undefined) mutate(() => askOrDelete(what, target))
  }
  /** What a few parts are called in a message: one by name, several by number. */
  const partsCalled = (bodies: number[]) => bodies.length === 1 ? model?.bodies[bodies[0]]?.name ?? 'the part' : `${bodies.length} parts`
  /** Parts copied to the system clipboard, with their history; what to say about it. */
  const writeCopy = async (bodies: number[]) => {
    const copied = await copyParts(revision!, bodies)
    await window.simplecad.writeParts(copied.data, copied.names.join(', '))
    return copied.solid.length ? ` ${copied.solid.join(', ')} ${copied.solid.length === 1 ? 'goes' : 'go'} as a solid: a step in its History needs repair.` : ''
  }
  const copyBodies = (bodies: number[]) => mutate(async () => {
    const solid = await writeCopy(bodies)
    setNotice(`Copied ${partsCalled(bodies)}.${solid}`)
    return undefined
  })
  /** Copied, then deleted as Delete does it: asked first when other steps use them, and Cancel there keeps them. */
  const cutBodies = (bodies: number[]) => mutate(async () => {
    const solid = await writeCopy(bodies)
    return askOrDelete(partsCalled(bodies), { deleteBodies: bodies }, `Cut ${partsCalled(bodies)}.${solid}`)
  })
  /** Parts pasted beside the others, as a project is imported, and chosen. */
  const pasteCopy = (read: () => Promise<{ data: Uint8Array; solid: string } | undefined>) => {
    const count = model?.bodies.length ?? 0
    mutate(async () => {
      const copy = await read()
      if (!copy) {
        setNotice('There’s nothing copied from SimpleCAD to paste.')
        return undefined
      }
      const next = await importModel(revision!, { importName: 'Pasted parts', data: copy.data, importFormat: 'scad3' })
      if (next) setNotice(`Pasted ${next.bodies.slice(count).map((body) => body.name).join(', ')}.${copy.solid}`)
      return next
    }, true, undefined, (next) => next.bodies.flatMap((_, index) => index >= count ? [index] : []))
  }
  const paste = () => pasteCopy(async () => {
    const data = await window.simplecad.readParts()
    return data && { data, solid: '' }
  })
  /** Copy and paste in one, leaving the clipboard as it was. */
  const duplicateBodies = (bodies: number[]) => pasteCopy(async () => {
    const copied = await copyParts(revision!, bodies)
    return { data: copied.data, solid: copied.solid.length ? ` ${copied.solid.join(', ')} came as a solid: a step in its History needs repair.` : '' }
  })
  const chooseDelete = (dependents: DependentChoice) => {
    setDeleteAsk(undefined)
    if (asking) mutate(() => remove(asking.revision, asking.target, dependents))
  }
  /** Delete bodies with the steps that make them (or a group with its members). */
  const removeBodies = (bodies: number[], group?: string) => {
    if (!model || !bodies.length) return
    const what = group ?? (bodies.length === 1 ? model.bodies[bodies[0]]?.name : `${bodies.length} parts`)
    requestDelete(what, { deleteBodies: bodies, ...(group ? { deleteGroup: group } : {}) })
  }
  const deleteStep = (step: StepInfo) => {
    // History stays clickable while a step runs or a tool is open, so say why nothing happens.
    if (busyRef.current) setNotice('Wait for the current change to finish, then delete the step.')
    else if (!canDelete) setNotice('Finish or cancel the open tool, then delete the step.')
    else requestDelete(`the ${step.name} step`, { deleteStepId: step.id })
  }
  /** A plain click chooses a body, or its whole group; Ctrl- or Shift-click adds or removes one. */
  /** Combine, from the view or the Bodies list (0.2.0's): the first part clicked is kept; each other part clicked is
   * added as a tool, or taken away again. */
  const pickCombinePart = (body: number) => {
    if (!combining) return
    clearPreview()
    if (transformBody === undefined) setTransformBody(body)
    else if (body !== transformBody) {
      const tools = bodyTool.tools ?? []
      updateTool('body', () => ({ tools: tools.includes(body) ? tools.filter((entry) => entry !== body) : [...tools, body] }))
    }
  }
  const chooseBody = (body: number, adding: boolean) => {
    if (stackTool && model) {
      if (!stackTool.bodies.length || adding) {
        if (body !== targetBody) toggleMoving(partOf(body), stackTool.bodies.length > 0)
        return
      }
      if (stackTool.bodies.includes(body)) return
      suggest(stackTool.bodies, body)
      return
    }
    if (tool?.type === 'connect' && tool.bodies.length < 2) {
      pickConnectPart(body)
      return
    }
    if (combining) {
      pickCombinePart(body)
      return
    }
    const group = model?.groups.find(({ members }) => members.includes(body))?.members
    // Align is open: a plain click adds the part (its whole group, as anywhere) or takes it away; Ctrl one member.
    if (lineUp && !adding) {
      const part = group ?? [body]
      if (!chosenBodies.length) setOrderKnown(true)
      setChosenBodies((chosen) => part.every((b) => chosen.includes(b)) ? chosen.filter((b) => !part.includes(b))
        : [...chosen, ...part.filter((b) => !chosen.includes(b))])
      return
    }
    // A new selection made a part at a time has an order again.
    if (!adding || !chosenBodies.length) setOrderKnown(true)
    setChosenBodies((chosen) => adding ? chosen.includes(body) ? chosen.filter((b) => b !== body) : [...chosen, body]
      : group ?? (chosen.length === 1 && chosen[0] === body ? [] : [body]))
  }
  /** Gives the part or group `old` the name typed; a name that will not do is said, and stays to be fixed. */
  const rename = (old: string, typed: string) => {
    const to = typed.trim()
    if (to === old || !to) { setRenaming(undefined); return }
    if (revision === undefined) return
    mutate(async () => {
      const before = model?.bodies.find((body) => body.name === old)?.key
      const next = await renameBody(revision, old, to)
      // What was set for a part known by its name (how it is drawn) goes with it.
      const after = next?.bodies.find((body) => body.name === to)?.key
      if (before && after && before !== after) {
        setViews((now) => {
          const parts = { ...now.parts }
          if (parts[before]) { parts[after] = parts[before]; delete parts[before] }
          return { ...now, parts }
        })
      }
      setRenaming(undefined)
      return next
    })
  }
  const nameField = (name: string) => <input aria-label={`Rename ${name}`} autoFocus defaultValue={name} maxLength={64}
    className="min-w-0 flex-1 rounded border border-border bg-bg px-1 py-0.5 text-text outline-none focus:border-accent"
    onFocus={(event) => event.currentTarget.select()}
    onKeyDown={(event) => {
      if (event.key === 'Enter') { event.preventDefault(); rename(name, event.currentTarget.value) }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRenaming(undefined) }
    }}
    onBlur={(event) => { if (renaming === name && !busyRef.current) rename(name, event.currentTarget.value) }} />
  const bodyRow = (index: number) => {
    const body = model!.bodies[index]
    return (
      <li key={index} className={`flex items-center gap-2 rounded-md px-2 py-1 ${chosenBodies.includes(index) ? 'bg-accent-soft' : body.visible ? 'bg-hover' : 'text-text-3'}`}>
        <Box className="size-4 shrink-0 text-text-2" />
        {renaming === body.name ? nameField(body.name) : measureKind === 'body' && !body.empty
          ? <button type="button" className="min-w-0 flex-1 truncate text-left" aria-pressed={measurePicks.some((pick) => pick.kind === 'body' && pick.body === index)}
              disabled={!ready} onClick={() => pickMeasure({ kind: 'body', body: index })}>{body.name}</button>
          : <button type="button" className="min-w-0 flex-1 truncate text-left" aria-pressed={chosenBodies.includes(index)}
              title={body.empty ? 'No saved geometry' : undefined}
              onClick={(event) => chooseBody(index, event.ctrlKey || event.metaKey || event.shiftKey)}
              onContextMenu={(event) => openBodyMenu(index, event)}
              onKeyDown={(event) => { if (isMenuKey(event)) openBodyMenu(index, event) }}>{body.name}</button>}
        {views.parts[body.key] && <span className="shrink-0 text-[10.5px] text-text-2">{viewLabels[views.parts[body.key]]}</span>}
        <IconBtn label={`${body.visible ? 'Hide' : 'Show'} ${body.name}`} tip={false} aria-pressed={body.visible}
          disabled={!ready || body.empty} onClick={() => toggleBody(index, !body.visible)}>
          {body.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
        </IconBtn>
        <IconBtn label={`Delete ${body.name}`} tip={false} disabled={!canDelete} onClick={() => removeBodies([index])}>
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
  const canPlace = !!stackEdit && revision !== undefined && stackPrepared?.edit === stackEdit && stackPrepared.revision === revision && ready
  /** What Delete, Copy, Cut and Duplicate act on: the chosen parts, else the selected face's part. */
  const targets = chosenBodies.length ? chosenBodies : selectedFace ? [selectedFace.body] : []
  const chosenGroup = chosenBodies.length > 1 ? model?.groups.find(({ members }) =>
    members.length === chosenBodies.length && members.every((member) => chosenBodies.includes(member))) : undefined
  /** Join, Subtract and Intersect open on the parts chosen, or with none and take them as they are clicked. */
  const canCombine = ready && idle && !blocked && shownParts.size > 1
  /** Why a tool for two or more parts is dimmed: the engine, an open tool, or too few parts. */
  const partsHint = (toolInWay: boolean) => !model || busy ? 'Wait for the engine' : toolInWay ? 'Finish or cancel the open tool first'
    : 'Show two or more parts first'
  const arrangeHint = partsHint(toolStuck)
  const combineHint = partsHint(!idle)
  const setHidden = (hiding: number[], hidden: boolean) => {
    if (revision === undefined) return
    mutate(async () => {
      let next: ModelResult | undefined
      for (const body of hiding) next = await showBody(next?.revision ?? revision, body, !hidden)
      return next
    })
  }
  /** Each command's shortcut as set in Settings (empty where it has none). */
  const shortcuts = effectiveShortcuts(COMMAND_IDS, DEFAULT_SHORTCUTS, preferences.shortcuts) as Record<CommandId, string>
  const lastTool = preferences.recentTools[0]
  const actions: CommandActions = {
    newBox: { enabled: ready, run: start },
    save: { enabled: ready, run: () => save(false) },
    saveAs: { enabled: ready, run: () => save(true) },
    open: { enabled: ready, run: open },
    undo: { enabled: canUndo, run: () => history('undo') },
    redo: { enabled: canRedo, run: () => history('redo') },
    fit: { enabled: !!model, run: () => setFrame((n) => n + 1) },
    // The chosen parts, or the part of the chosen face.
    fitSelection: { enabled: !!model && fitTargets.length > 0, run: () => {
      setFitting({ frame: frame + 1, bodies: fitTargets })
      setFrame((n) => n + 1)
    } },
    viewFront: { enabled: !!model, run: () => showSide([0, -1, 0]) },
    viewBack: { enabled: !!model, run: () => showSide([0, 1, 0]) },
    viewLeft: { enabled: !!model, run: () => showSide([-1, 0, 0]) },
    viewRight: { enabled: !!model, run: () => showSide([1, 0, 0]) },
    // From exactly above or below, a hair off the axis, so the picture has a right way up.
    viewTop: { enabled: !!model, run: () => showSide([0, -1e-4, 1]) },
    viewBottom: { enabled: !!model, run: () => showSide([0, 1e-4, -1]) },
    viewIsometric: { enabled: !!model, run: () => showSide([1, -1, 1]) },
    toggleParallel: { enabled: true, run: () => applyPreferences({ ...preferences, parallel: !preferences.parallel }) },
    toggleGrid: { enabled: true, run: () => applyPreferences({ ...preferences, grid: !preferences.grid }) },
    toggleSnap: { enabled: true, run: () => applyPreferences({ ...preferences, snap: !preferences.snap }) },
    toggleInspector: { enabled: true, run: () => setInspectorShown((on) => !on) },
    toggleSection: { enabled: !!model?.shape.indices.length, hint: 'Add a part first',
      run: () => setSectionView((on) => on ? undefined : { axis: 2, at: (spanOf(2)[0] + spanOf(2)[1]) / 2, flip: false }) },
    clear: { enabled: !busy && (selected !== undefined || selectedEdge !== undefined || chosenBodies.length > 0 || (sketchedAt !== undefined && sketchedAt === revision)), run: () => select() },
    // Every part that shows, groups whole, as 0.4.4's Ctrl+A.
    selectAll: { enabled: ready && idle && !!model?.bodies.some((body) => body.visible && !body.empty),
      run: () => {
        select()
        setPickedFaces([])
        setOrderKnown(false)
        setChosenBodies(model!.bodies.flatMap((body, index) => body.visible && !body.empty ? [index] : []))
      } },
    // SimpleCAD 0.4's Delete: the chosen bodies, else the body of the selected face. Copy, Cut and Duplicate take the
    // same, and like Delete wait while a tool or a History edit is open.
    delete: { enabled: canDelete && targets.length > 0, hint: 'Select a body', run: () => removeBodies(targets) },
    copy: { enabled: canDelete && targets.length > 0, hint: 'Select a body', run: () => copyBodies(targets) },
    cut: { enabled: canDelete && targets.length > 0, hint: 'Select a body', run: () => cutBodies(targets) },
    duplicate: { enabled: canDelete && targets.length > 0, hint: 'Select a body', run: () => duplicateBodies(targets) },
    paste: { enabled: canDelete, hint: 'Finish or cancel the open tool first', run: paste },
    shape: { enabled: canUseFaceTool, hint: waitHint, run: () => { select(); setTool({ type: 'shape' }) } },
    organizer: { enabled: canUseFaceTool, hint: waitHint, run: openOrganizer },
    importModel: { enabled: ready, hint: 'Wait for the engine', run: () => importSolid() },
    // After whatever opened it (command search) has closed and let the focus go.
    pushPull: { enabled: canPullFace, hint: 'Select a face', run: () => requestAnimationFrame(() => distanceField.current?.focus()) },
    arrange: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1,
      hint: 'Show two or more bodies first', run: () => openArrange() },
    stack: { enabled: canStack && !stack, hint: arrangeHint, run: () => startStack() },
    // The two parts found from the selection; else the one chosen first, and the rest are clicked.
    connect: { enabled: ready && !toolStuck && (!!connectBodies || shownParts.size > 1), hint: arrangeHint,
      run: () => {
        const bodies = connectBodies ?? (chosenShown.length === 1 ? chosenShown : [])
        const faces = twoFaces ? [pickedFaces[0], pickedFaces[1]] : undefined
        select()
        setTool({ type: 'connect', bodies, faces })
      } },
    // Opens with fewer chosen, and a click in the view or the list then adds a part or takes it away.
    lineUp: { enabled: ready && !lineUp && !toolStuck && shownParts.size > 1, hint: arrangeHint,
      run: () => { clearPreview(); setDistance(''); setTool({ type: 'lineUp' }) } },
    sketch: { enabled: canUseFaceTool, hint: waitHint, run: () => void openSketch() },
    offsetPlane: { enabled: canUseFaceTool, hint: waitHint, run: () => openFaceTool('offset_plane') },
    shell: { enabled: canUseFaceTool, hint: waitHint, run: () => openFaceTool('shell') },
    vent: { enabled: canUseFaceTool, hint: waitHint, run: () => openFaceTool('vent_cut') },
    extrude: { enabled: canUseFaceTool && sketches.length >= 1, hint: 'Draw a sketch first', run: () => openSketchTool('extrude') },
    revolve: { enabled: canUseFaceTool && sketches.length >= 1, hint: 'Draw a sketch first', run: () => openSketchTool('revolve') },
    sweep: { enabled: canUseFaceTool && sketches.length >= 2, hint: 'Draw a profile and a path', run: () => openSketchTool('sweep') },
    loft: { enabled: canUseFaceTool && sketches.length >= 2, hint: 'Draw two profiles', run: () => openSketchTool('loft') },
    path_pattern: { enabled: canUseFaceTool && sketches.length > 0 && patternBodies.length > 0,
      hint: waitHint ?? (sketches.length ? 'Show a body first' : 'Draw a sketch first'), run: () => openSketchTool('path_pattern') },
    hole: { enabled: canUseFaceTool, hint: waitHint, run: () => { setHoleInitial(undefined); openFaceTool('hole') } },
    // The one part or group chosen, named over in the Bodies list.
    rename: { enabled: ready && idle && renameTarget !== undefined, hint: waitHint ?? 'Choose one part or group', run: () => setRenaming(renameTarget) },
    // The chosen parts, or the part of the chosen face, or the only part there is.
    colour: { enabled: ready && idle && colourTargets.length > 0, hint: waitHint ?? 'Choose a part', run: () => {
      clearPreview()
      setLookDraft({})
      setTool({ type: 'appearance', bodies: colourTargets })
    } },
    // A thread goes on a cylinder: with a face chosen, only a round side (a shaft or a hole) will do.
    thread: { enabled: canUseFaceTool && (selectedFace === undefined || onCylinder), hint: 'Choose a round side, a shaft or a hole',
      run: () => openFaceTool('thread') },
    // Keeps the selection: a round face picked first is the one a matching thread is cut into.
    matchingPart: { enabled: canUseFaceTool, hint: waitHint, run: () => {
      // As 0.2.0, it opens on what is selected: a flat face takes a threaded hole that fits the newest outside thread;
      // a round face is threaded; with neither, a bolt or nut.
      const spec = matchable.at(-1)?.matchingThread
      if (selected !== undefined && model?.shape.faces[selected]?.planar && spec?.internal === 'false') {
        setHoleInitial({ style: 'threaded', designation: spec.designation, clearance: (spec.clearance ?? 'normal') as HoleSettings['clearance'],
          form: (spec.form ?? 'printed') as HoleSettings['form'], left_hand: spec.left_hand === 'true' ? 'true' : 'false' })
        openFaceTool('hole')
        return
      }
      // With no thread to match, a part that fits the face: a lid, a cap, a base or a plug.
      if (!matchable.length) return openFitted()
      setPreview(undefined)
      setTool({ type: 'matchingPart' })
    } },
    measure: { enabled: canUseFaceTool, hint: waitHint, run: () => {
      // On a selected face, that face; with nothing selected, two points on the model (0.2.0's point-to-point).
      setTool({ type: 'measure', kind: selected === undefined ? 'point' : 'face' })
      setMeasurePoints([])
      setPreview(undefined)
      setDistance('')
      setError('')
      setMeasurePicks(selected === undefined ? [] : [{ kind: 'face', face: selected }])
    } },
    move: { enabled: canTransform, hint: showHint, run: () => openTransform('move') },
    rotate: { enabled: canTransform, hint: showHint, run: () => openTransform('rotate') },
    mirror: { enabled: canTransform, hint: showHint, run: () => openBodyTool('mirror') },
    rectangularPattern: { enabled: canTransform, hint: showHint, run: () => openBodyTool('rectangular_pattern') },
    circularPattern: { enabled: canTransform, hint: showHint, run: () => openBodyTool('circular_pattern') },
    scale: { enabled: canTransform, hint: showHint, run: () => openBodyTool('scale') },
    midplane: { enabled: canTransform, hint: showHint, run: () => openConstruction('midplane') },
    planeAtAngle: { enabled: canTransform, hint: showHint, run: () => openConstruction('plane_at_angle') },
    planeThroughPoints: { enabled: canTransform, hint: showHint, run: () => openConstruction('plane_through_points') },
    tangentPlane: { enabled: canTransform, hint: showHint, run: () => openConstruction('tangent_plane') },
    axis: { enabled: canTransform, hint: showHint, run: () => openConstruction('construction_axis') },
    point: { enabled: canTransform, hint: showHint, run: () => openConstruction('construction_point') },
    fillet: { enabled: canTransform, hint: showHint, run: () => { select(); setEdgePicks([]); setTool({ type: 'edgeFinish', kind: 'fillet' }) } },
    hinge: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1, hint: 'Show the two parts to join',
      run: () => { select(); setHingeEdge(undefined); setHingeSwing(undefined); setTool({ type: 'hinge', entry: chosenBodies }) } },
    threadedConnection: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1,
      hint: 'Show the two parts to join', run: () => { select(); setThreadPicks([]); setTool({ type: 'threadPair', entry: chosenBodies }) } },
    clipJoint: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1, hint: 'Show the two parts to join',
      run: () => {
        select()
        setClipPicks([])
        setTool({ type: 'clip', entry: chosenBodies })
        readFits()
      } },
    chamfer: { enabled: canTransform, hint: showHint, run: () => { select(); setEdgePicks([]); setTool({ type: 'edgeFinish', kind: 'chamfer' }) } },
    draft: { enabled: canTransform, hint: showHint, run: () => { select(); setTool({ type: 'draft', picks: [] }) } },
    sectionReplace: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1,
      hint: 'Show two bodies first', run: () => { select(); setSectionPicks([]); setTool({ type: 'section' }) } },
    split: { enabled: canTransform, hint: showHint, run: () => openBodyTool('split') },
    combine: { enabled: canTransform && model.bodies.filter((body) => body.visible && !body.empty).length > 1,
      hint: 'Show two bodies first', run: () => openBodyTool('boolean') },
    text: { enabled: canUseFaceTool, hint: waitHint, run: () => openFaceTool('text') },
    // A texture goes on a flat face or a cylinder: a ball, cone or freeform face would only fail.
    faceTexture: { enabled: canUseFaceTool && (selectedFace === undefined || selectedFace.planar || onCylinder),
      hint: canUseFaceTool ? 'Choose a flat face or a round side' : waitHint, run: () => openFaceTool('face_texture') },
    settings: { enabled: preferencesLoaded, run: () => setSettingsOpen('general') },
    printCheck: { enabled: !!model, hint: 'Wait for the engine', run: () => setPrintCheck(true) },
    fitClearance: { enabled: true, run: () => setFitPanel(true) },
    slicer: { enabled: ready && !!model?.shape.indices.length, hint: showHint, run: () => {
      if (revision === undefined) return
      setNotice('')
      mutate(async () => {
        const slicer = await window.simplecad.sendToSlicer(await exportModel(revision, '3mf'))
        setNotice(`Sent to ${slicer}.`)
        return undefined
      })
    } },
    updates: { enabled: true, run: () => void window.simplecad.checkForUpdates().catch((err: Error) => setError(err.message)) },
    subtract: { enabled: canCombine, hint: combineHint, run: () => openCombine('cut') },
    join: { enabled: canCombine, hint: combineHint, run: () => openCombine('join') },
    intersect: { enabled: canCombine, hint: combineHint, run: () => openCombine('intersect') },
    group: { enabled: ready && idle && chosenBodies.length > 1 && !chosenGroup, hint: 'Choose two parts',
      run: () => { if (revision !== undefined) mutate(() => groupBodies(revision, chosenBodies)) } },
    ungroup: { enabled: ready && idle && !!chosenGroup, hint: waitHint ?? 'Choose a group',
      run: () => { if (revision !== undefined && chosenGroup) mutate(() => ungroup(revision, chosenGroup.name)) } },
    hide: { enabled: ready && idle && chosenBodies.length > 0, hint: 'Choose a part', run: () => setHidden([...chosenBodies], true) },
    // Hides the chosen parts, or shows them if they are hidden.
    toggleVisibility: { enabled: ready && idle && chosenBodies.length > 0, hint: 'Choose a part',
      run: () => setHidden([...chosenBodies], chosenBodies.some((b) => model?.bodies[b]?.visible)) },
    toggleXray: { enabled: !!model?.bodies.length, run: () => setViews((now) => ({ ...now, all: now.all === 'xray' ? undefined : 'xray' })) },
    toggleWireframe: { enabled: !!model?.bodies.length, run: () => setViews((now) => ({ ...now, all: now.all === 'wireframe' ? undefined : 'wireframe' })) },
    search: { enabled: true, run: () => setSearchOpen((shown) => !shown) },
    shortcuts: { enabled: true, run: () => setSheetOpen(true) },
    repeat: { enabled: !!lastTool, hint: 'No tool used yet', run: () => {
      if (toolActions[lastTool].enabled) toolActions[lastTool].run()
      else setNotice(`${commands[lastTool].label} · ${toolActions[lastTool].hint ?? 'Not now'}`)
    } }
  }
  if (blocked) {
    for (const id of changesBody) {
      actions[id] = { ...actions[id], enabled: false, hint: `${blocked.body.name} can't change until ${blocked.step.name} is kept or repaired` }
    }
  }

  // What is selected, for the bar: a clicked face (while one part or none is chosen), then the parts.
  const justSketched = sketchedAt !== undefined && sketchedAt === revision && !selectedFace && !selectedEdge && !chosenBodies.length
  /** What the chosen parts were just dropped beside, or the last of two chosen parts that touch: offered first. */
  const seat = useMemo(() => {
    if (!model || !chosenBodies.length) return
    const dropped = droppedAt === revision
    if (!dropped && chosenBodies.length !== 2) return
    const beside = dropped ? faceBeside(model.shape, chosenBodies, shownParts) : faceBeside(model.shape, [chosenBodies[0]], new Set([chosenBodies[1]]), 0.01)
    return beside && { ...beside, dropped, onto: model.shape.faces[beside.face].body }
  }, [model, droppedAt, revision, chosenBodies])
  const onOneFace = selectedFace && chosenBodies.length <= 1 ? selectedFace : undefined
  const selectionKinds: SelectionKind[] = [
    ...(roundPair && threadable === roundPair ? ['threadPair' as const] : []),
    // The likeliest next thing leads: a thread's other half, or the lid of an open box.
    ...(matchable.length && onOneFace && !onOneFace.planar ? ['matchable' as const] : []),
    ...(onOneFace && fitsFace?.[0] === 'lid' ? ['lid' as const] : []),
    ...(selectedEdge ? ['edge' as const] : []),
    ...(onOneFace ? [onOneFace.planar ? 'face' as const : 'curvedFace' as const] : []),
    ...(onCylinder && chosenBodies.length <= 1 ? ['roundSide' as const] : []),
    ...(holeOfWall.length && chosenBodies.length <= 1 ? ['holeWall' as const] : []),
    ...(textureOfFace.length && chosenBodies.length <= 1 ? ['texturedFace' as const] : []),
    ...(matchable.length && onOneFace?.planar ? ['matchable' as const] : []),
    ...(onOneFace && fitsFace?.length && fitsFace[0] !== 'lid' ? [fitsFace[0]] : []),
    ...(justSketched ? ['sketch' as const] : []),
    ...(chosenGroup ? ['group' as const] : chosenBodies.length === 1 ? ['part' as const]
      : chosenBodies.length === 2 ? ['parts' as const] : chosenBodies.length > 2 ? ['manyParts' as const] : [])
  ]
  const barActions: BarActions = {
    ...actions,
    arrange: { ...actions.arrange, run: () => openArrange(true) },
    // The wall of a hole: the Hole step that made it opens in History's editor, with that hole ticked.
    editHole: { enabled: ready && idle && !blocked && holeOfWall.length > 0, run: () => {
      const step = model?.steps.find((entry) => entry.id === holeOfWall[0])
      if (!step || !wallOf) return
      holeFocus.current = { step: step.id, point: wallOf.point, direction: wallOf.direction }
      editHistoryStep(step)
    } },
    // A textured face: the newest Texture step that made it opens in History's editor, or is deleted (its dependents asked
    // about, as for any step).
    editTexture: { enabled: ready && idle && !blocked && textureOfFace.length > 0, run: () => {
      const step = model?.steps.find((entry) => entry.id === textureOfFace.at(-1))
      if (step) editHistoryStep(step)
    } },
    removeTexture: { enabled: ready && idle && !blocked && canDelete && textureOfFace.length > 0, run: () => {
      const step = model?.steps.find((entry) => entry.id === textureOfFace.at(-1))
      if (step) deleteHistoryStep(step)
    } },
    ...Object.fromEntries(FITTED_STYLES.map((style) => [style, { enabled: ready && idle && !blocked && !!fitsFace?.includes(style), run: () => openFitted(style) }])) as Record<FittedStyle, CommandActions[CommandId]>,
    // The clicked shaft and hole are the pair's two faces.
    threadTogether: { enabled: ready && idle && !blocked, run: () => {
      const faces = [...pickedFaces]
      select()
      setThreadPicks(faces)
      setTool({ type: 'threadPair', entry: [] })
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

  const spanOf = (axis: number): [number, number] => {
    const positions = model?.shape.positions ?? new Float32Array()
    let [low, high] = [Infinity, -Infinity]
    for (let at = axis; at < positions.length; at += 3) { low = Math.min(low, positions[at]); high = Math.max(high, positions[at]) }
    return low <= high ? [Math.floor(low * 10) / 10, Math.ceil(high * 10) / 10] : [0, 0]
  }
  const [chosenBox, setChosenBox] = useState<number[]>()
  const [sizeLocked, setSizeLocked] = useState(true)
  const sizing = idle && !!model && revision !== undefined && chosenBodies.length > 0
  useEffect(() => {
    // The last box stays up while the next is read, so the panel (and its lock) is not remade by every edit.
    if (!sizing) return setChosenBox(undefined)
    let live = true
    readExtents(revision, chosenBodies).then((boxes) => {
      const found = boxes.filter((box): box is number[] => !!box)
      if (live && found.length) setChosenBox([0, 1, 2].map((axis) => Math.min(...found.map((box) => box[axis])))
        .concat([3, 4, 5].map((axis) => Math.max(...found.map((box) => box[axis])))))
    }, () => {})
    return () => { live = false }
  }, [sizing, revision, chosenBodies.join()])
  /** Which tool is open, for the rail's lit button and the inspector's header. */
  const activeTools: Partial<Record<CommandId, boolean>> = {
    shape: shapePanel, organizer: !!organizer, lineUp, connect: tool?.type === 'connect',
    join: combining && bodyTool.operation === 'join', subtract: combining && bodyTool.operation === 'cut', intersect: combining && bodyTool.operation === 'intersect', move: transformKind === 'move', rotate: transformKind === 'rotate', stack, arrange: !!arrange, sectionReplace: !!section, measure: !!measureKind, printCheck,
    hole: faceTool === 'hole', thread: faceTool === 'thread', text: faceTool === 'text', faceTexture: faceTool === 'face_texture', vent: faceTool === 'vent_cut',
    offsetPlane: faceTool === 'offset_plane', shell: faceTool === 'shell', matchingPart: matchingPart || faceTool === 'fitted_part', mirror: bodyTool?.kind === 'mirror',
    rectangularPattern: bodyTool?.kind === 'rectangular_pattern', circularPattern: bodyTool?.kind === 'circular_pattern',
    scale: bodyTool?.kind === 'scale', combine: bodyTool?.kind === 'boolean', split: bodyTool?.kind === 'split', draft: bodyTool?.kind === 'draft',
    fillet: edgeTool?.kind === 'fillet', chamfer: edgeTool?.kind === 'chamfer', hinge, clipJoint: clip, threadedConnection: threadPair,
    colour: !!colourTool, fitClearance: fitPanel
  }
  const openTool = (Object.keys(activeTools) as CommandId[]).find((id) => activeTools[id])
  const openToolName = missingInput ? 'Repair step' : openTool ? commands[openTool].label : editingShape !== undefined ? 'Edit shape' : 'Tool'

  /** What the ribbon and command search run: the bar's, which carry clicked edges and faces into Fillet, Chamfer and Clip,
   * except Arrange, which only the bar opens as a Grid on the chosen parts (from the ribbon, with nothing chosen, every
   * face clicked was one being arranged). */
  const toolActions: BarActions = { ...barActions, arrange: actions.arrange }

  /** Starting a tool finishes the one open: what it shows is applied once it is exact, and then the next opens. With
   * nothing made yet, it just closes. */
  const [finishing, setFinishing] = useState<{ then?: CommandId; sent?: boolean }>()
  if (tool) {
    for (const id of startsTool) {
      if (toolActions[id].enabled) toolActions[id] = { ...toolActions[id], run: () => {
        if (!made) escapeTool()
        setFinishing({ then: id, sent: !made })
      } }
    }
  }
  // While the plan is open, the window's own keys and its Undo button work on the layout.
  if (organizer) {
    Object.assign(toolActions, {
      undo: { enabled: ready && organizer.past.length > 0, run: () => stepLayout(true) },
      redo: { enabled: ready && organizer.future.length > 0, run: () => stepLayout(false) },
      ...(chosenItem ? {
        rotate: { enabled: ready, run: () => setItem(turned(chosenItem)) },
        delete: { enabled: ready, run: () => layOut({ ...organizer.drawer, items: organizer.drawer.items.filter((item) => item !== chosenItem) }, '') },
        duplicate: { enabled: ready, run: () => addItem({ ...chosenItem, id: crypto.randomUUID(), name: undefined }) }
      } : {})
    })
  }
  useEffect(() => {
    if (!finishing || busy) return
    if (finishing.sent) {
      setFinishing(undefined)
      // One that was refused stays open, saying why.
      if (tool) waitingStep.current = undefined
      if (tool || !finishing.then) return
      if (toolActions[finishing.then].enabled) toolActions[finishing.then].run()
      else setNotice(toolActions[finishing.then].hint ?? '')
    } else if (made === 'ready') {
      setFinishing({ ...finishing, sent: true })
      toolForm()?.requestSubmit()
    } else if (made === 'building') {
      // A setting that can't be built is never asked about: then this isn't left waiting to apply the next one that can.
      const timer = window.setTimeout(() => { if (!live.current.running) setFinishing(undefined) }, 500)
      return () => window.clearTimeout(timer)
    } else setFinishing(undefined)
  }, [finishing, busy, made, tool])

  /** The same, each remembered as used, for command search and the rail to offer again. */
  const noting = (all: BarActions) => Object.fromEntries(Object.entries(all).map(([key, action]) => {
    const id = key as CommandId
    return [key, !railTools.has(id) ? action : { ...action, run: () => {
      if (preferencesLoaded && preferences.recentTools[0] !== id) {
        applyPreferences({ ...preferences, recentTools: [id, ...preferences.recentTools.filter((each) => each !== id)] })
      }
      action.run()
    } }]
  })) as BarActions
  const offeredActions = noting(toolActions)

  // Whose joints the dots place: the open Clip tool's, or those of the joint History is editing (rails have none).
  const editedStep = editingMove ? model?.steps.find((step) => step.id === editingMove && !step.undone) : undefined
  const spotting = clip && clipPicks.length === 2 ? { spots: clipSpots, set: setClipSpots, history: false, noun: 'joint', key: clipPicks.join() }
    : editedStep?.kind === 'clip_joint' && editedStep.faceSettings && editedStep.faceSettings.rails === undefined
      ? { spots: stepSpots, set: setStepSpots, history: true, noun: 'joint', key: editedStep.id }
      // The Hole tool's places, new or a saved step's.
      : faceTool === 'hole' && (editingFace || selected !== undefined)
        ? { spots: holeSpots, set: setHoleSpots, history: false, noun: 'hole', key: `hole ${editingFace ?? selected}` } : undefined
  const joints = spotting ? preview?.joints : undefined
  // The parts' named points, for a dragged hole or joint to snap onto and a hole's numbers to be measured from.
  const [placeCandidates, setPlaceCandidates] = useState<SnapCandidate[]>([])
  useEffect(() => { if (preview?.text) setTextNote(preview.text) }, [preview])
  const placing = !!joints || !!textNote
  useEffect(() => {
    setPlaceCandidates([])
    if (!placing || revision === undefined || !model) return
    let current = true
    const visible = model.bodies.flatMap((body, index) => body.visible && !body.empty ? [index] : [])
    // A part whose points can't be read offers none: placing works without them.
    void Promise.all(visible.map((index) => readSnapPoints(revision, index).catch(() => [])))
      .then((all) => { if (current) setPlaceCandidates(all.flat()) })
    return () => { current = false }
  }, [placing, revision])
  // A saved step's own holes or joints are cut into the model already: their rims aren't targets.
  const savedSpots = useRef<{ key: string; spots: Spots }>(undefined)
  const editingSaved = !!spotting && (spotting.history || (spotting.noun === 'hole' && !!editingFace))
  if (spotting && editingSaved && joints && !spotting.spots && savedSpots.current?.key !== spotting.key) {
    savedSpots.current = { key: spotting.key, spots: joints.spots.map((spot) => spot.uv) }
  }
  const placedOn = joints ?? textNote
  const pointsOnFace = useMemo(() => placedOn ? faceTargets(placedOn, placeCandidates) : [],
    [placeCandidates, JSON.stringify(placedOn && [placedOn.origin, placedOn.u, placedOn.v, placedOn.normal, placedOn.extent])])
  const ownSpots = editingSaved && savedSpots.current?.key === spotting?.key ? savedSpots.current?.spots ?? [] : []
  const spotTargets = pointsOnFace.filter(({ kind, uv }) => !preferences.snapOff.includes(kind) &&
    ownSpots.every((spot) => Math.hypot(uv[0] - spot[0], uv[1] - spot[1]) > Math.max(...joints?.footprint ?? [0]) / 2 + 0.05))
  const shownSpots: Spots = !joints ? [] : spotting?.spots?.length ? spotting.spots : joints.spots.map((spot) => spot.uv)
  // Left and up on the face as it looked when placing began: turning the view later doesn't swap the numbers about.
  const sides = useMemo(() => placedOn && sidesSeen(placedOn.u, placedOn.v, readViewFrame.current?.()),
    [spotting?.key, editingFace, JSON.stringify(placedOn && [placedOn.u, placedOn.v])])
  const origins = !placedOn || !sides ? [] : originsOf({ extent: placedOn.extent, middle: joints ? joints.middle : [0, 0] }, sides,
    spotting?.noun ?? 'text', spotting?.noun === 'hole' ? spotTargets : [])
  const origin = origins.find(({ id }) => id === measureFrom) ?? origins[0]
  const chosenSpot = Math.min(spotChosen, shownSpots.length - 1)
  const placingView: Placing | undefined = sides && origin
    ? { sides, origin, origins, onOrigin: setMeasureFrom, chosen: chosenSpot, onChosen: setSpotChosen } : undefined
  useEffect(() => { setSpotChosen(0); setMeasureFrom('sides') }, [spotting?.key])
  const textSettings: TextSettings = textDraft ?? { ...defaultTextSettings, ...(faceTool === 'text' ? faceStep?.faceSettings : undefined) }
  const setText = (next: TextSettings) => { setTextDraft(next); keepPreview() }
  const textPlace = faceTool === 'text' && textNote && textSettings.text.trim() ? placeOf(textSettings, textNote) : undefined
  /** Until the exact shape is built where the text now is, its flat letters stand in for it. */
  const lettersAhead = !!textPlace && !sameText(preview?.text, textPlace)
  const letters = useMemo(() => {
    if (!lettersAhead || !textNote || !textPlace) return undefined
    const [x, y] = directions(textNote, textPlace, textPlace.height / textNote.height)
    return { at: onFace(textNote, middleAt(textPlace, textNote)), x, y, points: textNote.points, indices: textNote.indices }
  }, [lettersAhead, textNote, JSON.stringify(textPlace)])
  /** Once something is placed by hand, the arrow keys nudge it and Enter applies: a field being typed in would keep both. */
  const freeKeys = () => {
    const field = document.activeElement
    if (!(field instanceof HTMLElement) || !field.matches('[data-tool-panel] :is(input, select, textarea)')) return
    field.blur()
    field.closest('form')?.querySelector<HTMLElement>('button[type=submit]')?.focus()
  }
  /** A dropped dot whose rating says it won't fit goes back where it was, and says why. */
  const settleDrop = () => {
    const drop = spotDrop.current
    const rated = drop?.indices.map((index) => joints?.spots[index])
    if (!drop || !rated || rated.some((spot, k) => !spot || !sameSpot(spot.uv, drop.spots[drop.indices[k]]))) return
    spotDrop.current = undefined
    const refused = rated.find((spot) => spot?.status === 'invalid')
    if (!refused) return
    spotting?.set(drop.before)
    setNotice(`${refused.why} ${drop.indices.length > 1 ? 'They were' : 'It was'} put back.`)
  }
  useEffect(() => settleDrop(), [joints])
  useEffect(() => { setClipSpots(undefined); spotDrop.current = undefined }, [clipPicks])
  useEffect(() => { setStepSpots(undefined); spotDrop.current = undefined }, [editingMove])
  useEffect(() => { setHoleSpots(undefined); setHolePlace(undefined); setHoleTicked([]); spotDrop.current = undefined }, [selected, faceTool, editingFace])
  // A hole opened from its wall in the model has its own dot ticked (those on the wall's axis).
  useEffect(() => {
    const focus = holeFocus.current
    if (!focus || !joints || spotting?.noun !== 'hole' || editingFace !== focus.step) return
    holeFocus.current = undefined
    const length = Math.hypot(...focus.direction)
    const axis = focus.direction.map((value) => value / length)
    const off = (at: number[]) => {
      const from = at.map((value, i) => value - focus.point[i])
      const along = from.reduce((sum, value, i) => sum + value * axis[i], 0)
      return Math.hypot(...from.map((value, i) => value - along * axis[i]))
    }
    const near = joints.spots.flatMap((spot, i) => off(spot.at) < 0.05 ? [i] : [])
    if (near.length) { setHoleTicked(near); setSpotChosen(near[0]) }
  }, [joints])
  const roundHole = spotting?.noun === 'hole' ? preview?.round : undefined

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
  // A new plane, axis or point has no body: it is drawn where it would go.
  const datumLines = useMemo(() => {
    const { point, plane, axis } = preview?.datum ?? {}
    if (!point) return undefined
    const reach = Math.max(10, ...([0, 1, 2] as const).map((i) => spanOf(i)[1] - spanOf(i)[0])) * 0.6
    const off = (...by: [Vec3, number][]) => point.map((p, i) => p + by.reduce((sum, [way, n]) => sum + way[i] * n * reach, 0)) as Vec3
    if (plane) {
      const [n, u] = [plane.normal, plane.x_axis]
      const v: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
      return [[off([u, -1], [v, -1]), off([u, 1], [v, -1]), off([u, 1], [v, 1]), off([u, -1], [v, 1]), off([u, -1], [v, -1])]]
    }
    if (axis) return [[off([axis, -1]), off([axis, 1])]]
    return ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((way) => [off([way, -0.08]), off([way, 0.08])])
  }, [preview?.datum])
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

  // A hole in a round side: its dot slides along the axis (the angle is typed).
  if (roundHole && !busy) {
    modelHandles.push({
      key: 'hole-0', label: 'Drag the hole along the side', at: [roundHole.at], axis: roundHole.axis, tone: roundHole.status,
      reading: (moved) => `Along ${lengthText((holeSlide.current?.from ?? roundHole.along) + moved)}`,
      onDrag: (moved, commit) => {
        const slide = holeSlide.current ??= { from: roundHole.along, before: holePlace }
        const along = `${snapped(slide.from + moved, 0.01)} mm`
        setHolePlace((place) => ({ ...place, along }))
        if (commit) holeSlide.current = undefined
      },
      onCancel: () => {
        const slide = holeSlide.current
        holeSlide.current = undefined
        if (slide) setHolePlace(slide.before)
      }
    })
  }

  // The section cut's own handle: a dot in the middle of the cut, dragged along its axis (the slider does the same).
  if (sectionView && ready) {
    const { axis } = sectionView
    const [low, high] = spanOf(axis)
    const middle = [0, 1, 2].map((i) => i === axis ? sectionView.at : (spanOf(i)[0] + spanOf(i)[1]) / 2) as Vec3
    const moved = (d: number) => Math.min(high, Math.max(low, snapped((sectionFrom.current ?? sectionView.at) + d, 0.1)))
    modelHandles.push({
      key: 'section', label: 'Drag the section cut', at: [middle], axis: [0, 1, 2].map((i) => Number(i === axis)) as Vec3,
      reading: (d) => `${'XYZ'[axis]} ${lengthText(moved(d))}`,
      onDrag: (d, commit) => {
        sectionFrom.current ??= sectionView.at
        setSectionView({ ...sectionView, at: moved(d) })
        if (commit) sectionFrom.current = undefined
      },
      onCancel: () => {
        const from = sectionFrom.current
        sectionFrom.current = undefined
        if (from !== undefined) setSectionView((now) => now && { ...now, at: from })
      }
    })
  }

  // Text: its frame on the clicked flat face, from the engine (the same the step places it by).
  const textFace = faceTool === 'text' && !editingFace && selected !== undefined && model?.shape.faces[selected]?.planar ? selected : undefined
  useEffect(() => {
    setTextFrame(undefined)
    if (textFace === undefined || revision === undefined) return
    let current = true
    void readTextFrame(revision, textFace).then((frame) => { if (current) setTextFrame({ face: textFace, ...frame }) }, () => undefined)
    return () => { current = false }
  }, [textFace, revision])
  // A click on the face while Text is open puts the text there (the click that chose the face doesn't).
  useEffect(() => {
    textOpenedAt.current = holePosition
    setTextDraft(undefined)
    setTextNote(undefined)
  }, [faceTool, editingFace])
  useEffect(() => { if (!editingFace) setTextNote(undefined) }, [selected])
  useEffect(() => {
    if (faceTool !== 'text' || !textFrame || textFrame.face !== selected || !holePosition || holePosition === textOpenedAt.current) return
    const at = holePosition.map((v, i) => v - textFrame.center[i])
    const along = (axis: Vec3) => Math.round((at[0] * axis[0] + at[1] * axis[1] + at[2] * axis[2]) * 100) / 100
    setText({ ...textSettings, offset_x: `${along(textFrame.x)} mm`, offset_y: `${along(textFrame.y)} mm` })
  }, [holePosition, textFrame])
  // Its handles, on new text and on a saved step's alike: the letters (or the dot in their middle) dragged across the
  // face, a dot above them to turn them and one at their corner to size them.
  if (textNote && textPlace && !busy) {
    const { u, v } = textNote
    const middle = middleAt(textPlace, textNote)
    const [wide, high] = halfSize(textPlace, textNote)
    const [right, up] = directions(textNote, textPlace)
    const reach = (way: Vec3, size: number) => way.map((c) => c * size) as Vec3
    const from = (corner: Vec3): [number, number] => [0, 1].map((k) => corner.reduce((sum, c, i) => sum + c * [u, v][k][i], 0)) as [number, number]
    const start = () => textDrag.current ??= { place: textPlace, settings: textSettings }
    const move = (place: TextPlace, commit: boolean) => {
      setText(settingsAt(textDrag.current!.settings, place))
      if (commit) { textDrag.current = undefined; freeKeys() }
    }
    const onCancel = () => {
      const drag = textDrag.current
      textDrag.current = undefined
      if (drag) setText(drag.settings)
    }
    const [halfU, halfV] = halfBox(textPlace, textNote)
    const { extent } = textNote
    modelHandles.push({
      key: 'text', label: 'Drag the text', icon: 'move', at: [onFace(textNote, middle)], across: [u, v],
      grab: [reach(right, wide + 1), reach(up, high + 1)], reading: (moved) => `Text moved ${lengthText(moved)}`,
      onAcross: (du, dv, commit, near) => {
        const { place } = start()
        const [a, b] = middleAt(place, textNote)
        // Its middle catches on the face's middle and the parts' points; its sides, on the face's.
        const to = snapSpot([a + du, b + dv], [], near, { extent, middle: [0, 0] }, spotTargets.map((target) => target.uv),
          [[extent[0] + halfU, extent[2] - halfU], [extent[1] + halfV, extent[3] - halfV]])
        move(movedTo(place, textNote, to), commit)
      },
      onCancel
    }, {
      key: 'text-turn', label: 'Turn the text', icon: 'turn', at: [onFace(textNote, middle).map((c, i) => c + up[i] * high) as Vec3], lift: up, across: [u, v],
      reading: () => `Turned ${format.format(textPlace.rotation)}°`,
      onAcross: (du, dv, commit, near, pressed) => {
        const { place } = start()
        const arm = from(reach(directions(textNote, place)[1], halfSize(place, textNote)[1]))
        const was: [number, number] = [arm[0] + pressed[0], arm[1] + pressed[1]]
        move(movedTo({ ...place, rotation: turnedTo(place.rotation, was, [was[0] + du, was[1] + dv], near[0] === 0) }, textNote, middleAt(place, textNote)), commit)
      },
      onCancel
    }, {
      key: 'text-size', label: 'Size the text', icon: 'size', at: [onFace(textNote, middle).map((c, i) => c + right[i] * wide - up[i] * high) as Vec3],
      lift: right.map((c, i) => c - up[i]) as Vec3, across: [u, v], reading: () => `${lengthText(textPlace.height)} high`,
      onAcross: (du, dv, commit, _, pressed) => {
        const { place } = start()
        const [w, h] = halfSize(place, textNote)
        const [r, t] = directions(textNote, place)
        const arm = from(r.map((c, i) => c * w - t[i] * h) as Vec3)
        const was: [number, number] = [arm[0] + pressed[0], arm[1] + pressed[1]]
        move(movedTo({ ...place, height: sizedTo(place.height, was, [was[0] + du, was[1] + dv]) }, textNote, middleAt(place, textNote)), commit)
      },
      onCancel
    })
  }

  // A joint's spots: dots on the second part's face, dragged across it, coloured by how each rates.
  if (spotting && joints && !busy) {
    shownSpots.forEach((uv, i) => {
      const rated = joints.spots[i]
      modelHandles.push({
        key: `${spotting.noun}-${i}`, label: `Drag ${spotting.noun} ${i + 1}`,
        at: [joints.origin.map((c, k) => c + uv[0] * joints.u[k] + uv[1] * joints.v[k]) as Vec3],
        across: [joints.u, joints.v],
        tone: rated && sameSpot(rated.uv, uv) ? rated.status : undefined,
        ticked: spotting.noun === 'hole' && holeTicked.includes(i), chosen: shownSpots.length > 1 && i === chosenSpot,
        onTick: spotting.noun === 'hole' ? () => setHoleTicked((now) => now.includes(i) ? now.filter((k) => k !== i) : [...now, i].sort((a, b) => a - b)) : undefined,
        reading: (moved) => `${spotting.noun === 'hole' ? 'Hole' : 'Joint'} ${i + 1} moved ${lengthText(moved)}`,
        onAcross: (du, dv, commit, reach) => {
          // A press that goes nowhere only chooses it.
          if (i !== chosenSpot) setSpotChosen(i)
          if (!spotDrag.current && !du && !dv) return
          // The first move places every joint where the automatic layout had it, so only this one moves.
          spotDrag.current ??= { before: spotting.spots, from: shownSpots }
          const { before, from } = spotDrag.current
          // A ticked hole takes the other ticked ones with it, keeping their spacing; they don't snap to each other.
          const group = spotting.noun === 'hole' && holeTicked.includes(i) && holeTicked.length > 1 ? holeTicked : [i]
          const moved: [number, number] = [snapped(from[i][0] + du, 0.01), snapped(from[i][1] + dv, 0.01)]
          const there = snapSpot(moved, from.filter((_, other) => !group.includes(other)), reach, joints, spotTargets.map((target) => target.uv))
          const next = group.length > 1 ? moveTogether(from, group, [there[0] - from[i][0], there[1] - from[i][1]])
            : from.map((spot, k) => k === i ? there : spot)
          spotting.set(next)
          setNotice('')
          if (commit) {
            spotDrag.current = undefined
            spotDrop.current = { indices: group, spots: next, before }
            settleDrop()
            freeKeys()
          }
        },
        onCancel: () => {
          const drag = spotDrag.current
          spotDrag.current = undefined
          if (drag) spotting.set(drag.before)
        }
      })
    })
  }

  // The chosen one's distances (or the text's), drawn on the face from what they are measured from, and typed there.
  const measured = textNote && textPlace ? middleAt(textPlace, textNote) : spotting && joints ? shownSpots[chosenSpot] : undefined
  const setMeasured = (to: [number, number]) => {
    if (textNote && textPlace) setText(settingsAt(textSettings, movedTo(textPlace, textNote, to)))
    else spotting?.set(shownSpots.map((spot, i) => i === chosenSpot ? to : spot))
  }
  const measuredName = textPlace ? 'Text' : `${spotting?.noun === 'hole' ? 'Hole' : 'Joint'} ${chosenSpot + 1}`
  const dimensionLines = useMemo(() => {
    if (!measured || !placedOn || !origin || !sides) return undefined
    return ([0, 1] as const).map((which) => {
      const start: [number, number] = [...measured]
      start[sides[which].axis] = origin.at[sides[which].axis]
      return [onFace(placedOn, start), onFace(placedOn, measured)]
    })
  }, [JSON.stringify([measured, origin, sides, placedOn?.origin])])
  const dimensions = !measured || !dimensionLines || !origin || !sides || busy ? undefined : dimensionLines.flatMap(([a, b], which) => {
    const value = distances(measured, origin, sides)[which]
    // Lined up with it already: a number there would sit on the dot.
    return Math.abs(value) < 0.005 ? [] : [{ key: origin.words[which], at: a.map((c, i) => (c + b[i]) / 2) as Vec3,
      field: <Coordinate label={`${measuredName} ${origin.words[which]}, on the model`} value={value} disabled={false} className="h-7! w-14! px-1! text-center text-xs! tabular-nums shadow-md"
        onCommit={(typed) => setMeasured(placeAt(measured, which as 0 | 1, typed, origin, sides))} /> }]
  })
  // The arrow keys nudge what is being placed, the way it looks on screen.
  usePlaceNudge(measured && placedOn && !busy && !searchOpen && !settingsOpen && !sheetOpen && !asking ? (which, by) => {
    const { axis, sign } = sidesSeen(placedOn.u, placedOn.v, readViewFrame.current?.())[which]
    const to: [number, number] = [...measured]
    to[axis] = Math.round((to[axis] + sign * by) * 1000) / 1000
    setMeasured(to)
  } : undefined)

  // SimpleCAD 0.4.4's right-click menu: the actions valid for what was clicked, then what can be done to its part.
  const barEntry = (id: BarTool): MenuEntry[] => barActions[id].enabled ? [{ label: barLabel(id), run: barActions[id].run }] : []
  /** The bar's tools for a menu; the part's own items (Hide, Group, Delete…) come after, named for it. */
  const menuTools = (kinds: SelectionKind[]) => selectionTools(kinds).filter((id) => !['hide', 'delete', 'group', 'ungroup', 'clear'].includes(id)).flatMap(barEntry)
  const stepItems = (step: StepInfo): MenuEntry[] => [
    ...(canEdit(step) ? [{ label: `Edit ${step.name}`, run: () => editHistoryStep(step) }] : []),
    ...(!step.undone && (step.missingInput || step.state === 'failed') ? [{ label: keepLabel(step), run: () => keepStep(step) }] : []),
    ...(!step.undone && step.missingInput ? [{ label: 'Repair input', run: () => repairHistoryStep(step) }] : [])
  ]
  /** The other ways these parts can be drawn. */
  const viewItems = (targets: number[]): MenuEntry[] => {
    const keys = targets.flatMap((b) => model?.bodies[b] ? [model.bodies[b].key] : [])
    return (['edges', 'solid', 'xray', 'wireframe'] as const)
      .filter((mode) => keys.some((key) => (views.parts[key] ?? defaultMode) !== mode))
      .map((mode, at) => ({ label: viewMenuLabels[mode], group: at === 0, run: () => setViews((now) => withParts(now, keys, mode)) }))
  }
  const partItems = (index: number): MenuEntry[] => {
    const body = model?.bodies[index]
    if (!body) return []
    const made = model.steps.find((step) => step.id === (body.blockedBy ?? body.producer) && !step.undone)
    const group = model.groups.find(({ members }) => members.includes(index))
    const items: MenuEntry[] = [
      ...(made ? stepItems(made) : []),
      ...(!body.empty ? [{ label: body.visible ? `Hide ${body.name}` : `Show ${body.name}`, run: () => toggleBody(index, !body.visible) }] : []),
      { label: `Rename ${body.name}`, run: () => setRenaming(body.name) },
      ...(chosenBodies.length > 1 && chosenBodies.includes(index) && revision !== undefined
        ? [{ label: 'Group', run: () => mutate(() => groupBodies(revision, chosenBodies)) }] : []),
      ...(group && revision !== undefined ? [{ label: `Ungroup ${group.name}`, run: () => mutate(() => ungroup(revision, group.name)) }] : []),
      ...viewItems(chosenBodies.includes(index) ? chosenBodies : [index]),
      ...(canDelete ? [{ label: `Delete ${body.name}`, run: () => removeBodies(chosenBodies.includes(index) ? chosenBodies : [index]) }] : [])
    ]
    return items.map((item, i) => i === 0 ? { ...item, group: true } : item)
  }
  /** Copy and Paste first, where they're seen without scrolling, then the tools, then the part's own items. */
  const modelItems = (index: number): MenuEntry[] => {
    const parts = chosenBodies.includes(index) ? chosenBodies : [index]
    const clipboard: MenuEntry[] = canDelete && model?.bodies[index] && !model.bodies[index].empty ? [
      { label: commands.copy.label, run: () => copyBodies(parts) },
      { label: commands.cut.label, run: () => cutBodies(parts) },
      { label: commands.paste.label, run: paste },
      { label: commands.duplicate.label, run: () => duplicateBodies(parts) }
    ] : []
    const tools = menuTools(selectionKinds).map((item, i) => i === 0 && clipboard.length ? { ...item, group: true } : item)
    return [...clipboard, ...tools, ...partItems(index)]
  }
  const menuFace = menu && 'face' in menu ? model?.shape.faces[menu.face] : undefined
  const menuItems: MenuEntry[] = !menu || !model ? []
    : 'face' in menu ? menuFace ? modelItems(menuFace.body) : []
    : 'body' in menu ? modelItems(menu.body)
    : 'view' in menu ? (['paste', 'selectAll', 'clear', 'fit'] as const).flatMap((id) => actions[id].enabled ? [{ label: commands[id].label, run: actions[id].run }] : [])
    // Only History's own menu deletes the step; a part's menu deletes the part.
    : (() => {
      const step = model.steps.find((entry) => entry.id === menu.step)
      if (!step) return []
      return [...stepItems(step), ...(!step.undone && canDelete ? [{ label: `Delete step ${step.name}`, run: () => deleteStep(step) }] : [])]
    })()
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

  const nudgeBlocked = toolEngaged || !!sketchEditor || searchOpen || !!settingsOpen || sheetOpen || !!asking
  useNudge({ nudgeBlocked, busy, busyRef, revision, model, selected, chosenBodies, distance, setDistance, setPreview, setNotice,
    readViewFrame, pull, mutate })
  const escapeTool = () => {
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
    closeColour()
    closeThreadPair()
    closeConstruction()
    closeArrange()
    closeOrganizer()
    closeSection()
    closeMeasure()
    closeLineUp()
    closeConnect()
    // Draft, a History step's settings and a repair close too.
    setTool(undefined)
    setRepairing(undefined)
    setError('')
  }
  useShortcuts({ busy, sketchEditorOpen: !!sketchEditor, searchOpen, dialogOpen: !!settingsOpen || sheetOpen || !!asking, shortcuts,
    escape: chosenItem ? () => chooseItem() : tool || missingInput ? escapeTool : undefined, actions: offeredActions })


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
    // What the open tool shows is applied first, as when another tool is started.
    if (made === 'ready' || made === 'building') {
      waitingStep.current = { id: step.id, repair: false }
      setFinishing({})
      return
    }
    if (step.kind === 'sketch') {
      void openSketch(step.id)
      return
    }
    select()
    if (step.shapeSettings) {
      setTool({ type: 'shape', editing: step.id })
    } else {
      if (step.kind === 'move' || step.kind === 'push_pull' || step.kind === 'align' || step.kind === 'hinge' || step.kind === 'clip_joint' || step.kind === 'threaded_connection' || step.kind === 'draft' || step.kind === 'matching_thread') {
        setTool({ type: 'stepSettings', step: step.id })
        return
      }
      if (step.kind === 'section_replace') {
        setTool({ type: 'section', editing: step.id })
        return
      }
      if (step.kind === 'drawer_organizer') {
        const drawer = JSON.parse(step.faceSettings?.layout ?? 'null') as unknown
        if (!isDrawer(drawer)) return setError('This organizer was made by a newer SimpleCAD. Update to edit it.')
        setTool({ type: 'organizer', editing: step.id, drawer, past: [], future: [], chosen: drawer.items.find((item) => item.name === openedFrom.current)?.id })
        openedFrom.current = undefined
        return
      }
      if (step.kind === 'arrange') {
        const settings = step.faceSettings ?? {}
        const names: string[] = settings.bodies ? JSON.parse(settings.bodies) : []
        const pattern = (settings.pattern ?? 'row') !== 'row'
        setTool({
          type: 'arrange',
          bodies: names.map((name) => model?.bodies.findIndex((body) => body.name === name) ?? -1).filter((index) => index >= 0),
          editing: step.id, plate: pattern && !settings.target_body, targetName: settings.target_body ? `a face of ${settings.target_body}` : undefined,
          contacts: {}, edges: [], repicked: {},
          move: [Number(settings.move_x) || 0, Number(settings.move_y) || 0, Number(settings.move_normal) || 0]
        })
        return
      }
      if (step.kind in constructionLabels) {
        setTool({ type: 'construction', kind: step.kind as Construction, editing: step.id, axisFrom: 'edge' })
        return
      }
      if (step.kind === 'fillet' || step.kind === 'chamfer') {
        setTool({ type: 'edgeFinish', kind: step.kind, editing: step.id })
        return
      }
      if (step.kind in bodyOperationLabels) {
        setTool({ type: 'body', kind: step.kind as BodyOperation, editing: step.id })
        return
      }
      if (step.kind === 'text' || step.kind === 'face_texture' || step.kind === 'hole' || step.kind === 'thread' || step.kind === 'offset_plane' || step.kind === 'fitted_part' || step.kind === 'shell' || step.kind === 'resize_round' || step.kind === 'vent_cut') {
        setTool({ type: 'face', op: step.kind, editing: step.id })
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
  }, [busy, model, !tool])
  // A large model has thousands of faces: their list is made only while it is open (and once per result), since
  // laying thousands of options out again took UPS Atlas's every step tens of milliseconds.
  const [faceListOpen, setFaceListOpen] = useState(false)
  const manyFaces = (model?.shape.faces.length ?? 0) > 400
  const faceOptions = useMemo(() => !model ? null : !manyFaces || faceListOpen
    ? model.shape.faces.map((face, index) => <option key={index} value={index}>{faceLabel(face, model.bodies, unit)}</option>)
    : selected !== undefined && model.shape.faces[selected]
      ? <option value={selected}>{faceLabel(model.shape.faces[selected], model.bodies, unit)}</option> : null,
  [model, unit, manyFaces, faceListOpen, manyFaces && !faceListOpen ? selected : undefined])
  // The other faces of the chosen face's part, for a texture on several faces.
  const textureFaces = useMemo(() => {
    if (!model || selected === undefined || faceTool !== 'face_texture' || !model.shape.faces[selected]) return undefined
    const body = model.shape.faces[selected].body
    return model.shape.faces.flatMap((face, index) => face.body === body && index !== selected && face.area > 0.5 ? [{ index, face }] : [])
      .sort((a, b) => b.face.area - a.face.area).slice(0, MOST_FACES)
      .map(({ index, face }) => ({ index, label: faceLabel(face, model.bodies, unit) }))
  }, [model, selected, faceTool, unit])
  const editHistoryStep = useMemo(() => (step: StepInfo) => editStepNow.current(step), [])
  const repairHistoryStep = useMemo(() => (step: StepInfo) => repairStepNow.current(step), [])
  const keepStepNow = useRef<(step: StepInfo) => void>(() => {})
  keepStepNow.current = keepStep
  const keepHistoryStep = useMemo(() => (step: StepInfo) => keepStepNow.current(step), [])
  const deleteStepNow = useRef<(step: StepInfo) => void>(() => {})
  deleteStepNow.current = deleteStep
  const deleteHistoryStep = useMemo(() => (step: StepInfo) => deleteStepNow.current(step), [])
  const menuHistoryStep = useMemo(() => (step: StepInfo, at: { x: number; y: number }) => setMenu({ step: step.id, ...at }), [])

  // An open tool's panel: beside what was clicked, in the view (the side panel keeps the Bodies list and History).
  // While a joint tool is open, the parts it joins are drawn its way, X-ray unless told otherwise: those picked in it,
  // and until both are picked, those chosen as it opened too. Worked out from the open tool, so every way of closing
  // it gives the parts their own views back.
  const joint = tool?.type === 'hinge' || tool?.type === 'clip' || tool?.type === 'threadPair' ? tool : undefined
  const jointPicks = !joint || !model ? []
    : joint.type === 'hinge' ? hingeEdge === undefined ? [] : [edgeBody(hingeEdge), hingeSwing]
    : (joint.type === 'clip' ? clipPicks : threadPicks).map((face) => model.shape.faces[face]?.body)
  const jointBodies = !joint ? [] : [...new Set([...(jointPicks.length < 2 ? joint.entry : []), ...jointPicks]
    .filter((b): b is number => b !== undefined && b >= 0))]
  const jointView = joint && jointBodies.length ? { bodies: jointBodies, mode: joint.view ?? 'xray' as const } : undefined
  const connected = joint?.connect ?? (tool?.type === 'connect' && tool.bodies.length === 2 ? tool.bodies as [number, number] : undefined)
  const modes = model ? effectiveModes(model.bodies.map((body) => body.key), views, jointView) : []

  /** A point Measure picked. One on a surface or an edge was taken from the on-screen mesh: the engine moves it onto
   * the exact face or edge first. */
  const pickSnap = (snap: SnapPoint) => {
    const add = (point: Vec3) => setMeasurePoints((points) => points.length >= 2 ? [point] : [...points, point])
    if (revision === undefined || (snap.kind !== 'surface' && snap.kind !== 'edge')) add(snap.point)
    else void readClosestPoint(revision, snap.edge === undefined ? { face: snap.face } : { edge: snap.edge }, snap.point)
      .then(add, (failure: Error) => setError(failure.message))
  }

  // Align, in the inspector beside the view, so the parts it lines up stay in sight.
  const alignPanel = lineUp && model ? <LineUpPanel items={lineUpItems} boxes={lineUpBoxes} names={lineUpNames} moved={preview?.moved} meets={preview?.meets} refused={joining.refused}
    orderKnown={orderKnown} busy={busy}
    onRemove={(index) => { clearPreview(); setChosenBodies((chosen) => chosen.filter((body) => !lineUpItems[index].includes(body))) }}
    onPreview={(edit, joint) => {
      setJoining({})
      if (!edit || revision === undefined) return clearPreview()
      const meets = preview?.meets
      if (!joint || !meets) return livePreview(() => previewLineUp(revision, edit))
      // A joint that can't be made there says why, over the parts as lined up.
      livePreview(() => previewJoin(revision, { join: joinWith(joint, meets.bodies, clipFits), place: edit }).catch((failure: Error) => {
        setJoining({ refused: failure.message })
        return previewLineUp(revision, edit)
      }))
    }}
    onApply={(edit, joint) => {
      if (revision === undefined) return
      const meets = preview?.meets
      clearPreview()
      mutate(() => (joint && meets ? applyJoin(revision, { join: joinWith(joint, meets.bodies, clipFits), place: edit }) : applyLineUp(revision, edit)).catch((failure: Error) => {
        if (!failure.message.includes('Already lined up')) throw failure
        setNotice('Already lined up.')
        return undefined
      }), false, chosenBodies)
    }}
    onStack={() => { clearPreview(); startStack() }} onClose={closeLineUp} /> : undefined
  const toolPanels = <>
            {model && colourTool && revision !== undefined && (() => {
              const first = model.bodies[colourTool.bodies[0]]
              return <ColourPanel key={colourTool.bodies.join(',')} busy={busy}
                title={colourTool.bodies.length === 1 ? `Colour of ${first?.name}` : `Colour of ${colourTool.bodies.length} parts`}
                current={{ color: first?.color, opacity: first?.opacity }} recent={preferences.recentColors}
                onPreview={setLookDraft} onCancel={closeColour}
                onApply={(draft) => mutate(async () => {
                  const next = await setAppearance(revision, { appearance: colourTool.bodies, ...draft })
                  closeColour()
                  const chosen = typeof draft.color === 'string' ? cleanColour(draft.color) : undefined
                  if (chosen) applyPreferences({ ...preferences, recentColors: [chosen, ...preferences.recentColors.filter((each) => each !== chosen)].slice(0, MOST_RECENT_COLOURS) })
                  return next
                })} />
            })()}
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
              onKind={(kind) => { setTool({ type: 'measure', kind }); setMeasurePoints([]) }}
              onRemove={(key) => key.startsWith('point:') ? setMeasurePoints((points) => points.filter((_, i) => `point:${i}` !== key))
                : setMeasurePicks((picks) => picks.filter((pick) => pickKey(pick) !== key))}
              onClose={closeMeasure} />}
            {stackTool && model && <StackPanel faces={model.shape.faces} names={model.bodies.map((body) => body.name)} moving={stackTool.bodies}
              target={target} onTarget={aimAt} contact={preview?.contact ?? stackTool.contact} chosen={stackTool.contact !== undefined}
              onAutomatic={() => { setPreview(undefined); setTool({ type: 'stack', bodies: stackTool.bodies }) }}
              settings={stackSettings} onSettings={setStackSettings} busy={busy} canPlace={canPlace}
              onPlace={() => { if (canPlace) mutate(() => 'join' in stackEdit ? applyJoin(revision, stackEdit) : applyStack(revision, stackEdit)) }}
              fit={fits && { label: fits.list[fits.at].label, at: fits.at, of: fits.list.length }} stay={!!stackTool.stay}
              onNextFit={() => { if (fits) showFit(fits.list, (fits.at + 1) % fits.list.length) }}
              join={meeting && <JoinRow joints={joinsFor(meeting === 'round')} chosen={joining.chosen?.id} refused={joining.refused} busy={busy}
                onPoint={(pointed) => setJoining((now) => ({ ...now, pointed }))} onChoose={(chosen) => { lastJoint.current = chosen?.id; setJoining({ chosen }) }} onEnter={() => setFinishing({})} />}
              lining={placeNote ? !!stackTool.lining : undefined} onLining={(lining) => setTool({ ...stackTool, lining })}
              onCancel={() => { cancelPlacement(); setError('') }} />}
            {model && transformKind && revision !== undefined && <TransformPanel key={transformKind}
              kind={transformKind} body={transformBody} bodies={model.bodies} busy={busy}
              snap={transformSnap} onSnap={setTransformSnap}
              preferredSnap={transformKind === 'move' ? preferences.moveStep : preferences.rotationSnap} onPivot={setTransformPivot}
              onBody={(body) => { clearPreview(); setTransformBody(body) }}
              onChange={keepPreview} onPreview={(body, transform) => livePreview(() => previewTransform(revision, { body, transform }))}
              onApply={(body, transform) => mutate(() => applyTransform(revision, { body, transform }))}
              onCancel={cancelTransform} />}
            {model && printCheck && <PrintCheckPanel findings={[...printChecks(model.shape, undefined, model.bodies.map((body) => body.name)), ...healthChecks(health ?? [])]}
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
                onCancel={() => { closeTool('stepSettings'); clearPreview() }}
                joint={spotting?.history ? {
                  anchors: stepSpots, unfit: !!joints && anyUnfit(joints, stepSpots), apart, onApart: showApart,
                  positions: joints && placingView && <JointPositions placing={placingView} note={joints} spots={shownSpots} byHand={stepSpots ? stepSpots.length > 0 : joints.byHand} busy={busy}
                    onChange={(next) => { setStepSpots(next ?? []); keepPreview() }} />
                } : undefined}
                onPreview={(changes, always) => previewStep(step.id, changes, always)}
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
              onPreviewEdit={(changes) => previewStep(section.editing!, changes)}
              onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: section.editing!, changes }))} />}
            {organizer && revision !== undefined && <OrganizerPanel key={organizer.editing ?? 'new'} drawer={organizer.drawer} chosen={chosenItem} problems={layoutProblems}
              unit={unit} length={lengthText} busy={busy} editing={!!organizer.editing} bed={[defaultPrinter.size[0], defaultPrinter.size[1]]}
              onChange={layOut} onItem={setItem} onTurn={toolActions.rotate.run} onDuplicate={toolActions.duplicate.run} onRemove={toolActions.delete.run}
              onPreview={() => livePreview(() => previewOrganizer(revision, { organizer: organizer.drawer, editing: organizer.editing }))}
              onHold={(why) => { if (why) { live.current.token++; live.current.next = undefined; setBuilding(false); setError(why) } else clearPreview() }}
              onCancel={closeOrganizer}
              onApply={() => mutate(async () => {
                const next = await applyOrganizer(revision, { organizer: organizer.drawer, editing: organizer.editing })
                putAway.current = undefined
                closeTool('organizer')
                return next
              }, !organizer.editing)} />}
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
                onReset={() => { clearPreview(); updateTool('arrange', () => ({ move: [0, 0, 0] })) }}
                onChange={keepPreview} onCancel={closeArrange}
                onPreview={(inputs) => livePreview(() => previewArrange(revision, arrangeRequest(inputs)))}
                onApply={(inputs) => mutate(async () => {
                  const next = await applyArrange(revision, arrangeRequest(inputs))
                  closeArrange()
                  return next
                })}
                onPreviewEdit={(changes) => previewStep(arrange.editing!, changes)}
                onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: arrange.editing!, changes }))} />
            })()}
            {model && construction && revision !== undefined && <ConstructionPanel key={`${construction.kind}:${construction.editing ?? 'new'}`}
              kind={construction.kind} busy={busy} axisFrom={construction.axisFrom}
              picked={{ faces: constructPicks.faces.length, edges: constructPicks.edges.length, points: constructPicks.points.length }}
              preset={model.steps.find((step) => step.id === construction.editing && !step.undone)?.faceSettings}
              onAxisFrom={(axisFrom) => updateTool('construction', () => ({ axisFrom }))}
              onClear={() => { setSelected(undefined); setConstructPicks({ faces: [], edges: [], points: [] }); clearPreview() }} onCancel={closeConstruction}
              onChange={keepPreview} onPreview={(values) => livePreview(() => previewConstruction(revision, constructionEdit(values)))}
              onPreviewEdit={(changes) => previewStep(construction.editing!, changes, true)}
              onApply={(values) => mutate(() => applyConstruction(revision, constructionEdit(values)))}
              onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: construction.editing!, changes }))} />}
            {model && tool?.type === 'connect' && <ConnectPanel names={tool.bodies.map((body) => model.bodies[body]?.name ?? '')}
              busy={busy} onChoose={(choice) => chooseJoint(choice, tool.bodies as [number, number],
                choice.tool === 'hinge' || tool.faces?.length !== 2 ? undefined : tool.faces as [number, number])} onCancel={closeConnect} />}
            {joint?.connect && <button type="button" className="justify-self-start text-text-2 underline" disabled={busy} onClick={() => backToJoints(joint.connect!)}>All joint types</button>}
            {model && threadPair && revision !== undefined && (() => {
              const request = (inputs: ThreadedConnectionEdit['threadedConnection']['inputs'], align: boolean) =>
                ({ threadedConnection: { faces: [threadPicks[0], threadPicks[1]] as [number, number], align, inputs } })
              return <ThreadedConnectionPanel key={tool?.type === 'threadPair' ? String(tool.connect) : ''} busy={busy}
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
              const open = toolOf(tool, 'clip')
              return <ClipJointPanel key={JSON.stringify(open?.preset ?? null)} apart={apart} onApart={showApart} preset={open?.preset} busy={busy} fits={clipFits} measured={fitsMeasured}
                spots={clipSpots} note={joints} placing={placingView} onSpots={setClipSpots}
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
                onClear={() => { updateTool('draft', () => ({ picks: [] })); setSelected(undefined); clearPreview() }} onChange={keepPreview} onCancel={closeDraft}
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
              return <HingePanel type={toolOf(tool, 'hinge')?.hingeType} busy={busy} edge={fixed === undefined ? undefined : `Along an edge of ${model.bodies[fixed]?.name}, which stays fixed.`}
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
              onAll={pickAllEdges} onClear={() => { setEdgePicks([]); clearPreview() }} onChange={keepPreview} onCancel={closeEdgeTool}
              onPreview={(value) => livePreview(() => previewEdgeFinish(revision, { edgeFinish: edgeTool.kind, edges: edgePicks, value }))}
              onApply={(value) => mutate(() => applyEdgeFinish(revision, { edgeFinish: edgeTool.kind, edges: edgePicks, value }))}
              onPreviewEdit={(changes) => previewStep(edgeTool.editing!, changes)}
              onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: edgeTool.editing!, changes }))} />}
            {model && bodyTool && revision !== undefined && <BodyOperationPanel key={`${bodyTool.kind}:${bodyTool.editing ?? 'new'}`}
              kind={bodyTool.kind} bodies={model.bodies} body={transformBody} busy={busy} centre={bodyCentre}
              tools={bodyTool.tools} operation={bodyTool.operation}
              onTools={bodyTool.kind === 'boolean' && !bodyTool.editing ? (tools) => { clearPreview(); updateTool('body', () => ({ tools })) } : undefined}
              onOperation={(operation) => updateTool('body', () => ({ operation }))}
              split={bodyTool.kind === 'split' ? { ...split, onAxis: (axis) => setSplit((s) => ({ ...s, axis })), onPosition: (position) => setSplit((s) => ({ ...s, position })) } : undefined}
              preset={model.steps.find((step) => step.id === bodyTool.editing && !step.undone)?.faceSettings}
              onBody={(body) => { clearPreview(); setTransformBody(body) }} onChange={keepPreview} onCancel={closeBodyTool}
              onPreview={(edit) => livePreview(() => previewBodyOperation(revision, edit))}
              onApply={(edit) => mutate(() => applyBodyOperation(revision, edit))}
              onPreviewEdit={(changes) => previewStep(bodyTool.editing!, changes)}
              onEdit={(changes) => mutate(() => editSavedStep(revision, { editStepId: bodyTool.editing!, changes }))} />}
            {shapePanel && revision !== undefined && <ShapePanel key={editingShape ?? 'new'} busy={busy} saved={savedShape}
              profiles={preferences.shapeProfiles}
              onSaveProfile={(saving) => applyPreferences({ ...preferences, shapeProfiles: [
                ...preferences.shapeProfiles.filter((each) => each.kind !== saving.kind || each.name !== saving.name), saving] })}
              onDeleteProfile={(gone) => applyPreferences({ ...preferences,
                shapeProfiles: preferences.shapeProfiles.filter((each) => each.kind !== gone.kind || each.name !== gone.name) })}
              onApply={(edit) => shapeStep
                ? mutate(() => editSavedStep(revision, { editStepId: shapeStep.id, changes: edit.values }))
                : mutate(() => createShape(revision, edit), true)}
              onPreview={(edit) => shapeStep
                ? livePreview(() => previewSavedStep(revision, { editStepId: shapeStep.id, changes: edit.values }))
                : livePreview(() => previewShape(revision, edit))}
              fit={leverFit?.fit} fitting={pickingLever} onFitting={setPickingLever}
              onSlide={(onV) => leverFit && fitLever(leverFit.face, onV)}
              onClearFit={() => { setLeverFit(undefined); clearPreview() }}
              onOrganizer={() => { cancelShapePanel(); openOrganizer() }}
              onChange={keepPreview} onCancel={cancelShapePanel} />}
            {sketchTool && revision !== undefined && <SketchSolidPanel key={sketchTool} kind={sketchTool} sketches={sketches} bodies={patternBodies}
              busy={busy} onChange={keepPreview} onClose={closeSketchTool}
              onPreview={(edit) => livePreview(() => previewSketchSolid(revision, edit))}
              onApply={(edit) => mutate(() => applySketchSolid(revision, edit), true)} />}
            {matchingPart && revision !== undefined && <MatchingPartPanel threads={matchable} busy={busy}
              roundFace={selected !== undefined && !model?.shape.faces[selected]?.planar} at={String(selected)}
              onThread={(settings) => selected !== undefined && mutate(() => applyFace(revision, { face: selected, faceOperation: 'matching_thread', settings }))}
              onPreviewThread={(settings) => selected !== undefined && livePreview(() => previewFace(revision, { face: selected, faceOperation: 'matching_thread', settings }))}
              onChange={keepPreview} onClose={closeMatching} onFitted={() => openFitted()}
              onPreview={(edit) => livePreview(() => previewShape(revision, edit))}
              onApply={(edit) => mutate(() => createShape(revision, edit), true)} />}
            {faceTool && <FaceToolPanels tool={faceTool} editing={editingFace} busy={busy} model={model} selected={selected}
              holePosition={holePosition} body={movingBody} preset={faceStep?.faceSettings} saved={!!faceStep} holeInitial={holeInitial}
              text={textSettings} onText={setText} textOver={!!preview?.text?.over}
              holeSpots={holeSpots} holeNote={spotting?.noun === 'hole' ? joints : undefined} placing={placingView} onHoleSpots={setHoleSpots}
              holeRound={roundHole} holePlace={holePlace} onHolePlace={setHolePlace} onCylinder={onCylinder}
              holeTicked={holeTicked} onHoleTicked={setHoleTicked} textureFaces={textureFaces}
              fitting={{ offered: fitsFace, opened: toolOf(tool, 'face')?.style, fits: clipFits, measured: fitsMeasured, apart }}
              onChange={keepPreview} onCancel={cancelFaceTool} onPreview={showFacePreview} onApply={commitFace} />}
            {model && repairStep && missingInput && <RepairForm bodies={model.bodies} faces={model.shape.faces} step={repairStep.name}
              missing={missingInput} more={moreMissing} busy={busy} selected={selected} body={repairBody} onBody={setRepairBody}
              moreBodies={moreRepair} onMoreBodies={setMoreRepair}
              onRepair={(replacement) => { if (revision !== undefined) mutate(() => repairInput(revision, { repairStepId: repairStep.id, ...replacement })) }}
              onCancel={() => { setRepairing(undefined); setError('') }} />}
  </>
  // Align's panel is under its ribbon button, not over the view.
  const toolOpen = (!!tool && !lineUp) || !!missingInput || printCheck || fitPanel
  /** An error says itself once: in the open tool's panel, beside what caused it, else in the status bar. */
  const toolShowsError = toolOpen || !!alignPanel
  const toolError = error && <p role="alert" className="rounded-md bg-danger/10 px-2 py-1.5 text-danger">{error}</p>
  // Each part's look, with what the open Colour panel would give its parts.
  const looks = model?.bodies.map((body, index) => {
    const own = { color: body.color, opacity: body.opacity }
    if (!colourTool?.bodies.includes(index)) return own
    return {
      color: lookDraft.color === null ? undefined : lookDraft.color ?? own.color,
      opacity: lookDraft.opacity === null ? undefined : lookDraft.opacity ?? own.opacity
    }
  })

  return (
    <TooltipProvider>
      {menu && menuItems.length > 0 && <SelectionMenu at={menu} label={menuLabel} items={menuItems} onClose={() => setMenu(undefined)} />}
      <main className="flex h-screen flex-col bg-bg text-text">
        <TitleBar dark={dark} onToggleTheme={toggle} project={fileName} dirty={dirty}
          edit={<UndoRedo actions={toolActions} shortcuts={shortcuts} />}
          file={<Menu>
            <MenuTrigger asChild><Btn variant="primary" size="sm">File</Btn></MenuTrigger>
            <MenuContent>
              {(['newBox', 'open', 'save', 'saveAs', 'slicer', 'settings', 'shortcuts', 'updates'] as CommandId[]).map((id) => {
                const command = commands[id]
                return <MenuItem key={id} disabled={!actions[id].enabled} onSelect={actions[id].run}
                  shortcut={shortcuts[id]}>{command.label}</MenuItem>
              })}
              <MenuItem disabled={!ready} onSelect={() => save(false, false, async () => {
                const sent = await window.simplecad.sendToVault()
                setNotice(sent.ok ? 'Sent to Simple Vault.' : sent.error)
              })}>Save a copy to Simple Vault</MenuItem>
              <MenuItem disabled={!ready} onSelect={importSolid}>Import model</MenuItem>
              {(['step', 'stl', 'obj', '3mf'] as const).map((format) =>
                <MenuItem key={format} disabled={!ready || (format === 'step'
                  ? !model?.bodies.some((body) => body.visible && !body.empty)
                  : !model?.shape.indices.length)}
                  onSelect={() => exportProject(format)}>Export {format.toUpperCase()}</MenuItem>)}
            </MenuContent>
          </Menu>}
          view={<>
            {/* Too wide for a narrow window: there, the Views menu holds it. */}
            {model && model.bodies.length > 0 && <div className="@max-[1100px]:hidden"><ProjectView views={views} onChange={setViews} /></div>}
            <IconBtn label={commands.toggleSection.label} active={!!sectionView} disabled={!actions.toggleSection.enabled}
              onClick={actions.toggleSection.run}><SquareSplitHorizontal className="size-4" /></IconBtn>
            <IconBtn label={commands.toggleInspector.label} active={inspectorShown} onClick={actions.toggleInspector.run}>
              {inspectorShown ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}</IconBtn>
            <ViewMenu actions={actions} parallel={preferences.parallel} grid={preferences.grid} snap={preferences.snap} section={!!sectionView}
              views={model?.bodies.length ? views : undefined} onViews={setViews} />
            <IconBtn label={commands.fit.label} shortcut={shortcuts.fit} disabled={!actions.fit.enabled} onClick={actions.fit.run}><Focus className="size-4" /></IconBtn>
            <IconBtn label="Command search" shortcut={shortcuts.search} onClick={() => setSearchOpen(true)}><Search className="size-4" /></IconBtn>
          </>} />
        {recovery && (
          <section aria-label="Unsaved work from last time" className="flex shrink-0 items-center gap-2 border-b border-border bg-panel px-3 py-1.5 text-xs">
            <span className="min-w-0 flex-1">SimpleCAD closed unexpectedly. There is unsaved work from {recovery}.</span>
            <Btn variant="primary" size="sm" disabled={!ready} onClick={recover}>Recover</Btn>
            <Btn size="sm" onClick={discardRecovery}>Discard</Btn>
          </section>
        )}
        <div className="workspace flex min-h-0 flex-1">
          <ToolRail actions={offeredActions} shortcuts={shortcuts} active={activeTools} recent={preferences.recentTools} onClose={escapeTool} />
          {/* The view stays in its place whatever opens beside it: put up afresh, it would lose its graphics context. */}
          <div className="flex min-h-0 min-w-0 flex-1 max-[1000px]:flex-col">
          {organizer && <OrganizerPlan drawer={organizer.drawer} chosen={organizer.chosen} problems={layoutProblems} busy={busy}
            length={lengthText} onChoose={chooseItem} onChange={setItem}
            onAdd={(thing) => addItem(itemFor(thing, organizer.drawer, crypto.randomUUID()))} />}
          <Viewport
            hint={model && !model.bodies.length && !preview && !organizer ? 'Add a shape, draw a sketch or import a model to begin.' : undefined}
            welcome={model && !model.bodies.length && !preview && fileName === 'Untitled' && idle && !toolOpen && !sketchEditor
              ? <StartScreen ready={ready} onShape={actions.shape.run} onOrganizer={actions.organizer.run} onOpen={open} onImport={importSolid} onRecent={openRecent} /> : undefined}
            shape={model?.shape} shown={lettersAhead || pickingLever ? undefined : preview} letters={letters} dimensions={dimensions} selected={stackTool ? stackJoint ? undefined : preview?.contact ?? stackTool.contact : lettersAhead ? undefined : selected} frame={frame}
            modes={modes} looks={looks} look={look} parallel={preferences.parallel} showGrid={preferences.grid} mouse={effectiveMouse(preferences.mouse)}
            fitBodies={fitting && fitting.frame === frame ? fitting.bodies : undefined} xrayOpacity={views.opacity}
            corner={made || modes.includes('xray') || jointView || sectionView ? <div className="flex flex-wrap items-end gap-2 *:pointer-events-auto">
              {sectionView && <SectionBar section={sectionView} span={spanOf(sectionView.axis)} onClose={() => setSectionView(undefined)}
                onChange={(next) => setSectionView(next.axis === sectionView.axis ? next
                  : { ...next, at: (spanOf(next.axis)[0] + spanOf(next.axis)[1]) / 2 })} />}
              {(modes.includes('xray') || jointView) && <ViewCorner views={views} onChange={setViews} xray={modes.includes('xray')}
                joint={jointView && joint ? { mode: jointView.mode, onChange: (view) => updateTool(joint.type, () => ({ view })) } : undefined} />}
              {made && <PreviewBar state={made === 'ready' && joints && spotting?.noun === 'joint' && anyUnfit(joints, spotting.spots) ? 'error' : made} name={openToolName} busy={busy} onApply={() => setFinishing({})} onCancel={escapeTool}
                apart={(clip && clipPicks.length === 2) || spotting?.history || (faceTool === 'fitted_part' && !editingFace) || (stackEdit && 'join' in stackEdit && 'clip' in stackEdit.join) ? apart : undefined} onApart={showApart}
                xray={(jointView?.mode ?? views.all) === 'xray'}
                onXray={() => joint && jointView ? updateTool(joint.type, () => ({ view: jointView.mode === 'xray' ? 'solid' : 'xray' })) : actions.toggleXray.run()} />}
            </div> : undefined}
            section={sectionView}
            readViewFrame={readViewFrame}
            placingBodies={stackTool?.bodies ?? (lineUp ? preview?.moved : undefined)}
            transform={transformKind && transformBody !== undefined && revision !== undefined ? {
              kind: transformKind, body: transformBody, enabled: ready, snap: transformSnap, pivot: transformPivot,
              formatLength: (mm) => `${format.format(displayLength(mm, unit))} ${unit}`, magnets: model?.bodies.map((body) => body.name),
              toMm: (value) => value / displayLength(1, unit),
              onCommit: (transform) => mutate(() => applyTransform(revision, { body: transformBody, transform }))
            } : arrangeDrag ?? stackDrag ?? partsDrag}
            fitOutline={!!organizer} outline={arrange ? preview?.arrangement?.boundary : drawerLines ?? stackGuides?.lines ?? datumLines ?? dimensionLines}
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
            overlay={idle && model && (selectedFace || selectedEdge || chosenBodies.length || blocked || justSketched) ? <div className="grid justify-items-start gap-1.5">
              {blocked && <section aria-label="Part can't change" className="max-w-sm rounded-xl border border-border bg-elev/95 p-2 text-xs shadow-lg backdrop-blur">
                <p><strong>{blocked.body.name}</strong> can't change until <strong>{blocked.step.name}</strong> is kept as it is or repaired.
                  {blocked.step.message ? ` ${blocked.step.message}` : ''}</p>
                <div className="mt-1.5 flex gap-1.5">
                  <Btn size="sm" variant="primary" disabled={!ready} onClick={() => keepStep(blocked.step)}>{keepLabel(blocked.step)}</Btn>
                  {blocked.step.missingInput && <Btn size="sm" disabled={!ready} onClick={() => repairHistoryStep(blocked.step)}>Repair input</Btn>}
                </div>
              </section>}
              {selectionKinds.length > 0 && !blocked && <ContextBar actions={noting(barActions)} kinds={selectionKinds}
                seat={seat && ready ? { label: `${seat.touching ? 'Join to' : 'Seat on'} ${model.bodies[seat.onto].name}`,
                  run: () => { if (seat.dropped) openStack(chosenBodies, seat.onto, seat.touching ? undefined : seat.face, true); else startStack(true) } } : undefined}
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
            chosen={combining && transformBody !== undefined ? [transformBody] : connected ? [connected[0]] : chosenBodies}
            measurePoints={measureKind === 'point' && ready ? { points: measurePoints, format: (mm) => `${format.format(displayLength(mm, unit))} ${unit}`,
              onPick: pickSnap } : undefined}
            snaps={revision === undefined ? undefined : { load: (body) => readSnapPoints(revision, body), boxes: (bodies) => readExtents(revision, bodies),
              off: preferences.snapOff, radius: preferences.snapRadius,
              references: model?.steps.flatMap((step) => !step.undone && step.referencePoint ? [step.referencePoint] : []) ?? [] }}
            roles={combining ? { kept: transformBody, tools: (bodyTool.tools ?? []).filter((tool) => tool !== transformBody), operation: bodyTool.operation ?? 'join' }
              // A joint's two parts in two colours: the first tinted, the second drawn green.
              : connected ? { kept: connected[0], tools: [connected[1]], operation: 'join' } : undefined}
            // A click on empty space finishes the open tool, as Enter does; one with an error stays, to be put right.
            onFinish={ready && made && !pickingLever && arrange?.role !== 'target' ? () => { if (made !== 'error') setFinishing({}) } : undefined}
            onSelect={(face, point, adding) => {
              if (shapePanel && pickingLever && ready && face !== undefined) return fitLever(face)
              if (!ready || shapePanel || sketchTool || organizer) return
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
              if (tool?.type === 'connect' && tool.bodies.length < 2) {
                if (face !== undefined) pickConnectPart(model.shape.faces[face].body, face)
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
                if (face !== undefined) pickCombinePart(model.shape.faces[face].body)
              } else if (transformKind || bodyTool) {
                if (face !== undefined) {
                  clearPreview()
                  setTransformBody(model.shape.faces[face]?.body)
                }
              } else if (!stack) clickPart(face, point, !!adding || lineUp)
              else if (face !== undefined) pickStackFace(face, !!adding, point)
            }}
            onDrag={(next, commit) => {
              setDistance(String(next))
              if (commit) pull(next)
            }}
            onDragCancel={() => setDistance('')}
            onError={setViewportError}
          />
          </div>
          {(inspectorShown || toolShowsError) && <aside aria-label="Model inspector" className="m-2 ml-0 flex min-h-0 w-72 shrink-0 flex-col gap-3 overflow-y-auto rounded-panel bg-panel p-3 shadow-panel">
            {(toolOpen || alignPanel) && <section aria-label="Tool" data-tool-panel="" className="grid shrink-0 gap-2 rounded-xl border border-border bg-panel-2 p-3 text-xs">
              <header className="-mt-1 flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{openToolName}</span>
                {/* Everything the section shows: Print check and Fit & Clearance stay open beside a tool, and close here too. */}
                <IconBtn label="Close tool" size="sm" onClick={() => { escapeTool(); setPrintCheck(false); setFitPanel(false) }}><X className="size-3.5" /></IconBtn>
              </header>
              {toolError}{toolPanels}{alignPanel}
            </section>}
            {sizing && chosenBox && <div className="shrink-0 rounded-xl border border-border bg-panel-2 p-3">
              <SizePanel box={chosenBox} single={chosenBodies.length === 1} unit={unit} busy={busy} locked={sizeLocked} onLocked={setSizeLocked}
                onMove={(offset) => mutate(() => moveBodies(revision, chosenBodies, offset), false, chosenBodies)}
                onScale={(factors, pivot) => mutate(() => applyBodyOperation(revision, { bodyOperation: 'scale', body: chosenBodies[0],
                  // In proportion, one factor, as the Scale tool makes it; History edits either kind.
                  inputs: factors.every((factor) => factor === factors[0]) ? { factor: String(factors[0]), pivot }
                    : { sx: String(factors[0]), sy: String(factors[1]), sz: String(factors[2]), pivot } }), false, chosenBodies)} />
            </div>}
            <div className="flex items-center justify-between border-b border-border pb-2 text-xs font-semibold">Bodies</div>
            <ul aria-label="Bodies" className="grid max-h-[40%] min-h-16 shrink-0 auto-rows-min gap-1 overflow-auto">
              {bodyTree.map((entry) => entry.group === undefined ? bodyRow(entry.body) : (
                <li key={`group:${entry.group}`} className="grid gap-1">
                  <div className="flex items-center gap-2 px-2 py-1 font-medium">
                    <Folder className="size-4 shrink-0 text-text-2" />
                    {renaming === entry.group ? nameField(entry.group) : <span className="min-w-0 flex-1 truncate">{entry.group}</span>}
                    <IconBtn label={`Ungroup ${entry.group}`} disabled={!ready} onClick={() => {
                      if (revision !== undefined) mutate(() => ungroup(revision, entry.group!))
                    }}><Ungroup className="size-3.5" /></IconBtn>
                    <IconBtn label={`Delete ${entry.group}`} disabled={!canDelete}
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
              <select value={(stack ? target : selected) ?? ''} disabled={!ready || !!transformKind} className={`${inputCls} w-full`}
                onFocus={() => setFaceListOpen(true)} onPointerDown={() => setFaceListOpen(true)} onBlur={() => setFaceListOpen(false)}
                onChange={(e) => {
                  const face = e.target.value === '' ? undefined : Number(e.target.value)
                  if (stack) {
                    if (face !== undefined) pickStackFace(face)
                  } else if (arrange?.role === 'target' || arrange?.role === 'contact') {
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
              editing={[editingFace, editingShape, bodyTool?.editing, edgeTool?.editing, construction?.editing, arrange?.editing, organizer?.editing, section?.editing, editingMove]}
              onEdit={editHistoryStep} onRepair={repairHistoryStep} onKeep={keepHistoryStep} onMenu={menuHistoryStep}
              onDelete={deleteHistoryStep} />
          </aside>}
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
            {error && !toolShowsError && <div className="text-danger" role="alert">{error}</div>}
            {notice && <div role="status" aria-label="Notice">{notice}</div>}
            <span data-testid="engine-connections" className="sr-only">{connections}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Menu>
              <MenuTrigger asChild><IconBtn label="More actions" tip={false}><Ellipsis className="size-4" /></IconBtn></MenuTrigger>
              <MenuContent side="top" align="end">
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
          } }), false, undefined, sketchEditor.creating ? (next) => { setSketchedAt(next.revision); return [] } : undefined)} />}
        {sheetOpen && <ShortcutSheet shortcuts={shortcuts} mouse={effectiveMouse(preferences.mouse)} onClose={() => setSheetOpen(false)}
          onSettings={() => { setSheetOpen(false); setSettingsOpen('controls') }} />}
        {settingsOpen && <PreferencesDialog current={preferences} start={settingsOpen} onClose={() => setSettingsOpen(false)}
          onApply={(next) => { applyPreferences(next); setSettingsOpen(false) }} />}
        {searchOpen && <CommandSearch actions={offeredActions} shortcuts={shortcuts} recent={preferences.recentTools} close={() => setSearchOpen(false)} />}
        {asking && <DeleteDialog what={asking.what} plan={asking} onChoose={chooseDelete} onCancel={() => setDeleteAsk(undefined)} />}
      </main>
    </TooltipProvider>
  )
}
