// Making holes: a picked face drills at its middle unless the hole is placed elsewhere.
import path from 'node:path'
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

test('a hole in a round side goes where it was clicked, aimed at the axis, and slides along or turns', { tag: '@viewport' }, async () => {
  const { page } = await boxAndCylinder()
  const [x, y] = await partAt(page, 1)
  const bar = page.getByRole('toolbar', { name: 'Selection tools' })
  const side = bar.getByRole('button', { name: 'Thread', exact: true })
  // The anchor is on the cylinder's top; its side is below that on screen.
  for (let below = 40; below <= 200 && !await side.isVisible(); below += 10) {
    await page.mouse.click(x - 20, y + below)
    await page.waitForTimeout(250)
  }
  await bar.getByRole('button', { name: 'Hole', exact: true }).click()
  const hole = page.getByRole('form', { name: 'Hole' })
  const ratings = page.getByRole('status', { name: 'Hole ratings' })
  await hole.getByLabel('Diameter').fill('4 mm')
  await expect(ratings).toContainText('aimed at the axis')
  const along = hole.getByLabel('Distance along')
  const angle = hole.getByLabel('Angle around (°)')
  const dot = page.locator('[data-model-handle="hole-0"]')
  await expect(dot).toHaveAttribute('data-tone', 'ok')

  // Past an end it says so; off the face entirely, Apply waits.
  await along.fill('19.5 mm')
  await expect(ratings).toContainText('breaks out of an end')
  await along.fill('30 mm')
  await expect(ratings).toContainText('off the round face')
  await expect(hole.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await along.fill('10 mm')
  await angle.fill('0')
  await expect(ratings).toContainText('aimed at the axis')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(500)

  // Dragged up the axis (up on screen), its distance along grows; the angle stays.
  const box = (await dot.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 12, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => parseFloat(await along.inputValue())).toBeGreaterThan(10.5)
  await expect(angle).toHaveValue('0')
  await along.fill('10 mm')
  await hole.getByRole('button', { name: 'Apply' }).click()
  await expect(hole).toHaveCount(0)
  // Through both walls of the 10 mm cylinder: about π·2²·20 less than 24000 + π·10²·20 = 30283.2.
  await expect.poll(async () => Number(/([\d.]+) mm³/.exec((await status(page).textContent()) ?? '')?.[1])).toBeLessThan(30283.2 - 235)
  const drilled = await status(page).textContent()

  await page.getByRole('button', { name: 'Edit Hole' }).click()
  await expect(ratings).toContainText('aimed at the axis')
  await expect(hole.getByLabel('Distance along')).toHaveValue('10 mm')
  await hole.getByLabel('Angle around (°)').fill('90')
  await hole.getByLabel('Distance along').fill('5 mm')
  await hole.getByRole('button', { name: 'Apply' }).click()
  await expect(hole).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Model history' }).locator('li')).toHaveCount(4)
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status(page)).toHaveText(drilled!)
  await expect(errors(page)).toHaveCount(0)
})

