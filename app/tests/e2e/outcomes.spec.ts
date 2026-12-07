// Tools that had no test of what they make (0.9's audit): each is opened from the tool rail, makes what it says, and
// one Undo takes it back.
import type { Page } from '@playwright/test'
import { edgePoints, errors, expect, launch, pickShape, scratchDir, test } from './helpers'

const status = (page: Page) => page.getByTestId('engine-status')
const steps = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const rail = (page: Page) => page.getByRole('toolbar', { name: 'Modeling tools' })
const undo = (page: Page) => rail(page).page().getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Undo', exact: true }).click()
async function fromMore(page: Page, group: string, label: string) {
  await rail(page).getByRole('button', { name: `More ${group} tools` }).click()
  await page.getByRole('menuitem', { name: new RegExp(`^${label}`) }).click()
}

test('Circular Pattern turns three copies of the box about Z, a quarter turn apart; Undo takes them back', async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await page.getByRole('list', { name: 'Bodies' }).getByText('Box', { exact: true }).click()
  await fromMore(page, 'Modify', 'Circular Pattern')
  const form = page.getByRole('form', { name: 'Circular Pattern' })
  await expect(form.getByLabel('Count')).toHaveValue('4')
  await form.getByRole('button', { name: 'Apply', exact: true }).click()
  // The 40 × 30 box in the first quarter about the origin: four quarters, none overlapping.
  await expect(status(page)).toContainText('96000 mm³')
  await expect(steps(page)).toHaveText(['Box', 'Circular Pattern'])
  await undo(page)
  await expect(status(page)).toContainText('24000 mm³')
  await expect(errors(page)).toHaveCount(0)
})

test('Intersect from the rail keeps where the box and a cylinder overlap; Undo puts both back', async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await rail(page).getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await pickShape(shape, 'cylinder')
  await shape.getByLabel('Radius').fill('5 mm')
  await shape.getByLabel('Height').fill('12 mm')
  await shape.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(status(page)).toHaveText(/24942.48 mm³/)
  await page.keyboard.press('Escape')
  await rail(page).getByRole('button', { name: 'Intersect', exact: true }).click()
  // The first part clicked is kept, the next is what it overlaps.
  await page.getByRole('list', { name: 'Bodies' }).getByText('Box', { exact: true }).click()
  await page.getByRole('list', { name: 'Bodies' }).getByText('Cylinder', { exact: true }).click()
  await page.getByRole('form', { name: 'Combine' }).getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(steps(page)).toHaveText(['Box', 'Cylinder', 'Combine'])
  // The cylinder stands at the origin, on the box's corner: a quarter of it is inside.
  await expect(status(page)).toHaveText(/235.62 mm³/)
  await undo(page)
  await expect(status(page)).toHaveText(/24942.48 mm³/)
  await expect(errors(page)).toHaveCount(0)
})

