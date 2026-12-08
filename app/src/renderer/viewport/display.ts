// How each part is drawn. View settings only: nothing here touches the model, the saved file or Undo. Hidden is not
// among them: it is the part's saved visibility, so a part shown again comes back as it was drawn.
import type { DisplayShape } from '@/shared/engine-protocol'

export type ViewMode = 'solid' | 'edges' | 'xray' | 'wireframe'
export const viewLabels: Record<ViewMode, string> = { solid: 'Solid', edges: 'Solid with edges', xray: 'X-ray', wireframe: 'Wireframe' }
/** The right-click menu's words for drawing parts this way. */
export const viewMenuLabels: Record<ViewMode, string> = { edges: 'Show solid with edges', solid: 'Show solid', xray: 'Show as X-ray', wireframe: 'Show as wireframe' }
/** How a part looks until told otherwise. */
export const defaultMode: ViewMode = 'edges'

export interface Views {
  /** One way for the whole project, over what the parts say themselves; they keep it for when this is off. */
  all?: ViewMode
  /** Parts told to look another way, by `BodyInfo.key`. */
  parts: Readonly<Record<string, ViewMode>>
  /** How solid an X-ray part looks, 0.05 to 0.9. */
  opacity: number
}
export const initialViews: Views = { parts: {}, opacity: 0.3 }

/** What an open tool asks for, by body index: it lasts only as long as the tool that asks. */
export interface ToolView { bodies: number[]; mode: ViewMode }

/** How each body is drawn: the open tool's word first, then the project's, then the part's own. */
export function effectiveModes(keys: string[], views: Views, tool?: ToolView): ViewMode[] {
  return keys.map((key, body) => (tool?.bodies.includes(body) ? tool.mode : undefined) ?? views.all ?? views.parts[key] ?? defaultMode)
}

/** The settings with the parts keyed `keys` drawn as `mode`; the default needs no entry. */
export function withParts(views: Views, keys: string[], mode: ViewMode): Views {
  const parts = { ...views.parts }
  for (const key of keys) {
    if (mode === defaultMode) delete parts[key]
    else parts[key] = mode
  }
  return { ...views, parts }
}

/** Drawn so that what is inside or behind shows: clicks go through to a solid part there. */
export const seeThrough = (mode: ViewMode | undefined) => mode === 'xray' || mode === 'wireframe'

/** The ranges of the bodies drawn in one of `modes`, leaving out `skip` (parts being dragged, drawn elsewhere). A
 * body the settings do not know, as a preview's new one, is drawn the default way. */
export function rangesIn(shape: Pick<DisplayShape, 'ranges'>, byBody: ViewMode[], modes: ViewMode[], skip: number[] = []) {
  return shape.ranges.filter(({ body }) => !skip.includes(body) && modes.includes(byBody[body] ?? defaultMode))
}

/** Of the parts a click passes through, front first, which one it takes: the nearest solid one, else the nearest. */
export function pickThrough(bodies: number[], byBody: ViewMode[]) {
  const solid = bodies.findIndex((body) => !seeThrough(byBody[body]))
  return solid < 0 ? 0 : solid
}

/** How a part looks beyond how it is drawn: its own colour (`#rgb` or `#rrggbb`) and how solid it is, 0.05 to 1. */
export interface PartLook { color?: string; opacity?: number }
/** What a part with no colour of its own looks like. */
export const DEFAULT_PART_COLOUR = '#a9b3c1'
/** What marks a chosen part or face, and a part being moved: the accent's blue, lighter for the lit view. */
export const SELECTION_COLOUR = 0x3b82f6

const channels = (colour: string | number): [number, number, number] => {
  if (typeof colour === 'number') return [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255]
  const digits = colour.replace('#', '')
  const full = digits.length === 3 ? digits.split('').map((digit) => digit + digit).join('') : digits
  const value = parseInt(full, 16)
  return Number.isNaN(value) ? [0, 0, 0] : [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}
/** How far apart two colours are, in steps of red, green and blue (0 to 441). */
export const colourDistance = (a: string | number, b: string | number) => {
  const [x, y] = [channels(a), channels(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

/** What picks out a chosen part or face: blue, unless a part is nearly that, then amber, then magenta. The first that
 * stands well apart from every colour chosen; failing that, the one that stands furthest. */
export function selectionColour(colours: (string | undefined)[]): number {
  const candidates = [SELECTION_COLOUR, 0xe8a33a, 0xd946ef]
  const parts = (colours.length ? colours : [undefined]).map((colour) => colour ?? DEFAULT_PART_COLOUR)
  const apart = (candidate: number) => Math.min(...parts.map((colour) => colourDistance(candidate, colour)))
  return candidates.find((candidate) => apart(candidate) >= 120) ?? candidates.reduce((best, each) => apart(each) > apart(best) ? each : best)
}

