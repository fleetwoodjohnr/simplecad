// A drawer's organizer: what its layout is, what can go in it, and how the plan moves things about. Everything is in mm
// from the drawer's front left corner, once the clearance round the outside is taken off; the engine's `organizer.rs`
// reads the same layout and has the last word on whether it can be made.

/** Round things standing up; round things lying down, front to back or side to side; or a rectangle. */
export type Pocket = 'round' | 'lying' | 'lying_across' | 'rect'

export interface DrawerItem {
  /** What keeps it the same part through edits, whatever it is called. */
  id: string
  label: string
  kind: 'bin' | 'holder'
  x: number
  y: number
  width: number
  depth: number
  height: number
  /** Compartments or pockets, side to side and front to back. */
  columns: number
  rows: number
  /** A bin: a rounded front to slide things out of, a finger's way in, and a ledge for a label. */
  scoop?: boolean
  notch?: boolean
  ledge?: boolean
  /** What is written on the ledges, `|` between one compartment's and the next, from the back left. */
  text?: string
  /** A holder: its pockets' shape, and the thing they are for (a lying one's across is its thickness). */
  pocket?: Pocket
  across?: number
  along?: number
  pocket_depth?: number
  clearance?: number
  /** How tall the thing stands, for whether the drawer closes over it. The engine doesn't read it. */
  tall?: number
  /** The pockets were counted by hand, so they stay as they are when the holder changes size. */
  counted?: boolean
  /** The part's name in the model, once it is made. */
  name?: string
}

export interface Drawer {
  /** Parts of any size side by side, or Gridfinity's: whole 42 mm cells and 7 mm of height at a time, on a baseplate. Places
   * and sizes are in mm either way; a Gridfinity part is half a mm smaller than its cells. */
  system: 'exact' | 'gridfinity'
  width: number
  depth: number
  height: number
  /** Free all round the outside, and between neighbours in the plan. */
  clearance: number
  gap: number
  wall: number
  floor: number
  corner: number
  /** Gridfinity's: a lip on the bins to stack others on, holes for magnets, and the baseplate, which can fill the strip
   * left round the cells and comes in pieces that fit the bed. */
  lip?: boolean
  magnets?: boolean
  baseplate?: boolean
  fill?: boolean
  bed_width?: number
  bed_depth?: number
  items: DrawerItem[]
}

export const MAX_ITEMS = 200
/** The smallest side the plan makes. */
export const SMALLEST = 10
/** Gridfinity's cell and its unit of height. */
export const CELL = 42
export const UNIT = 7
/** Its feet, its floor's height, and how far the lip comes above a bin's own height. */
const FOOT = 4.75
const GRID_FLOOR = 7
const LIP = 3.8

export const newDrawer: Drawer = { system: 'exact', width: 300, depth: 400, height: 50, clearance: 1, gap: 0.5, wall: 1.2, floor: 1.6, corner: 4, items: [] }

/** Something to add: a bin by the room inside it, or a holder by the thing it holds and how many. */
export interface Thing {
  label: string
  group: string
  /** What else it is searched by. */
  words?: string
  inside?: [width: number, depth: number, height: number]
  columns?: number
  rows?: number
  scoop?: boolean
  notch?: boolean
  ledge?: boolean
  /** Across, front to back and how tall it stands. A round one that is too tall for the drawer lies down. */
  holds?: { shape: 'round' | 'rect'; size: [across: number, along: number, tall: number] }
}

