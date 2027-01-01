// The README's pictures of the window, at its default size (1440 x 920). SHOTS=<folder> says where they go; they
// are looked at before they replace docs/shots.
//   SHOTS=/tmp/shots npx playwright test -c tests/probes/readme-shots.config.mts
import { copyFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { command, viewAll, addBox, edgePoints, expect, handleAt, launch, partAt, pickShape, rimAt, scratchDir, test } from '../e2e/helpers'

const out = process.env.SHOTS ?? scratchDir('scad-shots-')
const shot = async (page: Page, name: string) => {
  await page.mouse.move(0, 0)
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(out, `${name}.png`) })
}
const rail = (page: Page) => page.getByRole('toolbar', { name: 'Modeling tools' })
const tool = (page: Page, name: string) => rail(page).getByRole('button', { name, exact: true }).click()
const part = (page: Page, name: string) => page.getByRole('list', { name: 'Bodies', exact: true }).getByRole('button', { name, exact: true })
async function shape(page: Page, kind: string, fields: Record<string, string> = {}) {
  await tool(page, 'Shape')
  const form = page.getByRole('form', { name: 'Create shape' })
  await pickShape(form, kind)
  for (const [label, value] of Object.entries(fields)) await form.getByLabel(label).fill(value)
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await page.keyboard.press('Escape')
}
async function fromMore(page: Page, group: string, label: string) {
  await rail(page).getByRole('button', { name: `More ${group} tools` }).click()
  await page.getByRole('menuitem', { name: new RegExp(`^${label}`) }).click()
}

test('selection_bar: a face chosen, its bar beside it, the part\'s size in the inspector', async () => {
  const { page } = await launch()
  await page.getByLabel('Planar face').selectOption({ label: 'Top · 1200 mm²' })
  await expect(page.getByRole('toolbar', { name: 'Selection tools' })).toBeVisible()
  await shot(page, 'selection_bar')
})

test('start: an empty project offers new, open, import and recent projects', async () => {
  const userData = scratchDir('scad-shots-profile-')
  const folder = scratchDir('scad-shots-projects-')
  const names = ['Switch guard', 'Rail mount', 'Bracket']
  names.forEach((name) => copyFileSync(path.join(__dirname, '../e2e/fixtures/features.scad3'), path.join(folder, `${name}.scad3`)))
  writeFileSync(path.join(userData, 'recent-projects.json'), JSON.stringify(names.map((name) => path.join(folder, `${name}.scad3`))))
  const { page } = await launch({ empty: true, userData })
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await shot(page, 'start')
})

test('controls: Settings > Controls, every shortcut and mouse button', async () => {
  const { page } = await launch()
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('radio', { name: 'Controls' }).click()
  await shot(page, 'controls')
})

test('section: the switch guard cut through, its insides shaded', async () => {
  const { page } = await launch({ empty: true })
  await shape(page, 'switch_guard')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.getByRole('button', { name: 'Section view' }).click()
  await page.getByRole('group', { name: 'Section view' }).getByRole('radio', { name: 'Y' }).click()
  // The kept half's cut toward the view, so its insides show.
  await page.getByRole('group', { name: 'Section view' }).getByLabel('Flip').check()
  await shot(page, 'section')
})

test('shapes: the Shape panel on the rail, with its profiles', async () => {
  const { page } = await launch({ empty: true })
  await tool(page, 'Shape')
  const form = page.getByRole('form', { name: 'Create shape' })
  await pickShape(form, 'accessory_rail')
  await shot(page, 'shapes')
})

test('stack_guides: Stack & Place opens on the fit it suggests, with the joints under it', async () => {
  const { page } = await launch()
  await addBox(page, '60')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.keyboard.press('Escape')
  await page.mouse.click(...await partAt(page, 1))
  await part(page, 'Box').click({ modifiers: ['ControlOrMeta'] })
  await page.keyboard.press('s')
  const bar = page.getByRole('toolbar', { name: 'Preview' })
  await expect(bar).toHaveAttribute('data-state', 'ready')
  await page.getByRole('region', { name: 'Tool' }).getByRole('button', { name: 'Peg & hole' }).click()
  await expect(bar).toHaveAttribute('data-state', 'ready')
  // The pegs are inside the parts until they are pulled apart.
  await bar.getByRole('button', { name: 'Apart' }).click()
  await page.waitForTimeout(800)
  await shot(page, 'stack_guides')
})

