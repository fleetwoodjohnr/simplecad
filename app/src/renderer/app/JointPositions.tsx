import { useState } from 'react'
import { addSpot, centreSpots, copySpot, copySpots, lineUp, middleOf, mirrorSpots, removeSpot, removeSpots, sameSpot, spaceEvenly, spaceTicked, type FaceTarget, type Spots } from './jointSpots'
import { kindLabel } from '../viewport/snapping'
import { MAX_SPOTS, type JointNote } from '@/shared/engine-protocol'
import { Btn, inputCls } from '../ui'

const ratings = { ok: 'Fits', invalid: 'Won’t fit' } as const
const colours = { ok: 'text-text-2', thin: 'text-warn', invalid: 'text-danger' } as const

/** Whether the preview says any joint, where it now is, won't fit. */
export const anyUnfit = (note: JointNote, spots: Spots | undefined) => note.spots.some((rated, i) =>
  rated.status === 'invalid' && (!spots || (!!spots[i] && sameSpot(rated.uv, spots[i]))))

interface Props {
  /** The preview's rating of the joints as they are. */
  note: JointNote
  /** Where each joint is: placed by hand, or where the automatic layout put it. */
  spots: Spots
  byHand: boolean
  busy: boolean
  /** The joints placed by hand; undefined goes back to the automatic layout. */
  onChange: (spots: Spots | undefined) => void
  /** Holes are placed the same way: the words differ, and their numbers can be measured from elsewhere. */
  noun?: 'joint' | 'hole'
  /** The parts' named points on the face. */
  targets?: FaceTarget[]
  /** Holes can be ticked, to be worked on together: the group buttons act on those ticked, or on all when none are. */
  ticked?: number[]
  onTicked?: (ticked: number[]) => void
}

/** The most points the "Measure from" list names. */
const MOST_ORIGINS = 60
const tidy = (value: number) => Math.round(value * 100) / 100 || 0

