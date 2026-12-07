// 0.9's view and inspector features: Section view, the chosen part's size and place, the start screen's recent
// projects, and the shortcut sheet.
import path from 'node:path'
import { addFirstBox, clearSelection, errors, expect, extents, launch, partAt, scratchDir, test } from './helpers'

const status = (page: import('@playwright/test').Page) => page.getByTestId('engine-status')
const near = (found: number[] | null, wanted: number[]) =>
  expect(found!.map((value) => Math.round(value * 1000) / 1000 + 0)).toEqual(wanted)

test('Section view cuts the top half away, and a click there picks nothing; flipped, the top is back', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  const bar = page.getByRole('toolbar', { name: 'Selection tools' })
  // The point the view gives for the box is on its top face (z 20).
  const top = await partAt(page, 0)
  await page.mouse.click(...top)
  await expect(bar).toBeVisible()
  await expect(page.getByLabel('Planar face')).toHaveValue(/./)
  await clearSelection(page)
  await expect(bar).toHaveCount(0)

  await page.getByRole('button', { name: 'Section view', exact: true }).click()
  const section = page.getByRole('group', { name: 'Section view' })
  await expect(section).toBeVisible()
  // Through the middle of the 20 mm box, keeping what is below.
  await expect(page.locator('canvas')).toHaveAttribute('data-section', '{"axis":2,"at":10,"flip":false}')
  await page.mouse.click(...top)
  await expect(bar).toHaveCount(0)

  await section.getByLabel('Flip').check()
  await expect(page.locator('canvas')).toHaveAttribute('data-section', /"flip":true/)
  await page.mouse.click(...top)
  await expect(bar).toBeVisible()
  // Nothing changed: Section view is not a step.
  await expect(page.getByRole('list', { name: 'Model history' }).locator('li')).toHaveText(['Box'])
  await section.getByRole('button', { name: 'Close section view' }).click()
  await expect(page.locator('canvas')).toHaveAttribute('data-section', '')
  await expect(errors(page)).toHaveCount(0)
})

test('the chosen part shows its exact size and place; a new width scales it, a new X moves it, and Undo puts each back', async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  const choose = async () => {
    if (!await page.getByRole('region', { name: 'Size and position' }).isVisible()) await page.getByRole('list', { name: 'Bodies' }).getByText('Box', { exact: true }).click()
  }
  await choose()
  const panel = page.getByRole('region', { name: 'Size and position' })
  await expect(panel.getByLabel('Width')).toHaveValue('40')
  await expect(panel.getByLabel('Depth')).toHaveValue('30')
  await expect(panel.getByLabel('Height')).toHaveValue('20')
  // The exact box, to the thousandth the panel shows (OCCT's boxes sit a tolerance off round numbers).
  const [x, y, z] = (await extents(page, [0]))[0]!.slice(0, 3).map((value) => Math.round(value * 1000) / 1000 + 0)
  await expect(panel.getByLabel('Position X')).toHaveValue(String(x))

  // Unlocked, one side: twice as wide, twice the volume, from the same low corner.
  await panel.getByRole('button', { name: /^Keep proportions: on/ }).click()
  await panel.getByLabel('Width').fill('80')
  await panel.getByLabel('Width').press('Enter')
  await expect(status(page)).toContainText('48000 mm³')
  near((await extents(page, [0]))[0], [x, y, z, x + 80, y + 30, z + 20])
  await expect(panel.getByLabel('Width')).toHaveValue('80')
  // A Scale step, which History edits: three times as wide instead.
  await page.getByRole('button', { name: 'Edit Scale', exact: true }).click()
  const scale = page.getByRole('form', { name: 'Scale', exact: true })
  await expect(scale.getByLabel('Factor along X')).toHaveValue('2')
  await expect(scale.getByLabel('Factor', { exact: true })).toHaveCount(0)
  await scale.getByLabel('Factor along X').fill('3')
  await scale.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(status(page)).toContainText('72000 mm³')
  const undo = page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Undo', exact: true })
  await undo.click()
  await expect(status(page)).toContainText('48000 mm³')
  await undo.click()
  await expect(status(page)).toContainText('24000 mm³')
  await choose()

  // In proportion (the lock back on): half the height halves every side.
  await panel.getByRole('button', { name: /^Keep proportions: off/ }).click()
  await panel.getByLabel('Height').fill('10')
  await panel.getByLabel('Height').press('Enter')
  await expect(status(page)).toContainText('3000 mm³')
  await page.getByRole('button', { name: 'Edit Scale', exact: true }).click()
  await expect(page.getByRole('form', { name: 'Scale', exact: true }).getByLabel('Factor', { exact: true })).toHaveValue('0.5')
  await page.getByRole('form', { name: 'Scale', exact: true }).getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status(page)).toContainText('24000 mm³')
  await choose()

  await panel.getByLabel('Position X').fill(String(x + 15))
  await panel.getByLabel('Position X').press('Enter')
  await expect.poll(async () => (await extents(page, [0]))[0]![0]).toBeCloseTo(x + 15, 6)
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => (await extents(page, [0]))[0]![0]).toBeCloseTo(x, 6)
  await expect(errors(page)).toHaveCount(0)
})

test('a saved project is listed on the start screen after a restart, and opens from there', { tag: '@viewport' }, async () => {
  const userData = scratchDir('scad-recent-')
  const file = path.join(scratchDir('scad-recent-files-'), 'Bracket.scad3')
  const first = await launch({ userData, empty: true })
  let page = first.page
  const start = page.getByRole('region', { name: 'Start' })
  await expect(start).toBeVisible()
  await expect(start.getByRole('list', { name: 'Recent projects' })).toHaveCount(0)
  await addFirstBox(page)
  await expect(start).toHaveCount(0)
  await first.app.evaluate(({ dialog }, to) => { dialog.showSaveDialog = async () => ({ filePath: to, canceled: false }) }, file)
  await page.keyboard.press('ControlOrMeta+Shift+s')
  await expect(page.getByText('Bracket.scad3', { exact: true })).toBeVisible()
  const exited = new Promise((resolve) => first.app.process().once('exit', resolve))
  await first.app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await exited

  page = (await launch({ userData, empty: true })).page
  const recent = page.getByRole('region', { name: 'Start' }).getByRole('list', { name: 'Recent projects' })
  await expect(recent.getByRole('button', { name: /^Bracket\.scad3/ })).toBeVisible()
  await recent.getByRole('button', { name: /^Bracket\.scad3/ }).click()
  await expect(page.getByText('Bracket.scad3', { exact: true })).toBeVisible()
  await expect(status(page)).toContainText('24000 mm³')
  await expect(page.getByRole('region', { name: 'Start' })).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

test('? opens the shortcut sheet: Undo with its keys, and the mouse', async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await page.locator('canvas').focus()
  await page.keyboard.press('Shift+Slash')
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('region', { name: 'Edit' }).getByRole('listitem').filter({ hasText: /^Undo/ })).toContainText(/Ctrl|⌘/)
  await expect(sheet.getByRole('region', { name: 'Mouse' })).toContainText('Orbit')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
})
