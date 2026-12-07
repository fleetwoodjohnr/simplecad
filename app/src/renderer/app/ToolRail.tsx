// The tool rail down the window's left edge (0.9): Undo and Redo, then the tools by what they do, each group ending in
// a More menu with the rest of its kind. A disabled tool says why in its tooltip and in the More menu; an open tool is
// lit, and its button closes it.
import type { ReactNode } from 'react'
import {
  ArrowUpFromLine, ChevronRight, ClipboardCheck, Cylinder, FileInput, FlipHorizontal2, Grid2x2, Layers2, Redo2, Rotate3d, RotateCw,
  Ruler, Shapes, Undo2, Waypoints, type LucideIcon
} from 'lucide-react'
import { Menu, MenuContent, MenuItem, MenuTrigger, Tip, cx } from '../ui'
import { commands, type CommandActions, type CommandId } from './commands'
import { icons } from './ContextBar'

/** Each group's tools on the rail, and what its More menu holds. */
const groups: { group: string; tools: CommandId[]; more: CommandId[] }[] = [
  { group: 'Create', tools: ['shape', 'sketch', 'importModel'],
    more: ['extrude', 'revolve', 'sweep', 'loft', 'path_pattern', 'text', 'offsetPlane', 'midplane', 'planeAtAngle', 'planeThroughPoints', 'tangentPlane', 'axis', 'point'] },
  { group: 'Modify', tools: ['move', 'rotate', 'scale', 'hole', 'fillet', 'shell'],
    more: ['chamfer', 'split', 'pushPull', 'mirror', 'rectangularPattern', 'circularPattern', 'draft', 'thread', 'vent', 'faceTexture', 'sectionReplace', 'colour', 'rename'] },
  { group: 'Arrange', tools: ['stack', 'lineUp', 'arrange'], more: [] },
  { group: 'Combine', tools: ['join', 'subtract', 'intersect'],
    more: ['group', 'connect', 'hinge', 'clipJoint', 'threadedConnection', 'matchingPart', 'ungroup'] },
  { group: 'Inspect', tools: ['measure', 'printCheck'], more: ['fitClearance'] }
]
const railIcons: Partial<Record<CommandId, LucideIcon>> = {
  ...icons, shape: Shapes, importModel: FileInput, printCheck: ClipboardCheck, extrude: ArrowUpFromLine, revolve: RotateCw, sweep: Waypoints,
  loft: Layers2, mirror: FlipHorizontal2, rectangularPattern: Grid2x2, circularPattern: Rotate3d, fitClearance: Ruler, draft: Cylinder
}

// 32 px, 28 on a short window: the rail fits a 1024 × 728 window without scrolling.
const button = 'flex size-8 [@media(max-height:780px)]:size-6.5 shrink-0 items-center justify-center rounded-lg text-text-2 transition-colors duration-100 hover:bg-hover hover:text-text ' +
  'disabled:pointer-events-none disabled:opacity-35 aria-pressed:bg-accent-soft aria-pressed:text-accent-ink'

/** The tooltip sits on a wrapper: a disabled button gets no pointer events, and its reason matters most then. */
const Tipped = ({ label, shortcut, children }: { label: string; shortcut?: string; children: ReactNode }) =>
  <Tip label={label} shortcut={shortcut} side="right"><span className="inline-flex">{children}</span></Tip>

export function ToolRail({ actions, shortcuts, active, onClose }: {
  actions: CommandActions; shortcuts: Record<CommandId, string>; active: Partial<Record<CommandId, boolean>>
  /** Closes the open tool: its own button, pressed again, puts it away. */
  onClose: () => void
}) {
  const tool = (id: CommandId) => {
    const action = actions[id]
    const on = !!active[id]
    const Icon = railIcons[id] ?? Shapes
    const label = commands[id].label
    return <Tipped key={id} label={on ? `${label} · click to close` : action.enabled || !action.hint ? label : `${label} · ${action.hint}`}
      shortcut={shortcuts[id]}>
      <button type="button" aria-label={label} aria-pressed={active[id] ?? undefined} disabled={!action.enabled && !on}
        onClick={on ? onClose : action.run} className={button}>
        <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
      </button>
    </Tipped>
  }
  return (
    <div role="toolbar" aria-label="Modeling tools" aria-orientation="vertical"
      className="flex w-12 shrink-0 flex-col items-center overflow-y-auto overflow-x-hidden border-r border-border bg-panel py-1 [scrollbar-width:thin]">
      {(['undo', 'redo'] as const).map((id) => {
        const Icon = id === 'undo' ? Undo2 : Redo2
        return <Tipped key={id} label={commands[id].label} shortcut={shortcuts[id]}>
          <button type="button" aria-label={commands[id].label} disabled={!actions[id].enabled} onClick={actions[id].run} className={button}>
            <Icon className="size-4" aria-hidden />
          </button>
        </Tipped>
      })}
      {groups.map(({ group, tools, more }) => (
        <div key={group} role="group" aria-label={group} className="mt-1 flex flex-col items-center border-t border-border pt-1">
          {tools.map(tool)}
          {more.length > 0 && <Menu>
            <Tipped label={`More ${group.toLowerCase()} tools`}>
              <MenuTrigger asChild>
                <button type="button" aria-label={`More ${group} tools`} className={cx(button, 'h-4 [@media(max-height:780px)]:h-4 text-text-3')}>
                  <ChevronRight className="size-3.5" aria-hidden />
                </button>
              </MenuTrigger>
            </Tipped>
            <MenuContent side="right" align="start" sideOffset={6}>
              {more.map((id) => {
                const { enabled, hint, run } = actions[id]
                const Icon = railIcons[id]
                return <MenuItem key={id} disabled={!enabled} onSelect={run} shortcut={shortcuts[id]}
                  icon={Icon ? <Icon className="size-4 text-text-2" aria-hidden /> : <span className="size-4" />}>
                  {commands[id].label}{!enabled && hint && <>{' '}<span className="ml-1 text-xs text-text-3">· {hint}</span></>}
                </MenuItem>
              })}
            </MenuContent>
          </Menu>}
        </div>
      ))}
    </div>
  )
}
