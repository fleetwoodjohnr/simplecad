// The chosen parts' exact size and place (0.9), in the inspector. One part: its size, a Scale step about its low corner,
// in proportion unless unlocked; where its low corner is, a Move step. Several: their box, moved together.
import { useEffect, useState } from 'react'
import { Lock, LockOpen } from 'lucide-react'
import { displayLength, type DisplayUnit } from '@/shared/preferences'
import type { Vec3 } from '@/shared/engine-protocol'
import { IconBtn, inputCls } from '../ui'

const AXES = ['X', 'Y', 'Z'] as const
const SIZES = ['Width', 'Depth', 'Height'] as const

/** A number field that sets its value on Enter or leaving it, and shows the part's own again when the part changes. */
export function Edit({ label, name = label, mm, unit, disabled, onSet }: { label: string; name?: string; mm: number; unit: DisplayUnit; disabled?: boolean; onSet: (mm: number) => void }) {
  const shown = String(Math.round(displayLength(mm, unit) * 1000) / 1000)
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])
  const commit = () => {
    const value = Number(text) / displayLength(1, unit)
    if (text.trim() === '' || !Number.isFinite(value)) return setText(shown)
    if (Math.abs(value - mm) > 1e-6) onSet(value)
  }
  return <label className="grid gap-0.5 text-text-2">{label}
    <input aria-label={name} className={inputCls} value={text} disabled={disabled} inputMode="decimal"
      onChange={(event) => setText(event.target.value)} onBlur={commit}
      onKeyDown={(event) => {
        // In a form, Enter sets the value; it doesn't send the form with the one before.
        if (event.key === 'Enter') { event.preventDefault(); commit() }
        if (event.key === 'Escape') setText(shown)
      }} />
  </label>
}

export function SizePanel({ box, single, unit, busy, locked, onLocked, onScale, onMove }: {
  /** The chosen parts' exact box, [x0, y0, z0, x1, y1, z1]. */
  box: number[]
  /** One part is chosen, so its size can be set. */
  single: boolean
  unit: DisplayUnit
  busy: boolean
  /** Sizes keep their proportions (kept for the session, whichever part is chosen). */
  locked: boolean
  onLocked: (locked: boolean) => void
  /** Factors along X, Y and Z about the low corner. */
  onScale: (factors: Vec3, pivot: Vec3) => void
  onMove: (offset: Vec3) => void
}) {
  const low = box.slice(0, 3) as Vec3
  const size = AXES.map((_, axis) => box[axis + 3] - box[axis])
  const resize = (axis: number, mm: number) => {
    // Of the size to a tenth of a micrometre: OCCT's exact box carries its tolerance (40.0000002 for a 40 mm box),
    // and 80 typed over 40 means twice, not 1.99999999.
    const from = Math.round(size[axis] * 1e4) / 1e4
    if (!(mm > 0) || !(from > 0)) return
    const factor = mm / from
    onScale(AXES.map((_, each) => locked || each === axis ? factor : 1) as Vec3, low)
  }
  return (
    <section aria-label="Size and position" className="grid gap-2 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Size <span className="font-normal text-text-3">({unit})</span></span>
        {single && <IconBtn size="sm" label={locked ? 'Keep proportions: on' : 'Keep proportions: off (round holes become oval)'}
          aria-pressed={locked} onClick={() => onLocked(!locked)}>
          {locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
        </IconBtn>}
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {SIZES.map((label, axis) => <Edit key={label} label={label} mm={size[axis]} unit={unit} disabled={busy || !single}
          onSet={(mm) => resize(axis, mm)} />)}
      </div>
      {!locked && <p className="text-text-2">Each side sets apart: round holes become oval.</p>}
      <span className="font-semibold">Position <span className="font-normal text-text-3">(low corner)</span></span>
      <div className="grid grid-cols-3 gap-1.5">
        {AXES.map((label, axis) => <Edit key={label} label={label} name={`Position ${label}`} mm={low[axis]} unit={unit} disabled={busy}
          onSet={(mm) => onMove(AXES.map((_, each) => each === axis ? mm - low[axis] : 0) as Vec3)} />)}
      </div>
    </section>
  )
}
