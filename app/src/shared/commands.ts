// The registry of commands: what each is called, its default shortcut, and where it works. The window's shortcuts, command
// search, the toolbar's tooltips and the settings page all read it; shortcuts people set are kept apart (`controls.ts`).

/** `global`: works while typing in a field too (open, save, search); the rest are for the view and stand down in a field. */
export const commands = {
  newBox: { label: 'New box', shortcut: 'Mod-N', global: true },
  open: { label: 'Open project', shortcut: 'Mod-O', global: true },
  save: { label: 'Save', shortcut: 'Mod-S', global: true },
  saveAs: { label: 'Save As', shortcut: 'Mod-Shift-S', global: true },
  undo: { label: 'Undo', shortcut: 'Mod-Z' },
  redo: { label: 'Redo', shortcut: 'Mod-Shift-Z' },
  fit: { label: 'Fit view', shortcut: 'F' },
  fitSelection: { label: 'Fit selection' },
  viewFront: { label: 'Front view' },
  viewBack: { label: 'Back view' },
  viewLeft: { label: 'Left view' },
  viewRight: { label: 'Right view' },
  viewTop: { label: 'Top view' },
  viewBottom: { label: 'Bottom view' },
  viewIsometric: { label: 'Isometric view' },
  toggleParallel: { label: 'Parallel view' },
  toggleGrid: { label: 'Grid' },
  toggleSnap: { label: 'Snap to steps' },
  toggleSection: { label: 'Section view' },
  toggleInspector: { label: 'Side panel' },
  clear: { label: 'Clear selection' },
  selectAll: { label: 'Select all', shortcut: 'Mod-A' },
  delete: { label: 'Delete', shortcut: 'Delete' },
  copy: { label: 'Copy', shortcut: 'Mod-C' },
  cut: { label: 'Cut', shortcut: 'Mod-X' },
  paste: { label: 'Paste', shortcut: 'Mod-V' },
  duplicate: { label: 'Duplicate', shortcut: 'Mod-D' },
  shape: { label: 'Shape' },
  importModel: { label: 'Import', shortcut: 'Mod-I', global: true },
  pushPull: { label: 'Push/Pull' },
  stack: { label: 'Stack & Place', shortcut: 'S' },
  lineUp: { label: 'Align', shortcut: 'A' },
  connect: { label: 'Connect' },
  arrange: { label: 'Arrange' },
  organizer: { label: 'Drawer Organizer' },
  measure: { label: 'Measure' },
  printCheck: { label: 'Print check' },
  fitClearance: { label: 'Fit & Clearance' },
  move: { label: 'Move', shortcut: 'M' },
  mirror: { label: 'Mirror' },
  rectangularPattern: { label: 'Rectangular Pattern' },
  circularPattern: { label: 'Circular Pattern' },
  scale: { label: 'Scale' },
  combine: { label: 'Combine' },
  split: { label: 'Split' },
  sectionReplace: { label: 'Section Replace' },
  shell: { label: 'Shell' },
  draft: { label: 'Draft' },
  vent: { label: 'Vent' },
  fillet: { label: 'Fillet' },
  hinge: { label: 'Hinge' },
  clipJoint: { label: 'Clip Joint' },
  threadedConnection: { label: 'Threaded Connection' },
  midplane: { label: 'Midplane' },
  planeAtAngle: { label: 'Plane at Angle' },
  planeThroughPoints: { label: 'Plane through Points' },
  tangentPlane: { label: 'Tangent Plane' },
  axis: { label: 'Axis' },
  point: { label: 'Point' },
  chamfer: { label: 'Chamfer' },
  rotate: { label: 'Rotate', shortcut: 'R' },
  sketch: { label: 'Sketch' },
  offsetPlane: { label: 'Offset Plane' },
  extrude: { label: 'Extrude' },
  revolve: { label: 'Revolve' },
  sweep: { label: 'Sweep' },
  loft: { label: 'Loft' },
  path_pattern: { label: 'Pattern Along Path' },
  hole: { label: 'Hole', shortcut: 'H' },
  thread: { label: 'Thread' },
  matchingPart: { label: 'Matching Part' },
  text: { label: 'Text', shortcut: 'T' },
  faceTexture: { label: 'Face Texture' },
  colour: { label: 'Colour' },
  rename: { label: 'Rename', shortcut: 'F2' },
  settings: { label: 'Settings', global: true },
  slicer: { label: 'Send to slicer', global: true },
  updates: { label: 'Check for updates', global: true },
  search: { label: 'Command search', shortcut: 'Mod-K', global: true },
  // `?`: Shift and the slash key, as the key itself counts with Shift held (`controls.ts`).
  shortcuts: { label: 'Keyboard shortcuts', shortcut: 'Shift-/' },
  toggleXray: { label: 'X-ray' },
  toggleWireframe: { label: 'Wireframe' },
  toggleVisibility: { label: 'Hide or show parts' },
  subtract: { label: 'Subtract' },
  join: { label: 'Join', shortcut: 'J' },
  intersect: { label: 'Intersect' },
  group: { label: 'Group' },
  ungroup: { label: 'Ungroup' },
  hide: { label: 'Hide' },
  repeat: { label: 'Repeat last tool', shortcut: 'Shift-R' }
} satisfies Record<string, { label: string; shortcut?: string; global?: boolean }>

export type CommandId = keyof typeof commands
export const COMMAND_IDS = Object.keys(commands) as CommandId[]
/** Each command's own shortcut. */
export const DEFAULT_SHORTCUTS: Record<string, string | undefined> = Object.fromEntries(
  COMMAND_IDS.map((id) => [id, (commands[id] as { shortcut?: string }).shortcut]))
export const isGlobalCommand = (id: CommandId) => 'global' in commands[id]

/** What the mouse does in the view. A drag action needs a button and modifiers of its own; so does a click action, but a
 * click and a drag may share them (a short press is a click, a long one a drag). `defaults` are what it did before it could
 * be set. */
export const mouseActions = {
  orbit: { label: 'Orbit', kind: 'drag', defaults: ['Left', 'Shift-Middle'] },
  pan: { label: 'Pan', kind: 'drag', defaults: ['Middle', 'Shift-Left', 'Mod-Left'] },
  zoom: { label: 'Zoom by dragging', kind: 'drag', defaults: [] },
  boxSelect: { label: 'Box select', kind: 'drag', defaults: ['Right'] },
  boxAdd: { label: 'Box select, adding to the selection', kind: 'drag', defaults: ['Shift-Right', 'Mod-Right'] },
  select: { label: 'Select', kind: 'click', defaults: ['Left'] },
  multiSelect: { label: 'Add to the selection', kind: 'click', defaults: ['Shift-Left', 'Mod-Left'] },
  contextMenu: { label: 'Context menu', kind: 'click', defaults: ['Right', 'Shift-Right', 'Mod-Right'] }
} as const satisfies Record<string, { label: string; kind: 'drag' | 'click'; defaults: readonly string[] }>

export type MouseActionId = keyof typeof mouseActions
export const MOUSE_ACTION_IDS = Object.keys(mouseActions) as MouseActionId[]
export const DEFAULT_MOUSE = Object.fromEntries(MOUSE_ACTION_IDS.map((id) => [id, [...mouseActions[id].defaults]])) as Record<MouseActionId, string[]>
