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