// Battery and card sizes are the standard ones; the rest are places to start from, and all of it can be changed.
export const catalogue: Thing[] = [
  { label: 'Bin', group: 'Basic', words: 'box tray empty', inside: [80, 80, 40] },
  { label: 'Divided bin', group: 'Basic', words: 'compartments dividers', inside: [120, 80, 40], columns: 3, rows: 2 },
  { label: 'Round pockets', group: 'Basic', words: 'holes cylinder', columns: 3, rows: 2, holds: { shape: 'round', size: [20, 20, 40] } },
  { label: 'Square pockets', group: 'Basic', words: 'slots', columns: 3, rows: 2, holds: { shape: 'rect', size: [20, 20, 40] } },

  { label: 'AA batteries', group: 'Batteries', words: 'battery double', columns: 4, rows: 2, holds: { shape: 'round', size: [14.5, 14.5, 50.5] } },
  { label: 'AAA batteries', group: 'Batteries', words: 'battery triple', columns: 4, rows: 2, holds: { shape: 'round', size: [10.5, 10.5, 44.5] } },
  { label: 'C batteries', group: 'Batteries', words: 'battery', columns: 2, rows: 2, holds: { shape: 'round', size: [26.2, 26.2, 50] } },
  { label: 'D batteries', group: 'Batteries', words: 'battery', columns: 2, rows: 2, holds: { shape: 'round', size: [34.2, 34.2, 61.5] } },
  { label: '9V batteries', group: 'Batteries', words: 'battery', columns: 2, rows: 2, holds: { shape: 'rect', size: [26.5, 17.5, 48.5] } },
  { label: '18650 cells', group: 'Batteries', words: 'battery lithium', columns: 4, rows: 1, holds: { shape: 'round', size: [18, 18, 65] } },
  { label: 'Coin cells', group: 'Batteries', words: 'battery button cr2032', columns: 1, rows: 8, holds: { shape: 'rect', size: [20, 3.2, 20] } },

  { label: 'Pens', group: 'Desk', words: 'pencil pen biro', inside: [50, 160, 30], notch: true },
  { label: 'Markers', group: 'Desk', words: 'highlighter felt', inside: [70, 150, 35], notch: true },
  { label: 'Sticky notes', group: 'Desk', words: 'post-it memo 3x3', inside: [79, 79, 30], notch: true },
  { label: 'Small sticky notes', group: 'Desk', words: 'post-it flags 1.5x2', inside: [41, 54, 25], notch: true },
  { label: 'Long sticky notes', group: 'Desk', words: 'post-it memo 3x5', inside: [130, 79, 30], notch: true },
  { label: 'Paper clips', group: 'Desk', words: 'clip', inside: [60, 45, 25], scoop: true },
  { label: 'Binder clips', group: 'Desk', words: 'bulldog clip', inside: [80, 60, 30], columns: 2, scoop: true },
  { label: 'Rubber bands', group: 'Desk', words: 'elastic', inside: [60, 60, 25], scoop: true },
  { label: 'Pins', group: 'Desk', words: 'push thumb tack', inside: [45, 45, 20], scoop: true },
  { label: 'Scissors', group: 'Desk', words: 'shears', inside: [85, 200, 30] },
  { label: 'Stapler', group: 'Desk', words: 'staples', inside: [50, 160, 40] },
  { label: 'Tape', group: 'Desk', words: 'roll', inside: [75, 75, 30] },

  { label: 'SD cards', group: 'Cards and USB', words: 'memory camera', columns: 2, rows: 6, holds: { shape: 'rect', size: [24, 2.1, 32] } },
  { label: 'microSD cards', group: 'Cards and USB', words: 'memory tf', columns: 3, rows: 5, holds: { shape: 'rect', size: [11, 1, 15] } },
  { label: 'USB sticks', group: 'Cards and USB', words: 'flash thumb drive', columns: 3, rows: 2, holds: { shape: 'rect', size: [12, 4.5, 20] } },
  { label: 'Business cards', group: 'Cards and USB', words: 'credit', inside: [92, 58, 30], notch: true },
  { label: 'Cables', group: 'Cards and USB', words: 'charger cord lead', inside: [100, 100, 40], notch: true },

  { label: 'Screwdrivers', group: 'Tools', words: 'driver', inside: [70, 230, 35] },
  { label: 'Driver bits', group: 'Tools', words: 'hex screwdriver bit', columns: 6, rows: 3, holds: { shape: 'round', size: [7.4, 7.4, 25] } },
  { label: 'Pliers', group: 'Tools', words: 'cutters snips', inside: [75, 190, 35] },
  { label: 'Hex keys', group: 'Tools', words: 'allen wrench', inside: [50, 120, 25] },
  { label: 'Tape measure', group: 'Tools', words: 'ruler', inside: [80, 80, 40] },

  { label: 'Screws', group: 'Small parts', words: 'bolts nails hardware', inside: [60, 50, 30], scoop: true, ledge: true },
  { label: 'Nuts and washers', group: 'Small parts', words: 'hardware', inside: [100, 50, 25], columns: 2, scoop: true },
  { label: 'Small parts', group: 'Small parts', words: 'beads resistors components', inside: [160, 100, 25], columns: 4, rows: 2, scoop: true },

  { label: 'Cutlery', group: 'Kitchen', words: 'forks knives spoons silverware flatware', inside: [75, 240, 40] },
  { label: 'Teaspoons', group: 'Kitchen', words: 'cutlery silverware', inside: [55, 170, 40] },
  { label: 'Utensils', group: 'Kitchen', words: 'spatula whisk ladle', inside: [100, 330, 45] },
  { label: 'Tea bags', group: 'Kitchen', words: 'sachets', inside: [75, 70, 40], notch: true },
  { label: 'Bag clips', group: 'Kitchen', words: 'chip peg', inside: [110, 70, 35], notch: true }
]

