import { isDrawer, type Drawer } from './organizer'
import type { SketchDraftEdit, SketchPlane, SketchSolidEdit, SketchSolution } from './sketch'

export interface MeshData {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
  faceTriStart: Uint32Array
  edgePoints: Float32Array
  edgeStart: Uint32Array
}

export interface FaceInfo {
  /** Only a planar face can be pushed or pulled; a curved one has a zero normal. */
  planar: boolean
  center: [number, number, number]
  anchor: [number, number, number]
  normal: [number, number, number]
  area: number
  /** Index into `ModelResult.bodies`. */
  body: number
}

/** Half-open ranges in the combined display buffers. */
export interface BodyRange {
  body: number
  indices: [number, number]
  edges: [number, number]
}

/** Every shown body as one mesh; faces are numbered across them, body by body. */
export interface DisplayShape extends MeshData {
  volume: number
  faces: FaceInfo[]
  ranges: BodyRange[]
  /** A face pattern's preview: how it fits. */
  arrangement?: ArrangementNote
  /** Stack & Place by face edges: what its drag and guides are drawn from. */
  placement?: PlacementNote
  /** A Stack preview's face being set down, as a display face. */
  contact?: number
  /** The parts an Align preview moves. */
  moved?: number[]
  /** Two parts that touch once an Align preview has lined them up; `round`, as a shaft in a hole. */
  meets?: { bodies: [number, number]; round: boolean }
  /** A joint preview's spots on the second part's face, each rated, for placing joints by hand. */
  joints?: JointNote
  /** A preview of a hole in a round side: where it goes, and how that rates. */
  round?: RoundNote
  /** A preview of a construction plane, axis or point, which has no body to show. */
  datum?: { plane?: SketchPlane; axis?: Vec3; point?: Vec3 }
  /** A preview of text: where it goes and its flat letters. */
  text?: TextNote
}

/** Text on a face, from the face's centre along its two directions `u` and `v`: how far the text is, how far the face
 * goes (lowest u and v, then highest), and the letters as triangles about their own middle, untouched by the turn. */
export interface TextNote {
  origin: Vec3; u: Vec3; v: Vec3; normal: Vec3
  extent: [number, number, number, number]
  offset: [number, number]; rotation: number; height: number
  /** What it turns about, from the letters' middle: 0, 0, except in text saved before 0.13. */
  pivot: [number, number]
  points: [number, number][]; indices: number[]
  /** Some of it is off the face. */
  over: boolean
}

/** A hole aimed at a cylinder's axis: `around` degrees about it and `along` mm up it from the face's lower end (the
 * face is `length` long), with that point in the model and the axis. */
export interface RoundNote {
  at: Vec3; axis: Vec3; around: number; along: number; length: number; radius: number
  status: JointSpot['status']; why: string
}

/** Where a joint goes: its two numbers on the face (from its centre, along `u` and `v` of the note), the same point in
 * the model, the way its footprint's first side runs, and how it rates; `why` says why one won't fit. */
export interface JointSpot { uv: [number, number]; at: Vec3; along: Vec3; status: 'ok' | 'thin' | 'invalid'; why: string }
export interface JointNote {
  origin: Vec3; u: Vec3; v: Vec3; normal: Vec3
  /** The shared area along `u` and `v`: lowest u and v, then highest. */
  extent: [number, number, number, number]
  footprint: [number, number]; spots: JointSpot[]
  /** Where the shown numbers are measured from, when it isn't the middle of `extent` (a hole's face: its own 0, 0). */
  middle?: [number, number]
  /** Placed by hand, rather than laid out automatically. */
  byHand: boolean
}
/** The most joints placed by hand on one face, as the engine takes them. */
export const MAX_SPOTS = 64

/** The target face's frame (its centre, normal and in-face axes u and v) with its extent along each from the centre,
 * the placed part's extent about its mounting face's centre, and where that centre went (u, v) and how far off the face. */
export interface PlacementNote {
  center: Vec3; normal: Vec3; u: Vec3; v: Vec3
  face_u: [number, number]; face_v: [number, number]
  part_u: [number, number]; part_v: [number, number]
  at: [number, number]; offset: number
}

/** A point a part offers for snapping, from its exact geometry (flat faces' centres come with its faces). An axis and a
 * straight edge run from `point` to `end`; `face` and `edge` number them within the part. */
/** The Hole steps behind a round hole's wall, and where its axis is. */
export interface HoleWall { steps: string[]; point: number[]; direction: number[] }

export interface SnapCandidate {
  kind: 'vertex' | 'midpoint' | 'center' | 'axis' | 'line' | 'part'
  point: Vec3
  end?: Vec3
  radius?: number
  face?: number
  edge?: number
}

export interface BodyInfo {
  name: string
  /** Stays the part's own through edits, Undo and an engine restart: what the window keys its view settings by. */
  key: string
  visible: boolean
  /** The file has no readable geometry for it. */
  empty: boolean
  /** The step that last wrote it. */
  producer?: string
  /** Its own colour as `#rrggbb`, where one was set, and how solid it is (absent: fully). */
  color?: string
  opacity?: number
  /** The step to keep as it is or repair before it can change: the earliest one it waits on that lost an input. */
  blockedBy?: string
}

/** Where the session's model came from: a new box, or a `.scad3` file (the window keeps its bytes). */
export type Source = { kind: 'box' } | { kind: 'file'; name: string }
/** A push/pull as the window asks for it: a face as the viewport numbers it. */
export interface PullEdit { face: number; distance: number }
/** A push/pull as the history keeps it: the body, and the face as that body numbers it, so showing or hiding bodies doesn't change it. */
export interface FacePick { body: number; face: number }
export interface ReferenceRepair {
  repairStepId: string
  missingInputId: string
  replacementBody: number
  replacementFace?: number
  /** A Combine's other lost tools, each with its replacement body: all are repaired together. */
  more?: { missingInputId: string; replacementBody: number }[]
}
export interface SavedStepEdit { editStepId: string; changes: Record<string, string> }
/** Keep a step that lost an input as it last built: a placement as a Move to where it was, anything else as its shape. */
export interface KeepEdit { keepStepId: string }
export type Vec3 = [number, number, number]
type Expressions = [string, string, string]
export type Transform = { kind: 'move'; values: Expressions } |
  { kind: 'rotate'; values: Expressions; pivot?: Vec3 } |
  { kind: 'rotate'; values: [string]; axis: Vec3; pivot?: Vec3 }
export interface TransformEdit { body: number; transform: Transform }
export const CONSTRUCTIONS = ['midplane', 'plane_at_angle', 'plane_through_points', 'tangent_plane', 'construction_axis', 'construction_point'] as const
/** A construction plane, axis or point: picked faces and edges by display index, and its settings
 * (expressions, or a Plane through Points' three `points`). */
export interface ConstructionEdit {
  construction: typeof CONSTRUCTIONS[number]
  faces: number[]
  edges: number[]
  inputs: Record<string, string | Vec3[]>
}
/** Line bodies (by index) up along a world axis, with equal gaps or a fixed one. */
export const ARRANGE_PATTERNS = ['grid', 'linear', 'radial', 'staggered', 'packed', 'custom'] as const
export type ArrangePattern = typeof ARRANGE_PATTERNS[number]
/** A row: the bodies lined up where they are. */
export interface ArrangeRow { mode: 'equal_gaps' | 'fixed_gap'; axis: 'x' | 'y' | 'z'; gap: string }
/** A face pattern's settings, as SimpleCAD 0.4's Arrange panel writes them (each pattern only its own). */
export interface ArrangePatternSettings {
  pattern: ArrangePattern; spacing: 'auto' | 'fixed'; boundary: 'auto' | 'manual'
  gap: string; margin: string; rotation: string; normal_offset: string
  contain: boolean; avoid_holes: boolean; avoid_bodies: boolean; auto_rotate: boolean; orient: boolean
  direction?: string; align?: string; rows?: number; columns?: number
  gap_y?: string; fill?: 'rows' | 'columns'; distribute?: 'between' | 'evenly'
  radius?: string; start_angle?: string; face_center?: boolean
  inset_left?: string; inset_right?: string; inset_top?: string; inset_bottom?: string
  move_x: number; move_y: number; move_normal: number
}
/** A drawer's organizer, whole: a new one, or the History step it replaces. */
export interface OrganizerEdit {
  organizer: Drawer
  editing?: string
}
export interface ArrangeEdit {
  /** The bodies, as shown; none when a History step is edited. */
  arrange: number[]
  inputs: ArrangeRow | ArrangePatternSettings
  /** A face pattern's target: a face of the shown model, or the build plate. Left out when editing keeps it. */
  target?: number | 'plate'
  /** Faces of arranged bodies to stand them on, and edges of the target face to keep the margin from, as shown. */
  contacts?: number[]
  edges?: number[]
  /** The History step a face pattern edit replaces. */
  editing?: string
}
/** What a face pattern's preview shows beside it (0.4's `preview_parts` annotations). */
export interface ArrangementNote {
  fits: boolean
  summary: string
  problems: { name: string; reason: string }[]
  suggestions: { label: string; patch: Record<string, string | number | boolean> }[]
  gap: number; rows: number; columns: number; radius: number
  order: string[]
  /** U, V and the normal of the target, for dragging the pattern. */
  axes: [Vec3, Vec3, Vec3]
  /** The usable region, as closed rings just above the face. */
  boundary: Vec3[][]
  /** The shown bodies that do not fit, by index. */
  marked: number[]
}
export const ANCHORS = ['top_left', 'top', 'top_right', 'left', 'center', 'right', 'bottom_left', 'bottom', 'bottom_right'] as const
/** Section Replace: the replacement body's face (display index) set into the target's face, anchored and offset. */
export interface SectionReplaceEdit {
  sectionTarget: number
  sectionReplacement: number
  inputs: { moving_anchor: typeof ANCHORS[number]; target_anchor: typeof ANCHORS[number]; u: string; v: string; boundary: string; setback: string }
}
/** Organise bodies under one group (body indices), or dissolve a group by name. Neither changes geometry. */
export interface GroupEdit { group: number[] }
/** SimpleCAD 0.4's Clip Joint between a face on each of two parts (display face indices): printed connectors, or
 * snap tabs or keys on the `male` part ('a' is the first) with pockets in the other. */
