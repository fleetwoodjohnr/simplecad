// Deleting a part or a History step that other steps use: the window asks first, showing what each choice does, and
// afterwards the part stays gone with nothing left to repair.
import path from 'node:path'
import type { Page } from '@playwright/test'
import { addFirstBox, command, errors, expect, launch, scratchDir, test, pickShape } from './helpers'

const steps = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const partList = (page: Page) => page.getByRole('list', { name: 'Bodies', exact: true })
const part = (page: Page, name: string) => partList(page).getByRole('button', { name, exact: true })
const undo = (page: Page) => page.getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Undo', exact: true })

/** Nothing in History needs attention, and no error is shown. */
async function sound(page: Page) {
  await expect(page.getByRole('list', { name: 'Model history' })).not.toContainText(/Needs attention|Failed|Repair/)
  // By text, so a failure says what the window reported.
  await expect(errors(page)).toHaveText([])
}

/** The 40 × 30 × 20 box and two small cylinders, laid out in a grid on the box's top: one Arrange step that uses all
 * three. Returns the volume shown. */
async function arranged(page: Page) {
  const toolbar = page.getByRole('toolbar', { name: 'Modeling tools' })
  const status = page.getByTestId('engine-status')
  await expect(status).toHaveText(/24000 mm³/)
  for (let count = 0; count < 2; count++) {
    await toolbar.getByRole('button', { name: 'Shape', exact: true }).click()
    const shape = page.getByRole('form', { name: 'Create shape' })
    await pickShape(shape, 'cylinder')
    await shape.getByLabel('Radius').fill('4')
    await shape.getByLabel('Height').fill('6')
    await shape.getByRole('button', { name: 'Create', exact: true }).click()
  }
  await part(page, 'Cylinder').click()
  await part(page, 'Cylinder2').click({ modifiers: ['ControlOrMeta'] })
  await command(page, 'Arrange')
  const arrange = page.getByRole('form', { name: 'Arrange' })
  await arrange.getByRole('combobox', { name: 'Pattern', exact: true }).selectOption('grid')
  await page.getByLabel('Planar face').selectOption({ label: 'Box · Top · 1200 mm²' })
  await expect(status).toHaveAttribute('data-preview', 'shown')
  await arrange.getByRole('button', { name: 'Apply' }).click()
  await expect(steps(page)).toHaveText(['Box', 'Cylinder', 'Cylinder2', 'Arrange'])
  await expect(status).toHaveAttribute('data-preview', '')
  return (await status.textContent())!
}