const round = (n: number) => Math.round(n * 100) / 100
/** Two places nearer than this are the same one. */
const EPS = 0.011

/** Whether the drawer is laid out in Gridfinity's cells. */
export const inCells = (drawer: Drawer) => drawer.system === 'gridfinity'
/** The room there is for parts: in Gridfinity, whole cells. */
export const roomOf = (drawer: Drawer) => {
  const [width, depth] = [drawer.width, drawer.depth].map((side) => round(side - 2 * drawer.clearance)).map((side) => inCells(drawer) ? Math.floor(side / CELL + 1e-6) * CELL : side)
  return { width, depth }
}
/** Where that room's front left corner is in the drawer: Gridfinity's cells stand in the middle of it. */
export const cornerOf = (drawer: Drawer) => {
  const room = roomOf(drawer)
  return inCells(drawer) ? { x: round((drawer.width - room.width) / 2), y: round((drawer.depth - room.depth) / 2) } : { x: drawer.clearance, y: drawer.clearance }
}
const gapOf = (drawer: Drawer) => inCells(drawer) ? 0 : drawer.gap
/** What a part's own size is less than the room it takes up. */
const less = (drawer: Drawer) => inCells(drawer) ? 0.5 : 0
/** How high a part comes in the drawer, over what stands it up and with its lip. */
export const topOf = (drawer: Drawer, item: DrawerItem) => round(item.height + liftOf(drawer) + (inCells(drawer) && drawer.lip && item.kind === 'bin' ? LIP : 0))
const liftOf = (drawer: Drawer) => inCells(drawer) && drawer.baseplate && drawer.magnets ? 3.2 : 0
/** The highest a part of this kind can be. */
const highest = (drawer: Drawer, kind: DrawerItem['kind']) => !inCells(drawer) ? drawer.height
  : Math.max(2, Math.floor((drawer.height - liftOf(drawer) - (drawer.lip && kind === 'bin' ? LIP : 0)) / UNIT + 1e-6)) * UNIT
/** The lowest a holder is, with its pockets this deep. */
const heightOver = (drawer: Drawer, sunk: number) => !inCells(drawer) ? round(sunk + drawer.floor) : Math.max(2, Math.ceil((sunk + FOOT + 0.8) / UNIT - 1e-6)) * UNIT
/** A size that holds `mm`: whole mm, or whole cells. */
const sideFor = (drawer: Drawer, mm: number) => inCells(drawer) ? Math.ceil((mm + less(drawer)) / CELL - 1e-6) * CELL : Math.ceil(mm - 1e-6)

/** How many pockets go in a holder this size. */
function counted(drawer: Drawer, item: DrawerItem): DrawerItem {
  if (item.kind !== 'holder' || item.counted) return item
  const { wall } = drawer
  const fits = (side: number, size: number) => Math.max(1, Math.floor((side - less(drawer) - wall + 1e-6) / (size + item.clearance! + wall)))
  return { ...item, columns: fits(item.width, item.across!), rows: fits(item.depth, item.along!) }
}