test('a dragged hole snaps onto the part’s own points, and its numbers can be measured from an edge or a point', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  const faces = page.getByLabel('Planar face')
  await faces.focus()
  await faces.selectOption({ label: (await faces.locator('option', { hasText: 'Top' }).first().innerText()).trim() })
  await faces.blur()
  await command(page, 'Hole')
  const hole = page.getByRole('form', { name: 'Hole' })
  await hole.getByLabel('Diameter').fill('4 mm')
  const positions = hole.getByRole('group', { name: 'Hole positions' })
  await positions.getByText('Positions', { exact: true }).click()
  const u = positions.getByLabel('Hole 1 U (mm)')
  const v = positions.getByLabel('Hole 1 V (mm)')
  const type = async (field: typeof u, value: string) => {
    await field.fill(value)
    await field.press('Enter')
    await expect(field).toHaveValue(value)
  }
  // The top is 40 × 30 about its middle. A little off the middle of its +U edge, then nudged 2 px: it lands on it.
  await type(u, '19.8')
  await type(v, '0.2')
  await expect(page.getByRole('status', { name: 'Hole ratings' })).toContainText('breaks out')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(500)
  const box = (await page.locator('[data-model-handle="hole-0"]').boundingBox())!
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 1, from.y, { steps: 2 })
  await page.mouse.up()
  await expect.poll(async () => [await u.inputValue(), await v.inputValue()].join()).toBe('20,0')

  // From the face's lower sides: on a rectangle, the distances from two edges.
  const measured = positions.getByLabel('Measure from')
  await measured.selectOption({ label: 'The face’s lower sides' })
  await expect(u).toHaveValue('40')
  await expect(v).toHaveValue('15')
  await type(u, '10')
  await type(v, '8')
  await measured.selectOption({ label: 'The middle of the face' })
  await expect(u).toHaveValue('-10')
  await expect(v).toHaveValue('-7')
  // From a corner of the part.
  await measured.selectOption({ label: 'Corner at U -20, V -15' })
  await expect(u).toHaveValue('10')
  await expect(positions).toContainText('U and V are in mm from the corner at U -20, V -15.')
  await type(u, '12')
  await measured.selectOption({ label: 'The middle of the face' })
  await expect(u).toHaveValue('-8')
  await hole.getByRole('button', { name: 'Apply' }).click()
  await expect(hole).toHaveCount(0)
  // One 4 mm hole through 20 mm: 24000 − π·4·20.
  await expect(status(page)).toContainText('23748.67')

  // The view moved away (a middle-button pan puts the model off to the left): editing brings the hole back into it.
  const view = (await page.locator('canvas').boundingBox())!
  await page.mouse.move(view.x + view.width - 10, view.y + view.height - 10)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(view.x + 10, view.y + view.height - 10, { steps: 5 })
  await page.mouse.up({ button: 'middle' })
  // Editing it, its own rim in the model is no target: a 3 px nudge moves it rather than springing back.
  await page.getByRole('button', { name: 'Edit Hole' }).click()
  await expect(page.getByRole('status', { name: 'Hole ratings' })).toContainText('1 hole')
  await positions.getByText('Positions', { exact: true }).click()
  await expect(u).toHaveValue('-8')
  await expect(page.locator('[data-model-handle="hole-0"]')).toBeVisible()
  await page.waitForTimeout(800)
  const saved = (await page.locator('[data-model-handle="hole-0"]').boundingBox())!
  await page.mouse.move(saved.x + saved.width / 2, saved.y + saved.height / 2)
  await page.mouse.down()
  await page.mouse.move(saved.x + saved.width / 2 + 3, saved.y + saved.height / 2, { steps: 3 })
  await page.mouse.up()
  await expect.poll(async () => [await u.inputValue(), await v.inputValue()].join()).not.toBe('-8,-7')
  await hole.getByRole('button', { name: 'Cancel' }).click()
  await expect(errors(page)).toHaveCount(0)
})

