import { useEffect, useRef, useState } from 'react'
import { LayoutDashboard } from 'lucide-react'
import type { ShapeEdit, SwitchFit, Vec3 } from '@/shared/engine-protocol'
import { PROFILE_NAME_LENGTH, type ShapeProfile } from '@/shared/preferences'
import { Btn, cx, inputCls, useLivePreview, firstField, Segmented } from '../ui'
import { shapeIcons, type ShapeKind } from './shapeIcons'

/** A face's colour, from lit (0) to in shadow (1), in the tile's own colour: `--icon-lit` and `--icon-shadow`. */
const tone = (shade: number) => `color-mix(in oklab, var(--icon-shadow) ${Math.round(shade * 100)}%, var(--icon-lit))`
/** A shape's icon, drawn from its geometry (`shapeIcons.ts`) in the tile's colour. */
function ShapeIcon({ kind }: { kind: ShapeKind }) {
  const { viewBox, paths } = shapeIcons[kind]
  return <svg viewBox={viewBox} aria-hidden className="size-14" fillRule="evenodd" strokeLinejoin="round" strokeLinecap="round">
    {paths.map(({ d, shade }, i) => shade === undefined
      ? <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth={1.1} vectorEffect="non-scaling-stroke" />
      // Each face is outlined in its own fill, so no seam shows between two of one curved side.
      : <path key={i} d={d} fill={tone(shade)} stroke={tone(shade)} strokeWidth={0.6} vectorEffect="non-scaling-stroke" />)}
  </svg>
}