/** SimpleCAD 0.4's sliding joint styles: rails on one part running in channels on the other. */
export const SLIDE_STYLES = ['dovetail', 't_rail', 'tongue_groove'] as const
/** A sliding joint's rails, as SimpleCAD 0.4's Joint tool saves them. */
export interface SlideSettings {
  rails: number; insertion: '' | '+u' | '-u' | '+v' | '-v'; female_mode: 'auto' | 'cut' | 'raised'; stop: boolean
  /** Unticked, the joint is saved with no detent. */
  detent: boolean
  rail_width: string; rail_height: string; rail_angle: string; rail_length: string
}
export interface ClipJointEdit {
  clipJoint: {
    faces: [number, number]
    inputs: {
      style: 'snap_tab' | 'connector' | 'tab_slot' | 'peg' | 'screw' | 'hook' | typeof SLIDE_STYLES[number]; male: 'a' | 'b'
      /** A hook joint's slide direction, in degrees around the joined face. */
      turn?: typeof HOOK_TURNS[number]
      /** How a clip is turned from the way the seam runs, in degrees; along it when absent. */
      rotation?: string
      /** A peg's own diameter and length; the size's when absent. */
      peg_diameter?: string; peg_length?: string
      /** A screw joint's: the size, the length ('0': the shortest standard one that holds) and a recess for heads. */
      screw?: typeof SCREW_SIZES[number]; screw_length?: string; counterbore?: boolean
      /** Joints placed by hand, each as two numbers on the second face from its centre; laid out along the seam when
       * absent. */
      anchors?: [number, number][]
      /** A preview's look at the two parts apart; never applied. */
      apart?: boolean
      /** The snap's pull-off ramp, in degrees; the retention's own when absent. */
      removal_angle?: string
      size: 'small' | 'medium' | 'large'; retention: 'easy' | 'standard' | 'firm'; material: 'pla' | 'petg'
      clearance: string; clearance_preset: 'snug' | 'sliding' | 'loose' | 'press'; depth_clearance: string; min_wall: string
      lead_in: string; count: number; spacing: string; edge_offset: string; seat: boolean
      /** A sliding style's rails. */
      slide?: SlideSettings
      /** Preview only: part A drawn slid out of its mate. */
      slid_apart?: boolean
    }
  }
}
/** SimpleCAD 0.4's Threaded connection: a shaft and its mating hole (display faces) threaded together, the shaft first
 * set on the hole's axis when `align` (its Align & thread). */
export interface ThreadedConnectionEdit {
  threadedConnection: {
    faces: [number, number]
    align: boolean
    inputs: { designation: string; clearance: ThreadSettings['clearance']; form: ThreadSettings['form']; length: string }
  }
}
export const HOOK_TURNS = ['0', '90', '180', '270'] as const
export const SCREW_SIZES = ['M2', 'M2.5', 'M3', 'M4'] as const
export const HINGE_TYPES = ['pin', 'knuckle', 'snap', 'living'] as const
/** SimpleCAD 0.4's settings for a hinge: its type, a named fit or a clearance, and the rest as expressions. */
export const HINGE_SETTINGS = ['clearance', 'knuckles', 'knuckle_od', 'pin', 'length', 'axial_clearance', 'open_max', 'flex', 'flex_length'] as const
/** A hinge along a picked display edge of the fixed part, turning another body (display index). */
export interface HingeEdit {
  hinge: { edge: number; swinging: number; inputs: { type: typeof HINGE_TYPES[number]; stop: boolean; flip: boolean } & Partial<Record<typeof HINGE_SETTINGS[number], string>> }
}
/** Drop every shown body onto the build plate, centre them on it too, or turn each to its best flat lay and then
 * drop them: one Move per body and turn, one undo step. */
export interface PlateEdit { plate: 'drop' | 'center' | 'orient' }
/** SimpleCAD 0.4's thread calibration: a P30 plug and four gauges, laid out on the plate, as one step. */
export interface ThreadGaugeEdit { threadGauges: 'P30' }
/** Move several bodies (display indices) by one offset, mm: a keyboard nudge, one Move each, one undo step. */
export interface MoveBodiesEdit { moveBodies: number[]; offset: Vec3 }
export interface UngroupEdit { ungroup: string }
/** New colours or opacities for parts (display indices): a colour as `#rrggbb` and an opacity from 0.05 to 1; `null` puts
 * one back to the default, absent leaves it. One step of the history. */
/** A part or a group given another name; everything that names it follows. One step of the history. */
export interface RenameEdit { rename: string; to: string }
export interface AppearanceEdit { appearance: number[]; color?: string | null; opacity?: number | null }
/** The least opaque a part can be. */
export const MOST_SEE_THROUGH = 0.05
/** What to do with the steps that use something being deleted: delete them too, or keep what they built as it is. */
export type DependentChoice = 'delete' | 'keep'
/** Delete bodies (body indices) with the steps that make them; `deleteGroup`: a group deleted with its members, which
 * `deleteBodies` lists. Without `dependents` (an edit recorded before 0.7.0) the delete runs as SimpleCAD 0.4's. */
export interface DeleteEdit { deleteBodies: number[]; deleteGroup?: string; dependents?: DependentChoice }
/** Delete one History step. */
export interface DeleteStepEdit { deleteStepId: string; dependents: DependentChoice }
/** What a delete takes, to ask what it would do to the steps that use it. */
export type DeleteTarget = { deleteBodies: number[]; deleteGroup?: string } | { deleteStepId: string }
/** What one choice does besides the delete itself, by name. */
export interface DeleteConsequences { steps: string[]; deleted: string[]; restored: string[]; changed: string[]; kept: string[] }
/** The steps that use what is being deleted, found without a rebuild (none here when only a rebuild tells); asked about one
 * choice, what that would do (`does`), which on a large project takes seconds. */
export interface DeletePlan { users: string[]; does?: DeleteConsequences }
/** Round or bevel edges of one body; `edges` index the display's edges across every shown body. */
export interface EdgeFinishEdit { edgeFinish: 'fillet' | 'chamfer'; edges: number[]; value: string }
export const BODY_OPERATIONS = ['mirror', 'rectangular_pattern', 'circular_pattern', 'scale', 'boolean', 'split', 'draft'] as const
/** Mirror, pattern, scale, combine or draft one body in place: expressions as strings, directions as vectors,
 * a Combine's `tools` as body indices, and a Draft's `faces` as display face indices of that body. */
export interface BodyOperationEdit {
  bodyOperation: typeof BODY_OPERATIONS[number]
  body: number
  inputs: Record<string, string | boolean | Vec3 | number[]>
}
/** A body; a face or edge by its display index; or a vertex by its body and where it was picked. */
export type MeasurePick = { kind: 'body'; body: number } | { kind: 'face'; face: number } | { kind: 'edge'; edge: number } |
  { kind: 'vertex'; body: number; point: Vec3 }
