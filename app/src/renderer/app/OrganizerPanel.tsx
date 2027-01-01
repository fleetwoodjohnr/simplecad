// The drawer's own sizes, and everything about the part chosen in its plan (`OrganizerPlan.tsx`).
import { useEffect, useState } from 'react'
import { Copy, Maximize2, RotateCw, Trash2 } from 'lucide-react'
import { CELL, changed, gridOf, grown, inCells, platesOf, redrawn, reshaped, standsOut, switched, UNIT, type Drawer, type DrawerItem, type Pocket } from '@/shared/organizer'
import type { DisplayUnit } from '@/shared/preferences'
import { Btn, IconBtn, inputCls, More, Segmented, Switch, useLivePreview } from '../ui'
import { Edit } from './SizePanel'

const pockets: Record<Pocket, string> = { round: 'Round, standing', lying: 'Round, lying front to back', lying_across: 'Round, lying side to side', rect: 'Rectangle' }

/** A count, set on Enter or leaving it. */
function Count({ label, value, least = 1, disabled, onSet }: { label: string; value: number; least?: number; disabled: boolean; onSet: (value: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  return <label className="grid gap-0.5 text-text-2">{label}
    <input aria-label={label} type="number" min={least} max={100} step={1} className={inputCls} value={text} disabled={disabled} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() } }}
      onChange={(event) => {
        setText(event.target.value)
        const next = Number(event.target.value)
        // The arrows set it as they go.
        if (Number.isInteger(next) && next >= least && next <= 100) onSet(next)
      }} onBlur={() => setText(String(value))} />
  </label>
}