test('lid: a lid for an open box, pulled apart', async () => {
  const { page } = await launch()
  await page.getByLabel('Planar face').selectOption({ label: 'Top · 1200 mm²' })
  await command(page, 'Shell')
  const bar = page.getByRole('toolbar', { name: 'Preview' })
  await expect(bar).toHaveAttribute('data-state', 'ready')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('list', { name: 'Model history' }).locator('li')).toHaveCount(2)
  await page.mouse.click(...(await rimAt(page)).point)
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Lid', exact: true }).click()
  await expect(bar).toHaveAttribute('data-state', 'ready')
  await bar.getByRole('button', { name: 'Apart' }).click()
  await page.waitForTimeout(800)
  await expect(bar).toHaveAttribute('data-state', 'ready')
  await shot(page, 'lid')
})

test('text: letters dragged across a face, their distances on the model', async () => {
  const { page } = await launch()
  await page.getByLabel('Planar face').selectOption({ label: 'Top · 1200 mm²' })
  await page.keyboard.press('t')
  const form = page.getByRole('form', { name: 'Text settings' })
  await form.getByLabel('Text to place').fill('CAD')
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  const [x, y] = await handleAt(page.getByRole('button', { name: 'Drag the text' }))
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y + 12, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(800)
  await shot(page, 'text')
})

test('search: a tool found by another word for it', async () => {
  const { page } = await launch()
  await addBox(page, '60')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByLabel('Search commands').fill('glue')
  await shot(page, 'search')
})