export interface Measurement { label: string; values: number[]; unit: string }
/** What a printer needs of a shown body: valid, watertight (no open edges), one solid. */
export interface BodyHealth { name: string; valid: boolean; openEdges: number; solids: number; thinnestWall?: number | null; shortEdges: number[] }
export interface ViewFrame {
  direction: [number, number, number]
  up: [number, number, number]
}
export interface StackSettings {
  operation: 'stack' | 'center' | 'concentric'
  offset: number
  rotation: number
  flip: boolean
  horizontal: 'left' | 'center' | 'right'
  vertical: 'bottom' | 'center' | 'top'
  horizontalGap: number
  verticalGap: number
  /** The moving parts' own side that goes to `horizontal` / `vertical`; unset, the same side. */
  movingHorizontal?: 'left' | 'center' | 'right'
  movingVertical?: 'bottom' | 'center' | 'top'
  view?: ViewFrame
}
export type LineUpReference = 'all' | 'first' | 'last'
export interface LineUpOp { axis: 0 | 1 | 2; side: 'min' | 'centre' | 'max' | 'spread' }
/** Align: `items` are parts, or groups moved as one, in the order chosen; `gap` is a fixed clearance when spacing. */
export interface LineUpEdit { lineUp: { items: number[][]; ops: LineUpOp[]; reference: LineUpReference; gap?: number } }
/** A recorded Align: each part that moves and how far, so a replay doesn't measure again. */
export interface LineMovesStep { lineMoves: { body: number; offset: Vec3 }[] }
/** Stack `bodies` onto display face `target`. `moving` is the display face to set down; without one it is chosen. */
export interface StackEdit { moving?: number; bodies: number[]; target: number; settings: StackSettings }
/** A joint made where two parts meet, wherever that is: `bodies` as they are numbered, the one that gets the peg or tab first. */
export type JoinWith = { bodies: [number, number] } & ({ clip: ClipJointEdit['clipJoint']['inputs'] } | { thread: ThreadedConnectionEdit['threadedConnection']['inputs'] })
/** The joint made once `place` has put the parts together, or where they are without it: one Undo, and a step for each. */
export interface JoinEdit { join: JoinWith; place?: StackEdit | LineUpEdit; /** A preview's look at the two parts pulled apart; never applied. */ apart?: boolean }
/** How the parts chosen could go together, by display faces: a shaft in a hole, or where they already touch. */
export type Fit = { moving: number; target: number } & ({ kind: 'round'; flip: boolean; offset: number } | { kind: 'touching'; round: boolean })
/** A part made to fit the face it is drawn from: a cover, a stand, or a filling for a hole. */
export const FITTED_STYLES = ['lid', 'cap', 'base', 'plug'] as const
export type FittedStyle = typeof FITTED_STYLES[number]
export interface FittedSettings {
  style: FittedStyle
  thickness: string
  depth: string
  wall: string
  clearance: string
  clearance_preset: ClipJointEdit['clipJoint']['inputs']['clearance_preset']
  /** A preview's look at the two pulled apart; never applied. */
  apart?: boolean
}
export interface TextSettings {
  text: string
  font_family: 'sans-serif' | 'serif' | 'monospace'
  mode: 'raised' | 'engraved'
  text_height: string
  depth: string
  offset_x: string
  offset_y: string
  rotation: string
}
export interface TextureSettings {
  pattern: string
  mode: 'raised' | 'recessed' | 'through'
  size: string
  spacing: string
  depth: string
  offset_u: string
  offset_v: string
  rotation: string
  edge_clearance: string
  hole_clearance: string
  text_clearance: string
  other_clearance: string
}
export interface ThreadSettings {
  designation: string
  clearance: 'tight' | 'normal' | 'loose' | 'very_loose'
  form: 'printed' | 'iso'
  from_end: 'top' | 'bottom'
  left_hand: 'true' | 'false'
  length: string
  resize: 'true' | 'false'
  /** Blank or absent: the size's own. Absent in edits recorded before 0.7.0. */
  tooth_depth?: string
}
export interface HoleSettings extends Omit<ThreadSettings, 'length' | 'resize'> {
  style: 'simple' | 'counterbore' | 'countersink' | 'threaded'
  depth_mode: 'through' | 'blind' | 'to_object'
  diameter: string
  depth: string
  counterbore_diameter: string
  counterbore_depth: string
  countersink_diameter: string
  countersink_angle: string
  thread_length: string
  /** The holes' places on the face as JSON pairs, from its middle; the middle when absent. */
  positions?: string
  /** On a round side instead: the angle about its axis and the distance up it. Where it was clicked when absent. */
  around?: string
  along?: string
}
export type FaceOperation =
  | { faceOperation: 'offset_plane'; settings: { distance: string } }
  | { faceOperation: 'fitted_part'; settings: FittedSettings }
  | { faceOperation: 'shell'; settings: { thickness: string } }
  /** Hexagonal vent holes through a flat face. */
  | { faceOperation: 'vent_cut'; settings: { across_flats: string; wall: string; margin: string } }
  /** Push/Pull on a round face: moves it along its radius, positive adding material. */
  | { faceOperation: 'resize_round'; settings: { delta: string } }
  /** A thread matching another one, cut into a round face of an existing part. */
  | { faceOperation: 'matching_thread'; settings: Pick<ThreadSettings, 'designation' | 'clearance' | 'form' | 'left_hand' | 'resize' | 'tooth_depth'> }
  | { faceOperation: 'text'; settings: TextSettings }
  /** `also`: other faces of the same part to texture with it, in one step. */
  | { faceOperation: 'face_texture'; settings: TextureSettings; also?: number[] }
  | { faceOperation: 'hole'; settings: HoleSettings; position?: Vec3; untilBody?: number }
  | { faceOperation: 'thread'; settings: ThreadSettings }
export type FaceEdit = { face: number } & FaceOperation
/** A slide switch's lever, measured from its end (`switchFit`): along the slide then across, how far it stands out,
 * its end's middle, the way it points and slides, and the turn (degrees about `axis`) that stands a cap or guard on it. */
export interface SwitchFit { lever: number[]; reach: number; end: Vec3; normal: Vec3; slide: Vec3; slideOnV: boolean; axis: Vec3; angle: number }
/** A new shape; `turn` turns it about its own place (its x, y, z) by `angle` degrees, in the same Undo. */
export interface ShapeEdit { shapeKind: string; values: Record<string, string>; turn?: { axis: Vec3; angle: number } }
export type ImportFormat = 'step' | 'brep' | 'iges' | 'scad3' | 'gltf' | 'glb' | MeshFormat
export interface ModelImport { importName: string; data: Uint8Array; importFormat?: ImportFormat }
function isImportFormat(format: unknown): format is ImportFormat | undefined {
  return format === undefined || format === 'step' || format === 'brep' || format === 'iges' || format === 'scad3' ||
    format === 'gltf' || format === 'glb' || isMeshFormat(format)
}
export interface ImportSource { importId: string; data: Uint8Array }
/** Copied parts: a project holding them with their history (pasting imports it), their names, and those copied as solids
 * because a step of theirs needs repair. */
export interface CopiedParts { data: Uint8Array; names: string[]; solid: string[] }
export type ImportRequest = ModelImport & Pick<ImportSource, 'importId'>
export type ImportRef = Omit<ImportRequest, 'data'> & { against: number[] }
export type MeshFormat = 'stl' | 'obj' | '3mf'
export type ExportFormat = MeshFormat | 'step'
export const isMeshFormat = (format: unknown): format is MeshFormat =>
  format === 'stl' || format === 'obj' || format === '3mf'
export const isExportFormat = (format: unknown): format is ExportFormat =>
  format === 'step' || isMeshFormat(format)
/** A recorded Stack; `also` are the other parts that move with `moving`'s (none before 0.7.0). */
export type StackStep = { moving: FacePick; target: FacePick; settings: StackSettings; also?: number[] }
export type JoinStep = { join: JoinWith; place?: StackStep | LineMovesStep }
/** `hidden`: the bodies hidden when the step was made, by index. Faces and edges picked by their number on screen
 * are numbered over the bodies shown then. */
export type Step = { hidden?: number[]; made?: string[] } & ((FacePick & (PullEdit | FaceEdit)) | StackStep | JoinStep | ShapeEdit | ImportRef | ReferenceRepair | KeepEdit | SavedStepEdit | TransformEdit | SketchDraftEdit | SketchSolidEdit | BodyOperationEdit | EdgeFinishEdit | GroupEdit | UngroupEdit | AppearanceEdit | RenameEdit | DeleteEdit | DeleteStepEdit | ConstructionEdit | ArrangeEdit | OrganizerEdit | SectionReplaceEdit | PlateEdit | ThreadGaugeEdit | MoveBodiesEdit | LineMovesStep | HingeEdit | ClipJointEdit | ThreadedConnectionEdit)

export interface Checkpoint {
  /** The opened document's own ID: a kept base is only used for the session that wrote it. */
  session?: string
  source: Source
  edits: Step[]
  /** The saved history position where this session's first edit was made, relative to open. */
  historyOffset: number
  /** Relative to historyOffset. Positions outside edits refer to the file's history. */
  cursor: number
  /** Bodies the user has hidden or shown since opening: identity and shown. */
  shown: [string, boolean][]
  /** The history point last saved, relative to historyOffset. */
  saved: number | null
}

export interface StepInfo {
  id: string
  name: string
  /** The step's type, as the file names it: `push_pull`, `box`… */
  kind: string
  /** As last built: `ok`, `suppressed`, `failed` or `needs_attention`. */
  state: string
  message?: string
  missingInput?: { name: string; objectId: string; face: boolean }
  moreMissing?: { name: string; objectId: string; face: boolean }[]
  faceSettings?: Record<string, string>
  shapeSettings?: Record<string, string>
  matchingThread?: Record<string, string>
  constructionPlane?: SketchPlane
  /** A construction plane's, axis's or point's own point, to snap to. */
  referencePoint?: Vec3
  /** A construction axis's direction. */
  referenceAxis?: Vec3
  /** Undone in this session; redo brings it back. */
  undone: boolean
}

/** A shown body's part of a model result on its way to the window: its display only if the window lacks it. */
export interface ShownPart { body: number; key: number; display?: import('./display').PartDisplay }

