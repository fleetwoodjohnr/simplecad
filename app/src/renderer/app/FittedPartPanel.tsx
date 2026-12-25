// A lid, cap, base or plug made to fit the face clicked: what fits is offered first, already shown in place.
import { useEffect, useState } from 'react'
import type { FittedSettings, FittedStyle } from '@/shared/engine-protocol'
import { Btn, inputCls, More, Segmented, useLivePreview } from '../ui'

const styles: Record<FittedStyle, { name: string; about: string; sizes: Pick<FittedSettings, 'thickness' | 'depth' | 'wall'>; labels: [string, string, string] }> = {
  lid: { name: 'Lid', about: 'Covers the opening, with a lip inside it.', sizes: { thickness: '2 mm', depth: '5 mm', wall: '2 mm' }, labels: ['Thickness', 'Lip depth', 'Lip wall'] },
  cap: { name: 'Cap', about: 'Covers the top, with a skirt round the outside.', sizes: { thickness: '2 mm', depth: '5 mm', wall: '2 mm' }, labels: ['Thickness', 'Skirt depth', 'Skirt wall'] },
  base: { name: 'Base', about: 'A stand with a recess the part sits in.', sizes: { thickness: '3 mm', depth: '3 mm', wall: '5 mm' }, labels: ['Floor thickness', 'Recess depth', 'Border'] },
  plug: { name: 'Plug', about: 'Fills the hole or pocket, with a flange over it. A flange 0 thick is none.', sizes: { thickness: '2 mm', depth: '10 mm', wall: '2 mm' },
    labels: ['Flange thickness', 'Depth', 'Flange width'] }
}
const fitNames = [['snug', 'Snug fit'], ['sliding', 'Sliding fit'], ['press', 'Press fit'], ['loose', 'Loose fit']] as const

export const defaultFitted: FittedSettings = { style: 'lid', ...styles.lid.sizes, clearance: 'sliding', clearance_preset: 'sliding' }

export function FittedPartPanel({ busy, picked, offered, opened, at, preset, fits, measured, apart, onApply, onPreview, onChange, onCancel }: {
  busy: boolean
  /** A face is chosen, or a saved step is being edited. */
  picked: boolean
  /** What fits the chosen face, the likeliest first; undefined until known. */
  offered?: FittedStyle[]
  /** The one asked for, when it was opened from its own button. */
  opened?: FittedStyle
  at?: string
  /** The saved step's settings. */
  preset?: Record<string, string>
  /** The printer's clearance for each fit, and whether it was measured on it. */
  fits?: Record<string, number>
  measured?: boolean
  /** The preview shows the two pulled apart. */
  apart: boolean
  onApply: (settings: FittedSettings) => void
  onPreview: (settings: FittedSettings) => void
  onChange: () => void
  onCancel: () => void
}) {
  const start = opened ?? offered?.[0] ?? 'lid'
  const [settings, setSettings] = useState<FittedSettings>({ ...defaultFitted, style: start, ...styles[start].sizes, ...preset })
  const set = (changes: Partial<FittedSettings>) => { setSettings((now) => ({ ...now, ...changes })); onChange() }
  const { style } = settings
  const make = (next: FittedStyle) => set({ style: next, ...styles[next].sizes })
  // Another face may take another kind.
  useEffect(() => { if (!preset && offered?.length && !offered.includes(style)) make(offered[0]) }, [offered?.join()])
  // A new part's clearance is this printer's own for the fit chosen; a saved one keeps what it was made with.
  // Until those are read, the fit's name stands for it.
  const fitted = (fit: FittedSettings['clearance_preset']) => String(fits?.[fit] ?? fit)
  useEffect(() => { if (!preset) setSettings((now) => ({ ...now, clearance: fitted(now.clearance_preset) })) }, [fits])
  const none = offered?.length === 0
  const enabled = !busy && picked && !none && [settings.thickness, settings.depth, settings.wall, settings.clearance].every((value) => value.trim())
  // Shown once the face says what fits it, so the first preview is the right one.
  useLivePreview(JSON.stringify([settings, at, apart]), enabled && (!!preset || !!offered), () => onPreview({ ...settings, ...(apart ? { apart: true } : {}) }))
  const { name, about, labels } = styles[style] ?? styles.lid
  const field = (key: 'thickness' | 'depth' | 'wall', label: string) => <label key={key} className="grid gap-1">{label}
    <input className={inputCls} value={settings[key]} maxLength={256} disabled={busy} onChange={(event) => set({ [key]: event.target.value })} />
  </label>
  return <form aria-label="Fitted part" className="grid gap-2 text-xs" onSubmit={(event) => {
    event.preventDefault()
    if (enabled) onApply(settings)
  }}>
    {!preset && <div className="grid gap-1">Make
      <Segmented label="Make" value={style} onChange={make}
        options={(offered?.length ? offered : ['lid', 'cap', 'base', 'plug'] as const).map((each) => ({ value: each, label: styles[each].name, title: styles[each].about }))} />
    </div>}
    <p role={picked && !none ? undefined : 'status'} className="text-text-2">{none ? 'Nothing here fits that face. Click a rim, a flat top, the underside, a hole or a pocket’s floor.'
      : picked ? about : 'Click a rim for a lid, a flat top for a cap, the underside for a base, or a hole for a plug.'}</p>
    <div className="grid grid-cols-2 gap-2">
      {field('thickness', labels[0])}
      {field('depth', labels[1])}
    </div>
    <label className="grid gap-1">Fit
      <select aria-label="Fit" className={inputCls} value={settings.clearance_preset} disabled={busy}
        onChange={(event) => { const next = event.target.value as FittedSettings['clearance_preset']; set({ clearance_preset: next, clearance: fitted(next) }) }}>
        {fitNames.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <More>
      <div className="grid grid-cols-2 gap-2">
        {field('wall', labels[2])}
        <label className="grid gap-1">Clearance (mm, total)
          <input className={inputCls} value={settings.clearance} maxLength={256} disabled={busy} onChange={(event) => set({ clearance: event.target.value })} />
        </label>
      </div>
      {measured !== undefined && <p className="text-text-2">{measured ? 'Fit clearances are the ones measured on your printer.'
        : 'Fit clearances are shipped estimates; Fit & Clearance measures them for your printer.'}</p>}
    </More>
    <div className="panel-actions flex gap-1">
      <Btn type="submit" size="sm" variant="primary" disabled={!enabled}>{preset ? 'Apply' : `Create ${name.toLowerCase()}`}</Btn>
      <Btn type="button" size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
    </div>
  </form>
}