export function OrganizerPanel({ drawer, chosen, problems, unit, length, busy, editing, bed, onChange, onItem, onTurn, onDuplicate, onRemove, onPreview, onHold, onApply, onCancel }: {
  drawer: Drawer
  chosen?: DrawerItem
  problems: Map<string, string>
  unit: DisplayUnit
  /** A length in the units shown. */
  length: (mm: number) => string
  busy: boolean
  /** A saved organizer is open. */
  editing: boolean
  /** The print bed, side to side and front to back. */
  bed: [number, number]
  onChange: (drawer: Drawer) => void
  onItem: (item: DrawerItem) => void
  onTurn: () => void
  onDuplicate: () => void
  onRemove: () => void
  onPreview: () => void
  /** Nothing to show: `why` it can't be made, or nothing in it. */
  onHold: (why: string) => void
  onApply: () => void
  onCancel: () => void
}) {
  const wrong = drawer.items.find((item) => problems.has(item.id))
  const unmade = !!drawer.baseplate && inCells(drawer) && !platesOf(drawer).length
  const why = wrong ? `${wrong.name ?? wrong.label}: ${problems.get(wrong.id)}` : unmade && drawer.items.length ? 'The drawer or the print bed is too small for a Gridfinity baseplate.' : ''
  const enabled = !busy && drawer.items.length > 0 && !why
  useLivePreview(JSON.stringify(drawer), enabled, onPreview)
  useEffect(() => { if (!busy && !enabled) onHold(why) }, [why, enabled, busy])
  const cells = inCells(drawer)
  const plates = platesOf(drawer)
  const edit = (key: 'width' | 'depth' | 'height' | 'clearance' | 'gap' | 'wall' | 'floor' | 'corner' | 'bed_width' | 'bed_depth', label: string, low: number, high: number) =>
    <Edit key={key} label={label} name={`Drawer ${label.toLowerCase()}`} mm={drawer[key] ?? 256} unit={unit} disabled={busy} onSet={(mm) => onChange(redrawn(drawer, { [key]: Math.min(Math.max(mm, low), high) }))} />
  const set = (changes: Partial<DrawerItem>) => onItem(changed(drawer, chosen!, changes))
  const size = (key: 'x' | 'y' | 'width' | 'depth' | 'height' | 'across' | 'along' | 'pocket_depth' | 'clearance', label: string, low: number, name = label) =>
    <Edit key={key} label={label} name={name} mm={chosen![key] ?? 0} unit={unit} disabled={busy} onSet={(mm) => set({ [key]: Math.max(mm, low) })} />
  /** A Gridfinity size, in cells or in steps of height. */
  const steps = (key: 'width' | 'depth' | 'height', label: string, step: number, least: number) =>
    <Count label={label} value={Math.round(chosen![key] / step)} least={least} disabled={busy} onSet={(count) => set({ [key]: count * step })} />
  const option = (key: 'lip' | 'magnets' | 'baseplate' | 'fill', label: string, about: string) =>
    <label key={key} className="flex items-center justify-between gap-2" title={about}>{label}
      <Switch label={label} checked={!!drawer[key]} onChange={(on) => onChange(redrawn(drawer, { [key]: on }))} /></label>
  const tooBig = drawer.items.filter((item) => Math.min(item.width, item.depth) > Math.min(...bed) || Math.max(item.width, item.depth) > Math.max(...bed))
  const tall = standsOut(drawer)
  const named = (items: DrawerItem[]) => items.map((item) => item.name ?? item.label).join(', ')
  const own = chosen && problems.get(chosen.id)
  const [grid, setGrid] = useState([3, 3])
  return <form aria-label="Drawer organizer" className="grid gap-3 text-xs" onSubmit={(event) => { event.preventDefault(); if (enabled) onApply() }}>
    <fieldset className="grid gap-1">
      <legend className="mb-1 font-semibold">Inside the drawer <span className="font-normal text-text-3">({unit})</span></legend>
      <div className="grid grid-cols-3 gap-1.5">
        {edit('width', 'Width', 20, 3000)}{edit('depth', 'Depth', 20, 3000)}{edit('height', 'Height', 5, 1000)}
      </div>
    </fieldset>
    <div className="grid gap-1.5">
      <Segmented label="Fit" value={drawer.system} onChange={(system) => onChange(switched(drawer, system))} options={[
        { value: 'exact', label: 'Exact fit', title: 'Parts of any size, side by side' },
        { value: 'gridfinity', label: 'Gridfinity', title: 'Parts in 42 mm steps that stand in a baseplate and go with other Gridfinity parts' }]} />
      {cells && <>
        {option('baseplate', 'Baseplate', 'A grid on the drawer’s floor that holds the parts in place')}
        {drawer.baseplate && option('fill', 'Fill to the sides', 'The baseplate takes up the strip left round the cells, so it can’t slide')}
        {option('magnets', 'Magnet holes', 'For 6 × 2 mm magnets, under the parts and in the baseplate')}
        {option('lip', 'Stacking lip', 'A rim on the bins that others stand in. It takes 3.8 mm of height.')}
        {drawer.baseplate && <p className="text-text-2">{plates.length === 0 ? 'The print bed is too small for a piece of this baseplate.'
          : `Baseplate in ${plates.length === 1 ? 'one piece' : `${plates.length} pieces`}, for a ${length(drawer.bed_width ?? 256)} × ${length(drawer.bed_depth ?? 256)} print bed.`}</p>}
      </>}
    </div>
    {chosen ? <fieldset key={chosen.id} aria-label="Chosen part" className="grid gap-2 border-t border-border pt-2">
      <div className="flex items-center gap-0.5">
        <input aria-label="Name" className={`${inputCls} mr-1 flex-1 font-semibold`} value={chosen.name ?? chosen.label} disabled={busy || !!chosen.name} maxLength={64}
          title={chosen.name ? 'Rename it in the Bodies list, once this is closed' : undefined} onChange={(event) => set({ label: event.target.value })} />
        <IconBtn label="Turn" shortcut="R" disabled={busy} onClick={onTurn}><RotateCw className="size-4" /></IconBtn>
        <IconBtn label="Duplicate part" shortcut="Mod-D" disabled={busy} onClick={onDuplicate}><Copy className="size-4" /></IconBtn>
        <IconBtn label="Remove part" shortcut="Delete" disabled={busy} onClick={onRemove}><Trash2 className="size-4" /></IconBtn>
      </div>
      {own && <p role="alert" className="text-danger">{own}</p>}
      <div className="grid grid-cols-3 gap-1.5">
        {cells ? <>{steps('width', 'Cells wide', CELL, 1)}{steps('depth', 'Cells deep', CELL, 1)}{steps('height', 'Units high', UNIT, 2)}</>
          : <>{size('width', 'Width', 10, 'Part width')}{size('depth', 'Depth', 10, 'Part depth')}{size('height', 'Height', 3, 'Part height')}
            {size('x', 'From left', 0)}{size('y', 'From front', 0)}</>}
        <Btn type="button" size="sm" className="self-end !h-8 !px-1" title="Take up the free room round it" disabled={busy} onClick={() => onItem(grown(drawer, chosen))}><Maximize2 className="size-3.5" aria-hidden />Grow</Btn>
      </div>
      <div className="grid grid-cols-2 items-end gap-1.5">
        <Count label={chosen.kind === 'bin' ? 'Compartments across' : 'Pockets across'} value={chosen.columns} disabled={busy} onSet={(columns) => set({ columns })} />
        <Count label={chosen.kind === 'bin' ? 'Compartments deep' : 'Pockets deep'} value={chosen.rows} disabled={busy} onSet={(rows) => set({ rows })} />
      </div>
      {chosen.kind === 'bin' ? <div className="grid gap-1.5">
        {([['scoop', 'Scoop', 'Rounded at the front, to slide small things out'], ['notch', 'Finger notch', 'Cut into the front wall'], ['ledge', 'Label ledge', 'A flat strip along the back']] as const).map(([key, label, about]) =>
          <label key={key} className="flex items-center justify-between gap-2" title={about}>{label}
            <Switch label={label} checked={!!chosen[key]} onChange={(on) => set({ [key]: on })} /></label>)}
        {chosen.ledge && <label className="grid gap-0.5 text-text-2">Label
          <input aria-label="Label" className={inputCls} value={chosen.text ?? ''} disabled={busy} maxLength={200} placeholder={chosen.columns * chosen.rows > 1 ? 'M3 | M4 | M5' : 'M3 screws'}
            title={chosen.columns * chosen.rows > 1 ? 'One for each compartment, | between them, from the back left' : undefined} onChange={(event) => set({ text: event.target.value })} />
        </label>}
      </div> : <>
        {chosen.counted && <Btn type="button" size="sm" disabled={busy} onClick={() => set({ counted: false })}>As many as fit</Btn>}
        <label className="grid gap-0.5 text-text-2">Pocket shape
          <select aria-label="Pocket shape" className={inputCls} value={chosen.pocket} disabled={busy} onChange={(event) => onItem(reshaped(drawer, chosen, event.target.value as Pocket))}>{Object.entries(pockets).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </label>
        <div className="grid grid-cols-2 gap-1.5">
          {chosen.pocket === 'round'
            ? <Edit label="Diameter" mm={chosen.across!} unit={unit} disabled={busy} onSet={(mm) => set({ across: Math.max(mm, 0.5), along: Math.max(mm, 0.5) })} />
            : <>{size('across', 'Across', 0.5)}{size('along', 'Front to back', 0.5)}</>}
          {(chosen.pocket === 'round' || chosen.pocket === 'rect') && size('pocket_depth', 'Pocket depth', 1)}
          {size('clearance', 'Pocket clearance', 0)}
        </div>
      </>}
    </fieldset> : !drawer.items.length ? <fieldset className="grid gap-1 border-t border-border pt-2">
      <legend className="sr-only">Start from a grid</legend>
      <p className="text-text-2">Add things from the menus over the plan, or fill the drawer with bins:</p>
      <div className="grid grid-cols-3 gap-1.5">
        <Count label="Bins across" value={grid[0]} disabled={busy} onSet={(columns) => setGrid([Math.min(columns, 14), grid[1]])} />
        <Count label="Bins deep" value={grid[1]} disabled={busy} onSet={(rows) => setGrid([grid[0], Math.min(rows, 14)])} />
        <Btn type="button" size="sm" className="self-end !h-8 !px-1" disabled={busy} onClick={() => onChange(gridOf(drawer, grid[0], grid[1], () => crypto.randomUUID()))}>Fill drawer</Btn>
      </div>
    </fieldset> : <p className="border-t border-border pt-2 text-text-2">{drawer.items.length} {drawer.items.length === 1 ? 'part' : 'parts'}. Click one in the plan to change it.</p>}
    {tooBig.length > 0 && <p role="status" className="rounded-lg bg-hover p-2 text-text-2">Bigger than the {bed.join(' × ')} mm print bed: {named(tooBig)}.</p>}
    {tall.length > 0 && <p role="status" className="rounded-lg bg-hover p-2 text-text-2">Too tall for the drawer to close when full: {named(tall)}.</p>}
    <More label="Walls and gaps…">
      <div className="grid grid-cols-2 gap-1.5">
        {edit('clearance', 'Free round the outside', 0, 20)}{edit('wall', 'Wall', 0.4, 10)}
        {cells ? <>{edit('bed_width', 'Print bed width', 50, 2000)}{edit('bed_depth', 'Print bed depth', 50, 2000)}</>
          : <>{edit('gap', 'Gap between parts', 0, 10)}{edit('floor', 'Floor', 0.4, 20)}{edit('corner', 'Corner radius', 0, 50)}</>}
      </div>
    </More>
    <div className="panel-actions flex gap-1">
      <Btn type="submit" size="sm" variant="primary" disabled={!enabled}>{editing ? 'Apply' : 'Create organizer'}</Btn>
      <Btn type="button" size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
    </div>
  </form>
}
