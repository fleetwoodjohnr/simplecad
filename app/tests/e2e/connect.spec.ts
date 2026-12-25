// Connect (brief §6): choose two parts, choose a joint; the faces where they touch are found, shown through X-ray
// with a colour each, and Cancel leaves everything as it was.
import type { Page } from '@playwright/test'
import { addBox, command, errors, expect, launch, test, pickShape } from './helpers'

const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const part = (page: Page, name: string) => page.getByRole('list', { name: 'Bodies', exact: true }).getByRole('button', { name, exact: true })
const gallery = (page: Page) => page.getByRole('region', { name: 'Connect' })
const joint = (page: Page, name: string) => gallery(page).getByRole('button', { name, exact: true })
const canvas = (page: Page) => page.locator('canvas')

/** The starter box, with Box2 (20 × 20 × 10) at `x`: at 40 it touches the box's right side. Box2 then Box chosen. */
async function twoParts(x = '40') {
  const launched = await launch()
  const { page } = launched
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  await addBox(page, x)
  await part(page, 'Box2').click()
  if (await part(page, 'Box2').getAttribute('aria-pressed') !== 'true') await part(page, 'Box2').click()
  await part(page, 'Box').click({ modifiers: ['ControlOrMeta'] })
  return launched
}

test('touching parts: the faces are found, both parts go X-ray in two colours, and Cancel changes nothing', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  const drawn = await canvas(page).getAttribute('data-display')
  await command(page, 'Connect')
  await expect(gallery(page).getByRole('status', { name: 'What connects' })).toHaveText('Connect Box2 to Box. Choose a joint.')
  if (process.env.CONNECT_SHOTS) await page.screenshot({ path: `${process.env.CONNECT_SHOTS}/gallery.png` })
  await joint(page, 'Snap tab').click()
  const clip = page.getByRole('form', { name: 'Clip Joint' })
  await expect(clip.getByRole('status', { name: 'Joined faces' })).toHaveText(/Box2 · Left · .* meets Box · Right · /)
  await expect(canvas(page)).toHaveAttribute('data-display', '{"0":"xray","1":"xray"}')
  await expect(canvas(page)).toHaveAttribute('data-roles', JSON.stringify({ kept: 1, tools: [0], operation: 'join' }))
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  if (process.env.CONNECT_SHOTS) await page.screenshot({ path: `${process.env.CONNECT_SHOTS}/snap-preview.png` })

  // Back to the joints: the retaining clip previews with its steeper catch.
  await page.getByRole('button', { name: 'All joint types' }).click()
  await joint(page, 'Retaining clip').click()
  await clip.getByText('More…').click()
  await expect(clip.getByLabel('Removal ramp angle (°, 10 to 70)')).toHaveValue('60')
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await expect(errors(page)).toHaveCount(0)

  // A press-fit peg starts at the press clearance; what a snap needs and a peg doesn't isn't shown.
  await page.getByRole('button', { name: 'All joint types' }).click()
  await joint(page, 'Press-fit peg').click()
  await clip.getByText('More…').click()
  await expect(clip.getByLabel('Clearance (mm, total)')).toHaveValue('-0.05')
  await expect(clip.getByLabel('Retention')).toHaveCount(0)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await expect(errors(page)).toHaveCount(0)

  // Then out: nothing changed.
  await page.getByRole('button', { name: 'All joint types' }).click()
  await expect(gallery(page)).toBeVisible()
  await joint(page, 'Dovetail').click()
  await expect(clip.getByLabel('Style')).toHaveValue('dovetail')
  await clip.getByRole('button', { name: 'Cancel' }).click()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move'])
  await expect(canvas(page)).toHaveAttribute('data-display', drawn!)
  await expect(canvas(page)).toHaveAttribute('data-roles', '')
  await expect(errors(page)).toHaveCount(0)
})

test('Place keeps the parts where they touch, is one Undo, and History edits it', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  await command(page, 'Connect')
  await joint(page, 'Snap tab').click()
  const clip = page.getByRole('form', { name: 'Clip Joint' })
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await clip.getByRole('button', { name: 'Apply' }).click()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Clip Joint'])
  await expect(page.getByTestId('engine-status')).toContainText('Engine ready')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(history(page).nth(3)).toHaveClass(/text-text-3/)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(history(page).nth(3)).not.toHaveClass(/text-text-3/)
  await page.getByRole('button', { name: 'Edit Clip Joint' }).click()
  const edit = page.getByRole('form', { name: 'Clip Joint', exact: true })
  await edit.getByLabel('Edge offset').fill('1.5')
  await edit.getByRole('button', { name: 'Apply' }).click()
  await expect(edit).toBeHidden()
  await expect(errors(page)).toHaveCount(0)
})