type Field = [name: string, label: string, initial: number | string]
const height = (initial: number): Field => ['height', 'Height', initial]
const radius = (initial: number): Field => ['radius', 'Radius', initial]
const size: Field = ['size', 'Size', 30]
const dimensions = (width: number, depth: number, tall: number): Field[] => [['width', 'Width', width], ['depth', 'Depth', depth], height(tall)]
const thickness = (initial: number): Field => ['thickness', 'Body thickness', initial]
const relief = (initial: number): Field => ['relief', 'Relief depth', initial]
const corners: Field[] = [['size', 'Arm length', 100], thickness(2), relief(6), ['corner', 'Corner', 'top_left']]
const pillar: Field[] = [height(150), ['diameter', 'Shaft diameter', 20], ['base_width', 'Base width', 30], ['flutes', 'Flutes', 20]]
const shapes: Record<string, { label: string; fields: Field[] }> = {
  ornate_frame: { label: 'Ornate frame', fields: [['photo_width', 'Photo width', 101.6], ['photo_height', 'Photo height', 152.4],
    ['border', 'Border width', 32], thickness(10), relief(5), ['recess', 'Back recess depth', 6]] },
  scroll_corner: { label: 'Scroll corner', fields: corners },
  floral_corner: { label: 'Floral corner', fields: corners },
  ornate_molding: { label: 'Ornate molding', fields: [['length', 'Length', 160], ['width', 'Width', 32],
    thickness(5), relief(5), ['spacing', 'Target repeat spacing', 24]] },
  ionic_pillar: { label: 'Ionic pillar', fields: pillar },
  ornate_pillar: { label: 'Ornate pillar', fields: [...pillar, ['foot_diameter', 'Foot diameter', 46], relief(0.8)] },
  box: { label: 'Box', fields: dimensions(40, 30, 20) },
  cylinder: { label: 'Cylinder', fields: [radius(12), height(30)] },
  sphere: { label: 'Sphere', fields: [radius(15)] },
  cone: { label: 'Cone', fields: [['bottom_radius', 'Bottom radius', 15], ['top_radius', 'Top radius', 0], height(30)] },
  torus: { label: 'Torus', fields: [['major_radius', 'Ring radius', 25], ['minor_radius', 'Tube radius', 6]] },
  tube: { label: 'Tube', fields: [['outer_radius', 'Outer radius', 15], ['inner_radius', 'Inner radius', 10], height(30)] },
  wedge: { label: 'Wedge', fields: [...dimensions(40, 30, 20), ['top_width', 'Top width', 0]] },
  oval: { label: 'Oval', fields: dimensions(40, 25, 10) },
  pill: { label: 'Pill', fields: dimensions(40, 15, 10) },
  star: { label: 'Star', fields: [size, ['inner_ratio', 'Inset', 0.45], height(10)] },
  vent_plate: { label: 'Vent plate', fields: [['width', 'Width', 60], ['depth', 'Depth', 60], ['thickness', 'Thickness', 3],
    ['across_flats', 'Hole size', 5], ['wall', 'Wall', 1.2], ['margin', 'Border', 2]] },
  heart: { label: 'Heart', fields: [size, height(10)] },
  cross: { label: 'Cross', fields: [size, ['arm_width', 'Arm width', 10], height(10)] },
  crescent: { label: 'Crescent', fields: [size, ['thickness', 'Thickness', 8], height(10)] },
  lightning: { label: 'Lightning', fields: [size, height(10)] },
  triangle: { label: 'Triangle', fields: [['across_corners', 'Corner circle', 30], height(10)] },
  pentagon: { label: 'Pentagon', fields: [['across_corners', 'Corner circle', 25], height(10)] },
  hexagon: { label: 'Hexagon', fields: [['across_flats', 'Across flats', 17], height(8)] },
  octagon: { label: 'Octagon', fields: [['across_flats', 'Across flats', 20], height(10)] },
  polygon_prism: { label: 'Polygon', fields: [['sides', 'Sides', 6], ['across_flats', 'Across flats', 17], height(8)] },
  // MIL-STD-1913 by default (engine/scad/src/accessories.rs gives the sources).
  accessory_rail: { label: 'Accessory rail', fields: [['length', 'Length', 100], ['slot_spacing', 'Slot spacing', 10.01],
    ['slot_width', 'Slot width', 5.23], ['slot_depth', 'Slot depth', 3], ['width', 'Width', 21.21], ['top_width', 'Top width', 15.67],
    ['edge_depth', 'Edge depth', 4.17], height(9.32), ['end_margin', 'End margin', 3], ['screw_holes', 'Screw holes', 0],
    ['screw_diameter', 'Screw hole size', 3.4]] },
  // The UPS Atlas board's slide switch, measured from its model.
  switch_knob: { label: 'Knob cap', fields: [['lever_width', 'Lever width', 3.9], ['lever_thickness', 'Lever thickness', 3.9],
    ['socket_depth', 'Socket depth', 3.5], ['clearance', 'Fit clearance', 0.15], ['width', 'Cap width', 9], ['depth', 'Cap depth', 7],
    ['height', 'Cap height', 6], ['ridges', 'Grip ridges', 3]] },
  switch_guard: { label: 'Switch guard', fields: [['opening_width', 'Opening width', 8], ['opening_depth', 'Opening depth', 6],
    height(5.5), ['wall', 'Wall', 1.6], ['tab_length', 'Tab length', 6], ['tab_thickness', 'Tab thickness', 2],
    ['hole_diameter', 'Screw hole size', 2.7]] },
}

/** A cap or guard sized to a measured lever: the cap 1.4 mm round the lever's socket at least (the defaults' walls for
 * the XKB lever), the guard's opening that cap plus its travel and 0.3 mm each side. */
function fitted(fit: SwitchFit, kind: string, travel: number): Record<string, string> {
  const round = (n: number) => String(Math.round(n * 100) / 100)
  const cap = fit.lever.map((size, i) => Math.max([9, 7][i], size + 2 * 0.15 + 2.8))
  return kind === 'switch_knob'
    ? { lever_width: round(fit.lever[0]), lever_thickness: round(fit.lever[1]), socket_depth: round(Math.min(3.5, fit.reach - 0.5)),
      width: round(cap[0]), depth: round(cap[1]) }
    : { opening_width: round(cap[0] + travel + 0.6), opening_depth: round(cap[1] + 0.6) }
}
const axisName = (v: Vec3) => 'XYZ'[v.map(Math.abs).indexOf(Math.max(...v.map(Math.abs)))]
const crossed = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** The gallery's sections, all in the one Shape type group. */
const groups: [string, ShapeKind[]][] = [
  ['Basic', ['box', 'cylinder', 'sphere', 'cone', 'torus', 'tube', 'wedge', 'oval', 'pill']],
  ['Polygons', ['triangle', 'pentagon', 'hexagon', 'octagon', 'polygon_prism']],
  ['Decorative', ['star', 'heart', 'cross', 'crescent', 'lightning']],
  ['Architectural', ['ornate_frame', 'scroll_corner', 'floral_corner', 'ornate_molding', 'ionic_pillar', 'ornate_pillar']],
  ['Functional', ['vent_plate', 'accessory_rail', 'switch_knob', 'switch_guard']],
]