export interface ModelResult {
  shape: DisplayShape
  /** On the way to the window in place of `shape`, which the window puts together again from these. */
  parts?: ShownPart[]
  bodies: BodyInfo[]
  /** The shown point of the history is not the one last saved. */
  unsaved: boolean
  canUndo: boolean
  canRedo: boolean
  revision: number
  checkpoint: Checkpoint
  /** The model's steps, oldest first, and after them this session's undone ones. */
  steps: StepInfo[]
  /** What opening the file could not read. */
  notes: string[]
  /** Each group with the bodies in it (a nested group's bodies included). */
  groups: { name: string; members: number[] }[]
}

export type RendererCommand =
  | { op: 'model' | 'crash' | 'restartEngine' }
  | { op: 'reset'; revision: number }
  | { op: 'restore'; checkpoint: Checkpoint; data?: Uint8Array; imports?: ImportSource[] }
  /** `recovered`: work from a session that crashed, opened as unsaved. */
  | { op: 'open'; data: Uint8Array; name: string; revision: number; recovered?: boolean }
  | ({ op: 'preview' | 'apply'; revision: number } & PullEdit)
  | ({ op: 'previewStack' | 'applyStack'; revision: number } & StackEdit)
  | ({ op: 'previewLineUp' | 'applyLineUp'; revision: number } & LineUpEdit)
  /** The faces Connect would join two parts on: touching flat faces, or a shaft in a hole. */
  | { op: 'connectFaces'; revision: number; bodies: [number, number]; threaded: boolean }
  | { op: 'suggestFits'; revision: number; bodies: number[]; target: number }
  | ({ op: 'previewJoin' | 'applyJoin'; revision: number } & JoinEdit)
  | { op: 'copyParts'; revision: number; bodies: number[] }
  | ({ op: 'previewFace' | 'applyFace'; revision: number } & FaceEdit)
  | { op: 'measure'; revision: number; picks: MeasurePick[] }
  /** Each face: a hole (true), a shaft (false), or not round (null). */
  | { op: 'roundFaces'; revision: number; faces: number[] }
  /** Each part's exact low and high corner, [x0, y0, z0, x1, y1, z1]; null for one with no geometry. */
  | { op: 'extents'; revision: number; bodies: number[] }
  /** Where Text on a flat face measures its offsets from: the face's centre, then the text's X and Y directions. */
  | { op: 'textFrame'; revision: number; face: number }
  | { op: 'switchFit'; revision: number; face: number; slideOnV?: boolean }
  /** The Hole steps that made the round hole whose wall this is. */
  | { op: 'holeSteps'; revision: number; face: number }
  /** What could be made to fit a face, the likeliest first. */
  | { op: 'fittedKinds'; revision: number; face: number }
  /** Whether Texture step `step` made the clicked face what it is (answered 'yes', or ''). */
  | { op: 'textureStep'; revision: number; face: number; step: string }
  | ({ op: 'applyTransform' | 'previewTransform'; revision: number } & TransformEdit)
  | ({ op: 'applyBodyOperation' | 'previewBodyOperation'; revision: number } & BodyOperationEdit)
  | ({ op: 'applyEdgeFinish' | 'previewEdgeFinish'; revision: number } & EdgeFinishEdit)
  | ({ op: 'applyHinge' | 'previewHinge'; revision: number } & HingeEdit)
  | ({ op: 'applyClipJoint' | 'previewClipJoint'; revision: number } & ClipJointEdit)
  | ({ op: 'applyThreadedConnection' | 'previewThreadedConnection'; revision: number } & ThreadedConnectionEdit)
  | ({ op: 'group'; revision: number } & GroupEdit)
  | ({ op: 'plate'; revision: number } & PlateEdit)
  | ({ op: 'threadGauges'; revision: number } & ThreadGaugeEdit)
  | ({ op: 'moveBodies'; revision: number } & MoveBodiesEdit)
  | { op: 'health'; revision: number }
  | { op: 'calibrate' }
  | { op: 'calibrationModel' }
  | ({ op: 'applyConstruction' | 'previewConstruction'; revision: number } & ConstructionEdit)
  | ({ op: 'applyArrange' | 'previewArrange'; revision: number } & ArrangeEdit)
  | ({ op: 'applyOrganizer' | 'previewOrganizer'; revision: number } & OrganizerEdit)
  | ({ op: 'applySectionReplace' | 'previewSectionReplace'; revision: number } & SectionReplaceEdit)
  | ({ op: 'ungroup'; revision: number } & UngroupEdit)
  | ({ op: 'appearance'; revision: number } & AppearanceEdit)
  | ({ op: 'rename'; revision: number } & RenameEdit)
  | ({ op: 'deleteBodies'; revision: number } & DeleteEdit)
  | ({ op: 'deleteStep'; revision: number } & DeleteStepEdit)
  /** Answered at once without a `choice`; with one, that choice is carried out on a copy, ready to apply. */
  | ({ op: 'deletePlan'; revision: number; choice?: DependentChoice } & DeleteTarget)
  | ({ op: 'createShape' | 'previewShape'; revision: number } & ShapeEdit)
  | ({ op: 'applySketchDraft'; revision: number } & SketchDraftEdit)
  | ({ op: 'previewSketchSolid' | 'applySketchSolid'; revision: number } & SketchSolidEdit)
  | { op: 'readSketch'; revision: number; sketchId: string }
  | { op: 'snapPoints'; revision: number; body: number }
  /** The exact point of a display face or edge nearest one picked on its mesh. */
  | { op: 'closestPoint'; revision: number; face?: number; edge?: number; point: Vec3 }
  | { op: 'solveSketch'; revision: number; recipe: string }
  | ({ op: 'importModel'; revision: number } & ImportRequest)
  | ({ op: 'repairInput'; revision: number } & ReferenceRepair)
  | ({ op: 'keepLastGood'; revision: number } & KeepEdit)
  | ({ op: 'previewSavedStep' | 'editSavedStep'; revision: number } & SavedStepEdit)
  | { op: 'show'; body: number; visible: boolean; revision: number }
  | { op: 'save' | 'saved'; revision: number }
  | { op: 'export'; revision: number; format: ExportFormat }
  | { op: 'undo' | 'redo'; revision: number }

export type RendererRequest = RendererCommand & { id: number }
/** Sent unasked: the session's work is at risk. An empty message takes the warning back. */
export interface EngineWarning { warning: 'autosave' | 'memory'; message: string }

export type EngineResponse =
  | { id: number; ok: true; result: ModelResult | DisplayShape | Uint8Array | Measurement[] | BodyHealth[] | string | SketchSolution | (boolean | null)[] | (number[] | null)[] | DeletePlan | SnapCandidate[] | Fit[] | FittedStyle[] | HoleWall | Vec3 | [number, number] | number[] | SwitchFit | CopiedParts | null }
  | { id: number; ok: false; error: string }

export const MAX_BODIES = 10_000
/** Imported source files and exports. */
export const MAX_PROJECT_BYTES = 256 * 1024 * 1024
/** A saved or recovered project: what Node can read in one piece. A project grows with its history, so this must
 * stay above anything a session can save, or a file would save and then not open. */
export const MAX_SAVED_PROJECT_BYTES = 2 ** 31 - 1

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length < 256
}

function isSource(value: unknown): value is Source {
  const source = value as Partial<{ kind: string; name: unknown }> | null
  return !!source && typeof source === 'object' &&
    (source.kind === 'box' || (source.kind === 'file' && isName(source.name)))
}

function isData(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array && value.byteLength <= MAX_PROJECT_BYTES
}
const isProjectData = (value: unknown): value is Uint8Array =>
  value instanceof Uint8Array && value.byteLength <= MAX_SAVED_PROJECT_BYTES

function isEdit(value: unknown): value is PullEdit {
  if (!value || typeof value !== 'object') return false
  const edit = value as Partial<PullEdit>
  return isIndex(edit.face) && edit.face <= 0xffffffff &&
    typeof edit.distance === 'number' && Number.isFinite(edit.distance) && Math.abs(edit.distance) <= 1e9
}

function isReferenceRepair(value: unknown): value is ReferenceRepair {
  if (!value || typeof value !== 'object') return false
  const edit = value as Partial<ReferenceRepair>
  return isName(edit.repairStepId) && isName(edit.missingInputId) && isIndex(edit.replacementBody) && edit.replacementBody < MAX_BODIES &&
    (edit.replacementFace === undefined || (isIndex(edit.replacementFace) && edit.replacementFace <= 0xffffffff)) &&
    (edit.more === undefined || (Array.isArray(edit.more) && edit.more.length < MAX_BODIES && edit.more.every((more) =>
      !!more && isName(more.missingInputId) && isIndex(more.replacementBody) && more.replacementBody < MAX_BODIES)))
}

function isKeep(value: unknown): value is KeepEdit {
  return !!value && typeof value === 'object' && isName((value as Partial<KeepEdit>).keepStepId)
}

function isSavedStep(value: unknown): value is SavedStepEdit {
  if (!value || typeof value !== 'object') return false
  const { editStepId, changes } = value as Partial<SavedStepEdit>
  if (!isName(editStepId) || !changes || typeof changes !== 'object' || Array.isArray(changes)) return false
  const entries = Object.entries(changes)
  // A joint's hand-placed spots are a list: up to 64 pairs of numbers.
  return entries.length <= 16 && entries.every(([key, value]) => /^[a-z_]{1,32}$/.test(key) && typeof value === 'string' &&
    value.length <= (key === 'anchors' || key === 'positions' ? 4096 : 256))
}

