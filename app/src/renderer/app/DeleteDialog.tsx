import type { DeleteConsequences, DependentChoice } from '@/shared/engine-protocol'
import { Btn, Modal } from '../ui'

const list = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** The steps that use what is being deleted, and what each choice does once that is worked out, or why it can't be done. */
export interface DeleteQuestion { users: string[]; delete?: DeleteConsequences | string; keep?: DeleteConsequences | string }

/** What one choice does besides the delete, a sentence each. */
function effects(choice: DeleteQuestion['keep']) {
  if (!choice) return ['Working out what else changes…']
  if (typeof choice === 'string') return [`Not possible here. ${choice}`.trim()]
  const { steps, deleted, restored, changed, kept } = choice
  const one = (names: string[], singular: string, plural: string) => names.length === 1 ? singular : plural
  return [
    kept.length && `${list(kept)} ${one(kept, 'stays exactly as it is, no longer linked to its earlier steps', 'stay exactly as they are, no longer linked to their earlier steps')}.`,
    deleted.length && `Also deletes ${list(deleted)}.`,
    steps.length && `Also removes from History: ${list(steps)}.`,
    restored.length && `${list(restored)} ${one(restored, 'comes', 'come')} back.`,
    changed.length && `${list(changed)} ${one(changed, 'changes', 'change')} shape or place.`
  ].filter((line): line is string => !!line)
}

function Choice({ name, lines }: { name: string; lines: string[] }) {
  return (
    <section aria-label={name} className="py-1.5 text-[13px] leading-relaxed">
      <h3 className="font-semibold">{name}</h3>
      <ul className="text-text-2">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
    </section>
  )
}

/** Asked only when other steps use what is being deleted: what each choice does, before anything changes. */
export function DeleteDialog({ what, plan, onChoose, onCancel }: {
  what: string
  plan: DeleteQuestion
  onChoose: (dependents: DependentChoice) => void
  onCancel: () => void
}) {
  return (
    <Modal open onOpenChange={(open) => { if (!open) onCancel() }} title={`Delete ${what}?`}
      description={`${list(plan.users)} ${plan.users.length === 1 ? 'uses' : 'use'} what you are deleting.`}
      footer={<>
        <Btn onClick={onCancel}>Cancel</Btn>
        <Btn variant="danger" disabled={typeof plan.delete === 'string'} onClick={() => onChoose('delete')}>Delete them too</Btn>
        {typeof plan.keep !== 'string' && <Btn variant="primary" onClick={() => onChoose('keep')}>Keep their shapes</Btn>}
      </>}>
      <Choice name="Delete them too" lines={effects(plan.delete)} />
      <Choice name="Keep their shapes" lines={effects(plan.keep)} />
    </Modal>
  )
}
