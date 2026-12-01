import { useState } from 'react'
import { addSpot, copySpot, middleOf, mirrorSpots, removeSpot, sameSpot, spaceEvenly, type Spots } from './jointSpots'
import { MAX_SPOTS, type JointNote } from '@/shared/engine-protocol'
import { Btn, inputCls } from '../ui'

const ratings = { ok: 'Fits', thin: 'Thin wall', invalid: 'Won’t fit' } as const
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
}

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

/** The joints' places on the face: dragged as dots on the model, typed, or added, copied, mirrored and spaced here. */
export function JointPositions({ note, spots, byHand, busy, onChange }: Props) {
  // A rating belongs to a spot only while the preview is of that spot where it now is.
  const rated = spots.map((spot, i) => {
    const found = note.spots[i]
    return found && sameSpot(found.uv, spot) ? found : undefined
  })
  const worst = rated.find((spot) => spot?.status === 'invalid') ?? rated.find((spot) => spot?.status === 'thin')
  const middle = middleOf(note)
  const button = (label: string, run: () => Spots | undefined, off = false) =>
    <Btn type="button" size="sm" disabled={busy || off} onClick={() => onChange(run())}>{label}</Btn>
  return (
    <div className="grid gap-1" role="group" aria-label="Joint positions">
      <div role="status" aria-label="Joint ratings" className="text-text-2">
        {spots.length === 1 ? '1 joint' : `${spots.length} joints`}, {byHand ? 'placed by you' : 'placed automatically'}. Drag a dot to move one; hold Shift to stop it snapping.
        {worst && <span className={`block ${colours[worst.status]}`}>{worst.status === 'invalid' ? worst.why : 'A dot marked yellow has a thin wall around it.'}</span>}
      </div>
      <details>
        <summary className="cursor-pointer">Positions</summary>
        <ol className="mt-1 grid gap-1">
          {spots.map((spot, i) => <li key={i} className="grid gap-1">
            <div className="flex items-center gap-1">
              <span className="min-w-0 flex-1">Joint {i + 1} · <span className={colours[rated[i]?.status ?? 'ok']}>{rated[i] ? ratings[rated[i].status] : 'Checking…'}</span></span>
              <Btn type="button" size="sm" disabled={busy || spots.length >= MAX_SPOTS} aria-label={`Copy joint ${i + 1}`}
                onClick={() => onChange(copySpot(spots, i, note))}>Copy</Btn>
              <Btn type="button" size="sm" disabled={busy || spots.length <= 1} aria-label={`Remove joint ${i + 1}`}
                onClick={() => onChange(removeSpot(spots, i))}>Remove</Btn>
            </div>
            <div className="grid grid-cols-[auto_1fr_auto_1fr] items-center gap-1">
              {(['U', 'V'] as const).flatMap((name, axis) => [
                <span key={`${name}-name`} className="text-text-2">{name}</span>,
                // Shown and typed from the middle of where the parts meet.
                <Coordinate key={name} label={`Joint ${i + 1} ${name} (mm)`} value={spot[axis] - middle[axis]} disabled={busy}
                  onCommit={(typed) => {
                    const value = Math.round((typed + middle[axis]) * 100) / 100
                    onChange(spots.map((each, k) => k !== i ? each : (axis ? [each[0], value] : [value, each[1]])))
                  }} />
              ])}
            </div>
          </li>)}
        </ol>
        <div className="mt-1 flex flex-wrap gap-1">
          {button('Add', () => addSpot(spots, note), spots.length >= MAX_SPOTS)}
          {button('Mirror U', () => mirrorSpots(spots, 0, note))}
          {button('Mirror V', () => mirrorSpots(spots, 1, note))}
          {button('Space evenly', () => spaceEvenly(spots), spots.length < 3)}
          {button('Automatic', () => undefined, !byHand)}
        </div>
        <p className="mt-1 text-text-2">U and V are in mm from the middle of where the parts meet. Sizes and fits are estimates: print a test piece first.</p>
      </details>
    </div>
  )
}