const vec3 = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 &&
  value.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9)
function isTransformEdit(value: unknown): value is TransformEdit {
  if (!value || typeof value !== 'object') return false
  const { body, transform } = value as Partial<TransformEdit>
  if (!isIndex(body) || body >= MAX_BODIES || !transform || typeof transform !== 'object') return false
  const { kind, values, axis, pivot } = transform as Record<string, unknown>
  if (!Array.isArray(values) || !values.every((value) =>
    typeof value === 'string' && value.trim().length > 0 && value.length < 256)) return false
  if (kind === 'move') return values.length === 3 && axis === undefined && pivot === undefined
  return kind === 'rotate' && (pivot === undefined || vec3(pivot)) &&
    (axis === undefined ? values.length === 3 : values.length === 1 && vec3(axis) && Math.hypot(...axis) > 1e-9)
}

function isBodyOperation(value: unknown): value is BodyOperationEdit {
  if (!value || typeof value !== 'object') return false
  const { bodyOperation, body, inputs } = value as Partial<BodyOperationEdit>
  if (!BODY_OPERATIONS.includes(bodyOperation!) || !isIndex(body) || body >= MAX_BODIES || !inputs || typeof inputs !== 'object') return false
  const entries = Object.entries(inputs)
  return entries.length <= 16 && entries.every(([key, value]) => /^[a-z_]{1,32}$/.test(key) && key !== 'body' && (key === 'tools'
    ? bodyOperation === 'boolean' && Array.isArray(value) && value.length > 0 && value.length < MAX_BODIES &&
      value.every((tool) => isIndex(tool) && tool < MAX_BODIES && tool !== body) :
    key === 'faces' ? bodyOperation === 'draft' && Array.isArray(value) && value.length > 0 && value.length <= 4096 &&
      value.every((face) => isIndex(face) && face <= 0xffffffff) :
    typeof value === 'boolean' || (typeof value === 'string' && value.trim().length > 0 && value.length < 256) ||
    (Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9))))
}

function isEdgeFinish(value: unknown): value is EdgeFinishEdit {
  if (!value || typeof value !== 'object') return false
  const { edgeFinish, edges, value: amount } = value as Partial<EdgeFinishEdit>
  return (edgeFinish === 'fillet' || edgeFinish === 'chamfer') && Array.isArray(edges) && edges.length > 0 &&
    edges.length <= 4096 && edges.every((edge) => isIndex(edge) && edge <= 0xffffffff) &&
    typeof amount === 'string' && amount.trim().length > 0 && amount.length < 256
}

function isSectionReplace(value: unknown): value is SectionReplaceEdit {
  if (!value || typeof value !== 'object') return false
  const { sectionTarget, sectionReplacement, inputs } = value as Partial<SectionReplaceEdit>
  const expression = (text: unknown) => typeof text === 'string' && text.trim().length > 0 && text.length < 256
  return isIndex(sectionTarget) && sectionTarget <= 0xffffffff && isIndex(sectionReplacement) && sectionReplacement <= 0xffffffff &&
    sectionTarget !== sectionReplacement && !!inputs && ANCHORS.includes(inputs.moving_anchor) && ANCHORS.includes(inputs.target_anchor) &&
    expression(inputs.u) && expression(inputs.v) && expression(inputs.boundary) && expression(inputs.setback) && Object.keys(inputs).length === 6
}

const PATTERN_TEXT = ['gap', 'margin', 'rotation', 'normal_offset', 'direction', 'align', 'gap_y', 'radius', 'start_angle',
  'inset_left', 'inset_right', 'inset_top', 'inset_bottom']
const PATTERN_SWITCHES = ['contain', 'avoid_holes', 'avoid_bodies', 'auto_rotate', 'orient', 'face_center']
const PATTERN_CHOICES: Record<string, readonly string[]> = {
  pattern: ARRANGE_PATTERNS, spacing: ['auto', 'fixed'], boundary: ['auto', 'manual'], fill: ['rows', 'columns'],
  distribute: ['between', 'evenly']
}

function isArrangePattern(inputs: Record<string, unknown>): boolean {
  return typeof inputs.pattern === 'string' && Object.entries(inputs).every(([key, entry]) =>
    PATTERN_TEXT.includes(key) ? typeof entry === 'string' && entry.length < 256 && (key === 'align' || entry.trim().length > 0)
      : PATTERN_SWITCHES.includes(key) ? typeof entry === 'boolean'
        : key in PATTERN_CHOICES ? PATTERN_CHOICES[key].includes(entry as string)
          : key === 'rows' || key === 'columns' ? Number.isInteger(entry) && (entry as number) >= 0 && (entry as number) <= 999
            : ['move_x', 'move_y', 'move_normal'].includes(key) && typeof entry === 'number' && Number.isFinite(entry) && Math.abs(entry) <= 1e6)
}

function isArrange(value: unknown): value is ArrangeEdit {
  if (!value || typeof value !== 'object') return false
  const { arrange, inputs, target, contacts, edges, editing } = value as Partial<ArrangeEdit>
  if (!Array.isArray(arrange) || arrange.length > MAX_BODIES || !arrange.every((body) => isIndex(body) && body < MAX_BODIES) ||
    new Set(arrange).size !== arrange.length || !inputs || typeof inputs !== 'object') return false
  if ('mode' in inputs) {
    return arrange.length >= 2 && target === undefined && contacts === undefined && edges === undefined && editing === undefined &&
      (inputs.mode === 'equal_gaps' || inputs.mode === 'fixed_gap') && ['x', 'y', 'z'].includes(inputs.axis) &&
      typeof inputs.gap === 'string' && inputs.gap.trim().length > 0 && inputs.gap.length < 256 && Object.keys(inputs).length === 3
  }
  const faces = (list: unknown) => list === undefined || (Array.isArray(list) && list.length <= MAX_BODIES * 4 && list.every((n) => isIndex(n) && n <= 0xffffffff))
  return isArrangePattern(inputs as unknown as Record<string, unknown>) &&
    (editing === undefined ? arrange.length >= 1 : typeof editing === 'string' && editing.length > 0 && editing.length < 256 && arrange.length === 0) &&
    (target === undefined || target === 'plate' || (isIndex(target) && target <= 0xffffffff)) && faces(contacts) && faces(edges)
}

const isOrganizer = (value: unknown): value is OrganizerEdit => {
  const { organizer, editing } = (value ?? {}) as Partial<OrganizerEdit>
  return isDrawer(organizer) && (editing === undefined || isName(editing))
}

function isConstruction(value: unknown): value is ConstructionEdit {
  if (!value || typeof value !== 'object') return false
  const { construction, faces, edges, inputs } = value as Partial<ConstructionEdit>
  const indices = (list: unknown) => Array.isArray(list) && list.length <= 2 && list.every((n) => isIndex(n) && n <= 0xffffffff)
  const point = (p: unknown) => Array.isArray(p) && p.length === 3 && p.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9)
  return CONSTRUCTIONS.includes(construction!) && indices(faces) && indices(edges) && !!inputs && typeof inputs === 'object' &&
    Object.entries(inputs).every(([key, entry]) => key === 'points'
      ? Array.isArray(entry) && entry.length === 3 && entry.every(point)
      : ['angle', 'around', 'x', 'y', 'z'].includes(key) && typeof entry === 'string' && entry.trim().length > 0 && entry.length < 256)
}

