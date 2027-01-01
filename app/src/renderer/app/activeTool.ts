// The one tool open in the view, with what it was opened with; its picks (faces, edges, points) are kept apart.
// Print Check, Fit & Clearance, the sketch editor, a repair and the dialogs are not tools: they can be open beside one.
import type { FaceOperation, FittedStyle, Transform, Vec3, ClipJointEdit, HINGE_TYPES } from '@/shared/engine-protocol'
import type { Drawer } from '@/shared/organizer'
import type { SketchSolidEdit } from '@/shared/sketch'
import type { ViewMode } from '../viewport/display'
import type { ArrangeRole } from './ArrangePanel'
import type { BodyOperation } from './BodyOperationPanel'
import type { AxisFrom, Construction } from './ConstructionPanel'
import type { EdgeFinish } from './EdgeFinishPanel'
import type { MeasureKind } from './MeasurePanel'

export type ProfileTool = SketchSolidEdit['sketchSolid']['kind']

/** Arrange's bodies, taken as it opens (or the saved step History is editing), and a face pattern's picks: the
 * target face or the build plate, a face for bodies to stand on (by body), edges to keep the margin from, and how
 * far the pattern was dragged. `repicked`: which saved picks an edit makes again. */
export interface ArrangeState {
  bodies: number[]
  editing?: string
  role?: ArrangeRole
  target?: number
  targetName?: string
  plate: boolean
  /** A Grid opened from the selection bar, waiting for the face (or the plate) it goes on. */
  pattern?: 'grid'
  contacts: Record<number, number>
  edges: number[]
  move: Vec3
  repicked: { target?: true; contacts?: true; edges?: true }
}

type HingeType = typeof HINGE_TYPES[number]

export type ActiveTool =
  /** The parts being moved, and the face to set down if the user picked one; without it, it is chosen. */
  /** `stay`: the parts already touch there (as a shaft in its hole when round), and only a joint is made. */
  | { type: 'stack'; bodies: number[]; contact?: number; lining?: boolean; stay?: 'flat' | 'round' }
  /** Align works on whatever parts are chosen. */
  | { type: 'lineUp' }
  /** Create shape, or the saved shape History is editing. */
  | { type: 'shape'; editing?: string }
  /** `style`: the fitted part asked for by name. */
  | { type: 'face'; op: FaceOperation['faceOperation']; editing?: string; style?: FittedStyle }
  | { type: 'transform'; kind: Transform['kind'] }
  /** A body operation's panel; a Combine opened from the bar starts with its tools and operation. */
  | { type: 'body'; kind: BodyOperation; editing?: string; tools?: number[]; operation?: string }
  | { type: 'edgeFinish'; kind: EdgeFinish; editing?: string }
  /** A joint tool: the parts chosen as it opened, and how it draws those it joins (X-ray unless told otherwise). */
  /** `connect`: opened from Connect, which these two parts go back to. */
  | { type: 'hinge'; entry: number[]; view?: ViewMode; connect?: [number, number]; hingeType?: HingeType }
  | { type: 'clip'; entry: number[]; view?: ViewMode; connect?: [number, number]; preset?: Partial<ClipJointEdit['clipJoint']['inputs']> }
  /** The faces to taper, all of one body. */
  | { type: 'draft'; picks: number[] }
  | { type: 'threadPair'; entry: number[]; view?: ViewMode; connect?: [number, number] }
  /** Choosing a joint for two parts, the first carrying the male side; `faces` already clicked on them. Opened with
   * fewer than two, the rest are clicked. */
  | { type: 'connect'; bodies: number[]; faces?: number[] }
  | { type: 'construction'; kind: Construction; editing?: string; axisFrom: AxisFrom }
  | ({ type: 'arrange' } & ArrangeState)
  /** A drawer's organizer: its layout, which is not in the model until it is made, and the layouts before and after it for
   * the plan's own Undo; `chosen`: the item whose settings show. */
  | { type: 'organizer'; drawer: Drawer; past: Drawer[]; future: Drawer[]; chosen?: string; editing?: string }
  /** Section Replace, or the saved step History is editing. */
  | { type: 'section'; editing?: string }
  | { type: 'measure'; kind: MeasureKind }
  | { type: 'sketchSolid'; kind: ProfileTool }
  | { type: 'matchingPart' }
  /** The Colour panel: the parts being given a colour or an opacity. */
  | { type: 'appearance'; bodies: number[] }
  /** A saved Move, Rotate, Pull or placement whose settings History is editing. */
  | { type: 'stepSettings'; step: string }

export type ToolType = ActiveTool['type']
export type ToolOf<T extends ToolType> = Extract<ActiveTool, { type: T }>

/** The open tool, if it is of this type. */
export const toolOf = <T extends ToolType>(tool: ActiveTool | undefined, type: T) =>
  tool?.type === type ? tool as ToolOf<T> : undefined

const among = (...types: ToolType[]) => (tool: ActiveTool | undefined) => !!tool && types.includes(tool.type)

// Where tools differ, they differ as they did when each had its own flag.

/** Choosing nothing (a click on empty space, or another tool starting) closes the open tool, except these. */
export const keptOnSelect = among('hinge', 'clip', 'draft', 'threadPair', 'lineUp')
/** The tools a restarted engine leaves open. */
export const keptOnRestart = among('sketchSolid', 'matchingPart', 'hinge', 'clip', 'draft', 'threadPair', 'stepSettings', 'organizer')
/** Beside these the model is handled as with no tool open: parts are chosen, dragged and nudged (not deleted). */
export const leavesIdle = among('draft', 'stepSettings')
/** A typed pull waits while one of these is open. */
export const blocksPull = among('stack', 'shape', 'face', 'transform', 'measure')
/** These only look, or change the model at a click: they have nothing waiting to be applied. */
export const makesNothing = among('lineUp', 'measure', 'connect')
