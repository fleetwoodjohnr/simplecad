import { describe, expect, it } from 'vitest'
import { catalogue, changed, cornerOf, freeSpot, gridOf, grown, isDrawer, itemFor, movedTo, newDrawer, placed, platesOf, problemsOf, redrawn, reshaped, resizedTo, roomOf,
  standsOut, switched, turned, type Drawer, type DrawerItem } from '@/shared/organizer'

const thing = (label: string) => catalogue.find((each) => each.label === label)!
const bin = (id: string, x: number, y: number, width = 50, depth = 50): DrawerItem =>
  ({ id, label: id, kind: 'bin', x, y, width, depth, height: 30, columns: 1, rows: 1 })
const drawer = (...items: DrawerItem[]): Drawer => ({ ...newDrawer, width: 302, depth: 202, items })

describe('what goes in a drawer', () => {
  it('everything in the catalogue fits a large drawer, as made', () => {
    for (const height of [20, 50, 90]) {
      for (const each of catalogue) {
        const made = placed({ ...newDrawer, width: 600, depth: 500, height }, itemFor(each, { ...newDrawer, height }, 'a'))!
        expect([each.label, height, ...problemsOf(made).values()]).toEqual([each.label, height])
        expect(isDrawer(made)).toBe(true)
        // Asking again how many pockets fit gives the same number.
        expect(changed(made, made.items[0], {})).toEqual(made.items[0])
      }
    }
  })

  it('stands batteries up when the drawer closes over them, and lays them down when it does not', () => {
    expect(itemFor(thing('AA batteries'), { ...newDrawer, height: 60 }, 'a')).toMatchObject({ pocket: 'round', columns: 4, rows: 2 })
    const lying = itemFor(thing('AA batteries'), { ...newDrawer, height: 50 }, 'a')
    expect(lying).toMatchObject({ pocket: 'lying', across: 14.5, along: 50.5, rows: 1 })
    const low = { ...newDrawer, height: 50 }
    expect(standsOut({ ...low, items: [lying] })).toEqual([])
    const stood = reshaped(low, lying, 'round')
    expect(stood).toMatchObject({ across: 14.5, along: 14.5, tall: 50.5, pocket_depth: 20 })
    expect(standsOut({ ...low, items: [stood] })).toEqual([stood])
    expect(reshaped(low, stood, 'lying_across')).toMatchObject({ across: 50.5, along: 14.5 })
  })

  it('takes the first free place from the front left, a gap apart', () => {
    expect(freeSpot(drawer(), bin('b', 0, 0))).toEqual({ x: 0, y: 0 })
    expect(freeSpot(drawer(bin('a', 0, 0)), bin('b', 0, 0))).toEqual({ x: 50.5, y: 0 })
    expect(freeSpot(drawer(bin('a', 0, 0, 280)), bin('b', 0, 0))).toEqual({ x: 0, y: 50.5 })
    expect(freeSpot(drawer(bin('a', 0, 0, 300, 200)), bin('b', 0, 0))).toBeUndefined()
    // Only sideways.
    expect(placed(drawer(), bin('b', 0, 0, 60, 290))!.items[0]).toMatchObject({ width: 290, depth: 60 })
    expect(placed(drawer(), bin('b', 0, 0, 290, 290))).toBeUndefined()
  })
})