/** Settings that come with the app: Weaver slots are 0.180 in, with no standard spacing (Shooting Times, "Rail Crazy"). */
const presets: ShapeProfile[] = [
  ...[[4, 6], [5, 7], [8, 10]].map(([w, h]) => ({ kind: 'ornate_frame', name: w + ' × ' + h + ' in',
    values: { photo_width: w + 'in', photo_height: h + 'in' } })),
  { kind: 'accessory_rail', name: 'Picatinny (MIL-STD-1913)', values: {} },
  { kind: 'accessory_rail', name: 'Weaver (slot spacing varies: measure yours)', values: { slot_width: '4.57' } },
]

interface Props {
  busy: boolean
  /** Saved settings for each shape, by name (Preferences). */
  profiles: ShapeProfile[]
  onSaveProfile: (profile: ShapeProfile) => void
  onDeleteProfile: (profile: ShapeProfile) => void
  saved?: { kind: string; name: string; values: Record<string, string> }
  onApply: (edit: ShapeEdit) => void
  onPreview: (edit: ShapeEdit) => void
  onChange: () => void
  onCancel: () => void
  /** The switch a new knob cap or guard is fitted to, once its lever's end has been clicked. */
  fit?: SwitchFit
  /** Whether the next click in the view picks the lever's end; none where fitting isn't offered. */
  fitting?: boolean
  onFitting?: (on: boolean) => void
  onSlide?: (onV: boolean) => void
  onClearFit?: () => void
  /** Opens the Drawer Organizer in place of this. */
  onOrganizer: () => void
}