const isGroup = (value: unknown): value is GroupEdit => {
  const members = (value as Partial<GroupEdit> | null)?.group
  return Array.isArray(members) && members.length >= 2 && members.length <= MAX_BODIES &&
    members.every((body) => isIndex(body) && body < MAX_BODIES) && new Set(members).size === members.length
}
const isMoveBodies = (value: unknown): value is MoveBodiesEdit => {
  const { moveBodies, offset } = (value as Partial<MoveBodiesEdit> | null) ?? {}
  return Array.isArray(moveBodies) && moveBodies.length >= 1 && moveBodies.length <= MAX_BODIES &&
    moveBodies.every((body) => isIndex(body) && body < MAX_BODIES) && new Set(moveBodies).size === moveBodies.length &&
    Array.isArray(offset) && offset.length === 3 && offset.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e6)
}
const isThreadedConnection = (value: unknown): value is ThreadedConnectionEdit => {
  const pair = (value as Partial<ThreadedConnectionEdit> | null)?.threadedConnection
  if (!pair || !Array.isArray(pair.faces) || pair.faces.length !== 2 || !pair.faces.every(isIndex) || pair.faces[0] === pair.faces[1] ||
    typeof pair.align !== 'boolean' || !pair.inputs) return false
  const { designation, clearance, form, length, ...rest } = pair.inputs
  return typeof designation === 'string' && designation.length < 64 && ['tight', 'normal', 'loose', 'very_loose'].includes(clearance) &&
    ['printed', 'iso'].includes(form) && typeof length === 'string' && length.trim().length > 0 && length.length < 256 &&
    Object.keys(rest).length === 0
}
const isClipJoint = (value: unknown): value is ClipJointEdit => {
  const clip = (value as Partial<ClipJointEdit> | null)?.clipJoint
  if (!clip || !Array.isArray(clip.faces) || clip.faces.length !== 2 || !clip.faces.every(isIndex) || clip.faces[0] === clip.faces[1]) return false
  const i = clip.inputs as Partial<ClipJointEdit['clipJoint']['inputs']> | undefined
  const text = (v: unknown) => typeof v === 'string' && v.trim().length > 0 && v.length < 256
  if (!i) return false
  const sliding = (SLIDE_STYLES as readonly string[]).includes(i.style!)
  const r = i.slide as Partial<SlideSettings> | undefined
  const slideOk = !sliding ? r === undefined : !!r && Number.isInteger(r.rails) && r.rails! >= 1 && r.rails! <= 4 &&
    ['', '+u', '-u', '+v', '-v'].includes(r.insertion!) && ['auto', 'cut', 'raised'].includes(r.female_mode!) &&
    typeof r.stop === 'boolean' && typeof r.detent === 'boolean' &&
    [r.rail_width, r.rail_height, r.rail_angle, r.rail_length].every(text) && Object.keys(r).length === 9
  const screwed = i.style === 'screw'
  if (screwed !== (i.screw !== undefined) || (screwed && (!SCREW_SIZES.includes(i.screw!) || !text(i.screw_length) || typeof i.counterbore !== 'boolean'))) return false
  if (!screwed && (i.screw_length !== undefined || i.counterbore !== undefined)) return false
  const hook = i.style === 'hook'
  if (hook !== (i.turn !== undefined) || (hook && !HOOK_TURNS.includes(i.turn!))) return false
  if (i.rotation !== undefined && (!['snap_tab', 'connector', 'tab_slot'].includes(i.style!) || !text(i.rotation))) return false
  const pegSizes = [i.peg_diameter, i.peg_length].filter((v) => v !== undefined)
  if (pegSizes.length && (i.style !== 'peg' || !pegSizes.every(text))) return false
  const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e6
  if (i.anchors !== undefined && (sliding || !Array.isArray(i.anchors) || !i.anchors.length || i.anchors.length > MAX_SPOTS ||
    !i.anchors.every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every(number)))) return false
  if (i.apart !== undefined && (sliding || typeof i.apart !== 'boolean')) return false
  const extra = (i.slide === undefined ? 0 : 1) + (i.slid_apart === undefined ? 0 : 1) + (i.removal_angle === undefined ? 0 : 1) + (screwed ? 3 : 0) + (hook ? 1 : 0) +
    (i.anchors === undefined ? 0 : 1) + (i.apart === undefined ? 0 : 1) + pegSizes.length + (i.rotation === undefined ? 0 : 1)
  return ['snap_tab', 'connector', 'tab_slot', 'peg', 'screw', 'hook', ...SLIDE_STYLES].includes(i.style!) && (i.male === 'a' || i.male === 'b') &&
    ['small', 'medium', 'large'].includes(i.size!) && ['easy', 'standard', 'firm'].includes(i.retention!) &&
    ['pla', 'petg'].includes(i.material!) && ['snug', 'sliding', 'loose', 'press'].includes(i.clearance_preset!) &&
    [i.clearance, i.depth_clearance, i.min_wall, i.lead_in, i.spacing, i.edge_offset].every(text) &&
    Number.isInteger(i.count) && i.count! >= 0 && i.count! <= 64 && typeof i.seat === 'boolean' && slideOk &&
    (i.slid_apart === undefined || (sliding && typeof i.slid_apart === 'boolean')) &&
    (i.removal_angle === undefined || text(i.removal_angle)) && Object.keys(i).length === 14 + extra
}
const isHinge = (value: unknown): value is HingeEdit => {
  const hinge = (value as Partial<HingeEdit> | null)?.hinge
  if (!hinge || !isIndex(hinge.edge) || !isIndex(hinge.swinging) || hinge.swinging >= MAX_BODIES || !hinge.inputs) return false
  const { type, stop, flip, ...settings } = hinge.inputs
  return HINGE_TYPES.includes(type) && typeof stop === 'boolean' && typeof flip === 'boolean' &&
    Object.entries(settings).every(([key, entry]) => (HINGE_SETTINGS as readonly string[]).includes(key) &&
      typeof entry === 'string' && entry.trim().length > 0 && entry.length < 256)
}
const isThreadGauges = (value: unknown): value is ThreadGaugeEdit => (value as Partial<ThreadGaugeEdit> | null)?.threadGauges === 'P30'
const isPlate = (value: unknown): value is PlateEdit => ['drop', 'center', 'orient'].includes((value as Partial<PlateEdit> | null)?.plate!)
const isUngroup = (value: unknown): value is UngroupEdit => isName((value as Partial<UngroupEdit> | null)?.ungroup)
const isRename = (value: unknown): value is RenameEdit => {
  const edit = value as Partial<RenameEdit> | null
  return isName(edit?.rename) && typeof edit?.to === 'string' && edit.to.length <= 256
}
export const isColour = (value: unknown): value is string => typeof value === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value)
const isAppearance = (value: unknown): value is AppearanceEdit => {
  const edit = value as Partial<AppearanceEdit> | null
  return !!edit && Array.isArray(edit.appearance) && edit.appearance.length > 0 && edit.appearance.length <= MAX_BODIES &&
    edit.appearance.every(isIndex) && (edit.color === undefined || edit.color === null || isColour(edit.color)) &&
    (edit.opacity === undefined || edit.opacity === null || (typeof edit.opacity === 'number' && edit.opacity >= MOST_SEE_THROUGH && edit.opacity <= 1)) &&
    (edit.color !== undefined || edit.opacity !== undefined)
}
const isChoice = (value: unknown): value is DependentChoice => value === 'delete' || value === 'keep'
const isDelete = (value: unknown): value is DeleteEdit => {
  const { deleteBodies, deleteGroup, dependents } = (value ?? {}) as Partial<DeleteEdit>
  return Array.isArray(deleteBodies) && deleteBodies.length >= 1 && deleteBodies.length <= MAX_BODIES &&
    deleteBodies.every((body) => isIndex(body) && body < MAX_BODIES) && new Set(deleteBodies).size === deleteBodies.length &&
    (deleteGroup === undefined || isName(deleteGroup)) && (dependents === undefined || isChoice(dependents))
}
const isDeleteStep = (value: unknown): value is DeleteStepEdit => {
  const { deleteStepId, dependents } = (value ?? {}) as Partial<DeleteStepEdit>
  return isName(deleteStepId) && isChoice(dependents)
}

const isRecipe = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_PROJECT_BYTES

function isSketchDraft(value: unknown): value is SketchDraftEdit {
  const draft = (value as Partial<SketchDraftEdit> | null)?.sketchDraft
  return !!draft && isName(draft.id) && typeof draft.creating === 'boolean' && isRecipe(draft.recipe)
}

function isSketchSolid(value: unknown): value is SketchSolidEdit {
  const solid = (value as Partial<SketchSolidEdit> | null)?.sketchSolid
  return !!solid && ['extrude', 'revolve', 'sweep', 'loft', 'path_pattern'].includes(solid.kind) &&
    Array.isArray(solid.profiles) && solid.profiles.length <= MAX_BODIES && solid.profiles.every(isName) &&
    isRecipe(solid.inputs)
}

function isLineMoves(value: unknown): value is LineMovesStep {
  const moves = (value as Partial<LineMovesStep> | null)?.lineMoves
  return Array.isArray(moves) && moves.length > 0 && isBodyList(moves.map((move) => move?.body)) &&
    moves.every((move) => Array.isArray(move.offset) && move.offset.length === 3 && move.offset.every(isSize))
}

function isLineUp(value: unknown): value is LineUpEdit['lineUp'] {
  if (!value || typeof value !== 'object') return false
  const { items, ops, reference, gap } = value as Partial<LineUpEdit['lineUp']>
  return Array.isArray(items) && items.length >= 2 && items.length <= MAX_BODIES &&
    items.every((members) => isBodyList(members) && members.length > 0) && isBodyList(items.flat()) &&
    Array.isArray(ops) && ops.length >= 1 && ops.length <= 3 &&
    ops.every((op) => [0, 1, 2].includes(op?.axis) && ['min', 'centre', 'max', 'spread'].includes(op.side)) &&
    ['all', 'first', 'last'].includes(reference ?? '') && (gap === undefined || isSize(gap))
}

