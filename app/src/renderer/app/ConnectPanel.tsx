// Connect (brief §6): the joints, each by name with a drawing and a line on what it is. Choosing one opens its tool
// with the faces already found where they can be told.
import fits from '../../../../data/fits.json'
import type { ClipJointEdit, HINGE_TYPES } from '@/shared/engine-protocol'
import { Btn } from '../ui'

type ClipInputs = ClipJointEdit['clipJoint']['inputs']
/** A fit's settings, with its shipped clearance until the printer's calibration is read. */
const fit = (name: 'snug' | 'press' | 'sliding') => ({ clearance_preset: name, clearance: String(fits.fits[name].clearance) })
export type Joint = { id: string; name: string; about: string; draw: [string, string] } & (
  { tool: 'clip'; inputs: Partial<ClipInputs> } | { tool: 'hinge'; type: typeof HINGE_TYPES[number] } | { tool: 'thread' })

/** Each drawing is a cross-section in a 40 × 28 box: the first part's path, then the second's. */
export const JOINTS: { group: string; joints: Joint[] }[] = [
  { group: 'Clips', joints: [
    { id: 'snap', name: 'Snap tab', about: 'A springy (cantilever) tab on one part clicks into the other', tool: 'clip',
      inputs: { style: 'snap_tab', retention: 'standard' }, draw: ['M2 2h36v10H23v8l3 2-3 3h-6l-3-3 3-2v-8H2z', 'M2 13h14v6l-4 3 4 5H2zM24 13h14v14H24l4-5-4-3z'] },
    { id: 'retaining', name: 'Retaining clip', about: 'A snap tab with a steep catch, hard to pull off', tool: 'clip',
      inputs: { style: 'snap_tab', retention: 'firm', removal_angle: '60' }, draw: ['M2 2h36v10H23v7h4v5h-10v-5h0v-7H2z', 'M2 13h14v6h-4v8H2zM24 13h14v14H28v-8h-4z'] },
    { id: 'tab_slot', name: 'Tab & slot', about: 'A key in a slot, held by a small bump; it also interlocks them', tool: 'clip',
      inputs: { style: 'tab_slot' }, draw: ['M2 2h36v10H24v12h-8V12H2z', 'M2 13h13v12h10V13h13v14H2z'] },
    { id: 'hook', name: 'Hook & slot', about: 'Hooks drop into slots, then slide to lock under a ledge', tool: 'clip',
      inputs: { style: 'hook', turn: '0' }, draw: ['M2 2h36v10H24v7h5v5H18V12H2z', 'M2 13h15v12h13v-7h-5v-5h13v14H2z'] },
    { id: 'connector', name: 'Printed connector', about: 'Separate printed clips in a pocket in each part', tool: 'clip',
      inputs: { style: 'connector' }, draw: ['M17 6h6v16h-6zM14 8h12v3H14zM14 17h12v3H14z', 'M2 2h36v11H27v-7H13v7H2zM2 15h11v7h14v-7h11v11H2z'] }
  ] },
  { group: 'Pegs', joints: [
    { id: 'peg', name: 'Peg & hole', about: 'Round pegs on one part drop into holes in the other', tool: 'clip',
      inputs: { style: 'peg', ...fit('snug') }, draw: ['M2 2h36v10H23v11l-2 2h-2l-2-2V12H2z', 'M2 13h14v14h8V13h14v14H2z'] },
    { id: 'press_peg', name: 'Press-fit peg', about: 'A peg a little bigger than its hole, pushed in to stay', tool: 'clip',
      inputs: { style: 'peg', ...fit('press') }, draw: ['M2 2h36v10H24v11l-2 2h-4l-2-2V12H2z', 'M2 13h14v14h8V13h14v14H2z'] }
  ] },
  { group: 'Sliding', joints: [
    { id: 'dovetail', name: 'Dovetail', about: 'A flared rail slides into a matching channel', tool: 'clip',
      inputs: { style: 'dovetail', ...fit('sliding') }, draw: ['M2 2h36v10H23l5 9H12l5-9H2z', 'M2 13h14l-6 10h20l-6-10h14v14H2z'] },
    { id: 't_rail', name: 'T-rail', about: 'A T-shaped rail, held every way but along it', tool: 'clip',
      inputs: { style: 't_rail', ...fit('sliding') }, draw: ['M2 2h36v10H23v6h6v5H11v-5h6v-6H2z', 'M2 13h14v4h-6v7h20v-7h-6v-4h14v14H2z'] },
    { id: 'tongue_groove', name: 'Tongue & groove', about: 'A straight tongue in a groove, to line parts up', tool: 'clip',
      inputs: { style: 'tongue_groove', ...fit('sliding') }, draw: ['M2 2h36v10H24v9h-8v-9H2z', 'M2 13h13v9h10v-9h13v14H2z'] }
  ] },
  { group: 'Hinges', joints: [
    { id: 'pin', name: 'Pin joint', about: 'Knuckles on both parts around a separate printed pin', tool: 'hinge', type: 'pin',
      draw: ['M2 11h13a5 5 0 1 1 0 6H2z', 'M38 11H25a5 5 0 1 0 0 6h13z'] },
    { id: 'knuckle', name: 'Print-in-place hinge', about: 'Turns as printed; its pin is part of one side', tool: 'hinge', type: 'knuckle',
      draw: ['M2 11h14a6 6 0 1 1 0 6H2zM20 12a2 2 0 1 0 .01 0z', 'M38 11H28v6h10z'] },
    { id: 'snap_hinge', name: 'Snap-on hinge', about: 'One side snaps over the other’s pin', tool: 'hinge', type: 'snap',
      draw: ['M2 11h14a5 5 0 1 1 0 6H2z', 'M38 11H27c-2-6-12-5-13 0l4 1c1-3 6-3 7 1v2c-1 4-6 4-7 1l-4 1c1 5 11 6 13 0h11z'] },
    { id: 'living', name: 'Living hinge', about: 'One thin strip that bends', tool: 'hinge', type: 'living',
      draw: ['M2 6h14v12H2z', 'M24 6h14v12H24zM16 16h8v2h-8z'] }
  ] },
  { group: 'Fasteners', joints: [
    { id: 'screw', name: 'Screws', about: 'Screwed through the first part into pilot holes in the second', tool: 'clip',
      inputs: { style: 'screw', screw: 'M3', screw_length: '0', counterbore: true },
      draw: ['M2 2h36v10H22v13h-4V12H2zM14 2h12v4H14z', 'M2 13h15v14h6V13h15v14H2z'] }
  ] },
  { group: 'Threads', joints: [
    { id: 'thread', name: 'Threaded', about: 'A matched thread on a shaft and its hole', tool: 'thread',
      draw: ['M15 2h10v6l3 2-3 2 3 2-3 2 3 2-3 2v4H15v-4l-3-2 3-2-3-2 3-2-3-2 3-2z', 'M2 6h9l-3 4 3 2-3 2 3 2-3 2 3 4H2zM38 6h-9l3 4-3 2 3 2-3 2 3 2-3 4h9z'] }
  ] }
]

