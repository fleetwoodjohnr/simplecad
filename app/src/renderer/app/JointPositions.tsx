import { useState } from 'react'
import { addSpot, centreSpots, copySpot, copySpots, distances, lengthMm, lineUp, mirrorSpots, placeAt, removeSpot, removeSpots, sameSpot, spaceEvenly, spaceTicked, type Origin, type Side, type Spots } from './jointSpots'
import { MAX_SPOTS, type JointNote } from '@/shared/engine-protocol'
import { Btn, inputCls } from '../ui'

const ratings = { ok: 'Fits', invalid: 'Won’t fit' } as const
const colours = { ok: 'text-text-2', thin: 'text-warn', invalid: 'text-danger' } as const

/** Whether the preview says any joint, where it now is, won't fit. */
export const anyUnfit = (note: JointNote, spots: Spots | undefined) => note.spots.some((rated, i) =>
  rated.status === 'invalid' && (!spots || (!!spots[i] && sameSpot(rated.uv, spots[i]))))

/** How the places are being worked on, shared by the panel and the numbers on the model. */
export interface Placing {
  /** Which way is left and up on the face, as it looked when the tool opened. */
  sides: [Side, Side]
  /** What the numbers count from. */
  origin: Origin
  origins: Origin[]
  onOrigin: (id: string) => void
  /** The one whose numbers show. */
  chosen: number
  onChosen: (index: number) => void
}

interface Props {
  /** The preview's rating of the joints as they are. */
  note: JointNote
  /** Where each joint is: placed by hand, or where the automatic layout put it. */
  spots: Spots
  byHand: boolean
  busy: boolean
  placing: Placing
  /** The joints placed by hand; undefined goes back to the automatic layout. */
  onChange: (spots: Spots | undefined) => void
  /** Sets how many the automatic layout makes, while it places them. */
  onCount?: (count: number) => void
  /** Holes are placed the same way: the words differ. */
  noun?: 'joint' | 'hole'
  /** Holes can be ticked, to be worked on together: the group buttons act on those ticked, or on all when none are. */
  ticked?: number[]
  onTicked?: (ticked: number[]) => void
}

/** A length typed, with a unit or without (mm): it takes effect on Enter or on leaving the field; Escape drops it. */
export function Coordinate({ label, value, disabled, onCommit, className = '' }: {
  label: string; value: number; disabled: boolean; onCommit: (value: number) => void; className?: string
}) {
  const [draft, setDraft] = useState<string>()
  const commit = () => {
    const typed = lengthMm(draft ?? '')
    if (typed !== undefined && Math.abs(typed) <= 1e6) onCommit(typed)
    setDraft(undefined)
  }
  return <input aria-label={label} title={label} className={`${inputCls} min-w-0 ${className}`} inputMode="decimal" disabled={disabled}
    value={draft ?? String(Math.round(value * 100) / 100 || 0)} onChange={(event) => setDraft(event.target.value)} onBlur={commit}
    onFocus={(event) => event.currentTarget.select()}
    onKeyDown={(event) => {
      if (event.key !== 'Enter' && (event.key !== 'Escape' || draft === undefined)) return
      // Enter would apply the tool, and Escape close it: here they finish the typing.
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Enter') commit()
      else setDraft(undefined)
    }} />
}

const words = {
  joint: { name: 'Joint', placed: 'placed automatically', reset: 'Automatic', warned: 'Thin wall', thin: 'A dot marked yellow has a thin wall around it.',
    from: 'Sizes and fits are estimates: print a test piece first.' },
  // A hole's warning may be a thin wall or breaking the edge: the words above the list say which.
  hole: { name: 'Hole', placed: 'in the middle of the face', reset: 'Centre', warned: 'Warning', thin: 'A dot marked yellow leaves a thin wall.',
    from: '' }
} as const

/** The joints' (or holes') places on the face: how many, and the chosen one's distances; more ways to lay them out
 * are folded away. The same places are dragged, and the same numbers typed, on the model. */