/** The item for a thing to add, at the front left; `id` must be new to the drawer. */
export function itemFor(thing: Thing, drawer: Drawer, id: string): DrawerItem {
  const { wall } = drawer
  const base = { id, label: thing.label, x: 0, y: 0, columns: thing.columns ?? 1, rows: thing.rows ?? 1 }
  if (!thing.holds) {
    const [width, depth, height] = thing.inside!
    return { ...base, kind: 'bin', width: sideFor(drawer, width + wall * (base.columns + 1)), depth: sideFor(drawer, depth + wall * (base.rows + 1)),
      height: Math.min(inCells(drawer) ? Math.ceil(height / UNIT + 1) * UNIT : height, highest(drawer, 'bin')), ...(thing.scoop && { scoop: true }), ...(thing.notch && { notch: true }), ...(thing.ledge && { ledge: true }) }
  }
  const { shape, size: [across, along, tall] } = thing.holds
  const clearance = 0.6
  const size = (one: number, count: number) => sideFor(drawer, count * (one + clearance + wall) + wall)
  // Lying down, half of it is sunk in; standing, a little under half, with room to close the drawer over it.
  const under = inCells(drawer) ? liftOf(drawer) + GRID_FLOOR : drawer.floor
  const lying = shape === 'round' && tall + under + 1 > drawer.height
  if (lying) {
    return counted(drawer, { ...base, kind: 'holder', rows: 1, width: size(across, base.columns), depth: size(tall, 1), height: heightOver(drawer, (across + clearance) / 2),
      pocket: 'lying', across, along: tall, clearance, tall })
  }
  const sunk = Math.min(Math.max(6, Math.round(tall * 0.4)), round(highest(drawer, 'holder') - (inCells(drawer) ? FOOT + 0.8 : drawer.floor)))
  return counted(drawer, { ...base, kind: 'holder', width: size(across, base.columns), depth: size(along, base.rows), height: heightOver(drawer, sunk),
    pocket: shape, across, along, pocket_depth: sunk, clearance, tall })
}

type Rect = Pick<DrawerItem, 'x' | 'y' | 'width' | 'depth'>
const overlap = (a: Rect, b: Rect, gap = 0) => a.x < b.x + b.width + gap - EPS && b.x < a.x + a.width + gap - EPS &&
  a.y < b.y + b.depth + gap - EPS && b.y < a.y + a.depth + gap - EPS

/** The place nearest the front, then the left, where something this size goes. */
export function freeSpot(drawer: Drawer, size: { width: number; depth: number }): { x: number; y: number } | undefined {
  const room = roomOf(drawer)
  const gap = gapOf(drawer)
  const xs = [0, ...drawer.items.map((item) => round(item.x + item.width + gap))].sort((a, b) => a - b)
  const ys = [0, ...drawer.items.map((item) => round(item.y + item.depth + gap))].sort((a, b) => a - b)
  for (const y of ys) {
    for (const x of xs) {
      const at = { x, y, width: size.width, depth: size.depth }
      if (x + size.width <= room.width + EPS && y + size.depth <= room.depth + EPS && !drawer.items.some((item) => overlap(at, item, gap))) return { x, y }
    }
  }
  return undefined
}

/** Turned a quarter, about its front left corner. */
export function turned(item: DrawerItem): DrawerItem {
  const next = { ...item, width: item.depth, depth: item.width, columns: item.rows, rows: item.columns }
  if (item.kind === 'holder') {
    Object.assign(next, { across: item.along, along: item.across })
    if (item.pocket === 'lying') next.pocket = 'lying_across'
    if (item.pocket === 'lying_across') next.pocket = 'lying'
  }
  return next
}

/** The drawer with `item` in its first free place, turned if it only goes in that way; undefined when it doesn't. */
export function placed(drawer: Drawer, item: DrawerItem): Drawer | undefined {
  for (const each of [item, turned(item)]) {
    const spot = freeSpot(drawer, each)
    if (spot) return { ...drawer, items: [...drawer.items, { ...each, ...spot }] }
  }
  return undefined
}

/** The empty drawer filled with plain bins, `columns` × `rows` of them; `id` gives each its own. Gridfinity's cells are shared
 * out whole, so there are never more bins than cells. */
export function gridOf(drawer: Drawer, columns: number, rows: number, id: () => string): Drawer {
  const [room, gap] = [roomOf(drawer), gapOf(drawer)]
  const share = (side: number, count: number) => {
    const cells = side / CELL
    if (inCells(drawer)) count = Math.min(count, cells)
    // Rounded down, so the last one never sticks out.
    const size = Math.floor((side - gap * (count - 1)) / count * 100) / 100
    return Array.from({ length: count }, (_, i) => inCells(drawer)
      ? [Math.floor(i * cells / count) * CELL, (Math.floor((i + 1) * cells / count) - Math.floor(i * cells / count)) * CELL] : [round(i * (size + gap)), size])
  }
  const across = share(room.width, columns)
  return { ...drawer, items: share(room.depth, rows).flatMap(([y, depth]) => across.map(([x, width]) => ({ ...itemFor(catalogue[0], drawer, id()), x, y, width, depth }))) }
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high))