export function ShapePanel({ busy, saved, profiles, onSaveProfile, onDeleteProfile, onApply, onPreview, onChange, onCancel,
  fit, fitting, onFitting, onSlide, onClearFit, onOrganizer }: Props) {
  const [kind, setKind] = useState(saved?.kind ?? 'box')
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [profile, setProfile] = useState('')
  const [naming, setNaming] = useState<string>()
  // A picture clicked: its first size is ready to type, in the row that stays in sight under the pictures.
  const firstSize = useRef<HTMLInputElement>(null)
  const [clicks, setClicks] = useState(0)
  useEffect(() => { if (!saved) { firstSize.current?.focus({ preventScroll: true }); firstSize.current?.select() } }, [clicks])
  const [travel, setTravel] = useState('1.8')
  const fits = !saved && !!onFitting && (kind === 'switch_knob' || kind === 'switch_guard')
  const placedFit = fits ? fit : undefined
  // A measured lever sizes the cap or guard; the fields stay to change.
  useEffect(() => {
    if (!placedFit) return
    setEdits((now) => ({ ...now, ...fitted(placedFit, kind, Number(travel) || 0) }))
    onChange()
  }, [placedFit, kind, travel])
  const fields: Field[] = kind === 'polygon_prism' && saved?.values.across_corners !== undefined && saved.values.across_flats === undefined
    ? [['sides', 'Sides', 6], ['across_corners', 'Corner circle', 30], height(8)]
    : shapes[kind].fields
  const initialText = (key: string, initial: number | string) => saved?.values[key] ?? String(initial)
  const own = profiles.filter((each) => each.kind === kind)
  const offered = [...presets.filter((each) => each.kind === kind), ...own]
  const chosen = own.find((each) => each.name === profile)
  const applyProfile = (name: string) => {
    setProfile(name)
    const found = offered.find((each) => each.name === name)
    if (!found) return
    setEdits(Object.fromEntries(fields.map(([key, , initial]) => [key, found.values[key] ?? String(initial)])))
    onChange()
  }
  const saveProfile = () => {
    const name = naming?.trim()
    if (!name) return
    onSaveProfile({ kind, name, values: Object.fromEntries(fields.map(([key, , initial]) => [key, edits[key] ?? initialText(key, initial)])) })
    setProfile(name)
    setNaming(undefined)
  }
  const hasChanges = !saved || fields.some(([key, , initial]) =>
    edits[key] !== undefined && edits[key] !== initialText(key, initial))
  const submit = (commit: boolean) => {
    if (busy || !hasChanges) return
    const values = Object.fromEntries(fields.flatMap(([key, , initial]) => {
      const original = initialText(key, initial)
      const value = edits[key] ?? original
      return saved && original === value ? [] : [[key, value]]
    }))
    if (Object.values(values).some((value) => !value.trim())) return
    const run = commit ? onApply : onPreview
    if (!placedFit) return run({ shapeKind: kind, values })
    // The cap's socket mouth, or the guard's foot, on the lever: then turned to stand along it.
    // ponytail: the socket depth is read as mm, as typed numbers are; one typed with another unit lands off.
    const back = kind === 'switch_knob' ? parseFloat(values.socket_depth) : placedFit.reach
    const at = placedFit.end.map((n, i) => (n - back * placedFit.normal[i]).toFixed(4))
    run({ shapeKind: kind, values: { ...values, x: at[0], y: at[1], z: at[2] }, turn: { axis: placedFit.axis, angle: placedFit.angle } })
  }

  useLivePreview(JSON.stringify([kind, edits, placedFit]), !busy && hasChanges, () => submit(false))
  /** The first three sizes of a new shape stay in sight beside Create, however far the pictures scroll. */
  const main = saved ? [] : fields.filter(([key]) => key !== 'corner').slice(0, 3)
  const sizeField = ([key, label, initial]: Field, index: number) => key === 'corner'
    ? <div key={key} role="group" aria-label="Corner" className="grid grid-cols-2 gap-1">
      {['top_left', 'top_right', 'bottom_left', 'bottom_right'].map((position, i) => {
        const active = (edits[key] ?? initialText(key, initial)) === position
        return <button type="button" key={position} disabled={busy} aria-pressed={active}
          className={cx('flex items-center justify-center gap-2 rounded-md border py-2',
            active ? 'border-accent bg-accent-soft text-accent-ink' : 'border-border hover:bg-hover')}
          onClick={() => { setEdits({ ...edits, [key]: position }); onChange() }}>
          <svg aria-hidden width="16" height="16" viewBox="0 0 16 16">
            <path transform={'rotate(' + [0, 90, 270, 180][i] + ' 8 8)'} d="M2 14V2H14M5 11V9Q5 5 9 5H11"
              fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          {['Top left', 'Top right', 'Bottom left', 'Bottom right'][i]}
        </button>
      })}
    </div>
    : <label key={key} className="grid gap-1">{label}
      <input ref={key === main[0]?.[0] ? firstSize : undefined} className={inputCls} maxLength={255} value={edits[key] ?? initialText(key, initial)} required disabled={busy}
        {...(index === 0 && saved ? firstField : {})}
        onChange={(event) => { setEdits({ ...edits, [key]: event.target.value }); onChange() }} />
    </label>
  return <form aria-label={saved ? `Edit ${saved.name}` : 'Create shape'} className="grid shrink-0 gap-2 text-xs"
    onSubmit={(event) => { event.preventDefault(); submit(true) }}>
    {!saved && <div role="radiogroup" aria-label="Shape type" className="grid grid-cols-3 gap-1">
      {groups.flatMap(([group, kinds]) => [
        <p key={group} className="col-span-3 pt-1 text-[11px] font-medium text-text-3">{group}</p>,
        ...kinds.map((key) => [key, shapes[key]] as const)
      .map(([key, shape]) => {
        const on = key === kind
        return <button key={key} type="button" role="radio" aria-checked={on} data-kind={key} disabled={busy}
          onClick={() => { if (!on) { setKind(key); setEdits({}); setProfile(''); setNaming(undefined) }; setClicks(clicks + 1) }}
          className={cx('flex min-w-0 flex-col items-center gap-1 rounded-lg border px-1 pb-1.5 pt-1 text-[11px] leading-tight disabled:opacity-40',
            on ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-transparent text-text-2 hover:border-border-strong hover:bg-hover hover:text-text')}>
          <ShapeIcon kind={key} />
          <span className="line-clamp-2 w-full text-center [overflow-wrap:anywhere]">{shape.label}</span>
        </button>
      })])}
    </div>}
    {!saved && <Btn type="button" size="sm" disabled={busy} onClick={onOrganizer}><LayoutDashboard className="size-4" aria-hidden />Drawer organizer…</Btn>}
    <div className="grid gap-1">
      <span className="text-text-2">Profile</span>
      <div className="flex gap-1">
        <select aria-label="Profile" className={cx(inputCls, 'min-w-0 flex-1')} value={profile} disabled={busy}
          onChange={(event) => applyProfile(event.target.value)}>
          <option value="">{offered.length ? 'Saved settings…' : 'None saved yet'}</option>
          {offered.map((each) => <option key={each.name} value={each.name}>{each.name}</option>)}
        </select>
        <Btn type="button" size="sm" disabled={busy} onClick={() => setNaming(naming === undefined ? chosen?.name ?? '' : undefined)}>Save as…</Btn>
        {chosen && <Btn type="button" size="sm" disabled={busy} aria-label={`Delete profile ${chosen.name}`}
          onClick={() => { onDeleteProfile(chosen); setProfile('') }}>Delete</Btn>}
      </div>
      {naming !== undefined && <div className="flex gap-1">
        <input autoFocus aria-label="Profile name" className={cx(inputCls, 'min-w-0 flex-1')} maxLength={PROFILE_NAME_LENGTH}
          placeholder="Name these settings" value={naming} onChange={(event) => setNaming(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); saveProfile() }
            if (event.key === 'Escape') { event.stopPropagation(); setNaming(undefined) }
          }} />
        <Btn type="button" size="sm" variant="primary" disabled={!naming.trim()} onClick={saveProfile}>Save</Btn>
      </div>}
    </div>
    {fits && <div role="group" aria-label="Fit to a switch" className="grid gap-1.5 rounded-lg border border-border p-2">
      <span className="font-medium">Fit to a switch</span>
      {placedFit ? <>
        <p className="text-text-2">Lever {placedFit.lever.map((n) => n.toFixed(2)).join(' × ')} mm, standing {placedFit.reach.toFixed(2)} mm out.</p>
        <div className="flex items-center justify-between gap-2"><span className="text-text-2">Slides along</span>
          <Segmented label="Slides along" value={placedFit.slideOnV ? 'v' : 'u'} onChange={(side) => onSlide?.(side === 'v')} options={(() => {
            const [here, there] = [axisName(placedFit.slide), axisName(crossed(placedFit.normal, placedFit.slide))]
            const [u, v] = placedFit.slideOnV ? [there, here] : [here, there]
            return [{ value: 'u', label: u === v ? 'One side' : u }, { value: 'v', label: u === v ? 'Other side' : v }]
          })()} /></div>
        {kind === 'switch_guard' && <label className="grid gap-1">Switch travel
          <input className={inputCls} inputMode="decimal" value={travel} disabled={busy} onChange={(event) => setTravel(event.target.value)} />
        </label>}
        <Btn type="button" size="sm" disabled={busy} onClick={onClearFit}>Clear fit</Btn>
      </> : <>
        <Btn type="button" size="sm" aria-pressed={!!fitting} disabled={busy} onClick={() => onFitting?.(!fitting)}>
          {fitting ? 'Click the lever’s end in the view…' : 'Pick the lever’s end'}</Btn>
        <p className="text-text-3">On an imported switch, click the flat end of its lever: the {kind === 'switch_knob' ? 'cap' : 'guard'} is sized to it and placed on it.</p>
      </>}
    </div>}
    {kind === 'ornate_frame' && <p className="text-text-2">The lip covers 3 mm of each photo edge. The back recess leaves 0.25 mm clearance on each side.</p>}
    {kind === 'ornate_molding' && <p className="text-text-2">Spacing adjusts to fit whole repeats along the length.</p>}
    {fields.filter((field) => !main.includes(field)).map(sizeField)}
    <div className="panel-actions grid gap-2">
      {main.length > 0 && <div className="grid grid-cols-3 items-end gap-2">{main.map(sizeField)}</div>}
      <div className="flex gap-2">
        <Btn type="submit" size="sm" variant="primary" disabled={busy || !hasChanges}>{saved ? 'Apply' : 'Create'}</Btn>
        <Btn type="button" size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  </form>
}