/** One of a joint's two numbers, typed: it takes effect on Enter or on leaving the field; Escape drops the typing. */
function Coordinate({ label, value, disabled, onCommit }: { label: string; value: number; disabled: boolean; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<string>()
  const commit = () => {
    const typed = Number(draft)
    if (draft?.trim() && Number.isFinite(typed) && Math.abs(typed) <= 1e6) onCommit(typed)
    setDraft(undefined)
  }
  return <input aria-label={label} className={`${inputCls} min-w-0`} inputMode="decimal" disabled={disabled}
    value={draft ?? String(Math.round(value * 100) / 100)} onChange={(event) => setDraft(event.target.value)} onBlur={commit}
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

/** The joints' (or holes') places on the face: dragged as dots on the model, typed, or added, copied, mirrored and
 * spaced here. */
export function JointPositions({ note, spots, byHand, busy, onChange, noun = 'joint', targets = [], ticked = [], onTicked }: Props) {
  const say = words[noun]
  const [chosen, setChosen] = useState('middle')
  // A rating belongs to a spot only while the preview is of that spot where it now is.
  const rated = spots.map((spot, i) => {
    const found = note.spots[i]
    return found && sameSpot(found.uv, spot) ? found : undefined
  })
  const worst = rated.find((spot) => spot?.status === 'invalid') ?? rated.find((spot) => spot?.status === 'thin')
  const middle = middleOf(note)
  // Where the shown and typed numbers count from. The saved places don't change with it.
  const origins = [
    { id: 'middle', label: noun === 'hole' ? 'The middle of the face' : 'The middle of where the parts meet', at: middle },
    ...(noun !== 'hole' ? [] : [
      // On a rectangle these are the distances from two of its edges.
      { id: 'sides', label: 'The face’s lower sides', at: [note.extent[0], note.extent[1]] as [number, number] },
      ...targets.slice(0, MOST_ORIGINS).map(({ kind, uv }) => {
        const name = kindLabel[kind]
        return { id: uv.join(), at: uv,
          label: `${name[0].toUpperCase()}${name.slice(1)} at U ${tidy(uv[0] - middle[0])}, V ${tidy(uv[1] - middle[1])}` }
      })
    ])
  ]
  const origin = origins.find((each) => each.id === chosen) ?? origins[0]
  const named = `${origin.label[0].toLowerCase()}${origin.label.slice(1)}`
  const from = `U and V are in mm from ${origin.id === 'middle' || origin.id === 'sides' ? named : `the ${named}`}.`
  // A change in how many there are leaves the ticks pointing at the wrong holes.
  const change = (next: Spots | undefined) => {
    if (next?.length !== spots.length) onTicked?.([])
    onChange(next)
  }
  const button = (label: string, run: () => Spots | undefined, off = false) =>
    <Btn type="button" size="sm" disabled={busy || off} onClick={() => change(run())}>{label}</Btn>
  const some = ticked.filter((i) => i < spots.length)
  const acting = some.length || spots.length
  return (
    <div className="grid gap-1" role="group" aria-label={`${say.name} positions`}>
      <div role="status" aria-label={`${say.name} ratings`} className="text-text-2">
        {spots.length === 1 ? `1 ${noun}` : `${spots.length} ${noun}s`}, {byHand ? 'placed by you' : say.placed}. Drag a dot to move one; hold Shift to stop it snapping.
        {worst && <span className={`block ${colours[worst.status]}`}>{worst.why || say.thin}</span>}
      </div>
      <details>
        <summary className="cursor-pointer">Positions</summary>
        {noun === 'hole' && <label className="mt-1 grid gap-1">Measure from
          <select className={inputCls} value={origin.id} onChange={(event) => setChosen(event.target.value)}>
            {origins.map((each) => <option key={each.id} value={each.id}>{each.label}</option>)}
          </select>
        </label>}
        <ol className="mt-1 grid gap-1">
          {spots.map((spot, i) => <li key={i} className="grid gap-1">
            <div className="flex items-center gap-1">
              <span className="min-w-0 flex-1">{say.name} {i + 1} · <span className={colours[rated[i]?.status ?? 'ok']}>{!rated[i] ? 'Checking…' : rated[i].status === 'thin' ? say.warned : ratings[rated[i].status]}</span></span>
              {onTicked && <input type="checkbox" aria-label={`Select ${noun} ${i + 1}`} checked={some.includes(i)} disabled={busy}
                onChange={(event) => onTicked(event.target.checked ? [...some, i].sort((a, b) => a - b) : some.filter((k) => k !== i))} />}
              <Btn type="button" size="sm" disabled={busy || spots.length >= MAX_SPOTS} aria-label={`Copy ${noun} ${i + 1}`}
                onClick={() => change(copySpot(spots, i, note))}>Copy</Btn>
              <Btn type="button" size="sm" disabled={busy || spots.length <= 1} aria-label={`Remove ${noun} ${i + 1}`}
                onClick={() => change(removeSpot(spots, i))}>Remove</Btn>
            </div>
            <div className="grid grid-cols-[auto_1fr_auto_1fr] items-center gap-1">
              {(['U', 'V'] as const).flatMap((name, axis) => [
                <span key={`${name}-name`} className="text-text-2">{name}</span>,
                <Coordinate key={name} label={`${say.name} ${i + 1} ${name} (mm)`} value={spot[axis] - origin.at[axis]} disabled={busy}
                  onCommit={(typed) => {
                    const value = Math.round((typed + origin.at[axis]) * 1000) / 1000
                    change(spots.map((each, k) => k !== i ? each : (axis ? [each[0], value] : [value, each[1]])))
                  }} />
              ])}
            </div>
          </li>)}
        </ol>
        <div className="mt-1 flex flex-wrap gap-1">
          {button('Add', () => addSpot(spots, note), spots.length >= MAX_SPOTS)}
          {button('Mirror U', () => mirrorSpots(spots, 0, note))}
          {button('Mirror V', () => mirrorSpots(spots, 1, note))}
          {noun === 'hole' ? <>
            {button('Space evenly', () => spaceTicked(spots, some), acting < 3)}
            {button('Centre', () => centreSpots(spots, some, note))}
            {button('Line up U', () => lineUp(spots, some, 0), acting < 2)}
            {button('Line up V', () => lineUp(spots, some, 1), acting < 2)}
            {some.length > 0 && button('Copy selected', () => copySpots(spots, some, note), spots.length + some.length > MAX_SPOTS)}
            {some.length > 0 && button('Remove selected', () => removeSpots(spots, some), some.length >= spots.length)}
          </> : <>
            {button('Space evenly', () => spaceEvenly(spots), spots.length < 3)}
            {button(say.reset, () => undefined, !byHand)}
          </>}
        </div>
        {noun === 'hole' && <p className="mt-1 text-text-2">
          Tick holes to work on some of them: Space evenly, Centre and Line up then act on those, and dragging a ticked dot
          moves them all together. Ctrl or Cmd with a click on a dot ticks it. {some.length ? `${some.length} selected.` : 'None selected: they act on all.'}
        </p>}
        <p className="mt-1 text-text-2">{from} {say.from}</p>
      </details>
    </div>
  )
}
