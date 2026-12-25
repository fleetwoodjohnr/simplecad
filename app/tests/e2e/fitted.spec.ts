// Lids, caps, bases and plugs: made to fit the face clicked, shown in place first, and following their part.
import type { Page } from '@playwright/test'
import { command, errors, expect, extents, launch, more, rimAt, saveAs, test } from './helpers'

const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Preview' })
const shown = (page: Page) => expect(bar(page)).toHaveAttribute('data-state', 'ready')
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Selection tools' })
const panel = (page: Page) => page.getByRole('form', { name: 'Fitted part' })
const box = async (page: Page, index: number) => (await extents(page, [index]))![0] as number[]

/** The starter box, opened at the top with 2 mm walls: a rim, a pocket's floor and an underside. */
async function openBox() {
  const launched = await launch()
  const { page } = launched
  await page.getByLabel('Planar face').selectOption({ label: 'Top · 1200 mm²' })
  await command(page, 'Shell')
  await shown(page)
  await page.keyboard.press('Enter')
  await expect(history(page)).toHaveText(['Box', 'Shell'])
  return launched
}
const face = (page: Page, label: RegExp) => page.getByLabel('Planar face').evaluate((select, pattern) => {
  const option = [...(select as HTMLSelectElement).options].find((each) => new RegExp(pattern).test(each.text))
  if (!option) throw new Error(`No face like ${pattern}`)
  return option.value
}, label.source).then((value) => page.getByLabel('Planar face').selectOption(value))

test('a lid is made from the rim in three actions, and follows the box', { tag: '@viewport' }, async () => {
  const { app, page } = await openBox()
  // Zoomed out until the rim is a few pixels wide: its middle is still the rim, not the edge beside it.
  await page.mouse.move(...(await rimAt(page)).point)
  for (let turns = 0; turns < 12 && (await rimAt(page)).width > 10; turns++) await page.mouse.wheel(0, 240)
  expect((await rimAt(page)).width).toBeLessThan(11)
  await page.mouse.click(...(await rimAt(page)).point)
  await tools(page).getByRole('button', { name: 'Lid', exact: true }).click()
  await shown(page)
  await expect(panel(page).getByRole('radio', { name: 'Lid' })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Enter')
  await expect(history(page)).toHaveText(['Box', 'Shell', 'Lid'])
  await expect(errors(page)).toHaveCount(0)
  // Its cover on the rim, its lip 5 mm down inside.
  const [case_, lid] = [await box(page, 0), await box(page, 1)]
  expect(lid[5]).toBeCloseTo(case_[5] + 2, 3)
  expect(lid[2]).toBeCloseTo(case_[5] - 5, 3)

  // A wider box takes a wider lid.
  await page.getByRole('button', { name: 'Edit Box', exact: true }).click()
  const edit = page.getByRole('form', { name: 'Edit Box' })
  await edit.getByLabel('Width').fill('60 mm')
  await edit.getByRole('button', { name: 'Apply' }).click()
  await expect(edit).toHaveCount(0)
  await expect.poll(async () => { const now = await box(page, 1); return now[3] - now[0] }).toBeCloseTo(60, 3)

  // Its own settings are edited from History.
  await page.getByRole('button', { name: 'Edit Lid', exact: true }).click()
  await panel(page).getByLabel('Thickness').fill('4 mm')
  await shown(page)
  await panel(page).getByRole('button', { name: 'Apply' }).click()
  await expect.poll(async () => { const now = await box(page, 1); return now[5] - now[2] }).toBeCloseTo(9, 3)
  await saveAs(app, page, 'Lidded.scad3')
  await expect(errors(page)).toHaveCount(0)
})

test('the face clicked says what is offered first, and another face changes it', async () => {
  const { page } = await openBox()
  await face(page, /^Bottom/)
  await expect(tools(page).getByRole('button', { name: 'Base', exact: true })).toBeVisible()
  await command(page, 'Matching Part')
  await shown(page)
  const make = panel(page).getByRole('radiogroup', { name: 'Make' })
  await expect(make.getByRole('radio', { name: 'Base' })).toHaveAttribute('aria-checked', 'true')
  // Pulled apart to see the fit, and together again.
  await bar(page).getByRole('button', { name: 'Apart' }).click()
  await shown(page)
  // The pocket's floor takes only a plug.
  await face(page, /^Top · 936/)
  await expect(make.getByRole('radio')).toHaveText(['Plug'])
  await shown(page)
  await page.keyboard.press('Enter')
  await expect(history(page)).toHaveText(['Box', 'Shell', 'Plug'])
  // Made in place, whatever the preview's look was.
  expect((await box(page, 1))[2]).toBeCloseTo((await box(page, 0))[2] + 2, 3)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(history(page).nth(2)).toHaveClass(/text-text-3/)
  await expect(errors(page)).toHaveCount(0)
})

test('sizes that cannot fit say why, and are never made by clicking away', { tag: '@viewport' }, async () => {
  const { page } = await openBox()
  await face(page, /^Top · 264/)
  await tools(page).getByRole('button', { name: 'Lid', exact: true }).click()
  await shown(page)
  await panel(page).getByLabel('Lip depth').fill('30 mm')
  await expect(page.getByRole('alert')).toContainText('smaller depth')
  await page.keyboard.press('Enter')
  await expect(history(page)).toHaveCount(2)
  await panel(page).getByLabel('Lip depth').fill('4 mm')
  await panel(page).getByLabel('Fit').selectOption('snug')
  await more(panel(page))
  await expect(panel(page).getByLabel('Clearance (mm, total)')).toHaveValue('0.15')
  await shown(page)
  await panel(page).getByLabel('Lip depth').press('Enter')
  await expect(history(page)).toHaveText(['Box', 'Shell', 'Lid'])
})