describe('moving and resizing in the plan', () => {
  const two = drawer(bin('a', 0, 0), bin('b', 100, 100))
  it('pulls to a neighbour and the drawer, and stays inside it', () => {
    expect(movedTo(two, two.items[1], 52, 1, 4)).toMatchObject({ x: 50.5, y: 0 })
    expect(movedTo(two, two.items[1], 120.3, 90.4, 4)).toMatchObject({ x: 120, y: 90 })
    expect(movedTo(two, two.items[1], 900, -50, 4)).toMatchObject({ x: 250, y: 0 })
    expect(movedTo(two, two.items[1], 52, 1, 0)).toMatchObject({ x: 52, y: 1 })
  })
  it('moves only the side dragged', () => {
    expect(resizedTo(two, two.items[1], [-1, 0], 52, 0, 4)).toMatchObject({ x: 50.5, y: 100, width: 99.5, depth: 50 })
    expect(resizedTo(two, two.items[1], [1, 1], 999, 999, 4)).toMatchObject({ x: 100, y: 100, width: 200, depth: 100 })
    expect(resizedTo(two, two.items[1], [1, 0], 20, 0, 4)).toMatchObject({ x: 100, width: 10 })
  })
  it('counts the pockets again for a new size, until they are set by hand', () => {
    const open = { ...newDrawer, height: 60 }
    const cells = itemFor(thing('AA batteries'), open, 'a')
    const wide = resizedTo({ ...open, items: [cells] }, cells, [1, 0], 200, 0, 0)
    expect(wide.columns).toBe(12)
    const set = changed(open, wide, { columns: 5 })
    expect(changed(open, set, { width: 150 }).columns).toBe(5)
    expect(changed(open, set, { counted: false, width: 150 }).columns).toBe(9)
  })
  it('grows to the neighbours and the sides, and turns back to what it was', () => {
    const room = roomOf(two)
    const out = grown(two, two.items[0])
    expect(out).toMatchObject({ x: 0, y: 0, width: room.width, depth: 99.5 })
    expect(problemsOf({ ...two, items: [out, two.items[1]] }).size).toBe(0)
    const lying = itemFor(thing('AA batteries'), newDrawer, 'a')
    expect(turned(lying)).toMatchObject({ pocket: 'lying_across', across: 50.5, along: 14.5, columns: 1, rows: 4 })
    expect(turned(turned(lying))).toEqual(lying)
  })
})

describe('Gridfinity', () => {
  const grid: Drawer = { ...switched(newDrawer, 'gridfinity'), width: 300, depth: 400, height: 50 }
  it('takes whole cells, in the middle of the drawer', () => {
    expect(roomOf(grid)).toEqual({ width: 294, depth: 378 })
    expect(cornerOf(grid)).toEqual({ x: 3, y: 11 })
    for (const height of [35, 50, 90]) {
      for (const magnets of [false, true]) {
        for (const each of catalogue) {
          const open = { ...grid, width: 600, depth: 500, height, magnets }
          const made = placed(open, itemFor(each, open, 'a'))!
          expect([each.label, height, magnets, ...problemsOf(made).values()]).toEqual([each.label, height, magnets])
          expect([made.items[0].width % 42, made.items[0].depth % 42, made.items[0].height % 7]).toEqual([0, 0, 0])
        }
      }
    }
  })
  it('moves and resizes by cells', () => {
    const made = placed(grid, itemFor(thing('Sticky notes'), grid, 'a'))!
    expect(made.items[0]).toMatchObject({ width: 84, depth: 84 })
    expect(movedTo(made, made.items[0], 60, 100, 5)).toMatchObject({ x: 42, y: 84 })
    expect(movedTo(made, made.items[0], 999, 999, 5)).toMatchObject({ x: 210, y: 294 })
    expect(resizedTo(made, made.items[0], [1, 0], 30, 0, 5)).toMatchObject({ width: 42 })
    expect(grown(made, made.items[0])).toMatchObject({ width: 294, depth: 378 })
  })
  it('cuts the baseplate to fit the bed, the strip round it counted', () => {
    expect(platesOf(grid)).toEqual([{ x: 0, y: 0, columns: 3, rows: 4 }, { x: 3, y: 0, columns: 4, rows: 4 }, { x: 0, y: 4, columns: 3, rows: 5 }, { x: 3, y: 4, columns: 4, rows: 5 }])
    // Six cells are 252 mm: with 9 mm of strip each side they don't fit 256, and without it they do.
    const six = { ...grid, width: 272, depth: 272 }
    expect(platesOf(six)).toHaveLength(4)
    expect(platesOf({ ...six, fill: false })).toHaveLength(1)
    expect(platesOf({ ...grid, bed_width: 50, fill: false }).length).toBe(7 * 2)
    expect(platesOf({ ...grid, baseplate: false })).toEqual([])
  })
  it('switches a layout there and back with everything in it', () => {
    const start = ['AA batteries', 'Pens', 'Sticky notes', 'SD cards', 'Paper clips'].reduce((all, label, i) => placed(all, itemFor(thing(label), all, String(i)))!, newDrawer as Drawer)
    const there = switched(start, 'gridfinity')
    expect([...problemsOf(there)]).toEqual([])
    const back = switched(there, 'exact')
    expect([...problemsOf(back)]).toEqual([])
    expect(back.items.map((item) => item.id)).toEqual(['0', '1', '2', '3', '4'])
  })
})

