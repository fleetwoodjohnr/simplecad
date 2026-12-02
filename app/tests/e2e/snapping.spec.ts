// Magnetic snapping: points taken from the exact geometry, on parts of any size.
import type { Page } from '@playwright/test'
import { command, errors, expect, launch, partAt, test } from './helpers'

const canvas = (page: Page) => page.locator('canvas')

/** The snap Measure shows with the pointer at (x, y), nudged until one shows. */
async function snapAt(page: Page, x: number, y: number) {
  let snap: string | null = ''
  for (let nudge = 0; nudge < 30 && !snap; nudge++) {
    await page.mouse.move(x + (nudge % 2), y)
    await page.waitForTimeout(50)
    snap = await canvas(page).getAttribute('data-measure-snap')
  }
  return snap ? JSON.parse(snap) as { kind: string; point: number[] } : undefined
}

/** Where edges show in the window: their middles. */
async function edgeAnchors(page: Page) {
  await expect(canvas(page)).toHaveAttribute('data-edge-anchors', /\d/)
  return (JSON.parse((await canvas(page).getAttribute('data-edge-anchors'))!) as (number[] | null)[]).filter((a) => a !== null) as number[][]
}

test('a part with many faces offers its corners and midpoints like any other', { tag: '@viewport' }, async () => {
  const { page } = await launch({ empty: true })
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await shape.getByLabel('Shape type').selectOption('polygon_prism')
  await shape.getByLabel('Sides').fill('100')
  await shape.getByLabel('Across flats').fill('60')
  await shape.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(shape).toBeHidden()
  await command(page, 'Measure')
  await expect(page.getByRole('region', { name: 'Measure' }).getByLabel('Measure selection')).toHaveValue('point')
  const kinds = new Set<string>()
  for (const [x, y] of (await edgeAnchors(page)).slice(0, 12)) {
    const snap = await snapAt(page, x, y)
    if (snap) kinds.add(snap.kind)
  }
  expect([...kinds].some((kind) => kind === 'midpoint' || kind === 'vertex'), `snaps offered: ${[...kinds]}`).toBe(true)
  await expect(errors(page)).toHaveCount(0)
})

/** Where points of the starter box's top face (z = 20) show in the window, from the middles of its four top edges:
 * the plane's own perspective, solved from the four. */
async function onTop(page: Page): Promise<(x: number, y: number) => [number, number]> {
  const anchors = await edgeAnchors(page)
  const known = [[20, 0], [20, 30], [0, 15], [40, 15]].map(([x, y]) => {
    const [u, v] = anchors.find(([, , px, py, pz]) => Math.hypot(px - x, py - y, pz - 20) < 0.01)!
    return { x, y, u, v }
  })
  // u = (a x + b y + c) / (g x + h y + 1), v likewise: eight unknowns from four points.
  const rows = known.flatMap(({ x, y, u, v }) => [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]])
  for (let column = 0; column < 8; column++) {
    const pivot = rows.slice(column).reduce((best, row, i) => Math.abs(row[column]) > Math.abs(rows[best][column]) ? column + i : best, column)
    ;[rows[column], rows[pivot]] = [rows[pivot], rows[column]]
    rows.forEach((row, i) => {
      if (i === column) return
      const factor = row[column] / rows[column][column]
      row.forEach((_, k) => { row[k] -= factor * rows[column][k] })
    })
  }
  const [a, b, c, d, e, f, g, h] = rows.map((row, i) => row[8] / row[i])
  return (x, y) => [(a * x + b * y + c) / (g * x + h * y + 1), (d * x + e * y + f) / (g * x + h * y + 1)]
}

const reading = (page: Page, label: string) =>
  page.getByRole('region', { name: 'Measure' }).locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('+ dd')

test('corner to corner measures exactly, Shift takes the plain point, and a kind switched off is passed over', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(page.getByTestId('engine-status')).toHaveText(/24000 mm³/)
  await command(page, 'Measure')
  const top = await onTop(page)
  const [first, second] = [top(0, 0), top(40, 0)]
  await expect.poll(async () => (await snapAt(page, ...first))?.kind).toBe('vertex')
  expect((await snapAt(page, ...first))?.point).toEqual([0, 0, 20])
  await expect(page.getByTestId('snap-label')).toHaveText('corner')
  await page.mouse.click(...first)
  await expect.poll(async () => (await snapAt(page, ...second))?.point).toEqual([40, 0, 20])
  await page.mouse.click(...second)
  await expect(reading(page, 'Distance')).toHaveText('40 mm')

  // Shift held: the point under the pointer on the part, no snapping.
  await page.keyboard.down('Shift')
  await expect.poll(async () => (await snapAt(page, ...first))?.kind).toMatch(/^(surface|edge)$/)
  await page.keyboard.up('Shift')
  await expect.poll(async () => (await snapAt(page, ...first))?.kind).toBe('vertex')

  // Corners switched off in Settings: something else is taken.
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('checkbox', { name: 'Corners' }).uncheck()
  await settings.getByRole('button', { name: 'Apply' }).click()
  await command(page, 'Measure')
  await expect.poll(async () => (await snapAt(page, ...first))?.kind).not.toBe('vertex')
  await expect(errors(page)).toHaveCount(0)
})

test('circle centres are exact, and a point picked on a curved face lands on the exact surface', { tag: '@viewport' }, async () => {
  const { page } = await launch({ empty: true })
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await shape.getByLabel('Shape type').selectOption('cylinder')
  await shape.getByLabel('Radius').fill('7')
  await shape.getByLabel('Height').fill('12')
  await shape.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(shape).toBeHidden()
  await page.keyboard.press('Escape')
  // A point on the top face; its circle's centre is found by looking around it.
  await partAt(page, 0)
  const near = (JSON.parse((await canvas(page).getAttribute('data-body-anchors'))!) as Record<string, [number, number]>)[0]
  await command(page, 'Measure')
  let top: [number, number] | undefined
  for (let ring = 0; ring <= 150 && !top; ring += 14) {
    for (let step = 0; step < (ring ? 12 : 1) && !top; step++) {
      const at: [number, number] = [near[0] + ring * Math.cos(step * Math.PI / 6), near[1] + ring * Math.sin(step * Math.PI / 6)]
      const snap = await snapAt(page, ...at)
      if (snap?.kind === 'center' && snap.point.join() === '0,0,12') top = at
    }
  }
  expect(top, 'the centre of the top circle').toBeDefined()
  await page.mouse.click(...top!)
  // Somewhere on the round side, below the top: only the surface is near.
  const box = (await canvas(page).boundingBox())!
  let side: [number, number] | undefined
  for (let down = 40; down < box.height / 2 && !side; down += 6) {
    const at: [number, number] = [top![0] + 25, top![1] + down]
    const snap = await snapAt(page, ...at)
    if (snap?.kind === 'surface' && snap.point[2] > 1 && snap.point[2] < 11 && Math.hypot(snap.point[0], snap.point[1]) > 5) side = at
  }
  expect(side, 'a point on the side').toBeDefined()
  await page.mouse.click(...side!)
  const across = await Promise.all(['ΔX', 'ΔY'].map(async (label) => Number((await reading(page, label).textContent())!.replace(' mm', ''))))
  // From the axis, exactly the radius: the on-screen mesh would be short of it.
  expect(Math.hypot(...across)).toBeCloseTo(7, 2)
  await expect(errors(page)).toHaveCount(0)
})
