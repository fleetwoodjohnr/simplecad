export type Theme = 'light' | 'dark' | 'system'
export type DisplayUnit = 'mm' | 'cm' | 'm' | 'in'
/** What a pointer can snap to (`viewport/snapping.ts`); a raw edge or surface point is where nothing else is near. */
export const SNAP_KINDS = ['vertex', 'intersection', 'center', 'reference', 'origin', 'midpoint', 'face', 'part', 'axis', 'edge', 'grid', 'surface'] as const
export type SnapKind = typeof SNAP_KINDS[number]

export interface Preferences {
  theme: Theme
  displayUnit: DisplayUnit
  snap: boolean
  moveStep: number
  rotationSnap: number
  /** Snap targets switched off, and how near, in screen pixels, the pointer must come to one. */
  snapOff: SnapKind[]
  snapRadius: number
  /** Look for a new release by itself, as the rest of the Simple suite does. */
  updateCheck: boolean
}

export const defaults: Preferences = {
  theme: 'system', displayUnit: 'mm', snap: false, moveStep: 1, rotationSnap: 15, snapOff: [], snapRadius: 22, updateCheck: true
}

export function sanitisePreferences(data: Partial<Preferences>): Preferences {
  const numeric = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback
  return {
    theme: data.theme === 'light' || data.theme === 'dark' ? data.theme : 'system',
    displayUnit: data.displayUnit === 'cm' || data.displayUnit === 'm' || data.displayUnit === 'in' ? data.displayUnit : 'mm',
    snap: typeof data.snap === 'boolean' ? data.snap : defaults.snap,
    moveStep: numeric(data.moveStep, 0.01, 100, defaults.moveStep),
    rotationSnap: numeric(data.rotationSnap, 1, 180, defaults.rotationSnap),
    snapOff: Array.isArray(data.snapOff) ? SNAP_KINDS.filter((kind) => data.snapOff!.includes(kind)) : [],
    snapRadius: numeric(data.snapRadius, 6, 60, defaults.snapRadius),
    updateCheck: typeof data.updateCheck === 'boolean' ? data.updateCheck : defaults.updateCheck
  }
}

const millimetres: Record<DisplayUnit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 }

export function displayLength(value: number, unit: DisplayUnit, dimensions = 1) {
  return value / millimetres[unit] ** dimensions
}
