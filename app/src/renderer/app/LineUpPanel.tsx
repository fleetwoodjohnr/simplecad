// Align: line the chosen parts up, or space them out. It opens showing the smallest move that lines them up, which Enter
// makes; pointing at another button previews that, and a click applies it.
import { useEffect, useRef, useState } from 'react'
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal,
  AlignStartVertical, AlignVerticalDistributeCenter, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart,
  AlignVerticalSpaceAround, Crosshair, X, type LucideIcon
} from 'lucide-react'
import type { DisplayShape, LineUpEdit, LineUpOp, LineUpReference } from '@/shared/engine-protocol'
import { smallestLineUp, type Box } from '@/shared/lineUp'
import { Btn, IconBtn, inputCls, Segmented } from '../ui'
import type { Joint } from './ConnectPanel'
import { JoinRow, joinsFor } from './JoinRow'

/** Each axis with its three sides, named as faces are, and a picture of each and of spacing along it. The axis colours
 * are the move arrows'. */
const AXES: { axis: 0 | 1 | 2; name: string; colour: string; sides: [string, string, string]; pictures: [LucideIcon, LucideIcon, LucideIcon]; spread: LucideIcon }[] = [
  { axis: 0, name: 'X', colour: 'text-[#e5484d]', sides: ['Left', 'Centre', 'Right'], pictures: [AlignStartVertical, AlignCenterVertical, AlignEndVertical], spread: AlignHorizontalSpaceAround },
  { axis: 1, name: 'Y', colour: 'text-[#30a46c]', sides: ['Front', 'Centre', 'Back'], pictures: [AlignVerticalJustifyEnd, AlignVerticalJustifyCenter, AlignVerticalJustifyStart], spread: AlignVerticalSpaceAround },
  { axis: 2, name: 'Z', colour: 'text-[#3e63dd]', sides: ['Bottom', 'Centre', 'Top'], pictures: [AlignEndHorizontal, AlignCenterHorizontal, AlignStartHorizontal], spread: AlignVerticalDistributeCenter }
]
const SIDES = ['min', 'centre', 'max'] as const

const listed = (names: string[]) => names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

