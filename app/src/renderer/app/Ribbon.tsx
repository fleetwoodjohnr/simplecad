import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { ChevronDown, ClipboardCheck, FileInput, Shapes, type LucideIcon } from 'lucide-react'
import { Pop, PopAnchor, PopContent, Tip, cx } from '../ui'
import { commands, type CommandActions, type CommandId } from './commands'
import { icons } from './ContextBar'

// The common tools by what they do, each dimmed with what it is waiting for. The bar beside the selection, the
// right-click menu and command search (S) offer these and the rest.
const groups: { group: string; tools: CommandId[] }[] = [
  { group: 'Create', tools: ['shape', 'sketch', 'importModel'] },
  { group: 'Modify', tools: ['move', 'rotate', 'scale', 'hole', 'fillet', 'chamfer', 'shell', 'split'] },
  { group: 'Arrange', tools: ['stack', 'lineUp', 'arrange'] },
  { group: 'Combine', tools: ['join', 'subtract', 'intersect', 'group'] },
  { group: 'Inspect', tools: ['measure', 'printCheck'] }
]
const ribbonIcons: Partial<Record<CommandId, LucideIcon>> = { ...icons, shape: Shapes, importModel: FileInput, printCheck: ClipboardCheck }

/** Shorter captions for long names, so the ribbon fits; each button keeps its full name for tooltips and screen readers. */
const captions: Record<string, string> = {
  'Push/Pull': 'Pull', 'Matching Part': 'Match', 'Face Texture': 'Texture', 'Stack & Place': 'Stack', 'Offset Plane': 'Offset',
  'Section Replace': 'Section', 'Print check': 'Print'
}

type ToolBtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; caret?: boolean }

/** An icon over its caption; below the ribbon's width breakpoint only the icon shows, and the tooltip names it. */
export const ToolBtn = forwardRef<HTMLButtonElement, ToolBtnProps>(function ToolBtn({ icon: Icon, label, caret, className, ...p }, ref) {
  return (
    <button ref={ref} type="button" aria-label={label} {...p} className={cx(
      'inline-flex h-11 min-w-9 shrink-0 select-none flex-col items-center justify-center gap-1 rounded-md px-1 text-text-2 transition-colors duration-100 hover:bg-hover hover:text-text disabled:pointer-events-none disabled:opacity-40 aria-pressed:bg-accent-soft aria-pressed:text-accent-ink @max-[1360px]:h-8 @max-[1360px]:min-w-8',
      className)}>
      <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
      <span className="flex items-center gap-0.5 text-[10.5px] leading-none @max-[1360px]:hidden">{captions[label] ?? label}{caret && <ChevronDown className="size-2.5" aria-hidden />}</span>
    </button>
  )
})

/** The tooltip has to sit on a wrapper: a disabled button gets no pointer events, and its hint matters most then. */
function Tipped({ label, hint, shortcut, open, children }: { label: string; hint?: string; shortcut?: string; open?: boolean; children: ReactNode }) {
  return <Tip label={hint ? `${label} · ${hint}` : label} shortcut={shortcut} open={open}><span className="inline-flex">{children}</span></Tip>
}

/** A tool's panel shown under its button (Align's), rather than over the view. It stays open while parts are clicked in
 * the view; Escape or the panel's own Close shuts it. */
export interface RibbonPopover { id: CommandId; content: ReactNode; onClose: () => void }

export function Ribbon({ actions, shortcuts, active, popover, onClose }: {
  actions: CommandActions; shortcuts: Record<CommandId, string>; active: Partial<Record<CommandId, boolean>>; popover?: RibbonPopover
  /** Closes the open tool: its own button, pressed again, puts it away rather than sitting there dimmed. */
  onClose: () => void
}) {
  return <>
    {groups.map(({ group, tools }) => {
      const box = <div key={group} role="group" aria-label={group} className="flex h-full shrink-0 flex-col items-center justify-center border-r border-border px-1 @max-[1360px]:px-0.5">
        <div className="flex items-center gap-0.5">
          {tools.map((id) => {
            const action = actions[id]
            const command = commands[id]
            const on = !!active[id]
            return <Tipped key={id} label={on ? `${command.label} · click to close` : command.label} hint={action.enabled || on ? undefined : action.hint}
              shortcut={shortcuts[id]}>
              <ToolBtn icon={ribbonIcons[id]!} label={command.label} disabled={!action.enabled && !on} onClick={on ? onClose : action.run}
                aria-pressed={active[id] ?? undefined} />
            </Tipped>
          })}
        </div>
        <span className="pt-0.5 text-[9.5px] font-medium uppercase tracking-wide text-text-3 @max-[1360px]:hidden">{group}</span>
      </div>
      if (!popover || !tools.includes(popover.id)) return box
      // Anchored to the whole group, which is as tall as the toolbar, so it opens just below the bar.
      return <Pop key={group} open onOpenChange={(open) => { if (!open) popover.onClose() }}>
        <PopAnchor asChild>{box}</PopAnchor>
        <PopContent data-tool-panel="" side="bottom" align="end" sideOffset={6} className="max-h-[calc(100vh-8rem)] w-[min(19rem,calc(100vw-16px))] overflow-y-auto"
          onOpenAutoFocus={(event) => event.preventDefault()} onInteractOutside={(event) => event.preventDefault()}>
          {popover.content}
        </PopContent>
      </Pop>
    })}
  </>
}
