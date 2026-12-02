import type { BodyInfo, FaceInfo, ReferenceRepair, StepInfo } from '@/shared/engine-protocol'
import { Btn, inputCls } from '../ui'

type Missing = NonNullable<StepInfo['missingInput']>

/** Repair a step that lost an input: pick its replacement (a face clicked in the view, or a body for each lost tool). */
export function RepairForm({ bodies, faces, step, missing, more, busy, selected, body: replacement, onBody, moreBodies, onMoreBodies, onRepair,
  onCancel }: {
  bodies: BodyInfo[]
  faces: FaceInfo[]
  /** The step's name. */
  step: string
  missing: Missing
  /** A Combine's other lost tools. */
  more: Missing[]
  busy: boolean
  selected?: number
  body?: number
  onBody: (body?: number) => void
  moreBodies: Record<string, number>
  onMoreBodies: (change: (now: Record<string, number>) => Record<string, number>) => void
  onRepair: (replacement: Omit<ReferenceRepair, 'repairStepId'>) => void
  onCancel: () => void
}) {
  return (
    <form aria-label={`Repair ${step}`} className="grid gap-2 text-xs"
      onSubmit={(event) => {
        event.preventDefault()
        const body = missing.face && selected !== undefined ? faces[selected]?.body : replacement
        if (body === undefined || more.some(({ objectId }) => moreBodies[objectId] === undefined)) return
        const others = more.map(({ objectId }) => ({ missingInputId: objectId, replacementBody: moreBodies[objectId] }))
        onRepair({ missingInputId: missing.objectId, replacementBody: body, replacementFace: missing.face ? selected : undefined,
          ...(others.length ? { more: others } : {}) })
      }}>
      <div className="font-semibold">Repair {step}</div>
      {missing.face ? <p>Pick a target face to replace {missing.name}.</p> :
        [missing, ...more].map((input, i) => {
          const value = i === 0 ? replacement : moreBodies[input.objectId]
          return <label key={input.objectId} className="grid gap-1">
            {more.length ? `Replacement for ${input.name}` : 'Replacement tool'}
            <select value={value ?? ''} className={inputCls} disabled={busy} onChange={(event) => {
              const chosen = event.target.value === '' ? undefined : Number(event.target.value)
              if (i === 0) onBody(chosen)
              else onMoreBodies(({ [input.objectId]: _, ...rest }) => chosen === undefined ? rest : { ...rest, [input.objectId]: chosen })
            }}>
              <option value="">Select a body</option>
              {bodies.map((body, b) => body.empty ? null : <option key={b} value={b}>{body.name}</option>)}
            </select>
          </label>
        })}
      <div className="panel-actions flex gap-2">
        <Btn size="sm" variant="primary" type="submit" disabled={busy || (missing.face ? selected === undefined
          : replacement === undefined || more.some(({ objectId }) => moreBodies[objectId] === undefined))}>Apply repair</Btn>
        <Btn size="sm" type="button" disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </form>
  )
}