test('Hole is offered only where one can be drilled: not on a ball', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await shape.getByLabel('Shape type').selectOption('sphere')
  await shape.getByRole('button', { name: 'Create', exact: true }).click()
  await command(page, 'Move')
  const move = page.getByRole('form', { name: 'Move', exact: true })
  await move.getByLabel('Body').selectOption({ index: 1 })
  await move.getByLabel('X (mm)').fill('80')
  await move.getByRole('button', { name: 'Apply' }).click()
  await expect(move).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(500)
  await page.mouse.click(...await partAt(page, 1))
  const bar = page.getByRole('toolbar', { name: 'Selection tools' })
  // The ball's face is chosen: round, so Thread is listed, and anything asked about the face has had time to answer.
  await expect(bar.getByRole('button', { name: 'Thread', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  await expect(bar.getByRole('button', { name: 'Hole', exact: true })).toHaveCount(0)
  // Opened another way, it says where a hole can go, and Apply waits.
  await command(page, 'Hole')
  const hole = page.getByRole('form', { name: 'Hole' })
  await expect(hole).toContainText('Select a flat face or a round side.')
  await expect(hole.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await expect(hole.getByRole('status', { name: 'Hole ratings' })).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

/** The top face's Hole tool open on the starter box, 6 mm, its Positions list open. */
async function topHole() {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  const faces = page.getByLabel('Planar face')
  await faces.focus()
  await faces.selectOption({ label: (await faces.locator('option', { hasText: 'Top' }).first().innerText()).trim() })
  await faces.blur()
  await command(page, 'Hole')
  const hole = page.getByRole('form', { name: 'Hole' })
  await hole.getByLabel('Diameter').fill('6 mm')
  const positions = hole.getByRole('group', { name: 'Hole positions' })
  await positions.getByText('Positions', { exact: true }).click()
  return { page, hole, positions }
}

test('holes can be ticked, centred, lined up, moved together and removed as a group', { tag: '@viewport' }, async () => {
  const { page, hole, positions } = await topHole()
  const ratings = page.getByRole('status', { name: 'Hole ratings' })
  await positions.getByRole('button', { name: 'Add' }).click()
  await positions.getByRole('button', { name: 'Add' }).click()
  await expect(ratings).toContainText('3 holes')
  const field = (n: number, axis: 'U' | 'V') => positions.getByLabel(`Hole ${n} ${axis} (mm)`)
  const type = async (n: number, axis: 'U' | 'V', value: string) => {
    await field(n, axis).fill(value)
    await field(n, axis).press('Enter')
    await expect(field(n, axis)).toHaveValue(value)
  }
  const place = async () => Promise.all([1, 2, 3].map(async (n) => [Number(await field(n, 'U').inputValue()), Number(await field(n, 'V').inputValue())]))
  for (const [n, u, v] of [[1, '-12', '5'], [2, '0', '5.5'], [3, '12', '5']] as const) {
    await type(n, 'U', u)
    await type(n, 'V', v)
  }

  // Centre keeps all three and their spacing: their box (24 × 0.5) goes to the middle. None ticked: all of them.
  await positions.getByRole('button', { name: 'Centre' }).click()
  await expect(ratings).toContainText('3 holes')
  await expect(field(1, 'V')).toHaveValue('-0.25')
  await expect(field(2, 'V')).toHaveValue('0.25')
  await expect(field(3, 'U')).toHaveValue('12')
  await positions.getByRole('button', { name: 'Line up V' }).click()
  for (const n of [1, 2, 3]) await expect(field(n, 'V')).toHaveValue('-0.08')

  // Ticked holes move together when one of them is dragged: the same step each, the other stays.
  await positions.getByLabel('Select hole 1').check()
  await positions.getByLabel('Select hole 3').check()
  await expect(positions).toContainText('2 selected')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(500)
  const before = await place()
  const dot = page.locator('[data-model-handle="hole-0"]')
  await expect(dot).toHaveAttribute('data-ticked', 'true')
  const box = (await dot.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 14, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await place())[0].join()).not.toBe(before[0].join())
  const after = await place()
  const moved = (n: number) => [after[n][0] - before[n][0], after[n][1] - before[n][1]]
  expect(moved(2)).toEqual(moved(0))
  expect(after[1]).toEqual(before[1])

  // Ctrl or Cmd with a click ticks a dot.
  await page.locator('[data-model-handle="hole-1"]').click({ modifiers: ['ControlOrMeta'] })
  await expect(positions.getByLabel('Select hole 2')).toBeChecked()
  await page.locator('[data-model-handle="hole-1"]').click({ modifiers: ['ControlOrMeta'] })
  await expect(positions.getByLabel('Select hole 2')).not.toBeChecked()

  // A Ctrl drag is still a drag, in fine steps: it moves the hole and ticks nothing.
  const two = (await page.locator('[data-model-handle="hole-1"]').boundingBox())!
  const twoBefore = (await place())[1]
  await page.keyboard.down('Control')
  await page.mouse.move(two.x + two.width / 2, two.y + two.height / 2)
  await page.mouse.down()
  await page.mouse.move(two.x + two.width / 2 + 24, two.y + two.height / 2, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Control')
  await expect.poll(async () => (await place())[1].join()).not.toBe(twoBefore.join())
  await expect(positions.getByLabel('Select hole 2')).not.toBeChecked()

  // Removing the ticked ones leaves hole 2 alone.
  await positions.getByRole('button', { name: 'Remove selected' }).click()
  await expect(ratings).toContainText('1 hole')
  await hole.getByRole('button', { name: 'Apply' }).click()
  await expect(hole).toHaveCount(0)
  await expect(status(page)).toContainText('23434.5')
  await expect(errors(page)).toHaveCount(0)
})

test('a hole saved by an older version shows where it is, and moves without changing the part', { tag: '@viewport' }, async () => {
  const { page } = await launch({ args: [path.resolve('tests/e2e/fixtures/old-hole.scad3')] })
  // 24000 − π·3.5²·8: a 7 mm hole 8 mm deep, saved as a point in the model.
  await expect(status(page)).toContainText('23692.12')
  await page.getByRole('button', { name: 'Edit Hole' }).click()
  const hole = page.getByRole('form', { name: 'Hole' })
  const ratings = page.getByRole('status', { name: 'Hole ratings' })
  await expect(ratings).toContainText('1 hole, placed by you')
  await expect(page.locator('[data-model-handle="hole-0"]')).toBeVisible()
  const positions = hole.getByRole('group', { name: 'Hole positions' })
  await positions.getByText('Positions', { exact: true }).click()
  // 6 mm either side of the top's middle.
  expect(Math.abs(Number(await positions.getByLabel('Hole 1 U (mm)').inputValue()))).toBe(6)
  expect(Math.abs(Number(await positions.getByLabel('Hole 1 V (mm)').inputValue()))).toBe(6)
  // Sized again without moving it, it stays as saved; moved, it is saved on the face.
  await hole.getByLabel('Diameter').fill('7 mm')
  await positions.getByRole('button', { name: 'Centre' }).click()
  await expect(positions.getByLabel('Hole 1 U (mm)')).toHaveValue('0')
  await expect(ratings).toContainText('in the middle of the face')
  await hole.getByRole('button', { name: 'Apply' }).click()
  await expect(hole).toHaveCount(0)
  await expect(status(page)).toContainText('23692.12')
  await page.getByRole('button', { name: 'Edit Hole' }).click()
  await expect(ratings).toContainText('in the middle of the face')
  await expect(errors(page)).toHaveCount(0)
})

/** A top-face hole of `size` through the starter box's middle, at `u`, `v` from it. */
async function drillTop(page: Page, size: string, u?: string, v?: string) {
  const faces = page.getByLabel('Planar face')
  await faces.focus()
  await faces.selectOption({ label: (await faces.locator('option', { hasText: 'Top' }).first().innerText()).trim() })
  await faces.blur()
  await command(page, 'Hole')
  const hole = page.getByRole('form', { name: 'Hole' })
  await hole.getByLabel('Diameter').fill(size)
  if (u !== undefined) {
    const positions = hole.getByRole('group', { name: 'Hole positions' })
    await positions.getByText('Positions', { exact: true }).click()
    await positions.getByLabel('Hole 1 U (mm)').fill(u)
    await positions.getByLabel('Hole 1 U (mm)').press('Enter')
    await positions.getByLabel('Hole 1 V (mm)').fill(v ?? '0')
    await positions.getByLabel('Hole 1 V (mm)').press('Enter')
  }
  await hole.getByRole('button', { name: 'Apply' }).click()
  await expect(hole).toHaveCount(0)
}

test('clicking the wall of a hole offers to edit the Hole step that made it', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await drillTop(page, '14 mm', '-10')
  await drillTop(page, '8 mm', '10')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(500)
  const bar = page.getByRole('toolbar', { name: 'Selection tools' })
  const edit = bar.getByRole('button', { name: 'Edit hole', exact: true })
  const hole = page.getByRole('form', { name: 'Hole' })
  for (const [step, size] of [['Edit Hole', '14 mm'], ['Edit Hole2', '8 mm']]) {
    // Where its dot is on the face: the far wall shows just above it.
    await page.getByRole('button', { name: step, exact: true }).click()
    const dot = page.locator('[data-model-handle="hole-0"]')
    await expect(dot).toBeVisible()
    await page.waitForTimeout(400)
    const box = (await dot.boundingBox())!
    await hole.getByRole('button', { name: 'Cancel' }).click()
    await expect(hole).toHaveCount(0)
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    const canvas = page.locator('canvas')
    let found = false
    // The wall shows inside the opening, which is a little ellipse about the dot: look across it.
    scan: for (let across = 60; across >= -60; across -= 6) {
      for (let up = 35; up >= -10; up -= 4) {
        // With nothing chosen, so the arrows and rings that come with a chosen part aren't in the way.
        await canvas.click({ position: { x: 6, y: 6 } })
        await page.mouse.click(x + across, y - up)
        if (await bar.getByRole('button', { name: 'Thread', exact: true }).isVisible()) {
          // It asks the engine which Hole step made the wall: that takes a moment.
          found = await expect(edit).toBeVisible({ timeout: 5000 }).then(() => true, () => false)
          if (found) break scan
        }
      }
    }
    expect(found, `a wall of the ${size} hole`).toBe(true)
    await edit.click()
    await expect(hole.getByLabel('Diameter')).toHaveValue(size)
    // Its own dot is ticked.
    await hole.getByRole('group', { name: 'Hole positions' }).getByText('Positions', { exact: true }).click()
    await expect(hole.getByLabel('Select hole 1')).toBeChecked()
    await hole.getByRole('button', { name: 'Cancel' }).click()
    await expect(hole).toHaveCount(0)
    await page.keyboard.press('Escape')
  }
  await expect(errors(page)).toHaveCount(0)
})
