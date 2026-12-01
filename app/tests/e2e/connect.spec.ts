// Connect (brief §6): choose two parts, choose a joint; the faces where they touch are found, shown through X-ray
// with a colour each, and Cancel leaves everything as it was.
import type { Page } from '@playwright/test'
import { addBox, command, errors, expect, launch, test } from './helpers'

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
    await shape.getByLabel('Shape type').selectOption(type)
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
  await expect(history(page)).toHaveText(['Cylinder', 'Tube', 'Threaded Connection'])
  await expect(errors(page)).toHaveCount(0)
})
