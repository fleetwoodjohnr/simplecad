// View modes: one part, several or the whole project drawn solid, with edges, X-ray or wireframe; hidden; and the
// joint tools' own see-through. View settings only: the model, History and the saved file never change.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { addBox, command, errors, expect, launch, more, partAt, scratchDir, test, pickShape, viewAll } from './helpers'

const canvas = (page: Page) => page.locator('canvas')
/** How each shown part is drawn, by index, as the view publishes it. */
const drawnAs = (page: Page) => expect.poll(async () => JSON.parse((await canvas(page).getAttribute('data-display')) || '{}') as Record<string, string>)
/** Triangles drawn solid and see-through, and edge segments drawn dark and, for see-through parts, blue. */
const drawn = async (page: Page) => ((await canvas(page).getAttribute('data-drawn')) ?? '').split(',').map(Number)
const partList = (page: Page) => page.getByRole('list', { name: 'Bodies', exact: true })
const part = (page: Page, name: string) => partList(page).getByRole('button', { name, exact: true })

/** Choose nothing: a chosen part is drawn by its move handles. */
async function chooseNothing(page: Page) {
  await page.getByRole('button', { name: 'More actions' }).click()
  const clear = page.getByRole('menuitem', { name: 'Clear selection' })
  if (await clear.isEnabled()) await clear.click()
  else await page.keyboard.press('Escape')
  await expect(canvas(page)).not.toHaveAttribute('data-handles', /./)
}

/** Right-clicks a part in the list, which chooses it, and picks `item`; then chooses nothing, unless `keep`. */
async function showAs(page: Page, name: string, item: string, keep = false) {
  await part(page, name).click({ button: 'right' })
  await page.getByRole('menu').getByRole('menuitem', { name: item, exact: true }).click()
  if (!keep) await chooseNothing(page)
}

/** The 40 × 30 × 20 box and a 20 × 20 × 10 one wholly inside it. */
async function nested(page: Page) {
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  await addBox(page, '10')
  await expect(part(page, 'Box2')).toHaveCount(1)
}

test('one part, several or the whole project can be drawn another way, and each keeps its own', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await nested(page)
  await drawnAs(page).toEqual({ 0: 'edges', 1: 'edges' })
  // Waited for: the modes read the same while the move that made Box2 still has it by its handles.
  await expect.poll(() => drawn(page)).toEqual([24, 0, 24, 0])

  await showAs(page, 'Box', 'Show as X-ray')
  await drawnAs(page).toEqual({ 0: 'xray', 1: 'edges' })
  // Box is drawn see-through, Box2 still solid, both with edges.
  expect(await drawn(page)).toEqual([12, 12, 12, 12])
  await expect(partList(page).locator('li').filter({ hasText: 'Box' }).first()).toContainText('X-ray')
  await expect(page.getByRole('slider', { name: 'X-ray opacity' })).toBeVisible()

  await viewAll(page).choose('Wire')
  await drawnAs(page).toEqual({ 0: 'wireframe', 1: 'wireframe' })
  expect(await drawn(page)).toEqual([0, 0, 0, 24])
  await viewAll(page).expectChosen('Wire')
  await viewAll(page).choose('As set')
  await drawnAs(page).toEqual({ 0: 'xray', 1: 'edges' })

  await viewAll(page).choose('Solid')
  await expect.poll(() => drawn(page)).toEqual([24, 0, 0, 0])
  await viewAll(page).choose('As set')

  // Several chosen parts change together.
  await part(page, 'Box').click()
  await part(page, 'Box2').click({ modifiers: ['ControlOrMeta'] })
  await showAs(page, 'Box2', 'Show as wireframe', true)
  await drawnAs(page).toEqual({ 0: 'wireframe', 1: 'wireframe' })
  await showAs(page, 'Box2', 'Show solid with edges')
  await drawnAs(page).toEqual({ 0: 'edges', 1: 'edges' })
  await expect(page.getByRole('slider', { name: 'X-ray opacity' })).toHaveCount(0)

  // Hidden is apart from the mode: shown again, the part comes back as it was drawn.
  await showAs(page, 'Box2', 'Show as X-ray')
  await partList(page).getByRole('button', { name: 'Hide Box2' }).click()
  await drawnAs(page).toEqual({ 0: 'edges' })
  await partList(page).getByRole('button', { name: 'Show Box2' }).click()
  await drawnAs(page).toEqual({ 0: 'edges', 1: 'xray' })
  await expect(errors(page)).toHaveCount(0)
})

