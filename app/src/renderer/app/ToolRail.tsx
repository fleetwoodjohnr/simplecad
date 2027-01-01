// The tool rail down the window's left edge (0.9): Undo and Redo, then the tools by what they do, each group ending in
// a More menu with the rest of its kind. A disabled tool says why in its tooltip and in the More menu; an open tool is
// lit, and its button closes it. A wide window shows the tools' names, and a tall one the More tool last used in each group.
import type { ReactNode } from 'react'
import {
  ChevronRight, ClipboardCheck, Cylinder, FileInput, FlipHorizontal2, Grid2x2, Redo2, Rotate3d,
  Ruler, Shapes, Undo2, Wind, TextCursorInput, ArrowDownUp, Replace, Axis3d, SeparatorHorizontal, Route,
  LayoutDashboard, RotateCcwSquare, Triangle, Dot, Tangent, DoorOpen, Nut, type LucideIcon
} from 'lucide-react'
import { Menu, MenuContent, MenuItem, MenuTrigger, Tip, cx } from '../ui'
import { commands, formatShortcut, type CommandActions, type CommandId } from './commands'
import { icons, type BarTool } from './ContextBar'

/** Each group's tools on the rail, and what its More menu holds. */
const groups: { group: string; tools: CommandId[]; more: CommandId[] }[] = [
  { group: 'Create', tools: ['shape', 'sketch', 'importModel'],
    more: ['organizer', 'extrude', 'revolve', 'sweep', 'loft', 'path_pattern', 'text', 'offsetPlane', 'midplane', 'planeAtAngle', 'planeThroughPoints', 'tangentPlane', 'axis', 'point'] },
  { group: 'Modify', tools: ['move', 'rotate', 'scale', 'hole', 'fillet', 'shell'],
    more: ['chamfer', 'split', 'pushPull', 'mirror', 'rectangularPattern', 'circularPattern', 'draft', 'thread', 'vent', 'faceTexture', 'sectionReplace', 'colour', 'rename'] },
  { group: 'Arrange', tools: ['stack', 'lineUp', 'arrange'], more: [] },
  { group: 'Combine', tools: ['join', 'subtract', 'intersect'],
    more: ['group', 'connect', 'hinge', 'clipJoint', 'threadedConnection', 'matchingPart', 'ungroup'] },
  { group: 'Inspect', tools: ['measure', 'printCheck'], more: ['fitClearance'] }
]
export const toolIcons: Partial<Record<BarTool, LucideIcon>> = {
  ...icons, shape: Shapes, importModel: FileInput, printCheck: ClipboardCheck,
  mirror: FlipHorizontal2, rectangularPattern: Grid2x2, circularPattern: Rotate3d, fitClearance: Ruler, draft: Cylinder,
  // Every More entry has a picture too, so the menus read as lists of tools rather than of words.
  vent: Wind, rename: TextCursorInput, pushPull: ArrowDownUp, sectionReplace: Replace, axis: Axis3d, midplane: SeparatorHorizontal,
  path_pattern: Route, planeAtAngle: RotateCcwSquare, planeThroughPoints: Triangle, point: Dot, tangentPlane: Tangent, hinge: DoorOpen,
  threadedConnection: Nut, organizer: LayoutDashboard
}

// 32 px; 26 on a window up to 780 px high, 24 up to 640: the whole rail fits 1024 × 700 and 800 × 600 without scrolling
// (a thin scrollbar below that).
const button = 'flex size-8 [@media(min-height:641px)_and_(max-height:780px)]:size-6.5 [@media(max-height:640px)]:size-6 shrink-0 items-center justify-center rounded-lg text-text-2 transition-colors duration-100 hover:bg-hover hover:text-text ' +
  'disabled:pointer-events-none disabled:opacity-35 aria-pressed:bg-accent-soft aria-pressed:text-accent-ink'

/** Named where the window is wide enough for it, a long name on two lines. */
const wide = 'min-[1400px]:w-full min-[1400px]:justify-start min-[1400px]:gap-2.5 min-[1400px]:px-2'
const name = 'hidden min-w-0 text-left text-xs leading-[13px] min-[1400px]:inline'

/** The tooltip sits on a wrapper: a disabled button gets no pointer events, and its reason matters most then. */
const Tipped = ({ label, shortcut, children, side = 'right', className }: { label: string; shortcut?: string; children: ReactNode; side?: 'right' | 'bottom'; className?: string }) =>
  <Tip label={label} shortcut={shortcut} side={side}><span className={cx('inline-flex', className)}>{children}</span></Tip>