/** The nearest of `places` within `reach`, or to a whole mm; with no reach, just where it is. In Gridfinity, to a cell. */
function snapped(drawer: Drawer, value: number, places: number[], reach: number): number {
  if (inCells(drawer)) return Math.round(value / CELL) * CELL
  if (!reach) return round(value)
  const near = places.reduce((best, place) => Math.abs(place - value) < Math.abs(best - value) ? place : best, Infinity)
  return round(Math.abs(near - value) <= reach ? near : Math.round(value))
}

/** `item` dragged to (x, y): against the drawer's sides and its neighbours, a gap apart or in line with them. */
export function movedTo(drawer: Drawer, item: DrawerItem, x: number, y: number, reach: number): DrawerItem {
  const room = roomOf(drawer)
  const others = drawer.items.filter((other) => other.id !== item.id)
  const along = (value: number, low: 'x' | 'y', size: 'width' | 'depth') => clamp(snapped(drawer, value, [0, room[size] - item[size],
    ...others.flatMap((other) => [other[low] + other[size] + gapOf(drawer), other[low] - gapOf(drawer) - item[size], other[low], other[low] + other[size] - item[size]])
  ], reach), 0, round(room[size] - item[size]))
  return { ...item, x: along(x, 'x', 'width'), y: along(y, 'y', 'depth') }
}

/** One side or corner of `item` dragged to (x, y): `sides` is -1, 0 or 1 for the low side, neither or the high one. */
export function resizedTo(drawer: Drawer, item: DrawerItem, sides: [number, number], x: number, y: number, reach: number): DrawerItem {
  const room = roomOf(drawer)
  const others = drawer.items.filter((other) => other.id !== item.id)
  const along = (side: number, value: number, low: 'x' | 'y', size: 'width' | 'depth') => {
    const [from, to] = [item[low], item[low] + item[size]]
    const least = inCells(drawer) ? CELL : SMALLEST
    if (!side) return { [low]: from, [size]: item[size] }
    const at = snapped(drawer, value, [0, room[size], ...others.flatMap((other) => [other[low] - gapOf(drawer), other[low] + other[size] + gapOf(drawer), other[low], other[low] + other[size]])], reach)
    const [a, b] = side < 0 ? [clamp(at, 0, to - least), to] : [from, clamp(at, from + least, room[size])]
    return { [low]: round(a), [size]: round(b - a) }
  }
  return counted(drawer, { ...item, ...along(sides[0], x, 'x', 'width'), ...along(sides[1], y, 'y', 'depth') })
}

/** `item` with some of it changed by hand: a holder's pockets are counted again for a new size, unless they were set. */
export function changed(drawer: Drawer, item: DrawerItem, changes: Partial<DrawerItem>): DrawerItem {
  const next = { ...item, ...changes }
  if (item.kind === 'holder' && ('columns' in changes || 'rows' in changes)) next.counted = true
  // A deeper pocket wants a higher Gridfinity holder, which the height's steps hide.
  if (item.kind === 'holder' && inCells(drawer) && !('height' in changes)) next.height = Math.max(next.height, heightOver(drawer, sunkOf(next)))
  return counted(drawer, next)
}

/** How far a holder's things go into it. */
const sunkOf = (item: DrawerItem) => item.pocket === 'lying' ? (item.across! + item.clearance!) / 2 : item.pocket === 'lying_across' ? (item.along! + item.clearance!) / 2 : item.pocket_depth!

/** A holder's pockets made another shape for the same thing: a round one stood up is as deep as wide, and one laid down is
 * as long as it stood tall. */
export function reshaped(drawer: Drawer, item: DrawerItem, pocket: Pocket): DrawerItem {
  const { across = 10, along = 10, pocket: before } = item
  const [thick, tall] = before === 'lying' ? [across, along] : before === 'lying_across' ? [along, across] : [across, item.tall ?? 40]
  const sunk = item.pocket_depth ?? Math.max(6, Math.round(tall * 0.4))
  const lying = pocket === 'lying' || pocket === 'lying_across'
  const next = { ...item, pocket, tall, ...(pocket === 'round' ? { across: thick, along: thick } : pocket === 'lying' ? { across: thick, along: tall }
    : pocket === 'lying_across' ? { across: tall, along: thick } : {}), ...(lying ? {} : { pocket_depth: sunk }) }
  return counted(drawer, { ...next, height: Math.max(item.height, heightOver(drawer, sunkOf(next))) })
}