test('a click goes through an X-ray part to the part inside it, and choosing a see-through part keeps it see-through', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await nested(page)
  await chooseNothing(page)
  // Box2's own point. partAt's step aside is for a pull handle; on a small screen it lands on Box's top edge, and a
  // click that near an edge takes the edge.
  const [aside, y] = await partAt(page, 1)
  const inside: [number, number] = [aside - 20, y]
  // Solid, the outer box takes the click.
  await page.mouse.click(...inside)
  await expect(part(page, 'Box')).toHaveAttribute('aria-pressed', 'true')
  await chooseNothing(page)
  await showAs(page, 'Box', 'Show as X-ray')
  await page.mouse.click(...inside)
  await expect(part(page, 'Box2')).toHaveAttribute('aria-pressed', 'true')
  await expect(part(page, 'Box')).toHaveAttribute('aria-pressed', 'false')

  // With Box2 chosen, its handles draw it; Box stays see-through.
  await expect(canvas(page)).toHaveAttribute('data-handles', /./)
  expect((await drawn(page)).slice(0, 2)).toEqual([0, 12])
  await chooseNothing(page)
  await part(page, 'Box').click()
  await expect(canvas(page)).toHaveAttribute('data-handles', /./)
  // Choosing the X-ray part leaves Box2 solid, and draws no see-through surface twice.
  expect((await drawn(page)).slice(0, 2)).toEqual([12, 0])
  await expect(errors(page)).toHaveCount(0)
})

test('changing views changes nothing in the project: no unsaved mark, no History step, the same saved file', { tag: '@viewport' }, async () => {
  const { app, page } = await launch()
  await nested(page)
  const folder = scratchDir('simplecad-view-')
  const saveAs = async (name: string) => {
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ filePath, canceled: false }) }, path.join(folder, name))
    await page.getByRole('button', { name: 'File', exact: true }).click()
    await page.getByRole('menuitem', { name: /^Save As/ }).click()
    await expect(page.getByText(name, { exact: true })).toBeVisible()
  }
  await saveAs('Before.scad3')
  const steps = await page.getByRole('list', { name: 'Model history' }).locator('li').allTextContents()
  const volume = await page.getByTestId('engine-status').textContent()
  await showAs(page, 'Box', 'Show as X-ray')
  await showAs(page, 'Box2', 'Show as wireframe')
  for (const name of ['Solid', 'Edges', 'X-ray', 'Wire', 'As set']) await viewAll(page).choose(name)
  await page.getByRole('slider', { name: 'X-ray opacity' }).fill('0.7')
  await expect(page.getByText('Before.scad3', { exact: true })).toBeVisible()
  await expect(page.getByText('Before.scad3 •')).toHaveCount(0)
  expect(await page.getByRole('list', { name: 'Model history' }).locator('li').allTextContents()).toEqual(steps)
  await expect(page.getByTestId('engine-status')).toHaveText(volume!)
  await saveAs('After.scad3')
  expect(readFileSync(path.join(folder, 'After.scad3')).equals(readFileSync(path.join(folder, 'Before.scad3')))).toBe(true)
})

// View modes and hiding last while the project is open. (As in 0.6.0, Save does not record hiding; parts a file
// already has hidden still open hidden.)
test('reopening a project starts its views over', { tag: '@viewport' }, async () => {
  const { app, page } = await launch()
  await nested(page)
  await showAs(page, 'Box', 'Show as X-ray')
  await viewAll(page).choose('Wire')
  const file = path.join(scratchDir('simplecad-view-'), 'Views.scad3')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
    dialog.showOpenDialog = async () => ({ filePaths: [filePath], canceled: false })
  }, file)
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Save As/ }).click()
  await expect(page.getByText('Views.scad3', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Open/ }).click()
  await viewAll(page).expectChosen('As set')
  await expect(partList(page)).not.toContainText('X-ray')
  await drawnAs(page).toEqual({ 0: 'edges', 1: 'edges' })
  await expect(errors(page)).toHaveCount(0)
})