const isStackEdit = (value: unknown): value is StackEdit => {
  const edit = value as Partial<StackEdit> | null
  return !!edit && (edit.moving === undefined || isIndex(edit.moving)) && isBodyList(edit.bodies) && edit.bodies.length > 0 &&
    isIndex(edit.target) && edit.moving !== edit.target && isStackSettings(edit.settings)
}
const isStackStep = (value: unknown): value is StackStep => {
  const step = value as Partial<StackStep> | null
  return !!step && isPick(step.moving) && isPick(step.target) && step.moving.body !== step.target.body && isStackSettings(step.settings) &&
    (step.also === undefined || (isBodyList(step.also) && !step.also.includes(step.moving.body) && !step.also.includes(step.target.body)))
}
const isJoin = (value: unknown): value is JoinWith => {
  const join = value as { bodies?: unknown; clip?: unknown; thread?: unknown } | null
  if (!join || !isBodyList(join.bodies) || join.bodies.length !== 2 || (join.clip === undefined) === (join.thread === undefined)) return false
  // Checked as the joint it becomes, once its faces are found.
  return join.clip !== undefined ? typeof join.clip === 'object' && !!join.clip && !['apart', 'slid_apart', 'anchors'].some((key) => key in (join.clip as object)) &&
    isClipJoint({ clipJoint: { faces: [0, 1], inputs: join.clip } })
    : isThreadedConnection({ threadedConnection: { faces: [0, 1], align: false, inputs: join.thread } })
}
const isJoinEdit = (value: unknown): value is JoinEdit => {
  const { join, place, apart } = (value ?? {}) as Partial<JoinEdit>
  return isJoin(join) && (apart === undefined || typeof apart === 'boolean') && (place === undefined || isStackEdit(place) || isLineUp((place as Partial<LineUpEdit> | null)?.lineUp))
}
const isJoinStep = (value: unknown): value is JoinStep => {
  const { join, place } = (value ?? {}) as Partial<JoinStep>
  return isJoin(join) && (place === undefined || isStackStep(place) || isLineMoves(place))
}

const isSize = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9

function isStep(value: unknown): value is Step {
  if (isLineMoves(value) || isShapeEdit(value) || isImportRef(value) || isReferenceRepair(value) || isKeep(value) || isSavedStep(value) || isTransformEdit(value) || isSketchDraft(value) || isSketchSolid(value) || isBodyOperation(value) || isEdgeFinish(value) || isGroup(value) || isPlate(value) || isThreadGauges(value) || isMoveBodies(value) || isHinge(value) || isClipJoint(value) || isThreadedConnection(value) || isUngroup(value) || isDelete(value) || isDeleteStep(value) || isConstruction(value) || isArrange(value) || isOrganizer(value) || isSectionReplace(value)) return true
  if (isEdit(value) || isFaceEdit(value)) return isPick(value)
  return isJoinStep(value) || isStackStep(value)
}

function isFaceEdit(value: unknown): value is FaceEdit {
  if (!value || typeof value !== 'object') return false
  const edit = value as Partial<FaceEdit>
  if (typeof edit.face !== 'number' || !isIndex(edit.face) || edit.face > 0xffffffff ||
      !edit.settings || typeof edit.settings !== 'object') return false
  const short = (entry: unknown) => typeof entry === 'string' && entry.length <= 256
  if (edit.faceOperation === 'fitted_part') {
    const { style, thickness, depth, wall, clearance, clearance_preset: preset, apart } = edit.settings
    return FITTED_STYLES.includes(style) && [thickness, depth, wall, clearance].every((entry) => short(entry) && !!entry.trim()) &&
      ['snug', 'sliding', 'loose', 'press'].includes(preset) &&
      // Only a preview is shown pulled apart.
      (apart === undefined || (typeof apart === 'boolean' && (value as { op?: unknown }).op === 'previewFace'))
  }
  if (edit.faceOperation === 'offset_plane') {
    return short(edit.settings.distance) && !!edit.settings.distance.trim()
  }
  if (edit.faceOperation === 'vent_cut') {
    const { across_flats: size, wall, margin } = edit.settings
    return [size, wall, margin].every((value) => short(value) && !!value.trim())
  }
  if (edit.faceOperation === 'resize_round') {
    return short(edit.settings.delta) && Number.isFinite(Number(edit.settings.delta)) && Number(edit.settings.delta) !== 0
  }
  if (edit.faceOperation === 'shell') {
    return short(edit.settings.thickness) && !!edit.settings.thickness.trim()
  }
  if (edit.faceOperation === 'text') {
    const { font_family: family, mode, text, text_height: height, depth, offset_x: x, offset_y: y, rotation } = edit.settings
    return (family === 'sans-serif' || family === 'serif' || family === 'monospace') &&
      (mode === 'raised' || mode === 'engraved') && [text, height, depth, x, y, rotation].every(short)
  }
  if (edit.faceOperation === 'face_texture') {
    const s = edit.settings
    return isName(s.pattern) && (s.mode === 'raised' || s.mode === 'recessed' || s.mode === 'through') &&
      [s.size, s.spacing, s.depth, s.offset_u, s.offset_v, s.rotation,
        s.edge_clearance, s.hole_clearance, s.text_clearance, s.other_clearance].every(short) &&
      (edit.also === undefined || (Array.isArray(edit.also) && edit.also.length <= 64 &&
        edit.also.every((other) => isIndex(other) && other <= 0xffffffff && other !== edit.face)))
  }
  const hasThreadOptions = (s: Pick<ThreadSettings, 'designation' | 'clearance' | 'form' | 'from_end' | 'left_hand'>) =>
    short(s.designation) && ['tight', 'normal', 'loose', 'very_loose'].includes(s.clearance) &&
    ['printed', 'iso'].includes(s.form) && ['top', 'bottom'].includes(s.from_end) &&
    (s.left_hand === 'true' || s.left_hand === 'false')
  const hasToothDepth = (s: Pick<ThreadSettings, 'tooth_depth'>) => s.tooth_depth === undefined || short(s.tooth_depth)
  if (edit.faceOperation === 'matching_thread') {
    const { designation, clearance, form, left_hand: leftHand, resize } = edit.settings
    return hasToothDepth(edit.settings) && short(designation) && !!designation.trim() && ['tight', 'normal', 'loose', 'very_loose'].includes(clearance) &&
      ['printed', 'iso'].includes(form) && ['true', 'false'].includes(leftHand) && ['true', 'false'].includes(resize)
  }
  if (edit.faceOperation === 'thread') {
    return hasThreadOptions(edit.settings) && hasToothDepth(edit.settings) && short(edit.settings.length) && ['true', 'false'].includes(edit.settings.resize)
  }
  if (edit.faceOperation === 'hole') {
    const h = edit.settings
    return hasThreadOptions(h) && hasToothDepth(h) && ['simple', 'counterbore', 'countersink', 'threaded'].includes(h.style) &&
      ['through', 'blind', 'to_object'].includes(h.depth_mode) &&
      [h.diameter, h.depth, h.counterbore_diameter, h.counterbore_depth,
        h.countersink_diameter, h.countersink_angle, h.thread_length].every(short) &&
      (h.positions === undefined || (typeof h.positions === 'string' && h.positions.length <= 4096)) &&
      [h.around, h.along].every((value) => value === undefined || short(value)) &&
      // How places rate is a preview's question, asked by the engine's side; never the window's to send.
      !('spots' in h) &&
      (h.depth_mode === 'to_object' ? isIndex(edit.untilBody) && edit.untilBody < MAX_BODIES : edit.untilBody === undefined) &&
      (edit.position === undefined || (Array.isArray(edit.position) && edit.position.length === 3 &&
        edit.position.every((value) => typeof value === 'number' && Number.isFinite(value))))
  }
  return false
}

function isImportRef(value: unknown): value is ImportRef {
  if (!value || typeof value !== 'object') return false
  const step = value as Partial<ImportRef>
  return isName(step.importName) && isName(step.importId) &&
    isImportFormat(step.importFormat) &&
    Array.isArray(step.against) && step.against.length <= MAX_BODIES &&
    step.against.every((index) => isIndex(index) && index < MAX_BODIES)
}

function isImportSource(value: unknown): value is ImportSource {
  if (!value || typeof value !== 'object') return false
  const source = value as Partial<ImportSource>
  return isName(source.importId) && isData(source.data) && !!source.data?.byteLength
}

function isImportList(value: unknown): value is ImportSource[] {
  return Array.isArray(value) && value.every(isImportSource) &&
    value.reduce((size, source) => size + source.data.byteLength, 0) <= MAX_PROJECT_BYTES
}
function isShapeEdit(value: unknown): value is ShapeEdit {
  if (!value || typeof value !== 'object') return false
  const { shapeKind, values, turn } = value as Partial<ShapeEdit>
  if (typeof shapeKind !== 'string' || !/^[a-z_]{1,20}$/.test(shapeKind) || !values || typeof values !== 'object' || Array.isArray(values)) return false
  if (turn !== undefined && !(turn && typeof turn === 'object' && vec3(turn.axis) && Math.hypot(...turn.axis) > 1e-9 && Number.isFinite(turn.angle))) return false
  const entries = Object.entries(values)
  return entries.length <= 14 && entries.every(([key, expression]) => /^[a-z][a-z_0-9]{0,30}$/.test(key) &&
    typeof expression === 'string' && expression.length > 0 && expression.length < 256)
}

function isPick(value: unknown): value is FacePick {
  if (!value || typeof value !== 'object') return false
  const pick = value as Partial<FacePick>
  return isIndex(pick.body) && pick.body! < MAX_BODIES && isIndex(pick.face) && pick.face! <= 0xffffffff
}

function isStackSettings(value: unknown): value is StackSettings {
  if (!value || typeof value !== 'object') return false
  const s = value as Partial<StackSettings>
  return ['stack', 'center', 'concentric'].includes(s.operation ?? '') && typeof s.flip === 'boolean' &&
    ['left', 'center', 'right'].includes(s.horizontal ?? '') && ['bottom', 'center', 'top'].includes(s.vertical ?? '') &&
    (s.movingHorizontal === undefined || ['left', 'center', 'right'].includes(s.movingHorizontal)) &&
    (s.movingVertical === undefined || ['bottom', 'center', 'top'].includes(s.movingVertical)) &&
    [s.offset, s.rotation, s.horizontalGap, s.verticalGap].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9) &&
    (s.view === undefined || isViewFrame(s.view))
}