describe('a drawer filled with bins', () => {
  let next = 0
  const filled = (from: Drawer, columns: number, rows: number) => gridOf(from, columns, rows, () => String(next++))
  it('takes up the whole drawer, whatever its size divides into', () => {
    for (const [columns, rows] of [[1, 1], [3, 3], [7, 4], [14, 14]]) {
      const made = filled({ ...newDrawer, width: 301.3, depth: 417.7 }, columns, rows)
      expect(made.items).toHaveLength(columns * rows)
      expect([...problemsOf(made)]).toEqual([])
      const last = made.items.at(-1)!
      expect(roomOf(made).width - last.x - last.width).toBeLessThan(0.2)
      expect(roomOf(made).depth - last.y - last.depth).toBeLessThan(0.2)
    }
  })
  it('shares out Gridfinity’s cells, and never makes more bins than there are', () => {
    const made = filled(switched(newDrawer, 'gridfinity'), 3, 14)
    // 7 × 9 cells.
    expect(made.items.slice(0, 3).map((item) => item.width / 42)).toEqual([2, 2, 3])
    expect(made.items).toHaveLength(3 * 9)
    expect([...problemsOf(made)]).toEqual([])
  })
})

describe('what is wrong with a layout', () => {
  const said = (found: Drawer) => [...problemsOf(found)]
  it('says so for each part', () => {
    expect(said(drawer(bin('a', 0, 0), bin('b', 40, 0)))).toEqual([['a', 'It overlaps b.'], ['b', 'It overlaps a.']])
    expect(said(drawer(bin('a', 260, 0)))).toEqual([['a', 'It sticks out of the drawer.']])
    expect(said(drawer({ ...bin('a', 0, 0), height: 51 }))).toEqual([['a', 'It is taller than the drawer.']])
    expect(said(drawer({ ...bin('a', 0, 0), columns: 12 }))).toEqual([['a', 'Its compartments are under 4 mm wide.']])
    expect(said(drawer({ ...itemFor(thing('SD cards'), newDrawer, 'a'), columns: 9 }))).toEqual([['a', '9 × 6 pockets don’t fit.']])
    expect(said(drawer(bin('a', 0, 0), bin('b', 50, 0)))).toEqual([])
  })
  it('brings bins down with a lower drawer', () => {
    expect(redrawn(drawer(bin('a', 0, 0)), { height: 20 }).items[0].height).toBe(20)
  })
  it('refuses what is not a layout', () => {
    for (const bad of [null, {}, { ...newDrawer, system: 'other' }, { ...newDrawer, width: NaN }, { ...newDrawer, items: [{ id: 1 }] },
      { ...newDrawer, items: [{ ...bin('a', 0, 0), label: 'x'.repeat(300) }] }, { ...newDrawer, extra: {} }, { ...newDrawer, items: Array(201).fill(bin('a', 0, 0)) }]) {
      expect(isDrawer(bad)).toBe(false)
    }
  })
})