for (const type of ['Living', 'Snap-on']) {
  test(`a ${type} hinge joins a lid to the box along its back edge; Undo takes it back`, { tag: '@viewport' }, async () => {
    const { page } = await launch()
    await expect(status(page)).toContainText('24000 mm³')
    // A 40 x 30 x 4 lid, 2 mm above the box.
    await rail(page).getByRole('button', { name: 'Shape', exact: true }).click()
    const shape = page.getByRole('form', { name: 'Create shape' })
    await pickShape(shape, 'box')
    await shape.getByLabel('Height').fill('4')
    await shape.getByRole('button', { name: 'Create', exact: true }).click()
    await rail(page).getByRole('button', { name: 'Move', exact: true }).click()
    const move = page.getByRole('form', { name: 'Move', exact: true })
    await move.getByLabel('Body').selectOption({ label: 'Box2' })
    await move.getByLabel('Z (mm)').fill('22')
    await move.getByRole('button', { name: 'Apply' }).click()
    await expect(steps(page)).toHaveText(['Box', 'Box2', 'Move'])
    const before = await status(page).innerText()

    await fromMore(page, 'Combine', 'Hinge')
    const hinge = page.getByRole('form', { name: 'Hinge' })
    await hinge.getByRole('radio', { name: type }).click()
    await edgePoints(page)
    const anchors: (number[] | null)[] = JSON.parse((await page.locator('canvas').getAttribute('data-edge-anchors'))!)
    const back = anchors.find((p) => p && Math.abs(p[2] - 20) < 1e-3 && Math.abs(p[3] - 30) < 1e-3 && Math.abs(p[4] - 20) < 1e-3)!
    await page.mouse.click(back[0], back[1])
    await expect(hinge.getByRole('status', { name: 'Hinge edge' })).toHaveText('Along an edge of Box, which stays fixed.')
    await hinge.getByRole('button', { name: 'Apply' }).click()
    await expect(steps(page)).toHaveText(['Box', 'Box2', 'Move', 'Hinge'])
    await expect(status(page)).not.toHaveText(before)
    await expect(errors(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Edit Hinge' })).toHaveCount(1)
    await undo(page)
    // Undone: the model as before; History keeps the step, dimmed, for Redo.
    await expect(status(page)).toHaveText(before)
    await expect(page.getByRole('button', { name: 'Edit Hinge' })).toHaveCount(0)
  })
}

test('the theme switch turns the window dark and light, and the choice lasts a restart', async () => {
  const userData = scratchDir('scad-theme-')
  const first = await launch({ userData })
  const html = first.page.locator('html')
  const dark = await html.evaluate((element) => element.classList.contains('dark'))
  await first.page.getByTestId('theme-toggle').click()
  await expect(html).toHaveClass(dark ? /^(?!.*\bdark\b)/ : /\bdark\b/)
  const exited = new Promise((resolve) => first.app.process().once('exit', resolve))
  await first.app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await exited
  const again = await launch({ userData })
  await expect(again.page.locator('html')).toHaveClass(dark ? /^(?!.*\bdark\b)/ : /\bdark\b/)
  await again.page.getByTestId('theme-toggle').click()
  await expect(again.page.locator('html')).toHaveClass(dark ? /\bdark\b/ : /^(?!.*\bdark\b)/)
})

test('Plane through Points takes three corners of the box\'s top; Undo takes the plane back', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await fromMore(page, 'Create', 'Plane through Points')
  const form = page.getByRole('form', { name: 'Plane through Points' })
  await edgePoints(page)
  const anchors: (number[] | null)[] = JSON.parse((await page.locator('canvas').getAttribute('data-edge-anchors'))!)
  const at = (x: number, y: number, z: number) => anchors.find((p) => p && [x, y, z].every((v, i) => Math.abs(p[i + 2] - v) < 1e-3))!
  // A corner is the end of an edge nearer the click: a click 15 px from a top edge's middle toward one end, along X on
  // screen as the top face's middle line runs (parallel to the front and back edges; further out, perspective bends
  // it off the edge).
  const [left, right] = [at(0, 15, 20), at(40, 15, 20)]
  const across = Math.hypot(right[0] - left[0], right[1] - left[1])
  const towards = (middle: number[], side: number) =>
    page.mouse.click(middle[0] + side * 15 * (right[0] - left[0]) / across, middle[1] + side * 15 * (right[1] - left[1]) / across)
  await towards(at(20, 0, 20), 1)
  await towards(at(20, 0, 20), -1)
  await towards(at(20, 30, 20), -1)
  await expect(form.getByRole('status', { name: 'Picks' })).toHaveText(/3 of 3/)
  await form.getByRole('button', { name: 'Apply' }).click()
  await expect(steps(page)).toHaveText(['Box', 'Plane through Points'])
  // Two corners the same, or three in a line, is refused in words: none means three corners of the top, so its plane.
  await expect(errors(page)).toHaveCount(0)
  await expect(status(page)).toContainText('24000 mm³')
  await undo(page)
  await expect(rail(page).page().getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Redo', exact: true })).toBeEnabled()
  await expect(steps(page).last()).toHaveClass(/text-text-3/)
})

test('Tangent Plane touches a cylinder\'s round side; Undo takes it back', async () => {
  const { page } = await launch()
  await rail(page).getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await pickShape(shape, 'cylinder')
  await shape.getByLabel('Radius').fill('5 mm')
  await shape.getByLabel('Height').fill('12 mm')
  await shape.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(status(page)).toHaveText(/24942.48 mm³/)
  await page.keyboard.press('Escape')
  await fromMore(page, 'Create', 'Tangent Plane')
  const form = page.getByRole('form', { name: 'Tangent Plane' })
  await page.getByLabel('Planar face').selectOption({ label: 'Cylinder · Curved · 376.99 mm²' })
  await form.getByRole('button', { name: 'Apply' }).click()
  const history = page.getByRole('list', { name: 'Model history' })
  await expect(history).toContainText('tangent to ⌀10.00')
  await expect(errors(page)).toHaveCount(0)
  await undo(page)
  await expect(history).not.toContainText('tangent to ⌀10.00')
  await expect(status(page)).toHaveText(/24942.48 mm³/)
})