test('pegs are placed, and History edits them without a snap\'s settings', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  await command(page, 'Connect')
  await joint(page, 'Peg & hole').click()
  const clip = page.getByRole('form', { name: 'Clip Joint' })
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await clip.getByRole('button', { name: 'Apply' }).click()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Clip Joint'])
  await page.getByRole('button', { name: 'Edit Clip Joint' }).click()
  const edit = page.getByRole('form', { name: 'Clip Joint', exact: true })
  await expect(edit.getByLabel('Size')).toBeVisible()
  await expect(edit.getByLabel('Retention')).toHaveCount(0)
  await expect(edit.getByLabel('Material')).toHaveCount(0)
  await edit.getByLabel('Size').selectOption('small')
  await edit.getByRole('button', { name: 'Apply' }).click()
  await expect(edit).toBeHidden()
  await expect(errors(page)).toHaveCount(0)
})

test('screws go through the first part, History names the screws to buy, and editing changes them', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  await command(page, 'Connect')
  await joint(page, 'Screws').click()
  const clip = page.getByRole('form', { name: 'Clip Joint' })
  await expect(clip.getByLabel('Screw', { exact: true })).toHaveValue('M3')
  await expect(clip.getByLabel('Recess the heads')).toBeChecked()
  await expect(clip.getByLabel('Fit')).toHaveCount(0)
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await clip.getByRole('button', { name: 'Apply' }).click()
  // Through 20 mm less a 3 mm recess, the shortest M3 that holds is 25 mm.
  await expect(history(page).nth(3)).toContainText(/Joined with \d+ M3 × 25 screws?\./)
  await page.getByRole('button', { name: 'Edit Clip Joint' }).click()
  const edit = page.getByRole('form', { name: 'Clip Joint', exact: true })
  await expect(edit.getByLabel('Retention')).toHaveCount(0)
  await edit.getByLabel('Recess the heads').uncheck()
  await edit.getByRole('button', { name: 'Apply' }).click()
  await expect(edit).toBeHidden()
  // Without the recess, 20 mm and 4.5 more: still 25.
  await expect(history(page).nth(3)).toContainText('M3 × 25')
  await expect(errors(page)).toHaveCount(0)
})

test('hooks say how to fit them, and History turns the way they slide', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  await command(page, 'Connect')
  await joint(page, 'Hook & slot').click()
  const clip = page.getByRole('form', { name: 'Clip Joint' })
  // These parts meet on a 20 × 10 mm face: too small for the medium hook, and it says what to change.
  await expect(page.getByRole('alert').filter({ hasText: 'too narrow' })).toContainText('Use a smaller')
  await clip.getByText('More…').click()
  await clip.getByLabel('Size').selectOption('small')
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await expect(clip.getByLabel('Retention')).toHaveCount(0)
  await clip.getByRole('button', { name: 'Apply' }).click()
  const told = /set \S+ on \S+ 1\.\d mm toward (about )?[+-][XYZ], then slide it toward (about )?[+-][XYZ]\./
  await expect(history(page).nth(3)).toContainText(told)
  const first = await history(page).nth(3).textContent()
  await page.getByRole('button', { name: 'Edit Clip Joint' }).click()
  const edit = page.getByRole('form', { name: 'Clip Joint', exact: true })
  await edit.getByLabel('Slide direction (turned, °)').selectOption('180')
  await edit.getByRole('button', { name: 'Apply' }).click()
  await expect(edit).toBeHidden()
  await expect(history(page).nth(3)).toContainText(told)
  await expect(history(page).nth(3)).not.toHaveText(first!)
  await expect(errors(page)).toHaveCount(0)
})

test('one Undo takes a joint off both parts', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  const status = page.getByTestId('engine-status')
  await expect(status).toContainText('28000 mm³')
  await command(page, 'Connect')
  await joint(page, 'Peg & hole').click()
  await expect(status).toHaveAttribute('data-preview', 'shown')
  await page.getByRole('form', { name: 'Clip Joint' }).getByRole('button', { name: 'Apply' }).click()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Clip Joint'])
  await expect(status).not.toContainText('28000 mm³')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  // The undone step stays in History, greyed, for Redo; one Undo gave both parts back.
  await expect(history(page).nth(3)).toHaveClass(/text-text-3/)
  await expect(history(page).nth(2)).not.toHaveClass(/text-text-3/)
  await expect(status).toContainText('28000 mm³')
  await expect(errors(page)).toHaveCount(0)
})

