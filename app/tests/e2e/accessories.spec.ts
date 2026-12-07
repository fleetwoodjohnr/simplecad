// The accessory rail and the slide switch's knob cap and guard (0.9), and shape settings saved as profiles.
import type { Page } from '@playwright/test'
import { errors, expect, extents, launch, pickShape, scratchDir, test } from './helpers'

const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const shapeTool = (page: Page) => page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true })
const create = (page: Page) => page.getByRole('form', { name: 'Create shape' })
const near = (found: number[] | null, wanted: number[]) =>
  expect(found!.map((value) => Math.round(value * 1000) / 1000 + 0)).toEqual(wanted)

test('a rail from the Shape panel, its settings saved as a profile that lasts a restart, and edited from History', { tag: '@viewport' }, async () => {
  const userData = scratchDir('scad-profiles-')
  const first = await launch({ userData })
  let page = first.page
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  await shapeTool(page).click()
  await pickShape(create(page), 'accessory_rail')
  const form = create(page)
  const profile = form.getByLabel('Profile', { exact: true })
  // The standard comes with the app; Weaver's narrower slots too.
  await profile.selectOption('Weaver (slot spacing varies: measure yours)')
  await expect(form.getByLabel('Slot width')).toHaveValue('4.57')
  await profile.selectOption('Picatinny (MIL-STD-1913)')
  await expect(form.getByLabel('Slot width')).toHaveValue('5.23')
  await expect(form.getByLabel('Slot spacing')).toHaveValue('10.01')

  // Twelve millimetre slots, saved under a name.
  await form.getByLabel('Slot spacing').fill('12')
  await form.getByRole('button', { name: 'Save as…' }).click()
  await form.getByLabel('Profile name').fill('Twelve')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(profile).toHaveValue('Twelve')
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(history(page)).toHaveText(['Box', 'Rail'])
  // MIL-STD-1913's 21.21 mm wide, 9.32 mm high, the 100 mm long the panel starts at.
  near((await extents(page, [1]))[0], [-50, -10.605, 0, 50, 10.605, 9.32])
  const before = await page.getByTestId('engine-status').innerText()

  // History edits it: the spacing it was made with, changed.
  await page.getByRole('button', { name: 'Edit Rail', exact: true }).click()
  const edit = page.getByRole('form', { name: 'Edit Rail', exact: true })
  await expect(edit.getByLabel('Slot spacing')).toHaveValue('12')
  await edit.getByLabel('Slot spacing').fill('20')
  await edit.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(edit).toHaveCount(0)
  await expect(page.getByTestId('engine-status')).not.toHaveText(before)
  await expect(history(page)).toHaveText(['Box', 'Rail'])

  // The switch's cap and guard, at their measured defaults.
  for (const kind of ['switch_knob', 'switch_guard']) {
    await shapeTool(page).click()
    await pickShape(create(page), kind)
    await create(page).getByRole('button', { name: 'Create', exact: true }).click()
    await expect(create(page)).toHaveCount(0)
  }
  await expect(history(page)).toHaveText(['Box', 'Rail', 'Knob cap', 'Switch guard'])
  const [knob, guard] = await extents(page, [2, 3])
  near(knob, [-4.5, -3.5, 0, 4.5, 3.5, 6.6])
  near(guard, [-11.6, -4.6, 0, 11.6, 4.6, 5.5])
  await expect(errors(page)).toHaveCount(0)

  // Kept across a restart: chosen again, it gives the same settings; then deleted. The model is left unsaved: exit
  // without the save question (preferences were written when the profile was saved).
  const exited = new Promise((resolve) => first.app.process().once('exit', resolve))
  await first.app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await exited
  page = (await launch({ userData })).page
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  await shapeTool(page).click()
  await pickShape(create(page), 'accessory_rail')
  await create(page).getByLabel('Profile', { exact: true }).selectOption('Twelve')
  await expect(create(page).getByLabel('Slot spacing')).toHaveValue('12')
  await expect(create(page).getByLabel('Length', { exact: true })).toHaveValue('100')
  await create(page).getByRole('button', { name: 'Delete profile Twelve' }).click()
  await expect(create(page).getByLabel('Profile', { exact: true }).locator('option', { hasText: 'Twelve' })).toHaveCount(0)
  // Another shape has profiles of its own: none yet.
  await pickShape(create(page), 'box')
  await expect(create(page).getByLabel('Profile', { exact: true })).toHaveText('None saved yet')
  await expect(errors(page)).toHaveCount(0)
})
