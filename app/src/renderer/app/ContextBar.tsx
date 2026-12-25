import { Fragment, type RefObject } from 'react'
import {
  AlignStartVertical, ArrowUpFromLine, Link, Bolt, Box, Boxes, CircleDot, Combine, Ellipsis, EyeOff, Grid3x3, Layers, LayoutGrid, Magnet, Move, PenLine,
  Rotate3d, Ruler, Scaling, Scissors, SquareDashed, SquareMinus, SquareRoundCorner, SquareSlash, Spline, Trash2, Type,
  Ungroup, Paperclip, PanelBottom, PanelTop, Pencil, Plug, Eraser, Palette, RotateCw, Waypoints, Layers2, type LucideIcon
} from 'lucide-react'
import { Btn, IconBtn, Menu, MenuContent, MenuItem, MenuSep, MenuTrigger, Segmented, Tip, inputCls } from '../ui'
import type { FittedStyle } from '@/shared/engine-protocol'
import { commands, type CommandActions, type CommandId } from './commands'

/** What the bar can offer: the commands, and what is done straight to the chosen parts. */
export type BarTool = CommandId | 'threadTogether' | 'editHole' | 'editTexture' | 'removeTexture' | FittedStyle
export type BarActions = CommandActions & Record<Exclude<BarTool, CommandId>, CommandActions[CommandId]>
export type SelectionKind = 'face' | 'curvedFace' | 'roundSide' | 'holeWall' | 'texturedFace' | 'edge' | 'part' | 'parts' | 'manyParts' | 'group' | 'threadPair' | 'matchable' | 'sketch' | FittedStyle

const labels: Record<Exclude<BarTool, CommandId>, string> = {
  threadTogether: 'Thread together',
  editHole: 'Edit hole',
  editTexture: 'Edit texture',
  removeTexture: 'Remove texture',
  lid: 'Lid', cap: 'Cap', base: 'Base', plug: 'Plug'
}
export const barLabel = (id: BarTool) => id in labels ? labels[id as keyof typeof labels] : commands[id as CommandId].label
export const icons: Partial<Record<BarTool, LucideIcon>> = {
  extrude: ArrowUpFromLine, revolve: RotateCw, sweep: Waypoints, loft: Layers2,
  hole: CircleDot, sketch: PenLine, text: Type, shell: Box, thread: Spline, fillet: SquareRoundCorner, chamfer: SquareSlash,
  measure: Ruler, move: Move, rotate: Rotate3d, scale: Scaling, split: Scissors, hide: EyeOff, delete: Trash2,
  subtract: SquareMinus, join: Combine, intersect: Layers, group: Boxes, ungroup: Ungroup, stack: Magnet, lineUp: AlignStartVertical, connect: Link, clipJoint: Paperclip,
  arrange: LayoutGrid, combine: Combine, faceTexture: Grid3x3, offsetPlane: SquareDashed, threadTogether: Spline, matchingPart: Bolt, editHole: Pencil, editTexture: Pencil, removeTexture: Eraser, colour: Palette,
  lid: PanelTop, cap: PanelTop, base: PanelBottom, plug: Plug
}

// Each selection's tools, as 0.2.0 ordered them: the likeliest first on the bar, the rest behind ⋯.
const lists: Record<SelectionKind, [BarTool[], BarTool[]]> = {
  face: [['hole', 'sketch', 'text', 'shell'], ['vent', 'faceTexture', 'offsetPlane', 'stack', 'measure']],
  // A sketch just saved, nothing chosen since: what turns it into a solid.
  sketch: [['extrude', 'revolve'], ['sweep', 'loft']],
  curvedFace: [['thread', 'shell'], ['faceTexture', 'stack', 'measure']],
  // A cylinder, which a hole can be drilled into the side of.
  roundSide: [['hole'], []],
  // The wall of a hole a Hole step made: that step's settings, from the model.
  holeWall: [['editHole'], []],
  // A face a Texture step made what it is: that step's settings, or taking the texture off.
  texturedFace: [['editTexture', 'removeTexture'], []],
  // The edge form leads (Round or Bevel, a size, its handle on the edge); the full Fillet and Chamfer panels are behind ⋯.
  edge: [['measure'], ['fillet', 'chamfer']],
  part: [['move', 'rotate', 'scale', 'split', 'measure', 'colour', 'hide', 'delete'], ['mirror', 'rectangularPattern', 'circularPattern', 'draft']],
  parts: [['subtract', 'join', 'intersect', 'group', 'stack', 'lineUp', 'connect'], ['arrange', 'sectionReplace', 'colour', 'hide', 'delete']],
  manyParts: [['arrange', 'lineUp', 'subtract', 'join', 'group', 'stack'], ['intersect', 'colour', 'hide', 'delete']],
  group: [['ungroup', 'move', 'rotate', 'colour', 'hide', 'delete'], ['arrange']],
  // A shaft and a hole clicked on two parts (0.2.0's threaded pair), and a face once the project has a thread.
  threadPair: [['threadTogether'], []],
  matchable: [['matchingPart'], []],
  // What could be made to fit the clicked face: the likeliest leads, the panel has the rest.
  lid: [['lid'], ['cap', 'base', 'plug']],
  cap: [['cap'], ['base']],
  base: [['base'], ['cap']],
  plug: [['plug'], []]
}