test('joints can be placed by hand: dragged, put back when they won’t fit, added and removed, then moved from History', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  await command(page, 'Connect')
  await joint(page, 'Peg & hole').click()
  const clip = page.getByRole('form', { name: 'Clip Joint' })
  await clip.getByText('More…').click()
  await clip.getByLabel('Size').selectOption('small')
  await clip.getByLabel('Number of joints (0 = as many as the spacing gives)').fill('2')
  const ratings = page.getByRole('status', { name: 'Joint ratings' })
  await expect(ratings).toContainText('2 joints, placed automatically.')
  const dot = (i: number) => page.locator(`[data-model-handle="joint-${i}"]`)
  const centre = async (i: number) => {
    const box = (await dot(i).boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const drag = async (i: number, to: { x: number; y: number }) => {
    const from = await centre(i)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
  }
  await expect(dot(1)).toBeVisible()
  await expect(dot(0)).toHaveAttribute('data-tone', /ok|thin/)
  // A quarter of the way toward the other joint stays on the face and clear of it; the other doesn't move.
  const [first, second] = [await centre(0), await centre(1)]
  const quarter = { x: first.x + (second.x - first.x) / 4, y: first.y + (second.y - first.y) / 4 }
  // Held with Shift, so it goes just where it is dropped.
  await page.keyboard.down('Shift')
  await drag(0, quarter)
  await page.keyboard.up('Shift')
  await expect(ratings).toContainText('2 joints, placed by you.')
  await expect(dot(0)).toHaveAttribute('data-tone', /ok|thin/)
  await expect.poll(async () => Math.hypot((await centre(0)).x - quarter.x, (await centre(0)).y - quarter.y)).toBeLessThan(6)
  await expect.poll(async () => Math.hypot((await centre(1)).x - second.x, (await centre(1)).y - second.y)).toBeLessThan(2)
  // Off the face: it goes back where it was, and says why. (The note takes a line from the view, so the dots are
  // compared with each other rather than with the screen.)
  const apartBy = async () => {
    const [a, b] = [await centre(0), await centre(1)]
    return { x: a.x - b.x, y: a.y - b.y }
  }
  const placed = await apartBy()
  const from = await centre(0)
  await drag(0, { x: from.x, y: from.y - 220 })
  await expect(page.getByText('does not fit clear of edges, holes, and other clips. It was put back.')).toBeVisible()
  await expect.poll(async () => {
    const now = await apartBy()
    return Math.hypot(now.x - placed.x, now.y - placed.y)
  }).toBeLessThan(4)
  await expect(dot(0)).toHaveAttribute('data-tone', /ok|thin/)

  const positions = clip.getByRole('group', { name: 'Joint positions' })
  await positions.getByRole('button', { name: 'Joint 2', exact: true }).click()
  await positions.getByRole('button', { name: 'Remove joint 2' }).click()
  await expect(ratings).toContainText('1 joint, placed by you.')
  await expect(dot(1)).toHaveCount(0)
  await positions.getByText('Lay out', { exact: true }).click()
  await positions.getByRole('button', { name: 'Automatic' }).click()
  await expect(ratings).toContainText('2 joints, placed automatically.')
  await positions.getByRole('button', { name: 'Joint 2', exact: true }).click()
  await positions.getByRole('button', { name: 'Remove joint 2' }).click()
  await expect(ratings).toContainText('1 joint, placed by you.')
  await positions.getByLabel('Measure from').selectOption('middle')
  const [u, v] = ['right of', 'above'].map((words) => clip.getByLabel(`Joint 1 ${words} the middle (mm)`))
  const type = async (field: typeof u, value: string) => {
    await field.fill(value)
    await field.press('Enter')
    await expect(field).toHaveValue(value)
  }
  // Typed 0, 0 is the middle of where the parts meet. Moved off it and dragged back near, the joint snaps to it.
  await type(u, '0')
  await type(v, '0')
  await expect(dot(0)).toHaveAttribute('data-tone', /ok|thin/)
  await page.waitForTimeout(200)
  const middle = await centre(0)
  await type(u, '1')
  await type(v, '4')
  await expect.poll(async () => Math.hypot((await centre(0)).x - middle.x, (await centre(0)).y - middle.y)).toBeGreaterThan(12)
  await drag(0, { x: middle.x + 3, y: middle.y + 2 })
  await expect(u).toHaveValue('0')
  await expect(v).toHaveValue('0')
  // With Shift held it goes just where it is dropped.
  const centred = await centre(0)
  await page.keyboard.down('Shift')
  await drag(0, { x: centred.x + 5, y: centred.y + 4 })
  await page.keyboard.up('Shift')
  await expect.poll(async () => [await u.inputValue(), await v.inputValue()].join()).not.toBe('0,0')
  // Typed numbers place it exactly; Enter takes them without applying. Off the face, Apply waits.
  await u.fill('100')
  await u.press('Enter')
  await expect(ratings).toContainText('does not fit clear of edges')
  await expect(clip.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await u.fill('0')
  await u.press('Enter')
  await type(v, '1.5')
  await type(v, '0')
  await expect(clip.getByRole('button', { name: 'Apply' })).toBeEnabled()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move'])

  // A look at the parts apart moves one part well away on screen.
  const anchors = () => canvas(page).getAttribute('data-body-anchors')
  const moved = async (from: string) => {
    const [was, now] = [from, (await anchors())!].map((text) => Object.values(JSON.parse(text)) as [number, number][])
    return Math.max(...was.map((point, i) => Math.hypot(point[0] - now[i][0], point[1] - now[i][1])))
  }
  const together = (await anchors())!
  await clip.getByLabel('Show the parts apart').check()
  await expect.poll(() => moved(together)).toBeGreaterThan(24)
  await clip.getByRole('button', { name: 'Apply' }).click()
  await expect(history(page).nth(3)).toContainText('Clip Joint')
  // Together again once applied: within a few pixels, the pegs and holes having changed the parts' shapes a little.
  await expect.poll(() => moved(together)).toBeLessThan(12)

  // History: the same dots; one more joint, and one Undo takes it away again.
  const volume = await page.getByTestId('engine-status').textContent()
  await page.getByRole('button', { name: 'Edit Clip Joint' }).click()
  const edit = page.getByRole('form', { name: 'Clip Joint', exact: true })
  await expect(ratings).toContainText('1 joint, placed by you.')
  await expect(dot(0)).toBeVisible()
  const whole = (await anchors())!
  await edit.getByLabel('Show the parts apart').check()
  await expect.poll(() => moved(whole)).toBeGreaterThan(24)
  await edit.getByLabel('Show the parts apart').uncheck()
  await expect.poll(() => moved(whole)).toBeLessThan(12)
  await edit.getByRole('button', { name: 'One joint more' }).click()
  await expect(ratings).toContainText('2 joints, placed by you.')
  await expect(dot(1)).toHaveAttribute('data-tone', /ok|thin/)
  await edit.getByRole('button', { name: 'Apply' }).click()
  await expect(edit).toBeHidden()
  await expect(dot(0)).toHaveCount(0)
  await expect(page.getByTestId('engine-status')).not.toHaveText(volume!)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByTestId('engine-status')).toHaveText(volume!)
  await expect(errors(page)).toHaveCount(0)
})

test('parts apart: says so, and the faces are clicked; hinges open ready on the chosen type', { tag: '@viewport' }, async () => {
  const { page } = await twoParts('60')
  await command(page, 'Connect')
  await joint(page, 'Tab & slot').click()
  await expect(page.getByRole('status').filter({ hasText: 'No flat faces of these parts meet' })).toBeVisible()
  const clip = page.getByRole('form', { name: 'Clip Joint' })
  await expect(clip.getByRole('status', { name: 'Joined faces' })).toContainText('Click the face on the first part')
  const faces = page.getByLabel('Planar face')
  for (const face of [/^Box2 · Left/, /^Box · Right/]) {
    await faces.focus()
    await faces.selectOption({ label: (await faces.locator('option', { hasText: face }).first().innerText()).trim() })
  }
  await expect(clip.getByRole('status', { name: 'Joined faces' })).toContainText('meets')
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await page.getByRole('button', { name: 'All joint types' }).click()
  await joint(page, 'Pin joint').click()
  await expect(page.getByRole('form', { name: 'Hinge' }).getByRole('radio', { name: 'Pin' })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move'])
  await expect(errors(page)).toHaveCount(0)
})

test('a shaft in a hole is found for a threaded joint', { tag: '@viewport' }, async () => {
  const { page } = await launch({ empty: true })
  const make = async (type: string, fields: [string, string][]) => {
    await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true }).click()
    const shape = page.getByRole('form', { name: 'Create shape' })
    await pickShape(shape, type)
    for (const [label, value] of fields) await shape.getByLabel(label).fill(value)
    await shape.getByRole('button', { name: 'Create', exact: true }).click()
    await expect(shape).toBeHidden()
    await page.keyboard.press('Escape')
  }
  await make('cylinder', [['Radius', '10'], ['Height', '30']])
  await make('tube', [['Outer radius', '16'], ['Inner radius', '10.3'], ['Height', '20']])
  // The only two parts: nothing need be chosen.
  await command(page, 'Connect')
  await joint(page, 'Threaded').click()
  const thread = page.getByRole('form', { name: 'Threaded Connection' })
  await expect(thread.getByRole('status', { name: 'Threaded faces' })).toContainText('both threads are made together')
  await thread.getByRole('button', { name: /^(Apply|Create|Cut thread)$/ }).click()
  // Both threads are cut in 3 to 5 s.
  await expect(history(page)).toHaveText(['Cylinder', 'Tube', 'Threaded Connection'], { timeout: 30_000 })
  await expect(errors(page)).toHaveCount(0)
})
