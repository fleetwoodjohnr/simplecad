import { useState } from 'react'
import { Btn, inputCls, Modal } from '../ui'
import { barLabel, type BarActions, type BarTool } from './ContextBar'
import { commands, formatShortcut, type CommandId } from './commands'
import { toolIcons } from './ToolRail'

/** Everything search offers: every command, and what the selection bar does straight to parts. 0.6.0's short ribbon
 * leaves most tools to the bar, the right-click menu and here, so every one must be here. */
export const searchable: BarTool[] = (Object.keys(commands) as CommandId[]).filter((id) => id !== 'search')

/** What else people call a tool: other programs' names for it, and what it is for. */
const words: Partial<Record<BarTool, string>> = {
  join: 'glue attach merge fuse union unite weld add', subtract: 'cut remove difference minus boolean carve', intersect: 'common overlap boolean',
  combine: 'boolean union merge', group: 'assembly together', stack: 'snap place put on top seat mate sit', lineUp: 'align line up center centre justify level',
  arrange: 'plate layout pack nest grid', organizer: 'gridfinity bins box tray insert battery batteries holder pens cutlery divider storage', connect: 'joint peg pin dowel dovetail tab snap attach glue screw', clipJoint: 'snap tab dovetail peg finger',
  hinge: 'pivot door', threadedConnection: 'screw bolt nut attach', matchingPart: 'lid cap cover top base stand plug insert nut bolt fit',
  fillet: 'round radius edge smooth', chamfer: 'bevel edge angle', shell: 'hollow empty walls', hole: 'drill bore screw countersink', thread: 'screw tap bolt',
  pushPull: 'extrude pull push offset face', extrude: 'pull raise pad', revolve: 'lathe spin turn', sweep: 'pipe follow path', loft: 'blend transition',
  split: 'cut slice divide halve', scale: 'resize size bigger smaller', move: 'translate drag position', rotate: 'turn spin angle', mirror: 'flip reflect',
  rectangularPattern: 'array repeat copy grid row', circularPattern: 'array repeat copy polar ring', path_pattern: 'array repeat copy along', duplicate: 'copy clone',
  text: 'letters emboss engrave label write', faceTexture: 'knurl grip pattern', vent: 'grille airflow holes honeycomb', draft: 'taper slope', sectionReplace: 'swap patch',
  measure: 'distance dimension ruler length angle', printCheck: 'overhang thin wall printable analyse', fitClearance: 'tolerance gap calibrate loose tight',
  shape: 'box cube cylinder sphere primitive new part', sketch: 'draw 2d profile outline', importModel: 'open step stl obj 3mf add file', colour: 'color paint material',
  offsetPlane: 'workplane datum', midplane: 'workplane datum center', toggleSection: 'cut inside cross', toggleXray: 'transparent see through', slicer: 'print bambu prusa orca cura',
  settings: 'preferences options units', shortcuts: 'keys hotkeys help', fit: 'zoom all frame', delete: 'remove erase', undo: 'back', hide: 'invisible show'
}

/** The tools that answer `query`, the best first: its name, how its name starts, a word of its name, any of it, then what
 * else it is called. With nothing typed, the ones last used lead. */
export function searchTools(query: string, recent: readonly BarTool[] = []): BarTool[] {
  const wanted = query.trim().toLowerCase()
  const rank = (id: BarTool) => {
    if (!wanted) return recent.includes(id) ? recent.indexOf(id) : recent.length
    const label = barLabel(id).toLowerCase()
    if (label === wanted) return 0
    if (label.startsWith(wanted)) return 1
    if (label.includes(` ${wanted}`)) return 2
    if (label.includes(wanted)) return 3
    const named = ` ${words[id] ?? ''}`
    // The words are in order, the likeliest first: Join before Connect for "glue".
    const at = wanted.split(/\s+/).map((word) => named.indexOf(` ${word}`))
    return at.includes(-1) ? undefined : 4 + Math.max(...at)
  }
  return searchable.flatMap((id) => { const at = rank(id); return at === undefined ? [] : [{ id, at }] })
    .sort((a, b) => a.at - b.at).map(({ id }) => id)
}

export function CommandSearch({ actions, shortcuts, recent, close }: { actions: BarActions; shortcuts: Record<CommandId, string>; recent: CommandId[]; close: () => void }) {
  const [query, setQuery] = useState('')
  const results = searchTools(query, recent)
  // At once, so the tool is open before anything else happens; a field it focuses keeps the focus (see Modal).
  const run = (id: BarTool) => {
    close()
    actions[id].run()
  }
  return (
    <Modal title="Command search" open onOpenChange={(open) => { if (!open) close() }}>
      <input autoFocus aria-label="Search commands" placeholder="A tool, or what it does: glue, hollow, lid…" value={query} className={`${inputCls} w-full`}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          const first = results.find((id) => actions[id].enabled)
          if (first) run(first)
        }} />
      <ul className="mt-2 grid gap-0.5">
        {results.map((id, index) => {
          const shortcut = id in commands ? shortcuts[id as CommandId] : undefined
          const { enabled, hint } = actions[id]
          const Icon = toolIcons[id]
          return (
            <li key={id}>
              {!query.trim() && recent.length > 0 && (index === 0 || index === recent.length) &&
                <p className="px-3 pb-0.5 pt-2 text-[11px] font-medium text-text-3">{index ? 'All tools' : 'Used lately'}</p>}
              <Btn className="w-full justify-start gap-2.5" variant="ghost" aria-label={barLabel(id)} disabled={!enabled} onClick={() => run(id)}>
                {Icon ? <Icon className="size-4 shrink-0" aria-hidden /> : <span className="size-4 shrink-0" />}
                <span className="truncate">{barLabel(id)}{!enabled && hint && <span className="ml-2 text-xs font-normal">· {hint}</span>}</span>
                {shortcut && <span className="ml-auto text-xs text-text-3">{formatShortcut(shortcut)}</span>}
              </Btn>
            </li>
          )
        })}
      </ul>
      {!results.length && <p className="pt-2 text-xs text-text-2">No matching commands. Try what it does: join, drill, round.</p>}
    </Modal>
  )
}
