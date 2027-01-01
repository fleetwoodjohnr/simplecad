import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { errors, expect, launch, partAt, scratchDir, test, zipEntry } from './helpers'

const plan = (page: Page) => page.getByRole('region', { name: 'Drawer plan' })
const form = (page: Page) => page.getByRole('form', { name: 'Drawer organizer' })
const bodies = (page: Page) => page.getByRole('list', { name: 'Bodies', exact: true })
const shown = (page: Page) => page.getByTestId('engine-status')

/** Adds a thing from the menus over the plan. */
async function add(page: Page, group: string, label: string) {
  await plan(page).getByRole('toolbar', { name: 'Add to the drawer' }).getByRole('button', { name: group }).click()
  await page.getByRole('menuitem', { name: label, exact: true }).click()
}
async function field(page: Page, name: string, value: string) {
  const box = form(page).getByLabel(name, { exact: true })
  await box.fill(value)
  await box.press('Enter')
}
/** Drags from the middle of `what` by (x, y) px. */
async function drag(page: Page, what: ReturnType<Page['locator']>, x: number, y: number) {
  const box = (await what.boundingBox())!
  const from = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(from[0], from[1])
  await page.mouse.down()
  await page.mouse.move(from[0] + x / 2, from[1] + y / 2)
  await page.mouse.move(from[0] + x, from[1] + y)
  await page.mouse.up()
}

test('A drawer is measured, filled in its plan, made as one step and opened again', { tag: '@viewport' }, async () => {
  const { app, page } = await launch({ empty: true })
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: 'Drawer organizer' }).click()
  await field(page, 'Drawer width', '320')
  await field(page, 'Drawer height', '60')
  await expect(plan(page).getByText('Front · 320 mm')).toBeVisible()
  await add(page, 'Batteries', 'AA batteries')
  await add(page, 'Desk', 'Sticky notes')
  const batteries = plan(page).getByRole('button', { name: /^AA batteries/ })
  const notes = plan(page).getByRole('button', { name: /^Sticky notes/ })
  await expect(notes).toHaveAttribute('aria-pressed', 'true')
  await expect(shown(page)).toHaveAttribute('data-preview', 'shown', { timeout: 60_000 })

  // Dragged onto the batteries it turns red, and nothing can be made until it is moved off; Undo is the plan's own.
  const [a, b] = [(await batteries.boundingBox())!, (await notes.boundingBox())!]
  await drag(page, notes, a.x - b.x + 20, a.y + a.height - b.y - b.height)
  await expect(notes).toHaveAttribute('data-wrong', 'true')
  const create = form(page).getByRole('button', { name: 'Create organizer' })
  await expect(create).toBeDisabled()
  await expect(page.getByRole('alert').filter({ hasText: 'overlaps' }).first()).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(notes).not.toHaveAttribute('data-wrong', 'true')
  await expect(create).toBeEnabled()

  // A wider holder has more pockets; the arrow keys nudge, R turns and Delete removes.
  await batteries.click()
  const across = form(page).getByLabel('Pockets across')
  await expect(across).toHaveValue('4')
  await field(page, 'Part width', '85')
  await expect(across).toHaveValue('5')
  // It now runs into the notes, which are nudged clear of it.
  await expect(create).toBeDisabled()
  await notes.click()
  const x = form(page).getByLabel('From left')
  const was = Number(await x.inputValue())
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(x).toHaveValue(String(was + 20))
  await expect(create).toBeEnabled()
  await add(page, 'Desk', 'Pens')
  const pens = plan(page).getByRole('button', { name: /^Pens/ })
  await expect(form(page).getByLabel('Part width')).toHaveValue('53')
  await pens.press('r')
  await expect(form(page).getByLabel('Part width')).toHaveValue('163')
  await pens.press('Delete')
  await expect(pens).toHaveCount(0)

  await expect(shown(page)).toHaveAttribute('data-preview', 'shown')
  await create.click()
  await expect(form(page)).toBeHidden({ timeout: 60_000 })
  await expect(bodies(page).getByRole('listitem')).toHaveCount(2)
  await expect(errors(page)).toHaveCount(0)

  // Each is an object of its own in a 3MF, for the slicer to lay out on its plates.
  const target = path.join(scratchDir('scad-organizer-'), 'Drawer.3mf')
  await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ filePath, canceled: false }) }, target)
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export 3MF' }).click()
  await expect.poll(async () => (await readFile(target).catch(() => Buffer.alloc(0))).length).toBeGreaterThan(0)
  expect(zipEntry(await readFile(target), '3D/3dmodel.model').match(/<object /g)).toHaveLength(2)

  // A part double-clicked opens the plan with it chosen and everything there; a bin added, and the two keep their names.
  await page.mouse.dblclick(...await partAt(page, 1))
  await expect(form(page).getByLabel('Name', { exact: true })).toHaveValue('Sticky notes')
  await expect(plan(page).locator('[data-item]')).toHaveCount(2)
  await add(page, 'Basic', 'Bin')
  await form(page).getByRole('button', { name: 'Apply' }).click()
  await expect(form(page)).toBeHidden({ timeout: 60_000 })
  await expect(bodies(page).getByRole('listitem')).toHaveCount(3)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(bodies(page).getByRole('listitem')).toHaveCount(2)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(bodies(page).getByRole('listitem')).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

test('The same drawer in Gridfinity, put away unmade and taken up again', { tag: '@viewport' }, async () => {
  const { page } = await launch({ empty: true })
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: 'Drawer organizer' }).click()
  // A grid of bins to start from, taken back with the plan's own Undo.
  await form(page).getByRole('button', { name: 'Fill drawer' }).click()
  await expect(plan(page).locator('[data-item]')).toHaveCount(9)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(plan(page).locator('[data-item]')).toHaveCount(0)
  await add(page, 'Desk', 'Paper clips')
  await form(page).getByRole('radio', { name: 'Gridfinity' }).click()
  await expect(form(page).getByLabel('Cells wide')).toHaveValue('2')
  await expect(form(page).getByText('Baseplate in 4 pieces')).toBeVisible()
  // Escape lets go of the part first, then closes the plan; opening it again brings the layout back.
  await page.keyboard.press('Escape')
  await expect(form(page).getByLabel('Cells wide')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(plan(page)).toBeHidden()
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: 'Drawer organizer' }).click()
  await expect(plan(page).locator('[data-item]')).toHaveCount(1)
  await expect(shown(page)).toHaveAttribute('data-preview', 'shown', { timeout: 60_000 })
  await form(page).getByRole('button', { name: 'Create organizer' }).click()
  await expect(form(page)).toBeHidden({ timeout: 60_000 })
  // The bin and the baseplate's four pieces.
  await expect(bodies(page).getByRole('listitem')).toHaveCount(5)
  await expect(errors(page)).toHaveCount(0)
})
