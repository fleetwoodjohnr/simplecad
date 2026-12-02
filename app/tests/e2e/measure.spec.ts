// Measure (brief §15): what the panel reads comes from the exact geometry. Known dimensions: the distance between two
// parallel faces' planes, hole-to-hole (axis to axis) distance, angles, a ball's radius.
import type { Page } from '@playwright/test'
import { command, edgePoints, errors, expect, launch, test } from './helpers'

const tools = (page: Page) => page.getByRole('toolbar', { name: 'Modeling tools' })
const panel = (page: Page) => page.getByRole('region', { name: 'Measure' })
const reading = (page: Page, label: string) => panel(page).getByText(label, { exact: true }).locator('..').locator('dd')
const faceList = (page: Page) => page.getByLabel('Planar face')

async function measureFaces(page: Page) {
  await tools(page).getByRole('button', { name: 'Measure', exact: true }).click()
  await panel(page).getByLabel('Measure selection').selectOption('face')
}
async function makeShape(page: Page, type: string, fields: Record<string, string>) {
  await tools(page).getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await shape.getByLabel('Shape type').selectOption(type)
  for (const [label, value] of Object.entries(fields)) await shape.getByLabel(label).fill(value)
  await shape.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(shape).toBeHidden()
}

test('parallel faces read the distance between their planes, and faces at an angle read the angle', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await measureFaces(page)
  await faceList(page).selectOption({ label: 'Top · 1200 mm²' })
  await faceList(page).selectOption({ label: 'Bottom · 1200 mm²' })
  await expect(reading(page, 'Distance between planes')).toHaveText('20 mm')
  await expect(reading(page, 'Minimum distance')).toHaveText('20 mm')
  // Not parallel: the angle, and no distance between planes.
  await panel(page).getByRole('button', { name: /^Remove Bottom/ }).click()
  await faceList(page).selectOption({ label: 'Front · 800 mm²' })
  await expect(reading(page, 'Angle')).toHaveText('90 °')
  await expect(panel(page).getByText('Distance between planes', { exact: true })).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

test('two round faces read how far apart their axes are, whatever their height, and no angle where parallel', { tag: '@viewport' }, async () => {
  const { page } = await launch({ empty: true })
  await makeShape(page, 'cylinder', { Radius: '5', Height: '10' })
  await page.keyboard.press('Escape')
  await makeShape(page, 'cylinder', { Radius: '3', Height: '20' })
  await page.keyboard.press('Escape')
  // The second 30 along and 40 across, and 3 up: the axes 50 apart, their middles 8 apart in height too.
  await command(page, 'Move')
  const move = page.getByRole('form', { name: 'Move', exact: true })
  await move.getByLabel('Body').selectOption({ index: (await move.getByLabel('Body').locator('option').count()) - 1 })
  await move.getByLabel('X (mm)').fill('30')
  await move.getByLabel('Y (mm)').fill('40')
  await move.getByLabel('Z (mm)').fill('3')
  await move.getByRole('button', { name: 'Apply' }).click()
  await expect(move).toHaveCount(0)
  await page.keyboard.press('Escape')

  await measureFaces(page)
  await faceList(page).selectOption({ label: 'Cylinder · Curved · 314.16 mm²' })
  await expect(reading(page, 'Diameter')).toHaveText('10 mm')
  await faceList(page).selectOption({ label: 'Cylinder2 · Curved · 376.99 mm²' })
  await expect(reading(page, 'Axis distance')).toHaveText('50 mm')
  await expect(reading(page, 'Centre distance')).toHaveText('50.636 mm')
  // Parallel axes have no angle between them.
  await expect(panel(page).getByText('Axis angle', { exact: true })).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

test('a ball reads its radius and diameter', { tag: '@viewport' }, async () => {
  const { page } = await launch({ empty: true })
  await makeShape(page, 'sphere', { Radius: '7' })
  await page.keyboard.press('Escape')
  await measureFaces(page)
  await faceList(page).selectOption({ label: 'Curved · 615.75 mm²' })
  await expect(reading(page, 'Radius')).toHaveText('7 mm')
  await expect(reading(page, 'Diameter')).toHaveText('14 mm')
  await expect(errors(page)).toHaveCount(0)
})

test('two edges read the angle between them: at their corner, or between the lines', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await tools(page).getByRole('button', { name: 'Measure', exact: true }).click()
  await panel(page).getByLabel('Measure selection').selectOption('edge')
  const points = await edgePoints(page)
  expect(points.length).toBeGreaterThan(3)
  // Any two of a box's edges: they meet at a corner (90°), are parallel (0° between lines) or pass each other at 90°.
  await page.mouse.click(...points[0])
  await expect(reading(page, 'Length')).toBeVisible()
  await page.mouse.click(...points[1])
  const angle = panel(page).getByText(/^Angle( between lines)?$/)
  await expect(angle).toHaveCount(1)
  const text = await angle.locator('..').locator('dd').textContent()
  expect(['90 °', '0 °']).toContain(text)
  await expect(errors(page)).toHaveCount(0)
})
