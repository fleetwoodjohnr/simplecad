import { COMMAND_IDS, DEFAULT_SHORTCUTS, type CommandId, type MouseActionId } from './commands'
import { sanitiseMouse, sanitiseShortcuts } from './controls'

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
  /** The colours last given to parts, as `#rrggbb`, newest first. */
  recentColors: string[]
  /** The tools last used, newest first: command search and the rail offer them. */
  recentTools: CommandId[]
  /** The reference grid shows, and the view is parallel (orthographic) rather than in perspective. */
  grid: boolean
  parallel: boolean
  /** The shortcuts people have set, by command (`controls.ts`): empty where a command was given none; commands not named
   * have their own. */
  shortcuts: Record<string, string>
  /** What the mouse does in the view, by action: the bindings people have set; actions not named have their own. */
  mouse: Partial<Record<MouseActionId, string[]>>
  /** Shape settings saved under a name (Shape › Profile): the text of each field, as typed. */
  shapeProfiles: ShapeProfile[]
}

export interface ShapeProfile { kind: string; name: string; values: Record<string, string> }
/** The most profiles kept, and the longest name. */
export const MOST_SHAPE_PROFILES = 100
export const PROFILE_NAME_LENGTH = 40

function cleanProfile(data: unknown): ShapeProfile | undefined {
  const { kind, name, values } = (data ?? {}) as Partial<ShapeProfile>
  if (typeof kind !== 'string' || !/^[a-z_]{1,32}$/.test(kind) || typeof name !== 'string') return undefined
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > PROFILE_NAME_LENGTH || !values || typeof values !== 'object' || Array.isArray(values)) return undefined
  const fields = Object.entries(values).filter(([key, value]) => /^[a-z_]{1,32}$/.test(key) && typeof value === 'string' && value.length <= 64)
  return fields.length && fields.length <= 40 ? { kind, name: trimmed, values: Object.fromEntries(fields) } : undefined
}

/** The most recent tools kept. */
export const MOST_RECENT_TOOLS = 12
/** The most recent colours kept. */
export const MOST_RECENT_COLOURS = 8
/** A colour as `#rrggbb` in lower case, from `#rgb` or `#rrggbb`; none for anything else. */
export function cleanColour(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const digits = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value.trim())?.[1]
  if (!digits) return
  const full = digits.length === 3 ? digits.split('').map((digit) => digit + digit).join('') : digits
  return `#${full.toLowerCase()}`
}

export const defaults: Preferences = {
  theme: 'system', displayUnit: 'mm', snap: false, moveStep: 1, rotationSnap: 15, snapOff: [], snapRadius: 22, updateCheck: true, recentColors: [], recentTools: [], grid: true, parallel: false, shortcuts: {}, mouse: {},
  shapeProfiles: []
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
    updateCheck: typeof data.updateCheck === 'boolean' ? data.updateCheck : defaults.updateCheck,
    recentColors: Array.isArray(data.recentColors)
      ? [...new Set(data.recentColors.flatMap((colour) => cleanColour(colour) ?? []))].slice(0, MOST_RECENT_COLOURS) : [],
    recentTools: Array.isArray(data.recentTools)
      ? [...new Set(data.recentTools)].filter((id) => COMMAND_IDS.includes(id)).slice(0, MOST_RECENT_TOOLS) : [],
    grid: typeof data.grid === 'boolean' ? data.grid : defaults.grid,
    parallel: typeof data.parallel === 'boolean' ? data.parallel : defaults.parallel,
    shortcuts: sanitiseShortcuts(data.shortcuts, COMMAND_IDS, DEFAULT_SHORTCUTS).overrides,
    mouse: sanitiseMouse(data.mouse).overrides,
    // One per kind and name, the last saved kept.
    shapeProfiles: Array.isArray(data.shapeProfiles)
      ? [...new Map(data.shapeProfiles.flatMap((profile) => cleanProfile(profile) ?? [])
        .map((profile) => [`${profile.kind}\n${profile.name}`, profile])).values()].slice(-MOST_SHAPE_PROFILES) : []
  }
}

const millimetres: Record<DisplayUnit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 }

export function displayLength(value: number, unit: DisplayUnit, dimensions = 1) {
  return value / millimetres[unit] ** dimensions
}
