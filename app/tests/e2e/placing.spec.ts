// Placing things on a face by hand: text, joints and holes follow the pointer, and their numbers say where they are.
import type { Page } from '@playwright/test'
import { command, distanceField, errors, expect, handleAt, launch, more, placeSpot, test } from './helpers'

const status = (page: Page) => page.getByTestId('engine-status')

/** Text open on the top of the starter box (40 × 30 × 20), with letters showing. */
async function textOnTop(page: Page, text = 'AB') {
  await expect(status(page)).toContainText('24000 mm³')
  await page.getByLabel('Planar face').selectOption({ label: 'Top · 1200 mm²' })
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Text', exact: true }).click()
  const form = page.getByRole('form', { name: 'Text settings' })
  await form.getByLabel('Text to place').fill(text)
  await expect(status(page)).toHaveAttribute('data-preview', 'shown')
  return form
}
const handle = (page: Page) => page.getByRole('button', { name: 'Drag the text' })

test('dragged text stays under the pointer, in perspective too', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await textOnTop(page)
  const [x, y] = await handleAt(handle(page))
  await page.mouse.move(x, y)
  await page.mouse.down()
  const to: [number, number] = [x + 130, y - 45]
  // Shift: no snapping, so the letters go exactly where the pointer does.
  await page.keyboard.down('Shift')
  await page.mouse.move(...to, { steps: 8 })
  await page.waitForTimeout(100)
  const box = (await handle(page).boundingBox())!
  const off = Math.hypot(box.x + box.width / 2 - to[0], box.y + box.height / 2 - to[1])
  await page.mouse.up()
  await page.keyboard.up('Shift')
  expect(off, 'pixels between the pointer and the text').toBeLessThan(2)
  await expect(errors(page)).toHaveCount(0)
})

test('an offset typed in inches is where the handle is', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  const form = await textOnTop(page, 'A')
  const [x0, y0] = await handleAt(handle(page))
  await more(form)
  await form.getByLabel('X offset').fill('0.4 in')
  const [x1, y1] = await handleAt(handle(page))
  await form.getByLabel('X offset').fill('10.16 mm')
  const [x2, y2] = await handleAt(handle(page))
  expect(Math.hypot(x1 - x0, y1 - y0)).toBeGreaterThan(20)
  expect(Math.hypot(x2 - x1, y2 - y1)).toBeLessThan(1)
})

test('text already made has the same handle when it is edited from History', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  const form = await textOnTop(page)
  await form.getByRole('button', { name: 'Apply' }).click()
  await expect(form).toBeHidden()
  await page.getByRole('button', { name: 'Edit Text', exact: true }).click()
  await handleAt(handle(page))
})

test('letters are grabbed anywhere, catch on the face\'s middle, and turn and size by their handles', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  const form = await textOnTop(page, 'WIDE')
  await more(form)
  const x = form.getByLabel('X offset')
  const [x0, y0] = await handleAt(handle(page))
  // Pressed on the W, well away from the dot: the text comes along, to a place of its own.
  await page.mouse.move(x0 - 34, y0 - 14)
  await page.mouse.down()
  await page.mouse.move(x0 - 34 + 70, y0 - 14 + 20, { steps: 6 })
  await expect(page.locator('canvas')).toHaveAttribute('data-letters', /\d/)
  await page.mouse.up()
  await expect(x).not.toHaveValue('0 mm')
  // Back near the middle: it catches on it exactly.
  const [x1, y1] = await handleAt(handle(page))
  await page.mouse.move(x1, y1)
  await page.mouse.down()
  await page.mouse.move(x0 + 3, y0 + 2, { steps: 6 })
  await page.mouse.up()
  await expect(x).toHaveValue('0 mm')
  await expect(form.getByLabel('Y offset')).toHaveValue('0 mm')
  // The arrow keys nudge it, 0.25 mm a press.
  await page.keyboard.press('ArrowRight')
  await expect(x).toHaveValue('0.25 mm')
  await page.keyboard.press('ArrowLeft')

  const drag = async (name: string, by: [number, number]) => {
    const [fromX, fromY] = await handleAt(page.getByRole('button', { name }))
    await page.mouse.move(fromX, fromY)
    await page.mouse.down()
    await page.mouse.move(fromX + by[0], fromY + by[1], { steps: 6 })
    await page.mouse.up()
  }
  await drag('Size the text', [-20, -8])
  await expect.poll(async () => parseFloat(await form.getByLabel('Height').inputValue())).toBeLessThan(8)
  await drag('Turn the text', [60, 30])
  await expect(form.getByLabel('Rotation')).not.toHaveValue('0°')
  // Turned and sized, its middle stays where it was put.
  await expect(x).toHaveValue('0 mm')
  await form.getByRole('button', { name: 'Apply' }).click()
  await expect(form).toBeHidden()
  await expect(errors(page)).toHaveCount(0)
})

test('text over the edge of its face says so', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  const form = await textOnTop(page)
  await expect(form.getByRole('status', { name: 'Text placing' })).toHaveCount(0)
  const left = page.getByLabel('Text from left, on the model')
  await expect(left).toHaveValue('20')
  await left.fill('38')
  await left.press('Enter')
  await expect(form.getByRole('status', { name: 'Text placing' })).toContainText('off the face')
})

test('a hole is measured from the left and bottom edges, on the model too', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await page.getByLabel('Planar face').selectOption({ label: 'Top · 1200 mm²' })
  await command(page, 'Hole')
  const hole = page.getByRole('form', { name: 'Hole' })
  const positions = hole.getByRole('group', { name: 'Hole positions' })
  await expect(positions.getByLabel('Hole 1 from left (mm)')).toHaveValue('20')
  const onModel = page.getByLabel('Hole 1 from left, on the model')
  await onModel.fill('1 cm')
  await onModel.press('Enter')
  await expect(positions.getByLabel('Hole 1 from left (mm)')).toHaveValue('10')
  await positions.getByRole('button', { name: 'One hole more' }).click()
  await expect(positions.getByRole('status', { name: 'Hole ratings' })).toContainText('2 holes')
  await placeSpot(positions, 'Hole', 2, '33', '6')
  // A click on the first dot shows the first one's numbers, and moves nothing.
  const [x, y] = await handleAt(page.locator('[data-model-handle="hole-0"]'))
  await page.mouse.click(x, y)
  await expect(positions.getByLabel('Hole 1 from left (mm)')).toHaveValue('10')
  await expect(await distanceField(positions, 'Hole', 2)).toHaveValue('33')
  await expect(errors(page)).toHaveCount(0)
})
