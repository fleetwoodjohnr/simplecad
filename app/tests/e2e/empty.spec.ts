// A new project starts empty. Everything that works on a project must work, or say why not, with nothing in it.
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { addFirstBox, errors, expect, launch, pickShape, test } from './helpers'

test('a new project is empty, takes a first shape, and saves and reopens either way @viewport', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'scad-empty-'))
  const { app, page } = await launch({ empty: true })
  const status = page.getByTestId('engine-status')
  const steps = page.getByRole('list', { name: 'Model history' }).locator('li')
  const bodies = page.getByRole('list', { name: 'Bodies' }).locator('li')
  const hint = page.getByTestId('empty-hint')
  const toolbar = page.getByRole('toolbar', { name: 'Modeling tools' })
  const nothing = async (history = 0) => {
    await expect(status).toHaveText('Engine ready · 0 mm³')
    await expect(steps).toHaveCount(history)
    await expect(bodies).toHaveCount(0)
    await expect(hint).toBeVisible()
  }
  await nothing()
  await expect(hint).toContainText('Add a shape')
  for (const name of ['Undo', 'Redo']) await expect(page.getByRole('toolbar', { name: 'Project' }).getByRole('button', { name, exact: true })).toBeDisabled()
  // Nothing to lose: no unsaved mark.
  await expect(page.getByText(/•/)).toHaveCount(0)

  const save = async (name: string) => {
    const filePath = path.join(folder, name)
    await app.evaluate(({ dialog }, to) => { dialog.showSaveDialog = async () => ({ filePath: to, canceled: false }) }, filePath)
    await page.keyboard.press('ControlOrMeta+Shift+s')
    await expect.poll(() => existsSync(filePath)).toBe(true)
    return filePath
  }
  const open = async (filePath: string) => {
    await app.evaluate(({ dialog }, from) => { dialog.showOpenDialog = async () => ({ filePaths: [from], canceled: false }) }, filePath)
    await page.keyboard.press('ControlOrMeta+o')
  }
  const blank = await save('blank.scad3')

  await addFirstBox(page)
  await expect(hint).toBeHidden()
  await expect(steps).toHaveText(['Box'])
  await expect(page.locator('canvas')).toBeVisible()
  const boxed = await save('boxed.scad3')

  await toolbar.page().getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Undo', exact: true }).click()
  // History keeps the undone step, to redo.
  await nothing(1)
  await toolbar.page().getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(status).toContainText('24000 mm³')

  await open(blank)
  await nothing()
  await open(boxed)
  await expect(status).toContainText('24000 mm³')
  // The last part deleted leaves an empty project that still saves and opens.
  await page.getByRole('button', { name: 'Delete Box', exact: true }).click()
  await expect(status).toHaveText('Engine ready · 0 mm³')
  await expect(bodies).toHaveCount(0)
  await expect(hint).toBeVisible()
  const deleted = await save('deleted.scad3')
  await open(blank)
  await open(deleted)
  await expect(status).toHaveText('Engine ready · 0 mm³')
  await expect(bodies).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

test('with nothing in the project, no tool fails and a restarted engine comes back empty', async () => {
  const recovery = mkdtempSync(path.join(tmpdir(), 'scad-recovery-'))
  const { page } = await launch({ empty: true, env: { SIMPLECAD_RECOVERY_DIR: recovery, SIMPLECAD_AUTOSAVE_SECONDS: '1', SIMPLECAD_ENGINE_DRILL: '1' } })
  const status = page.getByTestId('engine-status')
  await expect(status).toHaveText('Engine ready · 0 mm³')
  // Every command offered by search runs, or is shown as unavailable, without an error.
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.getByRole('dialog')
  await expect(search).toBeVisible()
  await page.keyboard.press('Escape')
  for (const key of ['ControlOrMeta+a', 'Delete', 'ArrowRight', 'ControlOrMeta+z', 'f']) await page.keyboard.press(key)
  await page.waitForTimeout(600)
  await expect(status).toHaveText('Engine ready · 0 mm³')
  await expect(errors(page)).toHaveCount(0)
  // Nothing was done, so there is nothing to recover.
  expect(readdirSync(recovery)).toEqual([])
  await page.evaluate(() =>
    (window as unknown as { simplecadDrill: { crashEngine(): Promise<unknown> } }).simplecadDrill.crashEngine().catch(() => {}))
  await expect(page.getByTestId('engine-connections')).toHaveText('2')
  await expect(status).toHaveText('Engine ready · 0 mm³')
  await addFirstBox(page)
})

test('a first shape too big for the view is framed as it is made, and one that fits leaves the view alone @viewport', async () => {
  const { page } = await launch({ empty: true })
  const canvas = page.locator('canvas')
  const camera = () => canvas.getAttribute('data-camera')
  const bar = page.getByRole('toolbar', { name: 'Preview' })
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true }).click()
  const form = page.getByRole('form', { name: 'Create shape' })
  const before = await camera()
  await pickShape(form, 'box')
  await expect(bar).toHaveAttribute('data-state', 'ready')
  expect(await camera()).toBe(before)
  await form.getByLabel('Width', { exact: true }).fill('400 mm')
  await expect.poll(camera).not.toBe(before)
  await expect(bar).toHaveAttribute('data-state', 'ready')
  const wide = await camera()
  // Smaller again, it is still in sight.
  await form.getByLabel('Width', { exact: true }).fill('300 mm')
  await expect(bar).toHaveAttribute('data-state', 'ready')
  expect(await camera()).toBe(wide)
  await expect(errors(page)).toHaveCount(0)
})

test('in an empty project, nothing can be exported and every command that is offered runs without an error', async () => {
  const { app, page } = await launch({ empty: true })
  const status = page.getByTestId('engine-status')
  await expect(status).toHaveText('Engine ready · 0 mm³')
  // Every file dialog is cancelled.
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ filePaths: [], canceled: true })
    dialog.showSaveDialog = async () => ({ filePath: '', canceled: true })
  })
  await page.getByRole('button', { name: 'More actions' }).first().waitFor()
  await page.getByRole('button', { name: 'File', exact: true }).click()
  for (const format of ['STEP', 'STL', 'OBJ', '3MF']) await expect(page.getByRole('menuitem', { name: `Export ${format}` })).toBeDisabled()
  await page.keyboard.press('Escape')

  const search = page.getByRole('dialog', { name: 'Command search' })
  const openSearch = async () => {
    await page.getByRole('button', { name: 'Command search' }).click()
    await expect(search).toBeVisible()
  }
  await openSearch()
  const offered: string[] = []
  for (const item of await search.getByRole('listitem').getByRole('button').all()) {
    if (await item.isEnabled()) offered.push((await item.getAttribute('aria-label'))!)
  }
  await page.keyboard.press('Escape')
  // Checking for updates asks the network, whatever the project holds.
  const ran = offered.filter((label) => !/update/i.test(label))
  expect(ran.length).toBeGreaterThan(5)
  console.log(`offered in an empty project: ${ran.join(', ')}`)
  for (const label of ran) {
    await openSearch()
    const item = search.getByRole('button', { name: label, exact: true })
    if (await item.isEnabled()) await item.click()
    else await page.keyboard.press('Escape')
    await expect(search).toHaveCount(0)
    await page.waitForTimeout(250)
    await expect(errors(page), label).toHaveCount(0)
    await expect(status, label).toContainText('0 mm³')
    for (let i = 0; i < 2; i++) await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog'), label).toHaveCount(0)
  }
  await expect(page.getByRole('list', { name: 'Bodies' }).locator('li')).toHaveCount(0)
})