export function ConnectPanel({ names, busy, onChoose, onCancel }: {
  /** The two parts, the one that carries the male side first; fewer while they are being clicked. */
  names: string[]
  busy: boolean
  onChoose: (joint: Joint) => void
  onCancel: () => void
}) {
  return (
    <section aria-label="Connect" className="grid shrink-0 gap-2 text-xs">
      <p role="status" aria-label="What connects" className="break-words">{names.length < 2
        ? <>{names.length ? <>Connect <b>{names[0]}</b> to… click</> : 'Click the part with the peg or tab, then'} the part it joins.</>
        : <>Connect <b>{names[0]}</b> to <b>{names[1]}</b>. Choose a joint.</>}</p>
      {names.length === 2 && JOINTS.map(({ group, joints }) => <div key={group} role="group" aria-label={group} className="grid gap-1">
        <div className="font-semibold">{group}</div>
        {joints.map((joint) => <button key={joint.id} type="button" disabled={busy} onClick={() => onChoose(joint)} aria-label={joint.name} aria-describedby={`joint-${joint.id}`}
          className="grid grid-cols-[2.75rem_1fr] items-center gap-2 rounded-lg border border-border bg-panel p-1.5 text-left hover:bg-hover disabled:opacity-40">
          <svg viewBox="0 0 40 28" aria-hidden="true" className="h-7 w-10"><path d={joint.draw[0]} className="fill-accent" /><path d={joint.draw[1]} className="fill-text-3" /></svg>
          <span className="min-w-0"><span className="block font-medium">{joint.name}</span>
            <span id={`joint-${joint.id}`} className="block text-text-2">{joint.about}</span></span>
        </button>)}
      </div>)}
      <p className="text-text-2">These are shapes with the clearance set; test a print before relying on one.</p>
      <div className="panel-actions flex gap-2">
        <Btn size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </section>
  )
}
