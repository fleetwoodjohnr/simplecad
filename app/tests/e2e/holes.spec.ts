// Making holes: a picked face drills at its middle unless the hole is placed elsewhere.
import type { Page } from '@playwright/test'
import { command, errors, expect, launch, partAt, test } from './helpers'

const status = (page: Page) => page.getByTestId('engine-status')

/** The starter box and, well away from it, a cylinder of radius 10 and height 20. */
async function boxAndCylinder() {
  const launched = await launch()
  const { page } = launched
  await expect(status(page)).toContainText('24000 mm³')
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await shape.getByLabel('Shape type').selectOption('cylinder')
  await shape.getByLabel('Radius').fill('10')
  await shape.getByLabel('Height').fill('20')
  await shape.getByRole('button', { name: 'Create', exact: true }).click()
  await command(page, 'Move')
  const move = page.getByRole('form', { name: 'Move', exact: true })
  await move.getByLabel('Body').selectOption({ index: 1 })
  await move.getByLabel('X (mm)').fill('80')
  await move.getByRole('button', { name: 'Apply' }).click()
  await expect(move).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(400)
  return launched
}

test('a hole on a round face goes in its middle, wherever the face was clicked', { tag: '@viewport' }, async () => {
  const { page } = await boxAndCylinder()
  // 20 px off the top face's middle: any hole nearly as wide as the cylinder, drilled there, would break out of it.
  await page.mouse.click(...await partAt(page, 1))
  await expect(page.getByLabel('Planar face').locator('option:checked')).toContainText('Cylinder · Top')
  await command(page, 'Hole')
  const hole = page.getByRole('form', { name: 'Hole' })
  await hole.getByLabel('Diameter').fill('19 mm')
  await hole.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByRole('list', { name: 'Model history' }).locator('li').last()).toContainText('Hole')
  // 24000 + π·10²·20 − π·9.5²·20: the whole hole inside the cylinder, so in its middle.
  await expect(status(page)).toContainText('24612.6')
  await expect(errors(page)).toHaveCount(0)
})

test('holes are placed by dragging or typing, several in one step, and moved again from History', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  const faces = page.getByLabel('Planar face')
  await faces.focus()
  await faces.selectOption({ label: (await faces.locator('option', { hasText: 'Top' }).first().innerText()).trim() })
  await faces.blur()
  await command(page, 'Hole')
  const hole = page.getByRole('form', { name: 'Hole' })
  await hole.getByLabel('Diameter').fill('6 mm')
  const ratings = page.getByRole('status', { name: 'Hole ratings' })
  await expect(ratings).toContainText('1 hole, in the middle of the face.')
  const dot = (i: number) => page.locator(`[data-model-handle="hole-${i}"]`)
  await expect(dot(0)).toHaveAttribute('data-tone', 'ok')

  const positions = hole.getByRole('group', { name: 'Hole positions' })
  await positions.getByText('Positions', { exact: true }).click()
  await positions.getByRole('button', { name: 'Add' }).click()
  await expect(ratings).toContainText('2 holes, placed by you.')
  const type = async (label: string, value: string) => {
    const field = positions.getByLabel(label)
    await field.fill(value)
    await field.press('Enter')
    await expect(field).toHaveValue(value)
  }
  // Off the face: it says so, and Apply waits.
  await type('Hole 2 U (mm)', '100')
  await expect(ratings).toContainText('Hole 2 is off the face')
  await expect(hole.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await type('Hole 2 U (mm)', '10')
  await type('Hole 2 V (mm)', '0')
  await expect(dot(1)).toHaveAttribute('data-tone', 'ok')

  // Dragged with Shift, it goes where it is dropped: its typed numbers follow.
  const centre = async (i: number) => {
    const box = (await dot(i).boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  await page.waitForTimeout(200)
  const from = await centre(0)
  await page.keyboard.down('Shift')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x - 30, from.y, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect.poll(async () => [await positions.getByLabel('Hole 1 U (mm)').inputValue(), await positions.getByLabel('Hole 1 V (mm)').inputValue()].join())
    .not.toBe('0,0')
  await type('Hole 1 U (mm)', '-10')
  await type('Hole 1 V (mm)', '0')
  await hole.getByRole('button', { name: 'Apply' }).click()
  await expect(hole).toHaveCount(0)
  // Two 6 mm holes through 20 mm.
  await expect(status(page)).toContainText('22869')

  await page.getByRole('button', { name: 'Edit Hole' }).click()
  await expect(ratings).toContainText('2 holes, placed by you.')
  await expect(dot(1)).toBeVisible()
  await hole.getByRole('group', { name: 'Hole positions' }).getByText('Positions', { exact: true }).click()
  await hole.getByRole('button', { name: 'Remove hole 2' }).click()
  await expect(ratings).toContainText('1 hole')
  await hole.getByRole('button', { name: 'Apply' }).click()
  await expect(hole).toHaveCount(0)
  await expect(status(page)).toContainText('23434')
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status(page)).toContainText('22869')
  await expect(errors(page)).toHaveCount(0)
})