/** Undo and Redo, in the top bar beside the project's name (as the plan had it; they began in the rail). */
export function UndoRedo({ actions, shortcuts }: { actions: CommandActions; shortcuts: Record<CommandId, string> }) {
  return <>{(['undo', 'redo'] as const).map((id) => {
    const Icon = id === 'undo' ? Undo2 : Redo2
    return <Tipped key={id} label={commands[id].label} shortcut={shortcuts[id]} side="bottom">
      <button type="button" aria-label={commands[id].label} disabled={!actions[id].enabled} onClick={actions[id].run}
        className="flex size-7 items-center justify-center rounded-md text-text-2 hover:bg-hover hover:text-text disabled:pointer-events-none disabled:opacity-35">
        <Icon className="size-4" aria-hidden />
      </button>
    </Tipped>
  })}</>
}

/** Every tool on the rail or in its More menus. */
export const railTools = new Set(groups.flatMap(({ tools, more }) => [...tools, ...more]))

export function ToolRail({ actions, shortcuts, active, recent, onClose }: {
  actions: CommandActions; shortcuts: Record<CommandId, string>; active: Partial<Record<CommandId, boolean>>
  /** The tools last used, newest first. */
  recent: CommandId[]
  /** Closes the open tool: its own button, pressed again, puts it away. */
  onClose: () => void
}) {
  const tool = (id: CommandId, className?: string) => {
    const action = actions[id]
    const on = !!active[id]
    const Icon = toolIcons[id] ?? Shapes
    const label = commands[id].label
    return <Tipped key={id} label={on ? `${label} · click to close` : action.enabled || !action.hint ? label : `${label} · ${action.hint}`}
      shortcut={shortcuts[id]} className={cx('min-[1400px]:w-full', className)}>
      <button type="button" aria-label={label} aria-pressed={active[id] ?? undefined} disabled={!action.enabled && !on}
        onClick={on ? onClose : action.run} className={cx(button, wide)}>
        <Icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
        <span className={name}>{label}</span>
        {shortcuts[id] && <span aria-hidden className={cx(name, 'ml-auto shrink-0 text-[11px] text-text-3')}>{formatShortcut(shortcuts[id])}</span>}
      </button>
    </Tipped>
  }
  return (
    <div role="toolbar" aria-label="Modeling tools" aria-orientation="vertical"
      className="m-2 mr-0 flex max-h-[calc(100%-1rem)] w-12 min-[1400px]:w-36 shrink-0 flex-col items-center self-start overflow-y-auto overflow-x-hidden rounded-panel bg-panel py-1.5 shadow-panel [scrollbar-width:thin] [@media(max-height:780px)]:my-1 [@media(max-height:780px)]:max-h-[calc(100%-0.5rem)] [@media(max-height:780px)]:py-0.5">
      {groups.map(({ group, tools, more }) => {
        const last = recent.find((id) => more.includes(id))
        return <div key={group} role="group" aria-label={group} className="flex w-full flex-col items-center border-border min-[1400px]:px-1.5 [&:not(:first-child)]:mt-1 [&:not(:first-child)]:border-t [&:not(:first-child)]:pt-1">
          {tools.map((id) => tool(id))}
          {last && tool(last, '[@media(max-height:860px)]:hidden')}
          {more.length > 0 && <Menu>
            <Tipped label={`More ${group.toLowerCase()} tools`} className="min-[1400px]:w-full">
              <MenuTrigger asChild>
                <button type="button" aria-label={`More ${group} tools`} className={cx(button, 'h-4 [@media(min-height:641px)_and_(max-height:780px)]:h-4 [@media(max-height:640px)]:h-3.5 text-text-3', wide, 'min-[1400px]:h-6')}>
                  <ChevronRight className="size-3.5 shrink-0 min-[1400px]:mx-0.5" aria-hidden />
                  <span className={name}>More</span>
                </button>
              </MenuTrigger>
            </Tipped>
            <MenuContent side="right" align="start" sideOffset={6}>
              {more.map((id) => {
                const { enabled, hint, run } = actions[id]
                const Icon = toolIcons[id]
                return <MenuItem key={id} disabled={!enabled} onSelect={run} shortcut={shortcuts[id]}
                  icon={Icon ? <Icon className="size-4 text-text-2" aria-hidden /> : <span className="size-4" />}>
                  {commands[id].label}{!enabled && hint && <>{' '}<span className="ml-1 text-xs text-text-3">· {hint}</span></>}
                </MenuItem>
              })}
            </MenuContent>
          </Menu>}
        </div>
      })}
    </div>
  )
}