test('deleting a part another step uses asks first; Cancel, and keeping the other shapes', async () => {
  const { app, page } = await launch()
  const whole = await arranged(page)
  const status = page.getByTestId('engine-status')
  const ask = page.getByRole('dialog', { name: 'Delete Cylinder?' })

  // The question comes up before its choices are worked out, which takes seconds on a large project.
  await page.evaluate(() => {
    const seen = new MutationObserver(() => {
      const dialog = document.querySelector('[role=dialog]')
      if (!dialog) return
      document.body.dataset.firstAsked = dialog.textContent ?? ''
      seen.disconnect()
    })
    seen.observe(document.body, { childList: true, subtree: true })
  })
  await partList(page).getByRole('button', { name: 'Delete Cylinder', exact: true }).click()
  await expect(ask).toContainText('Arrange uses what you are deleting.')
  await expect(page.locator('body')).toHaveAttribute('data-first-asked', /Arrange uses what you are deleting.*Working out what else changes/)
  await expect(ask.getByRole('region', { name: 'Delete them too' })).toContainText('Also removes from History: Arrange.')
  await expect(ask.getByRole('region', { name: 'Keep their shapes' })).toContainText('Cylinder2 stays exactly as it is')
  // The question holds the keys: Delete asks nothing more, and Escape cancels.
  await page.keyboard.press('Delete')
  await expect(ask).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(ask).toBeHidden()
  await expect(steps(page)).toHaveText(['Box', 'Cylinder', 'Cylinder2', 'Arrange'])
  await expect(status).toHaveText(whole)
  await expect(part(page, 'Cylinder')).toHaveCount(1)

  await partList(page).getByRole('button', { name: 'Delete Cylinder', exact: true }).click()
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(ask).toBeHidden()
  await expect(status).toHaveText(whole)

  await partList(page).getByRole('button', { name: 'Delete Cylinder', exact: true }).click()
  await ask.getByRole('button', { name: 'Keep their shapes' }).click()
  await expect(part(page, 'Cylinder')).toHaveCount(0)
  await expect(part(page, 'Cylinder2')).toHaveCount(1)
  await expect(steps(page)).toHaveText(['Box', 'Cylinder2', 'Arrange (kept)'])
  await sound(page)
  const kept = (await status.textContent())!

  // One Undo, one Redo.
  await undo(page).click()
  await expect(steps(page)).toHaveText(['Box', 'Cylinder', 'Cylinder2', 'Arrange'])
  await expect(status).toHaveText(whole)
  await page.getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(status).toHaveText(kept)

  // Saved and opened again, it is the same.
  const target = path.join(scratchDir('simplecad-delete-'), 'Kept.scad3')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
    dialog.showOpenDialog = async () => ({ filePaths: [filePath], canceled: false })
  }, target)
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Save As/ }).click()
  await expect(page.getByText('Kept.scad3', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Open/ }).click()
  await expect(steps(page)).toHaveText(['Box', 'Cylinder2', 'Arrange (kept)'])
  await expect(status).toHaveText(kept)
  await sound(page)
  await undo(page).click()
  await expect(steps(page)).toHaveText(['Box', 'Cylinder', 'Cylinder2', 'Arrange'])
  await expect(status).toHaveText(whole)
  await sound(page)
})

// The file is written from behind the newest step, with the delete kept to redo.
test('saved after undoing a delete, it can still be redone when reopened', async () => {
  const { app, page } = await launch()
  const whole = await arranged(page)
  const status = page.getByTestId('engine-status')
  await partList(page).getByRole('button', { name: 'Delete Cylinder', exact: true }).click()
  await page.getByRole('dialog', { name: 'Delete Cylinder?' }).getByRole('button', { name: 'Keep their shapes' }).click()
  await expect(steps(page)).toHaveText(['Box', 'Cylinder2', 'Arrange (kept)'])
  const kept = (await status.textContent())!
  await undo(page).click()
  await expect(status).toHaveText(whole)
  const target = path.join(scratchDir('simplecad-delete-'), 'Undone.scad3')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
    dialog.showOpenDialog = async () => ({ filePaths: [filePath], canceled: false })
  }, target)
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Save As/ }).click()
  await expect(page.getByText('Undone.scad3', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Open/ }).click()
  await expect(status).toHaveText(whole)
  await sound(page)
  await page.getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(status).toHaveText(kept)
  await expect(steps(page).filter({ hasText: 'Arrange (kept)' })).toHaveCount(1)
  await expect(part(page, 'Cylinder')).toHaveCount(0)
  await sound(page)
})

test('deleting the steps that use it too, and the same after the engine restarts', async () => {
  const { page } = await launch({ env: { SIMPLECAD_ENGINE_DRILL: '1' } })
  await arranged(page)
  const status = page.getByTestId('engine-status')
  await partList(page).getByRole('button', { name: 'Delete Cylinder', exact: true }).click()
  await page.getByRole('dialog', { name: 'Delete Cylinder?' }).getByRole('button', { name: 'Delete them too' }).click()
  await expect(steps(page)).toHaveText(['Box', 'Cylinder2'])
  await expect(part(page, 'Cylinder')).toHaveCount(0)
  await sound(page)
  const after = (await status.textContent())!
  await page.evaluate(() =>
    (window as unknown as { simplecadDrill: { crashEngine(): Promise<unknown> } }).simplecadDrill.crashEngine().catch(() => {}))
  await expect(page.getByTestId('engine-connections')).toHaveText('2')
  await expect(status).toHaveText(after)
  await expect(steps(page)).toHaveText(['Box', 'Cylinder2'])
  await sound(page)
  await undo(page).click()
  await expect(steps(page)).toHaveText(['Box', 'Cylinder', 'Cylinder2', 'Arrange'])
  await sound(page)
})

