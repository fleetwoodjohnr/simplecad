// "Join with": joints offered where two parts meet, as Stack or Align puts them together. Pointing at one previews it on
// both parts, sized to where they touch; choosing it makes it with the placement, as one Undo.
import { useRef } from 'react'
import { cx } from '../ui'
import { SLIDE_STYLES, type JoinWith } from '@/shared/engine-protocol'
import { defaultClipJoint, defaultSlide } from './ClipJointPanel'
import { JOINTS, type Joint } from './ConnectPanel'
import { defaultThreadedConnection } from './ThreadedConnectionPanel'

const offered = ['peg', 'snap', 'tab_slot', 'dovetail', 'tongue_groove', 'screw', 'thread']
const all = JOINTS.flatMap(({ joints }) => joints)
/** The joints offered on flat faces that touch, or with `round`, for a shaft in its hole. */
export const joinsFor = (round: boolean) => offered.flatMap((id) => all.find((joint) => joint.id === id && (joint.tool === 'thread') === round) ?? [])

/** `joint` as it is made here: its usual settings at this printer's clearance; the engine picks the size that fits. */
export function joinWith(joint: Joint, bodies: [number, number], fits?: Record<string, number>): JoinWith {
  if (joint.tool === 'thread') return { bodies, thread: defaultThreadedConnection }
  const inputs = { ...defaultClipJoint, ...(joint.tool === 'clip' ? joint.inputs : {}), seat: false }
  const measured = fits?.[inputs.clearance_preset]
  return { bodies, clip: { ...inputs, ...(measured === undefined ? {} : { clearance: String(measured) }),
    ...((SLIDE_STYLES as readonly string[]).includes(inputs.style) ? { slide: defaultSlide } : {}) } }
}

export function JoinRow({ joints, chosen, refused, busy, onPoint, onChoose, onEnter }: {
  joints: Joint[]
  /** The one that will be made; none leaves both parts uncut. */
  chosen?: string
  /** Why the joint pointed at, or chosen, can't be made here. */
  refused?: string
  busy: boolean
  /** The pointer or the focus is on a joint, or has left them. */
  onPoint: (joint?: Joint) => void
  onChoose: (joint?: Joint) => void
  /** Enter on the joint chosen: it finishes the tool, as Enter does everywhere, rather than letting the joint go (Space does). */
  onEnter: () => void
}) {
  const pointed = useRef<string>(undefined)
  const point = (joint?: Joint) => {
    if (pointed.current === joint?.id) return
    pointed.current = joint?.id
    onPoint(joint)
  }
  return (
    <div role="group" aria-label="Join with" className="grid gap-1">
      <span className="font-semibold">Join with</span>
      <div className="grid grid-cols-3 gap-1" onMouseLeave={() => point()}>
        {joints.map((joint) => {
          const on = chosen === joint.id
          // On a move, not on entering: the row can open under a resting pointer, which previews nothing.
          return <button key={joint.id} type="button" aria-label={joint.name} aria-pressed={on} title={joint.about} disabled={busy}
            onMouseMove={() => point(joint)} onFocus={() => point(joint)} onBlur={() => point()} onClick={() => onChoose(on ? undefined : joint)}
            onKeyDown={(event) => { if (on && event.key === 'Enter') { event.preventDefault(); onEnter() } }}
            className={cx('grid justify-items-center gap-0.5 rounded-lg border p-1 text-[11px] leading-tight disabled:opacity-40',
              on ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-border bg-panel text-text-2 hover:border-accent hover:text-text')}>
            <svg viewBox="0 0 40 28" aria-hidden="true" className="h-6 w-9"><path d={joint.draw[0]} className="fill-accent" /><path d={joint.draw[1]} className="fill-text-3" /></svg>
            {joint.name}
          </button>
        })}
      </div>
      {refused ? <p role="status" aria-label="Why it won't fit" className="text-danger">{refused}</p> : <p className="text-text-2">{chosen ? 'Made with the placement; one Undo takes back both.' : 'Point at one to see it. Choosing none leaves the parts uncut.'}</p>}
    </div>
  )
}
