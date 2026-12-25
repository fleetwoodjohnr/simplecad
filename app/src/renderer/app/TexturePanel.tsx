import { useEffect, useState } from 'react'
import type { TextureSettings } from '@/shared/engine-protocol'
import { Btn, inputCls, useLivePreview, More, firstField } from '../ui'

const patterns = [
  ['horizontal_lines', 'Horizontal lines'], ['vertical_lines', 'Vertical lines'],
  ['diagonal_lines', 'Diagonal lines'], ['crosshatch', 'Crosshatch'], ['grid', 'Grid'],
  ['hexagon', 'Hexagon / honeycomb'], ['diamond', 'Diamond pattern'], ['knurling', 'Knurling'],
  ['ribbed', 'Ribbed texture'], ['wave', 'Wave pattern'], ['dots', 'Dots'],
  ['raised_bumps', 'Raised bumps'], ['recessed_grooves', 'Recessed grooves'],
  ['geometric', 'Geometric pattern'], ['vent', 'Vent-style pattern'], ['grip', 'Grip texture']
] as const

export const defaultTextureSettings: TextureSettings = {
  pattern: 'horizontal_lines', mode: 'raised', size: '3 mm', spacing: '2 mm', depth: '0.6 mm',
  offset_u: '0 mm', offset_v: '0 mm', rotation: '0°', edge_clearance: '3 mm',
  hole_clearance: '2 mm', text_clearance: '1.5 mm', other_clearance: '2 mm'
}

/** The most other faces the panel lists (the largest): a big part has hundreds. */
export const MOST_FACES = 24

interface Props {
  busy: boolean
  selected: boolean
  preset?: Record<string, string>
  onChange: () => void
  onPreview: (settings: TextureSettings, also: number[]) => void
  /** Where it goes (the picked face): a new face previews again. */
  at?: string
  /** The part's other faces, to texture in the same step; none when a saved step is edited (its faces stay as they are). */
  others?: { index: number; label: string }[]
  onApply: (settings: TextureSettings, also: number[]) => void
  onCancel: () => void
}

export function TexturePanel({ busy, selected, preset, at, others, onChange, onPreview, onApply, onCancel }: Props) {
  const [settings, setSettings] = useState<TextureSettings>(() => ({ ...defaultTextureSettings, ...preset }))
  const [also, setAlso] = useState<number[]>([])
  // Another face picked is another place to texture: the extra faces start again.
  useEffect(() => setAlso([]), [at])
  const enabled = !busy && selected
  const field = <K extends keyof TextureSettings>(key: K, value: TextureSettings[K]) => {
    setSettings((previous) => ({ ...previous, [key]: value }))
    onChange()
  }
  useLivePreview(JSON.stringify([settings, at, also]), enabled, () => onPreview(settings, also))
  const changePattern = (pattern: string) => {
    const mode = ['dots', 'recessed_grooves', 'vent'].includes(pattern) ? 'recessed' : 'raised'
    setSettings((previous) => ({ ...previous, pattern, mode }))
    onChange()
  }
  return <form aria-label="Face Texture settings" className="grid shrink-0 gap-2 text-xs"
    onSubmit={(event) => { event.preventDefault(); if (enabled) onApply(settings, also) }}>
    <label className="grid gap-1">Pattern
      <select className={inputCls} value={settings.pattern} disabled={busy}
        onChange={(event) => changePattern(event.target.value)}>
        {patterns.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    <label className="grid gap-1">Size
      <input className={inputCls} value={settings.size} maxLength={256} disabled={busy} {...firstField}
        onChange={(event) => field('size', event.target.value)} />
    </label>
    {!!others?.length && <details>
      <summary className="cursor-pointer">Other faces of this part{also.length ? ` (${also.length} chosen)` : ''}</summary>
      <ul aria-label="Other faces to texture" className="mt-1 grid gap-0.5">
        {others.map(({ index, label }) => <li key={index}>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={also.includes(index)} disabled={busy}
              onChange={(event) => { setAlso((now) => event.target.checked ? [...now, index] : now.filter((face) => face !== index)); onChange() }} />
            {label}
          </label>
        </li>)}
      </ul>
      {others.length >= MOST_FACES && <p className="mt-1 text-text-2">The {MOST_FACES} largest faces are listed.</p>}
    </details>}
    <More>
    <label className="grid gap-1">Texture mode
      <select className={inputCls} value={settings.mode} disabled={busy}
        onChange={(event) => field('mode', event.target.value as TextureSettings['mode'])}>
        <option value="raised">Raised</option>
        <option value="recessed">Recessed</option>
        {settings.pattern === 'vent' && <option value="through">Through wall</option>}
      </select>
    </label>
    <div className="grid grid-cols-2 gap-2">
      {([
        ['spacing', 'Spacing'], ['depth', 'Depth'], ['rotation', 'Rotation'],
        ['offset_u', 'Shift sideways'], ['offset_v', 'Shift up or down'], ['edge_clearance', 'Edge clearance'],
        ['hole_clearance', 'Hole clearance'], ['text_clearance', 'Text clearance'], ['other_clearance', 'Other clearance']
      ] as const).map(([key, label]) => <label key={key} className="grid min-w-0 gap-1">{label}
        <input className={`${inputCls} w-full`} value={settings[key]} maxLength={256}
          disabled={busy || (settings.mode === 'through' && key === 'depth')}
          onChange={(event) => field(key, event.target.value)} />
      </label>)}
    </div>
    </More>
    <p className="text-text-2">A texture is real geometry on these faces, not a colour: a part's colour is set for the whole part.</p>
    <div className="panel-actions flex gap-1">
      <Btn type="submit" size="sm" variant="primary" disabled={!enabled}>Apply</Btn>
      <Btn type="button" size="sm" disabled={busy} onClick={onCancel}>Cancel</Btn>
    </div>
  </form>
}