export function LineUpPanel({ items, boxes, names, moved, meets, refused, orderKnown, busy, onPreview, onApply, onRemove, onStack, onClose }: {
  /** The parts to line up, in the order chosen; a group is one item. */
  items: number[][]
  /** Each item's exact box, once read. */
  boxes?: Box[]
  /** Each item's name. */
  names: string[]
  /** The parts the shown preview moves. */
  moved?: number[]
  /** Two parts that touch in the shown preview, so a joint can be made there. */
  meets?: DisplayShape['meets']
  /** Why the joint shown can't be made there. */
  refused?: string
  /** The parts were chosen one by one, so there is a first and a last. */
  orderKnown: boolean
  busy: boolean
  /** Undefined takes the preview down; `joint` is made where the parts then meet. */
  onPreview: (edit?: LineUpEdit, joint?: Joint) => void
  onApply: (edit: LineUpEdit, joint?: Joint) => void
  /** Leaves item `index` out, as clicking it again does. */
  onRemove: (index: number) => void
  onStack: () => void
  onClose: () => void
}) {
  const [reference, setReference] = useState<LineUpReference>('all')
  const [gap, setGap] = useState('')
  const chosen: LineUpReference = orderKnown ? reference : 'all'
  const fixed = gap.trim() === '' ? undefined : Number(gap)
  const enough = items.length >= 2
  const edit = (ops: LineUpOp[]): LineUpEdit => ({ lineUp: { items, ops, reference: chosen, ...(fixed === undefined ? {} : { gap: fixed }) } })
  const pointed = useRef<string>(undefined)
  const smallest = boxes?.length === items.length && enough ? smallestLineUp(boxes, chosen) : undefined
  const [joint, setJoint] = useState<Joint>()
  const suggestion = useRef<HTMLFormElement>(null)
  const suggested = smallest && AXES[smallest.op.axis]
  const said = suggested && (smallest.op.side === 'centre' ? `Centres in ${suggested.name}` : `${suggested.sides[SIDES.indexOf(smallest.op.side as 'min')]} sides`)
  /** What shows while nothing is pointed at: the smallest move, with the joint chosen for it. */
  const rest = (shown = joint) => { if (smallest) onPreview(edit([smallest.op]), shown); else onPreview() }
  useEffect(() => { if (!pointed.current && !busy) rest() }, [JSON.stringify([smallest?.op, items, chosen]), busy])
  /** A picture over its caption; `label` names it for tooltips and screen readers. */
  const button = (label: string, text: string, Picture: LucideIcon, ops: LineUpOp[], unavailable?: string) => (
    <button key={label} type="button" aria-label={label} title={unavailable ?? label} disabled={busy || !enough || !!unavailable}
      className="flex h-11 flex-col items-center justify-center gap-0.5 rounded-md border border-border bg-panel px-1 text-[11px] font-medium text-text-2 hover:border-accent hover:bg-accent-soft hover:text-accent-ink disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-panel"
      // On a move, not on entering: the panel can open under a resting pointer, which previews nothing.
      onMouseMove={() => { if (pointed.current !== label) { pointed.current = label; onPreview(edit(ops)) } }} onFocus={() => onPreview(edit(ops))}
      onMouseLeave={() => { pointed.current = undefined; rest() }} onBlur={() => rest()}
      // Once it is made, the next suggestion shows, though the pointer is still here.
      onClick={() => { pointed.current = undefined; onApply(edit(ops)) }}>
      <Picture className="size-5" strokeWidth={1.75} aria-hidden />{text}</button>
  )
  const staying = moved ? names.filter((_, i) => !items[i].some((body) => moved.includes(body))) : []
  const moving = moved ? names.filter((_, i) => items[i].some((body) => moved.includes(body))) : []
  const spacing = fixed !== undefined && !Number.isFinite(fixed) ? 'Enter the gap in millimetres'
    : fixed === undefined && items.length < 3 ? 'Even gaps need three parts or groups; for two, set a gap' : undefined
  return (
    <section aria-label="Align" className="grid shrink-0 gap-2 text-xs">
      <p role="status" aria-label="What moves" className="break-words">{!enough ? 'Click two or more parts to line up.'
        : !moved ? `Lining up ${listed(names)}.`
        : !moving.length ? 'Already lined up.'
        : `Moves ${listed(moving)}${staying.length ? `; ${listed(staying)} ${staying.length > 1 ? 'stay' : 'stays'} put` : ''}.`}</p>
      {items.length > 0 && <ul aria-label="Chosen parts" className="flex flex-wrap gap-1">
        {names.map((name, index) => <li key={`${index}-${name}`} className="flex items-center gap-0.5 rounded-md bg-hover py-0.5 pl-2 pr-0.5">
          {name}<IconBtn label={`Leave ${name} out`} size="sm" disabled={busy} onClick={() => onRemove(index)}><X className="size-3" /></IconBtn>
        </li>)}
      </ul>}
      <p className="text-text-2">Click a part to add it, or again to leave it out.</p>
      {smallest && <form ref={suggestion} aria-label="Suggested alignment" className="flex items-center gap-2 rounded-lg bg-accent-soft px-2 py-1.5 text-accent-ink"
        onSubmit={(event) => { event.preventDefault(); if (!busy) onApply(edit([smallest.op]), joint) }}>
        <span className="min-w-0 flex-1 font-semibold">{said}</span>
        <Btn type="submit" size="sm" variant="primary" disabled={busy || !!(joint && refused)}>Line up</Btn>
      </form>}
      {smallest && meets && <JoinRow joints={joinsFor(meets.round)} chosen={joint?.id} refused={refused} busy={busy}
        onPoint={(shown) => rest(shown ?? joint)} onChoose={(next) => { setJoint(next); rest(next) }}
        onEnter={() => suggestion.current?.requestSubmit()} />}
      {orderKnown && <div className="grid gap-1">Line up with
        <Segmented label="Line up with" value={chosen} onChange={setReference} options={[
          { value: 'all', label: 'All', title: 'The outermost side, or the middle, of all of them' },
          { value: 'first', label: 'First chosen', title: `${names[0] ?? 'The first chosen'} stays put` },
          { value: 'last', label: 'Last chosen', title: `${names.at(-1) ?? 'The last chosen'} stays put` }]} />
      </div>}
      <div className="grid grid-cols-[1rem_1fr_1fr_1fr] items-center gap-1">
        {AXES.map(({ axis, name, colour, sides, pictures }) => [
          <span key={name} className={`font-semibold ${colour}`}>{name}</span>,
          ...sides.map((side, i) => button(side === 'Centre' ? `Centre in ${name}` : side, side, pictures[i], [{ axis, side: SIDES[i] }]))
        ])}
      </div>
      {button('Centres on all three', 'Centres on all three', Crosshair, AXES.map(({ axis }) => ({ axis, side: 'centre' })))}
      <div className="grid gap-1"><span className="font-semibold">Space out</span>
        <div className="grid grid-cols-3 gap-1">
          {AXES.map(({ axis, name, spread }) => button(`Space along ${name}`, `Along ${name}`, spread, [{ axis, side: 'spread' }], spacing))}
        </div>
        <label className="grid gap-1">Gap (mm)
          <input type="number" step="any" className={`${inputCls} w-full`} placeholder="Even, between the outer two" value={gap}
            onChange={(e) => setGap(e.target.value)} />
        </label>
      </div>
      <p className="text-text-2">To put a face against another, use <button type="button" className="underline" disabled={busy} onClick={onStack}>Stack & Place</button>.</p>
      <div className="panel-actions flex gap-2">
        <Btn size="sm" disabled={busy} onClick={onClose}>Close</Btn>
      </div>
    </section>
  )
}
