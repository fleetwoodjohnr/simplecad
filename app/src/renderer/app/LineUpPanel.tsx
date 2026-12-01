// Align: line the chosen parts up, or space them out. Pointing at a button previews it; a click applies it.
import { useState } from 'react'
import type { LineUpEdit, LineUpOp, LineUpReference } from '@/shared/engine-protocol'
import { Btn, inputCls, Segmented } from '../ui'

/** Each axis with its three sides, named as faces are. */
const AXES: { axis: 0 | 1 | 2; name: string; sides: [string, string, string] }[] = [
  { axis: 0, name: 'X', sides: ['Left', 'Centre', 'Right'] },
  { axis: 1, name: 'Y', sides: ['Front', 'Centre', 'Back'] },
  { axis: 2, name: 'Z', sides: ['Bottom', 'Centre', 'Top'] }
]
const SIDES = ['min', 'centre', 'max'] as const

const listed = (names: string[]) => names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

export function LineUpPanel({ items, names, moved, orderKnown, busy, onPreview, onApply, onStack, onClose }: {
  /** The parts to line up, in the order chosen; a group is one item. */
  items: number[][]
  /** Each item's name. */
  names: string[]
  /** The parts the shown preview moves. */
  moved?: number[]
  /** The parts were chosen one by one, so there is a first and a last. */
  orderKnown: boolean
  busy: boolean
  /** Undefined takes the preview down. */
  onPreview: (edit?: LineUpEdit) => void
  onApply: (edit: LineUpEdit) => void
  onStack: () => void
  onClose: () => void
}) {
  const [reference, setReference] = useState<LineUpReference>('all')
  const [gap, setGap] = useState('')
  const chosen: LineUpReference = orderKnown ? reference : 'all'
  const fixed = gap.trim() === '' ? undefined : Number(gap)
  const enough = items.length >= 2
  const edit = (ops: LineUpOp[]): LineUpEdit => ({ lineUp: { items, ops, reference: chosen, ...(fixed === undefined ? {} : { gap: fixed }) } })
  const button = (label: string, text: string, ops: LineUpOp[], unavailable?: string) => (
    <button key={label} type="button" aria-label={label} title={unavailable ?? label} disabled={busy || !enough || !!unavailable}
      className="h-7 rounded-md border border-border bg-panel px-1.5 text-[12px] font-medium hover:bg-hover disabled:opacity-40"
      onMouseEnter={() => onPreview(edit(ops))} onFocus={() => onPreview(edit(ops))}
      onMouseLeave={() => onPreview()} onBlur={() => onPreview()} onClick={() => onApply(edit(ops))}>{text}</button>
  )
  const staying = moved ? names.filter((_, i) => !items[i].some((body) => moved.includes(body))) : []
  const moving = moved ? names.filter((_, i) => items[i].some((body) => moved.includes(body))) : []
  const spacing = fixed !== undefined && !Number.isFinite(fixed) ? 'Enter the gap in millimetres'
    : fixed === undefined && items.length < 3 ? 'Even gaps need three parts or groups; for two, set a gap' : undefined
  return (
    <section aria-label="Align" className="grid shrink-0 gap-2 text-xs">
      <p role="status" aria-label="What moves" className="break-words">{!enough ? 'Choose two or more parts (Ctrl-click for more).'
        : !moved ? `Lining up ${listed(names)}.`
        : !moving.length ? 'Already lined up.'
        : `Moves ${listed(moving)}${staying.length ? `; ${listed(staying)} ${staying.length > 1 ? 'stay' : 'stays'} put` : ''}.`}</p>
      {orderKnown && <div className="grid gap-1">Line up with
        <Segmented label="Line up with" value={chosen} onChange={setReference} options={[
          { value: 'all', label: 'All', title: 'The outermost side, or the middle, of all of them' },
          { value: 'first', label: 'First chosen', title: `${names[0] ?? 'The first chosen'} stays put` },
          { value: 'last', label: 'Last chosen', title: `${names.at(-1) ?? 'The last chosen'} stays put` }]} />
      </div>}
      {AXES.map(({ axis, name, sides }) => <div key={axis} className="grid grid-cols-[1rem_1fr_1fr_1fr] items-center gap-1">
        <span className="font-semibold">{name}</span>
        {sides.map((side, i) => button(side === 'Centre' ? `Centre in ${name}` : side, side, [{ axis, side: SIDES[i] }]))}
      </div>)}
      {button('Centres on all three', 'Centres on all three', AXES.map(({ axis }) => ({ axis, side: 'centre' })))}
      <div className="grid gap-1">Space out
        <div className="grid grid-cols-3 gap-1">
          {AXES.map(({ axis, name }) => button(`Space along ${name}`, `Along ${name}`, [{ axis, side: 'spread' }], spacing))}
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