test('a History step deletes on its own, or asks when later steps need it', async () => {
  // From an empty project, as a user starts: the tests' starter box gets a new id each time the engine starts, which
  // a replayed delete of that step could not find.
  const { app, page } = await launch({ empty: true, env: { SIMPLECAD_ENGINE_DRILL: '1' } })
  await addFirstBox(page)
  const whole = await arranged(page)
  const status = page.getByTestId('engine-status')

  // Nothing uses the Arrange step: it goes without asking, and the cylinders go back.
  await page.getByRole('button', { name: 'Delete step Arrange' }).click()
  await expect(steps(page)).toHaveText(['Box', 'Cylinder', 'Cylinder2'])
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await sound(page)
  await undo(page).click()
  await expect(status).toHaveText(whole)

  // The Arrange step needs the box: deleting the step that made it asks.
  await page.getByRole('button', { name: 'Delete step Box' }).click()
  const ask = page.getByRole('dialog', { name: 'Delete the Box step?' })
  await expect(ask).toContainText('Arrange uses what you are deleting.')
  await ask.getByRole('button', { name: 'Keep their shapes' }).click()
  await expect(steps(page)).toHaveText(['Cylinder', 'Cylinder2', 'Arrange (kept)'])
  await expect(part(page, 'Box')).toHaveCount(0)
  await sound(page)
  const kept = (await status.textContent())!

  // The same step deleted again after a restart: replay finds it under its new id.
  await page.evaluate(() =>
    (window as unknown as { simplecadDrill: { crashEngine(): Promise<unknown> } }).simplecadDrill.crashEngine().catch(() => {}))
  await expect(page.getByTestId('engine-connections')).toHaveText('2')
  await expect(status).toHaveText(kept)
  await expect(steps(page)).toHaveText(['Cylinder', 'Cylinder2', 'Arrange (kept)'])
  await sound(page)
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 })
})

test('with a tool or a History edit open, nothing is deleted', async () => {
  const { page } = await launch()
  await arranged(page)
  const unchanged = () => expect(steps(page)).toHaveText(['Box', 'Cylinder', 'Cylinder2', 'Arrange', 'Move'])
  // A saved Move, to edit its settings from History: that panel leaves the rest of the window usable.
  await command(page, 'Move')
  const move = page.getByRole('form', { name: 'Move', exact: true })
  await move.getByLabel('Body').selectOption({ label: 'Cylinder2' })
  await move.getByLabel('X (mm)').fill('3')
  await move.getByRole('button', { name: 'Apply' }).click()
  await page.keyboard.press('Escape')
  await unchanged()
  for (const open of [() => command(page, 'Move'), () => page.getByRole('button', { name: 'Edit Move' }).click()]) {
    await open()
    await expect(page.getByRole('region', { name: 'Tool' })).toBeVisible()
    await page.getByRole('button', { name: 'Delete step Move' }).click()
    await expect(page.getByRole('status', { name: 'Notice' })).toHaveText('Finish or cancel the open tool, then delete the step.')
    await expect(partList(page).getByRole('button', { name: 'Delete Cylinder2', exact: true })).toBeDisabled()
    await part(page, 'Cylinder2').click()
    await page.keyboard.press('Delete')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await unchanged()
    await page.getByRole('region', { name: 'Tool' }).getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('region', { name: 'Tool' })).toBeHidden()
  }
})

test('History offers Delete step in its own menu; a part\'s menu deletes the part', async () => {
  const { page } = await launch()
  await arranged(page)
  const history = page.getByRole('list', { name: 'Model history' })
  await history.locator('li').filter({ hasText: 'Arrange' }).click({ button: 'right' })
  await expect(page.getByRole('menu').getByRole('menuitem', { name: 'Delete step Arrange' })).toBeVisible()
  await page.keyboard.press('Escape')
  await part(page, 'Cylinder2').click({ button: 'right' })
  const menu = page.getByRole('menu')
  await expect(menu.getByRole('menuitem', { name: 'Delete Cylinder2' })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /Delete step/ })).toHaveCount(0)
})