/** The holders whose things stand out of the top of the drawer, so it won't close. */
export const standsOut = (drawer: Drawer) => drawer.items.filter((item) => {
  if (item.kind !== 'holder' || !item.tall) return false
  const lying = item.pocket === 'lying' ? item.across! : item.pocket === 'lying_across' ? item.along! : undefined
  return liftOf(drawer) + (lying === undefined ? item.height - item.pocket_depth! + item.tall : item.height + lying / 2) > drawer.height + EPS
})

/** `item` grown to take up the free room round it: sideways first, then front to back. */
export function grown(drawer: Drawer, item: DrawerItem): DrawerItem {
  const room = roomOf(drawer)
  const others = drawer.items.filter((other) => other.id !== item.id)
  const out = { ...item }
  const gap = gapOf(drawer)
  const along = (low: 'x' | 'y', size: 'width' | 'depth', acrossLow: 'x' | 'y', acrossSize: 'width' | 'depth') => {
    const beside = others.filter((other) => other[acrossLow] < out[acrossLow] + out[acrossSize] + gap - EPS && out[acrossLow] < other[acrossLow] + other[acrossSize] + gap - EPS)
    const before = beside.filter((other) => other[low] + other[size] <= out[low] + EPS).map((other) => other[low] + other[size] + gap)
    const after = beside.filter((other) => other[low] >= out[low] + out[size] - EPS).map((other) => other[low] - gap)
    const from = Math.min(out[low], Math.max(0, ...before))
    const to = Math.max(out[low] + out[size], Math.min(room[size], ...after))
    Object.assign(out, { [low]: round(from), [size]: round(to - from) })
  }
  along('x', 'width', 'y', 'depth')
  along('y', 'depth', 'x', 'width')
  return counted(drawer, out)
}

/** The drawer resized or its walls changed. Bins too high for it come down with it, as far as they can. */
export function redrawn(drawer: Drawer, changes: Partial<Omit<Drawer, 'items'>>): Drawer {
  const next = { ...drawer, ...changes }
  return { ...next, items: next.items.map((item) => counted(next, item.kind === 'bin' ? { ...item, height: Math.min(item.height, highest(next, 'bin')) } : item)) }
}

/** The same things laid out the other way: each takes the cells its size needs, or the size its cells were, in the first
 * place free for it, those nearest the front first. What finds no place is left where the first one stands, in red. */
