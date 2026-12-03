import { Camera } from 'lucide-react'
import { IconBtn, Menu, MenuCheck, MenuContent, MenuItem, MenuLabel, MenuSep, MenuTrigger, Segmented } from '../ui'
import type { ViewMode, Views } from '../viewport/display'
import { commands, type CommandActions, type CommandId } from './commands'

const projectModes: { value: ViewMode | 'own'; label: string; title: string }[] = [
  { value: 'own', label: 'As set', title: 'Each part the way you set it' },
  { value: 'solid', label: 'Solid', title: 'Every part solid, without edges' },
  { value: 'edges', label: 'Edges', title: 'Every part solid with edges' },
  { value: 'xray', label: 'X-ray', title: 'Every part see-through' },
  { value: 'wireframe', label: 'Wire', title: 'Every part as its edges only' }
]
const jointModes: { value: ViewMode; label: string }[] = [
  { value: 'xray', label: 'X-ray' }, { value: 'wireframe', label: 'Wire' }, { value: 'solid', label: 'Solid' }
]

/** The toolbar's control for how the whole project is drawn. None of it changes the model. */
export function ProjectView({ views, onChange }: { views: Views; onChange: (views: Views) => void }) {
  return <Segmented label="View all parts" value={views.all ?? 'own'} options={projectModes}
    onChange={(mode) => onChange({ ...views, all: mode === 'own' ? undefined : mode })} />
}

/** In the view's corner, only while it matters: how see-through X-ray is, and, while a joint tool is open, how the
 * parts it joins are drawn. */
export function ViewCorner({ views, onChange, xray, joint }: {
  views: Views
  onChange: (views: Views) => void
  /** Some part is drawn X-ray, so its see-through can be set. */
  xray: boolean
  joint?: { mode: ViewMode; onChange: (mode: ViewMode) => void }
}) {
  return (
    <div role="group" aria-label="View" className="flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-border bg-elev/95 p-1 text-xs shadow-lg backdrop-blur">
      {joint && <span className="flex items-center gap-1 pl-1 text-text-2">
        Joined parts
        <Segmented label="Joined parts" value={joint.mode} options={jointModes} onChange={joint.onChange} />
      </span>}
      {xray && <label className="flex h-7 items-center gap-1 px-1 text-text-2">
        X-ray opacity
        <input type="range" aria-label="X-ray opacity" className="w-24 accent-accent" min={0.05} max={0.9} step={0.05} value={views.opacity}
          onChange={(event) => onChange({ ...views, opacity: Number(event.target.value) })} />
      </label>}
    </div>
  )
}

const sides = ['viewFront', 'viewBack', 'viewLeft', 'viewRight', 'viewTop', 'viewBottom', 'viewIsometric'] as const satisfies readonly CommandId[]

/** The toolbar's menu of how the view looks: the standard sides, fitting, the parallel view, the grid and snapping. Each
 * is a command of its own as well. None of it changes the model. */
export function ViewMenu({ actions, parallel, grid, snap, views, onViews }: {
  actions: CommandActions; parallel: boolean; grid: boolean; snap: boolean
  /** How the whole project is drawn: in the menu too, for a toolbar too narrow for its switch. */
  views?: Views; onViews?: (views: Views) => void
}) {
  const item = (id: CommandId) => <MenuItem key={id} disabled={!actions[id].enabled} onSelect={actions[id].run}>{commands[id].label}</MenuItem>
  return <Menu>
    <MenuTrigger asChild><IconBtn label="Views"><Camera className="size-4" /></IconBtn></MenuTrigger>
    <MenuContent align="end" aria-label="Views">
      {views && onViews && <>
        <MenuLabel>View all parts</MenuLabel>
        {projectModes.map(({ value, label, title }) => <MenuCheck key={value} checked={(views.all ?? 'own') === value} title={title}
          onCheckedChange={() => onViews({ ...views, all: value === 'own' ? undefined : value })}>{label}</MenuCheck>)}
        <MenuSep />
      </>}
      {sides.map(item)}
      <MenuSep />
      {item('fit')}
      {item('fitSelection')}
      <MenuSep />
      <MenuCheck checked={parallel} onCheckedChange={actions.toggleParallel.run}>{commands.toggleParallel.label}</MenuCheck>
      <MenuCheck checked={grid} onCheckedChange={actions.toggleGrid.run}>{commands.toggleGrid.label}</MenuCheck>
      <MenuCheck checked={snap} onCheckedChange={actions.toggleSnap.run}>{commands.toggleSnap.label}</MenuCheck>
    </MenuContent>
  </Menu>
}

