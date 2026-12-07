import { useEffect, useState } from 'react'
import { MOST_SEE_THROUGH } from '@/shared/engine-protocol'
import { cleanColour } from '@/shared/preferences'
import { DEFAULT_PART_COLOUR, type PartLook } from '../viewport/display'
import { Btn, inputCls } from '../ui'

/** What the panel changes: a colour or an opacity to give; `null` puts it back to the default; absent leaves it. */
export interface LookDraft { color?: string | null; opacity?: number | null }

const presets: [string, string][] = [
  ['Grey', '#9aa1ab'], ['White', '#f4f4f5'], ['Black', '#1f2023'], ['Red', '#e5484d'], ['Orange', '#f76808'], ['Amber', '#e8a33a'],
  ['Yellow', '#f5d90a'], ['Green', '#30a46c'], ['Teal', '#12a594'], ['Blue', '#3b82f6'], ['Purple', '#8e4ec6'], ['Pink', '#d6409f']
]

const channels = (colour: string): [number, number, number] => {
  const value = parseInt(colour.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}
const hexOf = ([red, green, blue]: number[]) => `#${[red, green, blue].map((part) => Math.round(Math.min(255, Math.max(0, part))).toString(16).padStart(2, '0')).join('')}`

interface Props {
  /** What is being coloured, for the heading. */
  title: string
  /** The first part's own look, where the panel starts. */
  current: PartLook
  recent: string[]
  busy: boolean
  onPreview: (draft: LookDraft) => void
  onApply: (draft: LookDraft) => void
  onCancel: () => void
}

/** A colour and an opacity for the chosen parts (brief §16). Nothing is a texture: it is the part's own look, set for the
 * whole part; X-ray and wireframe are drawn as they are whatever it is. */
export function ColourPanel({ title, current, recent, busy, onPreview, onApply, onCancel }: Props) {
  const [draft, setDraft] = useState<LookDraft>({})
  const colour = cleanColour(draft.color === null ? DEFAULT_PART_COLOUR : draft.color ?? current.color ?? DEFAULT_PART_COLOUR)!
  const opacity = draft.opacity === null ? 1 : draft.opacity ?? current.opacity ?? 1
  const [hex, setHex] = useState<string>()
  const changed = draft.color !== undefined || draft.opacity !== undefined
  useEffect(() => onPreview(draft), [draft.color, draft.opacity])
  const give = (next: string) => { setDraft((now) => ({ ...now, color: cleanColour(next) ?? now.color })); setHex(undefined) }
  const rgb = channels(colour)
  return <form aria-label="Colour" className="grid shrink-0 gap-2 text-xs"
    onSubmit={(event) => { event.preventDefault(); if (changed && !busy) onApply(draft) }}>
    <p className="text-text-2">{title}. {draft.color === null && draft.opacity === null ? 'Default look.' : ''}</p>
    <div role="group" aria-label="Preset colours" className="flex flex-wrap gap-1">
      {presets.map(([name, value]) => <button key={value} type="button" aria-label={`Use ${name}`} title={`${name} ${value}`} aria-pressed={colour === value}
        className={`size-6 rounded-md border ${colour === value ? 'border-text outline outline-2 outline-offset-1 outline-accent' : 'border-border'}`}
        style={{ background: value }} onClick={() => give(value)} />)}
    </div>
    <div className="grid grid-cols-[auto_1fr] items-center gap-2">
      <input type="color" aria-label="Pick a colour" value={colour} disabled={busy} className="size-8 cursor-pointer rounded border border-border bg-transparent p-0"
        onChange={(event) => give(event.target.value)} />
      <label className="grid gap-1">Hex colour
        <input className={inputCls} aria-invalid={hex !== undefined && !cleanColour(hex)} maxLength={7} value={hex ?? colour} disabled={busy}
          onChange={(event) => { setHex(event.target.value); if (cleanColour(event.target.value)) give(event.target.value) }}
          onBlur={() => setHex(undefined)} />
      </label>
    </div>
    <div className="grid grid-cols-3 gap-2">
      {(['Red', 'Green', 'Blue'] as const).map((name, i) => <label key={name} className="grid min-w-0 gap-1">{name}
        <input className={`${inputCls} w-full`} type="number" min={0} max={255} step={1} value={rgb[i]} disabled={busy}
          onChange={(event) => { const next = [...rgb]; next[i] = Number(event.target.value); give(hexOf(next)) }} />
      </label>)}
    </div>
    <div className="grid grid-cols-[1fr_auto] items-end gap-2">
      <label className="grid gap-1">Opacity
        <input type="range" min={MOST_SEE_THROUGH * 100} max={100} step={1} value={Math.round(opacity * 100)} disabled={busy}
          onChange={(event) => setDraft((now) => ({ ...now, opacity: Number(event.target.value) / 100 }))} />
      </label>
      <label className="grid w-16 gap-1"><span className="sr-only">Opacity (%)</span>
        <input aria-label="Opacity (%)" className={inputCls} type="number" min={MOST_SEE_THROUGH * 100} max={100} step={1} value={Math.round(opacity * 100)} disabled={busy}
          onChange={(event) => {
            const percent = Number(event.target.value)
            if (Number.isFinite(percent) && percent >= MOST_SEE_THROUGH * 100 && percent <= 100) setDraft((now) => ({ ...now, opacity: percent / 100 }))
          }} />
      </label>
    </div>
    {recent.length > 0 && <div role="group" aria-label="Recent colours" className="grid gap-1">Recent
      <div className="flex flex-wrap gap-1">
        {recent.map((value) => <button key={value} type="button" aria-label={`Recent colour ${value}`} title={value}
          className="size-6 rounded-md border border-border" style={{ background: value }} onClick={() => give(value)} />)}
      </div>
    </div>}
    <p className="text-text-2" title="A texture is geometry on a face; X-ray and wireframe draw the part as they do whatever its colour.">A colour is for the whole part.</p>
    <div className="panel-actions flex flex-wrap gap-2">
      <Btn type="submit" size="sm" variant="primary" disabled={busy || !changed}>Apply</Btn>
      <Btn type="button" size="sm" disabled={busy} onClick={() => setDraft({ color: null, opacity: null })}>Reset to default</Btn>
      <Btn type="button" size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
    </div>
  </form>
}