/** Every tool offered for these selections, in order: the bar's, then its ⋯ (the right-click menu lists the same). */
export const selectionTools = (kinds: SelectionKind[]): BarTool[] =>
  [...new Set([...kinds.flatMap((kind) => lists[kind][0]), ...kinds.flatMap((kind) => lists[kind][1])])]

interface Pull {
  distance: string
  canPull: boolean
  distanceRef: RefObject<HTMLInputElement | null>
  onDistance: (value: string) => void
  onPull: () => void
}

/** Clicked edges: round or bevel them by a typed size (or by the handle on the edge). */
interface EdgeFinishBar {
  kind: 'fillet' | 'chamfer'
  size: string
  count: number
  canApply: boolean
  onKind: (kind: 'fillet' | 'chamfer') => void
  onSize: (value: string) => void
  onApply: () => void
}

interface Props {
  actions: BarActions
  /** What is selected, in the bar's order: a clicked face, then its part. */
  kinds: SelectionKind[]
  /** A face's pull distance, which leads the bar. */
  pull?: Pull
  /** Clicked edges' finish, which leads the bar. */
  edge?: EdgeFinishBar
  /** The part the chosen ones were just dropped beside, to put them face to face with it. */
  seat?: { label: string; run: () => void }
}

/** How many of the bar's tools are named, where the window has room; the rest are icons with tooltips. */
const NAMED = 4

/** The tools for what is selected, beside it in the view: the pull distance first, then each selection's tools. */
export function ContextBar({ actions, kinds, pull, edge, seat }: Props) {
  const shown = new Set<BarTool>()
  const sections = kinds.map((kind) => lists[kind][0].filter((id) => !shown.has(id) && shown.add(id)))
  const named = new Set(sections.flat().slice(0, NAMED))
  const more = kinds.flatMap((kind) => lists[kind][1]).filter((id) => !shown.has(id) && shown.add(id))
  const value = Number(pull?.distance)
  return (
    <div role="toolbar" aria-label="Selection tools"
      className="flex flex-wrap items-center gap-0.5 rounded-xl border border-border bg-elev/95 p-1 text-xs shadow-lg backdrop-blur">
      {pull && <form className="flex items-center gap-1 border-r border-border pr-1" onSubmit={(e) => { e.preventDefault(); pull.onPull() }}>
        <ArrowUpFromLine className="ml-1 size-4 text-accent-ink" aria-hidden />
        <input ref={pull.distanceRef} aria-label="Pull distance" type="number" step="any" placeholder="Distance" value={pull.distance}
          className={`${inputCls} max-w-24`} onChange={(e) => pull.onDistance(e.target.value)} />
        <span className="text-text-2">mm</span>
        <Btn type="submit" variant="primary" size="sm" disabled={!pull.canPull || pull.distance === '' || !Number.isFinite(value) || value === 0}>Pull</Btn>
      </form>}
      {edge && <form aria-label="Edge finish" className="flex items-center gap-1 border-r border-border pr-1"
        onSubmit={(e) => { e.preventDefault(); edge.onApply() }}>
        <Segmented label="Edge finish kind" value={edge.kind} onChange={edge.onKind}
          options={[{ value: 'fillet', label: 'Round' }, { value: 'chamfer', label: 'Bevel' }]} />
        <input aria-label="Edge size" type="number" step="any" min="0" placeholder="Size" value={edge.size}
          className={`${inputCls} max-w-16`} onChange={(e) => edge.onSize(e.target.value)} />
        <span className="text-text-2">mm{edge.count > 1 ? ` · ${edge.count} edges` : ''}</span>
        <Btn type="submit" variant="primary" size="sm" disabled={!edge.canApply}>Apply</Btn>
      </form>}
      {seat && <Btn size="sm" variant="primary" onClick={seat.run}><Magnet className="size-4" aria-hidden />{seat.label}</Btn>}
      {sections.map((ids, k) => <Fragment key={kinds[k]}>
        {k > 0 && <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />}
        {ids.map((id) => {
          const Icon = icons[id] ?? Ellipsis
          const { enabled, hint, run } = actions[id]
          const face = <><Icon className="size-4" />{named.has(id) && <span className="ml-1 mr-0.5 hidden text-xs min-[1200px]:inline">{barLabel(id)}</span>}</>
          // A tool that is dimmed says why, as the ribbon's do: the tooltip is on a wrapper, since a dimmed button takes no pointer.
          return enabled || !hint
            ? <IconBtn key={id} label={barLabel(id)} disabled={!enabled} onClick={run}>{face}</IconBtn>
            : <Tip key={id} label={`${barLabel(id)} · ${hint}`}><span className="inline-flex">
              <IconBtn label={barLabel(id)} tip={false} disabled onClick={run}>{face}</IconBtn>
            </span></Tip>
        })}
      </Fragment>)}
      <Menu>
        <MenuTrigger asChild><IconBtn label="More tools" tip={false}><Ellipsis className="size-4" /></IconBtn></MenuTrigger>
        <MenuContent side="top" align="end">
          {more.map((id) => <MenuItem key={id} disabled={!actions[id].enabled} onSelect={actions[id].run}>
            {barLabel(id)}{!actions[id].enabled && actions[id].hint && <span className="text-xs text-text-3">· {actions[id].hint}</span>}</MenuItem>)}
          {more.length > 0 && <MenuSep />}
          <MenuItem disabled={!actions.clear.enabled} onSelect={actions.clear.run}>{commands.clear.label}</MenuItem>
        </MenuContent>
      </Menu>
    </div>
  )
}
