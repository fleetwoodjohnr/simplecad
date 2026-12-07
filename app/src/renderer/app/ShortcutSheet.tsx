// The keyboard shortcut sheet (0.9): every command that has a key, and what the mouse does in the view, as set now.
import { MOUSE_ACTION_IDS, mouseActions, type MouseActionId } from '@/shared/commands'
import { Btn, Kbd, Modal } from '../ui'
import { commands, formatShortcut, type CommandId } from './commands'

const groups: [string, CommandId[]][] = [
  ['File', ['newBox', 'open', 'save', 'saveAs', 'importModel', 'settings', 'slicer', 'updates']],
  ['Edit', ['undo', 'redo', 'copy', 'cut', 'paste', 'duplicate', 'delete', 'rename', 'selectAll', 'clear', 'hide', 'toggleVisibility', 'group', 'ungroup']],
  ['View', ['fit', 'fitSelection', 'viewFront', 'viewBack', 'viewLeft', 'viewRight', 'viewTop', 'viewBottom', 'viewIsometric', 'toggleParallel',
    'toggleGrid', 'toggleSnap', 'toggleXray', 'toggleWireframe', 'search', 'shortcuts']]
]
const listed = new Set(groups.flatMap(([, ids]) => ids))

const Row = ({ label, keys }: { label: string; keys: string }) =>
  <li className="flex items-center justify-between gap-3 py-1"><span>{label}</span><span className="flex flex-wrap justify-end gap-1">
    {keys.split(', ').map((key) => <Kbd key={key}>{key}</Kbd>)}</span></li>

export function ShortcutSheet({ shortcuts, mouse, onClose, onSettings }: {
  shortcuts: Record<CommandId, string>; mouse: Record<MouseActionId, string[]>; onClose: () => void; onSettings: () => void
}) {
  const tools = (Object.keys(commands) as CommandId[]).filter((id) => !listed.has(id))
  const section = (title: string, ids: CommandId[]) => {
    const keyed = ids.filter((id) => shortcuts[id])
    return keyed.length > 0 && <section aria-label={title} className="mb-3">
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-3">{title}</h3>
      <ul className="divide-y divide-border">{keyed.map((id) => <Row key={id} label={commands[id].label} keys={formatShortcut(shortcuts[id])} />)}</ul>
    </section>
  }
  return (
    <Modal open onOpenChange={(open) => { if (!open) onClose() }} title="Keyboard shortcuts" width={640}
      footer={<Btn onClick={onSettings}>Change in Settings</Btn>}>
      <div className="grid grid-cols-2 gap-x-6 text-[13px]">
        <div>{groups.map(([title, ids]) => <div key={title}>{section(title, ids)}</div>)}</div>
        <div>
          {section('Tools', tools)}
          <section aria-label="Mouse" className="mb-3">
            <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-3">Mouse in the view</h3>
            <ul className="divide-y divide-border">{MOUSE_ACTION_IDS.filter((id) => mouse[id].length).map((id) =>
              <Row key={id} label={mouseActions[id].label} keys={formatShortcut(mouse[id].join(' '))} />)}</ul>
          </section>
        </div>
      </div>
    </Modal>
  )
}