export function switched(drawer: Drawer, system: Drawer['system']): Drawer {
  if (system === drawer.system) return drawer
  const next: Drawer = { ...drawer, system, items: [], ...(system === 'gridfinity' ? { lip: true, baseplate: true, fill: true, magnets: false, bed_width: 256, bed_depth: 256, ...onlyGrid(drawer) } : {}) }
  const room = roomOf(next)
  for (const item of [...drawer.items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const size = (mm: number, most: number) => system === 'gridfinity' ? clamp(Math.round(mm / CELL), 1, Math.max(1, most / CELL)) * CELL : round(Math.min(mm - 0.5, most))
    const height = item.kind === 'holder' ? heightOver(next, sunkOf(item)) : Math.min(system === 'gridfinity' ? Math.max(2, Math.round(item.height / UNIT)) * UNIT : item.height, highest(next, 'bin'))
    let made = counted(next, { ...item, width: size(item.width, room.width), depth: size(item.depth, room.depth), height })
    // A holder keeps room for one of what it holds.
    if (made.kind === 'holder') {
      const need = (mm: number, count: number) => sideFor(next, count * (mm + made.clearance! + next.wall) + next.wall)
      made = { ...made, width: Math.max(made.width, need(made.across!, made.counted ? made.columns : 1)), depth: Math.max(made.depth, need(made.along!, made.counted ? made.rows : 1)) }
    }
    const spot = freeSpot(next, made) ?? { x: 0, y: 0 }
    next.items.push({ ...made, ...spot })
  }
  return { ...next, items: drawer.items.map((item) => next.items.find((each) => each.id === item.id)!) }
}
/** What was chosen for Gridfinity before it was switched off. */
const onlyGrid = (drawer: Drawer): Partial<Drawer> => Object.fromEntries((['lip', 'magnets', 'baseplate', 'fill', 'bed_width', 'bed_depth'] as const)
  .flatMap((key) => drawer[key] === undefined ? [] : [[key, drawer[key]]]))

/** The baseplate's pieces, in cells: as few as fit the print bed, the leftover strip on the outer ones. None when even one
 * cell is too much for it. */
export function platesOf(drawer: Drawer): { x: number; y: number; columns: number; rows: number }[] {
  if (!inCells(drawer) || !drawer.baseplate) return []
  const [room, corner] = [roomOf(drawer), cornerOf(drawer)]
  const split = (side: number, strip: number, bed: number) => {
    const count = side / CELL
    const margin = drawer.fill ? Math.max(0, strip - drawer.clearance) : 0
    for (let pieces = 1; pieces <= count; pieces++) {
      const cuts = Array.from({ length: pieces }, (_, i) => [Math.floor(i * count / pieces), Math.floor((i + 1) * count / pieces)])
      if (cuts.every(([from, to]) => (to - from) * CELL + (Number(from === 0) + Number(to === count)) * margin <= bed + 1e-6)) return cuts
    }
    return []
  }
  const across = split(room.width, corner.x, drawer.bed_width ?? 256)
  return split(room.depth, corner.y, drawer.bed_depth ?? 256).flatMap(([y, back]) => across.map(([x, right]) => ({ x, y, columns: right - x, rows: back - y })))
}

/** What is wrong with the layout, by item: these are red in the plan, and nothing is made until they are put right. */
export function problemsOf(drawer: Drawer): Map<string, string> {
  const room = roomOf(drawer)
  const found = new Map<string, string>()
  drawer.items.forEach((item, i) => {
    const say = (what: string) => { if (!found.has(item.id)) found.set(item.id, what) }
    if (item.x < -EPS || item.y < -EPS || item.x + item.width > room.width + EPS || item.y + item.depth > room.depth + EPS) say('It sticks out of the drawer.')
    if (topOf(drawer, item) > drawer.height + EPS) say(inCells(drawer) ? `It comes up to ${topOf(drawer, item)} mm, and the drawer is ${drawer.height} mm high.` : 'It is taller than the drawer.')
    const over = drawer.items.find((other, j) => i !== j && overlap(item, other))
    if (over) say(`It overlaps ${over.name ?? over.label}.`)
    const cell = (side: number, count: number) => (side - less(drawer) - drawer.wall) / count - drawer.wall
    const floor = inCells(drawer) ? GRID_FLOOR : drawer.floor
    const [across, along] = [cell(item.width, item.columns), cell(item.depth, item.rows)]
    if (item.kind === 'bin') {
      if (across < 4 || along < 4) say('Its compartments are under 4 mm wide.')
      if (item.height < floor + 1) say('It is too low for its floor.')
      else if (item.ledge && Math.min(along * 0.4, item.height - floor - 3.6) < 4) say('It is too small for a label ledge.')
    } else {
      if (across < item.across! + item.clearance! - 1e-6 || along < item.along! + item.clearance! - 1e-6) say(`${item.columns} × ${item.rows} pockets don’t fit.`)
      if (item.height - sunkOf(item) < (inCells(drawer) ? FOOT + 0.8 : Math.min(floor, 0.8)) - 1e-6) say('Its pockets go through the bottom.')
    }
  })
  return found
}

/** The layout's shape, checked where it crosses into the engine; what it means is the engine's to check. */
export function isDrawer(value: unknown): value is Drawer {
  if (!value || typeof value !== 'object') return false
  const drawer = value as Drawer
  const size = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e5
  const plain = (entry: unknown) => size(entry) || typeof entry === 'boolean' || (typeof entry === 'string' && entry.length <= 256)
  return ['exact', 'gridfinity'].includes(drawer.system) && [drawer.width, drawer.depth, drawer.height].every(size) && Array.isArray(drawer.items) && drawer.items.length <= MAX_ITEMS &&
    Object.entries(drawer).every(([key, entry]) => key === 'items' || plain(entry)) &&
    drawer.items.every((item) => !!item && typeof item === 'object' && typeof item.id === 'string' && typeof item.label === 'string' && Object.values(item).every(plain))
}