const isBodyList = (value: unknown): value is number[] => Array.isArray(value) && value.length <= MAX_BODIES &&
  value.every((body) => isIndex(body) && body < MAX_BODIES) && new Set(value).size === value.length

function isViewFrame(value: unknown): value is ViewFrame {
  if (!value || typeof value !== 'object') return false
  const view = value as Partial<ViewFrame>
  const isDirection = (vector: unknown): boolean => Array.isArray(vector) && vector.length === 3 &&
    vector.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1.000001) &&
    Math.abs(Math.hypot(...vector) - 1) < 1e-6
  return isDirection(view.direction) && isDirection(view.up)
}
export function isCheckpoint(value: unknown): value is Checkpoint {
  if (!value || typeof value !== 'object') return false
  const model = value as Partial<Checkpoint>
  if (model.session !== undefined && !(typeof model.session === 'string' && model.session.length <= 64)) return false
  const offset = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= 0x7fffffff
  return isSource(model.source) && Array.isArray(model.edits) &&
    model.edits.every((step) => isStep(step) && (step.hidden === undefined ||
      (Array.isArray(step.hidden) && step.hidden.length <= MAX_BODIES && step.hidden.every(isIndex))) &&
      (step.made === undefined || (Array.isArray(step.made) && step.made.length <= 4096 && step.made.every(isName)))) && offset(model.historyOffset) && offset(model.cursor) &&
    (model.source.kind === 'file' || (model.historyOffset === 0 && isIndex(model.cursor) && model.cursor <= model.edits.length)) &&
    (!model.edits.length || model.cursor! <= model.edits.length) &&
    Array.isArray(model.shown) && model.shown.length <= MAX_BODIES &&
    model.shown.every((s) => Array.isArray(s) && s.length === 2 && isName(s[0]) && typeof s[1] === 'boolean') &&
    (model.saved === null || offset(model.saved))
}

function isMeasurePick(value: unknown): value is MeasurePick {
  if (!value || typeof value !== 'object') return false
  const pick = value as Partial<MeasurePick>
  if (pick.kind === 'vertex') {
    return isIndex(pick.body) && pick.body < MAX_BODIES && Array.isArray(pick.point) && pick.point.length === 3 &&
      pick.point.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9)
  }
  return pick.kind === 'body' ? isIndex(pick.body) && pick.body < MAX_BODIES :
    pick.kind === 'edge' ? isIndex(pick.edge) && pick.edge <= 0xffffffff :
    pick.kind === 'face' && isIndex(pick.face) && pick.face <= 0xffffffff
}
export function checkRendererRequest(data: unknown): RendererRequest {
  const m = data as Record<string, unknown> | null
  if (!m || typeof m !== 'object' || !isIndex(m.id)) throw new Error('Malformed engine request.')
  if (m.op === 'model' || m.op === 'crash' || m.op === 'restartEngine' || m.op === 'calibrate' || m.op === 'calibrationModel' ||
      (m.op === 'restore' && isCheckpoint(m.checkpoint) && (m.data === undefined || isProjectData(m.data)) &&
        (m.imports === undefined || isImportList(m.imports))) ||
      (isIndex(m.revision) && (
        m.op === 'undo' || m.op === 'redo' || m.op === 'reset' || m.op === 'save' || m.op === 'saved' ||
        (m.op === 'export' && isExportFormat(m.format)) ||
        (m.op === 'measure' && Array.isArray(m.picks) && m.picks.length <= MAX_BODIES && m.picks.every(isMeasurePick)) ||
        ((m.op === 'holeSteps' || m.op === 'fittedKinds') && isIndex(m.face) && (m.face as number) <= 0xffffffff) ||
        (m.op === 'textureStep' && isIndex(m.face) && (m.face as number) <= 0xffffffff && isName(m.step)) ||
        (m.op === 'extents' && isBodyList(m.bodies)) ||
        (m.op === 'textFrame' && isIndex(m.face) && (m.face as number) <= 0xffffffff) ||
        (m.op === 'switchFit' && isIndex(m.face) && (m.face as number) <= 0xffffffff && (m.slideOnV === undefined || typeof m.slideOnV === 'boolean')) ||
        (m.op === 'roundFaces' && Array.isArray(m.faces) && m.faces.length <= 16 && m.faces.every((face) => isIndex(face) && (face as number) <= 0xffffffff)) ||
        (m.op === 'open' && isProjectData(m.data) && isName(m.name) && (m.recovered === undefined || typeof m.recovered === 'boolean')) ||
        (m.op === 'show' && isIndex(m.body) && (m.body as number) < MAX_BODIES && typeof m.visible === 'boolean') ||
        ((m.op === 'preview' || m.op === 'apply') && isEdit(m)) ||
        ((m.op === 'previewFace' || m.op === 'applyFace') && isFaceEdit(m)) ||
        ((m.op === 'previewLineUp' || m.op === 'applyLineUp') && isLineUp(m.lineUp)) ||
        (m.op === 'connectFaces' && isBodyList(m.bodies) && m.bodies.length === 2 && typeof m.threaded === 'boolean') ||
        (m.op === 'copyParts' && isBodyList(m.bodies) && m.bodies.length > 0) ||
        ((m.op === 'previewStack' || m.op === 'applyStack') && isStackEdit(m)) ||
        ((m.op === 'previewJoin' || m.op === 'applyJoin') && isJoinEdit(m)) ||
        (m.op === 'suggestFits' && isBodyList(m.bodies) && m.bodies.length > 0 && isIndex(m.target) && !m.bodies.includes(m.target)) ||
        ((m.op === 'applyTransform' || m.op === 'previewTransform') && isTransformEdit(m)) ||
        ((m.op === 'applyBodyOperation' || m.op === 'previewBodyOperation') && isBodyOperation(m)) ||
        ((m.op === 'applyEdgeFinish' || m.op === 'previewEdgeFinish') && isEdgeFinish(m)) ||
        ((m.op === 'applyHinge' || m.op === 'previewHinge') && isHinge(m)) ||
        ((m.op === 'applyClipJoint' || m.op === 'previewClipJoint') && isClipJoint(m)) ||
        ((m.op === 'applyThreadedConnection' || m.op === 'previewThreadedConnection') && isThreadedConnection(m)) ||
        (m.op === 'group' && isGroup(m)) || (m.op === 'plate' && isPlate(m)) || (m.op === 'threadGauges' && isThreadGauges(m)) || (m.op === 'moveBodies' && isMoveBodies(m)) || (m.op === 'health' && isIndex(m.revision)) || (m.op === 'ungroup' && isUngroup(m)) || (m.op === 'appearance' && isAppearance(m)) || (m.op === 'rename' && isRename(m)) || (m.op === 'deleteBodies' && isDelete(m)) || (m.op === 'deleteStep' && isDeleteStep(m)) ||
        (m.op === 'deletePlan' && (m.choice === undefined || isChoice(m.choice)) && (isDelete(m) || isName((m as { deleteStepId?: unknown }).deleteStepId))) ||
        ((m.op === 'applyConstruction' || m.op === 'previewConstruction') && isConstruction(m)) ||
        ((m.op === 'applyArrange' || m.op === 'previewArrange') && isArrange(m)) ||
        ((m.op === 'applyOrganizer' || m.op === 'previewOrganizer') && isOrganizer(m)) ||
        ((m.op === 'applySectionReplace' || m.op === 'previewSectionReplace') && isSectionReplace(m)) ||
        ((m.op === 'createShape' || m.op === 'previewShape') && isShapeEdit(m)) ||
        (m.op === 'readSketch' && isName(m.sketchId)) ||
        (m.op === 'snapPoints' && isIndex(m.body) && (m.body as number) < MAX_BODIES) ||
        (m.op === 'closestPoint' && (isIndex(m.face) || isIndex(m.edge)) && Array.isArray(m.point) && m.point.length === 3 &&
          m.point.every((v: unknown) => typeof v === 'number' && Number.isFinite(v))) ||
        (m.op === 'solveSketch' && isRecipe(m.recipe)) ||
        (m.op === 'applySketchDraft' && isSketchDraft(m)) ||
        ((m.op === 'previewSketchSolid' || m.op === 'applySketchSolid') && isSketchSolid(m)) ||
        (m.op === 'repairInput' && isReferenceRepair(m)) ||
        (m.op === 'keepLastGood' && isKeep(m)) ||
        // What a preview asks (how joints rate, the parts apart) is never saved into a step.
        (m.op === 'previewSavedStep' && isSavedStep(m)) ||
        (m.op === 'editSavedStep' && isSavedStep(m) && !['spots', 'apart'].some((key) => key in (m as SavedStepEdit).changes)) ||
        (m.op === 'importModel' && isName(m.importName) && isImportFormat(m.importFormat) && isImportSource(m))
      ))) return m as RendererRequest
  throw new Error('Invalid geometry command or arguments.')
}