test('a joint tool draws the parts it joins see-through, and every way out gives their views back', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  const toolbar = page.getByRole('toolbar', { name: 'Modeling tools' })
  await toolbar.getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await pickShape(shape, 'box')
  for (const [label, value] of [['Width', '40'], ['Depth', '30'], ['Height', '20']]) await shape.getByLabel(label).fill(value)
  await shape.getByRole('button', { name: 'Create', exact: true }).click()
  await command(page, 'Move')
  const move = page.getByRole('form', { name: 'Move', exact: true })
  await move.getByLabel('Body').selectOption({ label: 'Box2' })
  await move.getByLabel('X (mm)').fill('40')
  await move.getByRole('button', { name: 'Apply' }).click()
  await page.keyboard.press('Escape')
  // A third part, which no joint touches, keeps its own way throughout.
  await addBox(page, '100')
  await showAs(page, 'Box3', 'Show as wireframe')
  const own = { 0: 'edges', 1: 'edges', 2: 'wireframe' }
  await drawnAs(page).toEqual(own)

  const joined = async () => {
    await command(page, 'Clip Joint')
    await page.getByLabel('Planar face').selectOption({ label: 'Box · Right · 600 mm²' })
    await drawnAs(page).toEqual({ 0: 'xray', 1: 'edges', 2: 'wireframe' })
    await page.getByLabel('Planar face').selectOption({ label: 'Box2 · Left · 600 mm²' })
    await drawnAs(page).toEqual({ 0: 'xray', 1: 'xray', 2: 'wireframe' })
    return page.getByRole('form', { name: 'Clip Joint' })
  }
  // The tool's own switch, for the joined parts only.
  await joined()
  const switcher = page.getByRole('radiogroup', { name: 'Joined parts' })
  await switcher.getByRole('radio', { name: 'Wire' }).click()
  await drawnAs(page).toEqual({ 0: 'wireframe', 1: 'wireframe', 2: 'wireframe' })
  // Cancel.
  await page.getByRole('region', { name: 'Tool' }).getByRole('button', { name: 'Cancel' }).click()
  await drawnAs(page).toEqual(own)
  await expect(switcher).toHaveCount(0)
  // Escape, and the next time it opens it is X-ray again.
  await joined()
  await page.keyboard.press('Escape')
  await drawnAs(page).toEqual(own)
  // Another tool, History's Edit, makes the joint shown first.
  await joined()
  await expect(page.getByRole('toolbar', { name: 'Preview' })).toHaveAttribute('data-state', 'ready')
  await page.getByRole('button', { name: 'Edit Move' }).first().click()
  const steps = page.getByRole('list', { name: 'Model history' }).locator('li')
  await expect(steps.last()).toHaveText('Clip Joint')
  await expect.poll(async () => Object.values(JSON.parse((await canvas(page).getAttribute('data-display')) || '{}') as Record<string, string>)
    .filter((mode) => mode === 'xray').length).toBe(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.getByLabel('Planar face')).toContainText('Box · Right · 600 mm²')
  await drawnAs(page).toEqual(own)
  // Chosen parts are see-through as soon as the tool opens, until the parts it joins are picked.
  await part(page, 'Box').click()
  await part(page, 'Box2').click({ modifiers: ['ControlOrMeta'] })
  await command(page, 'Hinge')
  await drawnAs(page).toEqual({ 0: 'xray', 1: 'xray', 2: 'wireframe' })
  await page.keyboard.press('Escape')
  await drawnAs(page).toEqual(own)
  // Apply.
  const clip = await joined()
  await clip.getByLabel('Style').selectOption({ label: 'Printed connector' })
  await more(clip)
  await clip.getByLabel(/^Number of joints/).fill('1')
  await clip.getByRole('button', { name: 'Apply' }).click()
  // History still lists the one undone above, so the tool closing is what says this one is made.
  await expect(clip).toBeHidden({ timeout: 15_000 })
  await expect(steps.last()).toHaveText('Clip Joint')
  await expect.poll(async () => Object.values(JSON.parse((await canvas(page).getAttribute('data-display')) || '{}') as Record<string, string>)
    .filter((mode) => mode === 'xray').length).toBe(0)
  await expect(errors(page)).toHaveCount(0)
})

test('after the graphics context is lost and comes back, the view draws itself again without being touched', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  const canvas = page.locator('canvas')
  await expect(canvas).toHaveAttribute('aria-busy', 'false')
  // Software graphics can still be starting up (their context lost) for a second or two.
  await expect.poll(() => page.evaluate(() => document.querySelector('canvas')!.getContext('webgl2')!.isContextLost())).toBe(false)
  // As a driver reset or waking from sleep does it.
  await page.evaluate(async () => {
    const canvas = document.querySelector('canvas')!
    const context = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    const once = (name: string) => new Promise((resolve) => canvas.addEventListener(name, resolve, { once: true }))
    const lost = once('webglcontextlost')
    context.loseContext()
    await lost
    await new Promise((resolve) => setTimeout(resolve, 300))
    // Each frame drawn says how many draw calls it made.
    canvas.dataset.calls = ''
    const restored = once('webglcontextrestored')
    context.restoreContext()
    await restored
  })
  await expect(canvas).toHaveAttribute('data-calls', /^[1-9]\d*$/)
})
