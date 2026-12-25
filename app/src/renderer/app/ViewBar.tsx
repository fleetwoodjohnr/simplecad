import { Camera, X } from 'lucide-react'
import { Btn, cx, IconBtn, Menu, MenuCheck, MenuContent, MenuItem, MenuLabel, MenuSep, MenuTrigger, Segmented } from '../ui'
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
        {/* In a small window the words would take a second line, over the joints being placed. */}
        <span className="max-[1000px]:hidden">X-ray opacity</span>
        <input type="range" aria-label="X-ray opacity" title="X-ray opacity" className="w-24 accent-accent" min={0.05} max={0.9} step={0.05} value={views.opacity}
          onChange={(event) => onChange({ ...views, opacity: Number(event.target.value) })} />
      </label>}
    </div>
  )
}

/** One way to finish, the same for every tool: what its preview is doing, the parts pulled apart or seen through, and
 * Apply or Cancel without leaving the view. Enter and a click on empty space apply too; Escape cancels. */
export function PreviewBar({ state, name, busy, apart, onApart, xray, onXray, onApply, onCancel }: {
  state: 'building' | 'ready' | 'error'
  name: string
  busy: boolean
  /** Two joined parts, shown pulled apart or together. */
  apart?: boolean
  onApart: (apart: boolean) => void
  xray: boolean
  onXray: () => void
  onApply: () => void
  onCancel: () => void
}) {
  return (
    <div role="toolbar" aria-label="Preview" data-state={state} className="mx-auto flex max-w-full items-center gap-1.5 rounded-xl border border-border bg-elev/95 p-1 pl-2.5 text-xs shadow-lg backdrop-blur">
      <span aria-live="polite" className="flex items-center gap-1.5 text-text-2">
        <span aria-hidden="true" className={cx('size-2 rounded-full', state === 'ready' ? 'bg-accent' : state === 'error' ? 'bg-danger' : 'animate-pulse bg-text-3')} />
        {state === 'error' ? 'See the note in the panel' : `${name} preview${state === 'building' ? '…' : ''}`}
      </span>
      {apart !== undefined && <Btn type="button" size="sm" variant={apart ? 'soft' : 'ghost'} aria-pressed={apart} title="Pull the parts apart to see how they fit"
        onClick={() => onApart(!apart)}>Apart</Btn>}
      <Btn type="button" size="sm" variant={xray ? 'soft' : 'ghost'} aria-pressed={xray} title="See through the parts" onClick={onXray}>X-ray</Btn>
      <Btn type="button" size="sm" variant="primary" aria-label="Apply preview" title="Enter, or a click on empty space" disabled={busy || state !== 'ready'} onClick={onApply}>Apply</Btn>
      <Btn type="button" size="sm" aria-label="Cancel preview" title="Escape" disabled={busy} onClick={onCancel}>Cancel</Btn>
    </div>
  )
}

export type Section = { axis: 0 | 1 | 2; at: number; flip: boolean }

/** Section view's settings, in the view's corner while it is on: the axis, where along it (between the model's ends), and
 * which side is kept. Not saved, and it changes no part.
 * ponytail: set by a slider only; a handle on the plane in the view (as Split's) if dragging it there is wanted. */
export function SectionBar({ section, span, onChange, onClose }: {
  section: Section; span: [number, number]; onChange: (section: Section) => void; onClose: () => void
}) {
  const step = Math.max(0.01, Math.round((span[1] - span[0]) / 200 * 100) / 100)
  return (
    <div role="group" aria-label="Section view" className="flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-border bg-elev/95 p-1 pl-2 text-xs shadow-lg backdrop-blur">
      <span className="font-semibold">Section</span>
      <Segmented label="Section axis" value={String(section.axis)} options={['X', 'Y', 'Z'].map((label, axis) => ({ value: String(axis), label }))}
        onChange={(axis) => onChange({ ...section, axis: Number(axis) as Section['axis'] })} />
      <input type="range" aria-label="Section position" className="w-32 accent-accent" min={span[0]} max={span[1]} step={step} value={section.at}
        onChange={(event) => onChange({ ...section, at: Number(event.target.value) })} />
      <span className="w-16 tabular-nums text-text-2">{section.at.toFixed(1)} mm</span>
      <label className="flex items-center gap-1"><input type="checkbox" checked={section.flip} onChange={(event) => onChange({ ...section, flip: event.target.checked })} />Flip</label>
      <IconBtn label="Close section view" size="sm" onClick={onClose}><X className="size-3.5" /></IconBtn>
    </div>
  )
}

const sides = ['viewFront', 'viewBack', 'viewLeft', 'viewRight', 'viewTop', 'viewBottom', 'viewIsometric'] as const satisfies readonly CommandId[]

/** The toolbar's menu of how the view looks: the standard sides, fitting, the parallel view, the grid and snapping. Each
 * is a command of its own as well. None of it changes the model. */
export function ViewMenu({ actions, parallel, grid, snap, section, views, onViews }: {
  actions: CommandActions; parallel: boolean; grid: boolean; snap: boolean; section: boolean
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
      <MenuCheck checked={section} disabled={!actions.toggleSection.enabled} onCheckedChange={actions.toggleSection.run}>{commands.toggleSection.label}</MenuCheck>
    </MenuContent>
  </Menu>
}