export function JointPositions({ note, spots, byHand, busy, placing, onChange, onCount, noun = 'joint', ticked = [], onTicked }: Props) {
  const say = words[noun]
  const { sides, origin, origins } = placing
  // A rating belongs to a spot only while the preview is of that spot where it now is.
  const rated = spots.map((spot, i) => {
    const found = note.spots[i]
    return found && sameSpot(found.uv, spot) ? found : undefined
  })
  const worst = rated.find((spot) => spot?.status === 'invalid') ?? rated.find((spot) => spot?.status === 'thin')
  const at = Math.min(placing.chosen, spots.length - 1)
  // A change in how many there are leaves the ticks pointing at the wrong holes.
  const change = (next: Spots | undefined) => {
    if (next?.length !== spots.length) onTicked?.([])
    if (next && next.length > spots.length) placing.onChosen(next.length - 1)
    onChange(next)
  }
  const button = (label: string, run: () => Spots | undefined, off = false) =>
    <Btn type="button" size="sm" disabled={busy || off} onClick={() => change(run())}>{label}</Btn>
  const some = ticked.filter((i) => i < spots.length)
  const acting = some.length || spots.length
  const count = (next: number) => onCount ? onCount(next) : change(next > spots.length ? addSpot(spots, note) : removeSpot(spots, spots.length - 1))
  const status = rated[at]?.status
  return (
    <div className="grid gap-1.5" role="group" aria-label={`${say.name} positions`}>
      <div role="status" aria-label={`${say.name} ratings`} className="text-text-2">
        {spots.length === 1 ? `1 ${noun}` : `${spots.length} ${noun}s`}, {byHand ? 'placed by you' : say.placed}. Drag a dot to move one; hold Shift to stop it snapping.
        {worst && <span className={`block ${colours[worst.status]}`}>{worst.why || say.thin}</span>}
      </div>
      <div className="flex items-center gap-1.5">
        <span className="min-w-0 flex-1">How many</span>
        <Btn type="button" size="sm" aria-label={`One ${noun} fewer`} disabled={busy || spots.length <= 1} onClick={() => count(spots.length - 1)}>−</Btn>
        <output aria-label="How many" className="min-w-6 text-center tabular-nums">{spots.length}</output>
        <Btn type="button" size="sm" aria-label={`One ${noun} more`} disabled={busy || spots.length >= MAX_SPOTS} onClick={() => count(spots.length + 1)}>+</Btn>
      </div>
      {spots.length > 1 && <ol aria-label={`${say.name}s`} className="flex flex-wrap gap-1">
        {spots.map((_, i) => <li key={i} className={`flex items-center gap-1 rounded-md border px-1 ${i === at ? 'border-accent bg-accent-soft' : 'border-border'}`}>
          <button type="button" aria-label={`${say.name} ${i + 1}`} aria-pressed={i === at} disabled={busy} onClick={() => placing.onChosen(i)}
            className={`min-w-5 py-0.5 tabular-nums ${rated[i] && rated[i].status !== 'ok' ? colours[rated[i].status] : ''}`}>{i + 1}</button>
          {onTicked && <input type="checkbox" aria-label={`Select ${noun} ${i + 1}`} checked={some.includes(i)} disabled={busy}
            onChange={(event) => onTicked(event.target.checked ? [...some, i].sort((a, b) => a - b) : some.filter((k) => k !== i))} />}
        </li>)}
      </ol>}
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1">{say.name} {at + 1} · <span className={colours[status ?? 'ok']}>{!status ? 'Checking…' : status === 'thin' ? say.warned : ratings[status]}</span></span>
        <Btn type="button" size="sm" disabled={busy || spots.length >= MAX_SPOTS} aria-label={`Copy ${noun} ${at + 1}`}
          onClick={() => change(copySpot(spots, at, note))}>Copy</Btn>
        <Btn type="button" size="sm" disabled={busy || spots.length <= 1} aria-label={`Remove ${noun} ${at + 1}`}
          onClick={() => change(removeSpot(spots, at))}>Remove</Btn>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {origin.words.map((word, which) => <label key={word} className="grid min-w-0 gap-0.5 text-text-2">{word[0].toUpperCase() + word.slice(1)}
          <Coordinate label={`${say.name} ${at + 1} ${word} (mm)`} value={distances(spots[at], origin, sides)[which]} disabled={busy}
            onCommit={(typed) => change(spots.map((spot, k) => k === at ? placeAt(spot, which as 0 | 1, typed, origin, sides) : spot))} />
        </label>)}
      </div>
      <details>
        <summary className="cursor-pointer">Lay out</summary>
        <label className="mt-1 grid gap-1">Measure from
          <select className={inputCls} value={origin.id} onChange={(event) => placing.onOrigin(event.target.value)}>
            {origins.map((each) => <option key={each.id} value={each.id}>{each.label}</option>)}
          </select>
        </label>
        <div className="mt-1 flex flex-wrap gap-1">
          {button('Mirror left–right', () => mirrorSpots(spots, sides[0].axis, note))}
          {button('Mirror up–down', () => mirrorSpots(spots, sides[1].axis, note))}
          {noun === 'hole' ? <>
            {button('Space evenly', () => spaceTicked(spots, some), acting < 3)}
            {button('Centre', () => centreSpots(spots, some, note))}
            {button('Line up in a row', () => lineUp(spots, some, sides[1].axis), acting < 2)}
            {button('Line up in a column', () => lineUp(spots, some, sides[0].axis), acting < 2)}
            {some.length > 0 && button('Copy selected', () => copySpots(spots, some, note), spots.length + some.length > MAX_SPOTS)}
            {some.length > 0 && button('Remove selected', () => removeSpots(spots, some), some.length >= spots.length)}
          </> : <>
            {button('Space evenly', () => spaceEvenly(spots), spots.length < 3)}
            {button(say.reset, () => undefined, !byHand)}
          </>}
        </div>
        {noun === 'hole' && <p className="mt-1 text-text-2" title="Space evenly, Centre and Line up act on the ticked holes, and dragging a ticked dot moves them all. Ctrl or Cmd with a click on a dot ticks it.">
          Tick holes to work on some. {some.length ? `${some.length} selected.` : 'None selected: they act on all.'}
        </p>}
        {say.from && <p className="mt-1 text-text-2">{say.from}</p>}
      </details>
    </div>
  )
}