test('align: Align in the inspector with three parts chosen', async () => {
  const { page } = await launch()
  await addBox(page, '60')
  await addBox(page, '90')
  await page.getByRole('button', { name: 'Fit view', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Clear selection' }).click().catch(() => {})
  await tool(page, 'Align')
  for (const name of ['Box', 'Box2', 'Box3']) await part(page, name).click()
  await page.getByRole('region', { name: 'Align' }).getByRole('button', { name: 'Top', exact: true }).hover()
  await page.waitForTimeout(600)
  await page.screenshot({ path: path.join(out, 'align.png') })
})

test('combine_roles: Subtract, the kept part tinted and the cutter red', async () => {
  const { page } = await launch()
  await shape(page, 'cylinder', { Radius: '8 mm', Height: '30 mm' })
  await tool(page, 'Subtract')
  await part(page, 'Box').click()
  await part(page, 'Cylinder').click()
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await shot(page, 'combine_roles')
})

test('context_bar: three parts chosen, the bar for all of them', async () => {
  const { page } = await launch()
  await addBox(page, '60')
  await addBox(page, '90')
  await page.getByRole('button', { name: 'Fit view', exact: true }).click()
  await page.keyboard.press('Escape')
  await part(page, 'Box').click()
  await part(page, 'Box2').click({ modifiers: ['ControlOrMeta'] })
  await part(page, 'Box3').click({ modifiers: ['ControlOrMeta'] })
  await shot(page, 'context_bar')
})

test('connect: the joint gallery for two touching parts', async () => {
  const { page } = await launch()
  await addBox(page, '40')
  await page.getByRole('button', { name: 'Fit view', exact: true }).click()
  await page.keyboard.press('Escape')
  await part(page, 'Box2').click()
  if (await part(page, 'Box2').getAttribute('aria-pressed') !== 'true') await part(page, 'Box2').click()
  await part(page, 'Box').click({ modifiers: ['ControlOrMeta'] })
  await fromMore(page, 'Combine', 'Connect')
  await expect(page.getByRole('region', { name: 'Connect' }).getByRole('status', { name: 'What connects' })).toBeVisible()
  await shot(page, 'connect')
})

test('measure: how far apart two round sides\' axes are', async () => {
  const { page } = await launch({ empty: true })
  await shape(page, 'cylinder', { Radius: '5', Height: '10' })
  await shape(page, 'cylinder', { Radius: '3', Height: '20' })
  await tool(page, 'Move')
  const move = page.getByRole('form', { name: 'Move', exact: true })
  await move.getByLabel('Body').selectOption({ index: (await move.getByLabel('Body').locator('option').count()) - 1 })
  await move.getByLabel('X (mm)').fill('30')
  await move.getByLabel('Y (mm)').fill('40')
  await move.getByRole('button', { name: 'Apply' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await tool(page, 'Measure')
  await page.getByRole('region', { name: 'Measure' }).getByLabel('Measure selection').selectOption('face')
  await page.getByLabel('Planar face').selectOption({ label: 'Cylinder · Curved · 314.16 mm²' })
  await page.getByLabel('Planar face').selectOption({ label: 'Cylinder2 · Curved · 376.99 mm²' })
  await expect(page.getByRole('region', { name: 'Measure' })).toContainText('50 mm')
  await shot(page, 'measure')
})

test('fillet_drag: an edge rounded by dragging its handle, the radius at the pointer', async () => {
  const { page } = await launch()
  const bar = page.getByRole('toolbar', { name: 'Selection tools' })
  let found = false
  for (const [x, y] of await edgePoints(page)) {
    await page.mouse.click(x, y)
    if (await bar.getByRole('form', { name: 'Edge finish' }).count() && !(await bar.getByLabel('Pull distance').count())) { found = true; break }
  }
  expect(found).toBe(true)
  const [x, y] = await handleAt(page.getByRole('button', { name: 'Drag to round the edge' }))
  await page.mouse.move(x, y)
  await page.mouse.down()
  // Up and to the left: the bar sits below and right of the handle, and the reading at the pointer stays clear of it.
  await page.mouse.move(x - 30, y - 30, { steps: 6 })
  await expect(page.getByRole('status', { name: 'Handle reading' })).toContainText(/^R \d/)
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(out, 'fillet_drag.png') })
  await page.keyboard.press('Escape')
  await page.mouse.up()
})

for (const kind of ['ornate_frame', 'scroll_corner', 'floral_corner', 'ornate_molding', 'ionic_pillar', 'ornate_pillar']) {
  test('architecture: ' + kind, async () => {
    const { page } = await launch({ empty: true })
    await tool(page, 'Shape')
    const form = page.getByRole('form', { name: 'Create shape' })
    await pickShape(form, kind)
    if (kind === 'ornate_frame') {
      await form.locator('[data-kind="ornate_frame"]').evaluate((tile) => tile.scrollIntoView({ block: 'center' }))
      await expect(page.getByRole('toolbar', { name: 'Preview' })).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
      await shot(page, 'architecture')
    }
    await form.getByRole('button', { name: 'Create', exact: true }).click()
    await expect(form).toBeHidden({ timeout: 90_000 })
    await page.keyboard.press('Escape')
    await viewAll(page).choose('Solid')
    await page.getByRole('button', { name: 'Fit view', exact: true }).click()
    await shot(page, kind)
    for (const view of [kind.endsWith('pillar') ? 'Front' : 'Top', 'Right', 'Bottom']) {
      await command(page, view + ' view')
      await page.waitForTimeout(400)
      await shot(page, kind + '-' + view)
    }
  })
}

test('organizer: a drawer laid out from above, beside its parts', async () => {
  const { page } = await launch({ empty: true })
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: 'Drawer organizer' }).click()
  const form = page.getByRole('form', { name: 'Drawer organizer' })
  for (const [name, value] of [['width', '360'], ['depth', '240'], ['height', '60']]) {
    await form.getByLabel(`Drawer ${name}`, { exact: true }).fill(value)
    await form.getByLabel(`Drawer ${name}`, { exact: true }).press('Enter')
  }
  for (const [group, label] of [['Batteries', 'AA batteries'], ['Batteries', 'AAA batteries'], ['Desk', 'Sticky notes'], ['Desk', 'Pens'], ['Desk', 'Markers'],
    ['Desk', 'Paper clips'], ['Desk', 'Binder clips'], ['Cards and USB', 'SD cards'], ['Cards and USB', 'USB sticks'], ['Small parts', 'Screws']]) {
    await page.getByRole('toolbar', { name: 'Add to the drawer' }).getByRole('button', { name: group }).click()
    await page.getByRole('menuitem', { name: label, exact: true }).click()
  }
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown', { timeout: 60_000 })
  await page.waitForTimeout(1500)
  await shot(page, 'organizer')
})
