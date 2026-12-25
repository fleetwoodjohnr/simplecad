import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { readLegacyPreferences } from '@/main/preferences'
import { displayLength, sanitisePreferences } from '@/shared/preferences'

it('keeps valid legacy fields and leaves damaged or unsupported data untouched', async () => {
  const scratch = await mkdtemp(path.join(os.tmpdir(), 'simplecad-preferences-unit-'))
  const file = path.join(scratch, 'settings.json')
  const env = { SIMPLECAD_LEGACY_SETTINGS: file }
  try {
    expect(await readLegacyPreferences(env)).toBeUndefined()
    await writeFile(file, '[invalid JSON')
    expect(await readLegacyPreferences(env)).toBeUndefined()
    const original = '{"theme":"dark","display_unit":"in","modelling":{"move_step": 200},"extra":true}'
    await writeFile(file, original)
    expect(await readLegacyPreferences(env)).toEqual({
      theme: 'dark', displayUnit: 'in', snap: true, moveStep: 1, rotationSnap: 90, snapOff: [], snapRadius: 22, updateCheck: true, recentColors: [], recentTools: [], grid: true, parallel: false, shortcuts: {}, mouse: {}, shapeProfiles: []
    })
    expect(await readFile(file, 'utf8')).toBe(original)
    expect(displayLength(25.4 ** 3, 'in', 3)).toBe(1)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
})

it('loads settings saved before snapping had its own, and keeps only snap settings that make sense', () => {
  const old = { theme: 'light', displayUnit: 'mm', snap: true, moveStep: 2, rotationSnap: 45, updateCheck: false } as const
  expect(sanitisePreferences(old)).toEqual({ ...old, snapOff: [], snapRadius: 22, recentColors: [], recentTools: [], grid: true, parallel: false, shortcuts: {}, mouse: {}, shapeProfiles: [] })
  expect(sanitisePreferences({ ...old, snapOff: ['vertex', 'nonsense', 'grid'] as never, snapRadius: 500 }))
    .toMatchObject({ snapOff: ['vertex', 'grid'], snapRadius: 22 })
  expect(sanitisePreferences({ snapRadius: 12 }).snapRadius).toBe(12)
})

it('keeps the recent colours that are colours, once each, newest first, at most eight', () => {
  const recent = ['#E8A33A', '#336699', 'red', '#e8a33a', '#fff', '#12', 42, '#000001', '#000002', '#000003', '#000004', '#000005', '#000006', '#000007']
  expect(sanitisePreferences({ recentColors: recent as never }).recentColors)
    .toEqual(['#e8a33a', '#336699', '#ffffff', '#000001', '#000002', '#000003', '#000004', '#000005'])
  expect(sanitisePreferences({ recentColors: 'blue' as never }).recentColors).toEqual([])
})

it('keeps whether the grid shows and whether the view is parallel, and takes nothing else for either', () => {
  expect(sanitisePreferences({ grid: false, parallel: true })).toMatchObject({ grid: false, parallel: true })
  expect(sanitisePreferences({ grid: 'no' as never, parallel: 1 as never })).toMatchObject({ grid: true, parallel: false })
})


it('keeps the shortcuts and mouse bindings that make sense, so a hand-edited or damaged file cannot take the keys away', () => {
  const kept = sanitisePreferences({
    shortcuts: { hole: 'mod-shift-h', fit: '', ghost: 'G', undo: 'Escape', measure: 7 } as never,
    mouse: { orbit: ['right'], select: 'Left', zoom: ['Back'] } as never
  })
  expect(kept.shortcuts).toEqual({ hole: 'Mod-Shift-H', fit: '' })
  expect(kept.mouse).toEqual({ orbit: ['Right'], boxSelect: [] })
  expect(sanitisePreferences({ shortcuts: 'nope', mouse: [1] } as never)).toMatchObject({ shortcuts: {}, mouse: {} })
})

it('keeps saved shape profiles that make sense, one per kind and name, and loads files from before them', () => {
  // A 0.8 preferences file has no profiles at all.
  expect(sanitisePreferences({ theme: 'dark' }).shapeProfiles).toEqual([])
  const rail = { kind: 'accessory_rail', name: ' My rail ', values: { slot_spacing: '12 mm', length: '80' } }
  const kept = sanitisePreferences({ shapeProfiles: [
    rail,
    { kind: 'accessory_rail', name: 'My rail', values: { slot_spacing: '15 mm' } },
    { kind: 'Box!', name: 'x', values: { width: '1' } },
    { kind: 'box', name: '', values: { width: '1' } },
    { kind: 'box', name: 'n'.repeat(41), values: { width: '1' } },
    { kind: 'box', name: 'empty', values: {} },
    { kind: 'box', name: 'odd', values: { width: 5, 'Bad Key': '1', depth: 'x'.repeat(65) } },
    'nonsense'
  ] as never })
  expect(kept.shapeProfiles).toEqual([{ kind: 'accessory_rail', name: 'My rail', values: { slot_spacing: '15 mm' } }])
  const many = Array.from({ length: 120 }, (_, i) => ({ kind: 'box', name: `B${i}`, values: { width: String(i) } }))
  const capped = sanitisePreferences({ shapeProfiles: many }).shapeProfiles
  expect(capped).toHaveLength(100)
  expect(capped[0].name).toBe('B20')
  expect(sanitisePreferences({ shapeProfiles: 'no' } as never).shapeProfiles).toEqual([])
})
