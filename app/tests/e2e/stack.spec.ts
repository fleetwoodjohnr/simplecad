// Stack (brief §5): choose the parts, then click where they go. The face to set down is chosen for you.
import type { Page } from '@playwright/test'
import { addBox, clearSelection, command, errors, expect, extents, launch, more, partAt, stackOnto, test } from './helpers'

const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const bodies = (page: Page) => page.getByRole('list', { name: 'Bodies', exact: true })
const part = (page: Page, name: string) => bodies(page).getByRole('button', { name, exact: true })
const panel = (page: Page) => page.getByRole('region', { name: 'Stack & Place' })
const moves = (page: Page) => panel(page).getByRole('status', { name: 'What moves' })
const place = (page: Page) => panel(page).getByRole('button', { name: 'Place', exact: true })
const near = ([x, y]: [number, number], [u, v]: [number, number]) => Math.hypot(x - u, y - v) < 4

/** The starter box with a smaller one beside it, nothing chosen. */
async function twoParts() {
  const launched = await launch()
  await expect(launched.page.getByTestId('engine-status')).toContainText('24000 mm³')
  await addBox(launched.page, '60')
  await expect(history(launched.page)).toHaveText(['Box', 'Box2', 'Move'])
  // Both in view.
  await launched.page.getByRole('button', { name: 'Fit view' }).click()
  await clearSelection(launched.page)
  // Only where the view draws: the Intel Mac runner has no WebGL, so no canvas.
  const canvas = launched.page.locator('canvas')
  if (await canvas.count()) await expect(canvas).not.toHaveAttribute('data-handles', /./)
  return launched
}

test('choose a part, Stack, click where it goes: the face to set down is chosen, and Place is one step', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  // Box2's own place on screen before the preview moves it: its ghost stays there.
  const beside = await partAt(page, 1)
  const onTop = await partAt(page, 0)
  await part(page, 'Box2').click()
  await command(page, 'Stack & Place')
  await expect(panel(page).getByLabel('Target face')).toHaveCount(0)
  await expect(moves(page)).toHaveText('Moving Box2. Click the face to stack onto, or a part in the list.')
  await expect(place(page)).toBeDisabled()

  await page.mouse.click(...onTop)
  await expect(moves(page)).toHaveText('Moving Box2 onto Box · Top')
  await expect(panel(page)).toContainText('Setting down Box2 · Bottom (chosen for you).')
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await more(panel(page))
  await expect(panel(page).getByRole('radio', { name: 'Top', exact: true })).toHaveAttribute('aria-checked', 'true')
  if (process.env.STACK_SHOTS) await page.screenshot({ path: `${process.env.STACK_SHOTS}/onto-top.png` })

  // A click on the moving part, where it was, sets that face down instead.
  await page.mouse.click(...beside)
  await expect(panel(page)).toContainText('Setting down Box2 · Top.')
  await panel(page).getByRole('button', { name: 'Choose for me' }).click()
  await expect(panel(page)).toContainText('Setting down Box2 · Bottom (chosen for you).')

  // Beside it instead: the side facing that way is set down.
  await more(panel(page))
  await panel(page).getByRole('radio', { name: 'Right', exact: true }).click()
  await expect(moves(page)).toHaveText('Moving Box2 onto Box · Right')
  await expect(panel(page)).toContainText('Setting down Box2 · Left (chosen for you).')
  await panel(page).getByRole('radio', { name: 'Bottom', exact: true }).click()
  await expect(panel(page)).toContainText('Setting down Box2 · Top (chosen for you).')
  await panel(page).getByRole('radio', { name: 'Top', exact: true }).click()
  await expect(place(page)).toBeEnabled()
  await place(page).click()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Stack'])
  await expect(panel(page)).toHaveCount(0)
  expect(near(await partAt(page, 1), beside), 'Box2 has moved').toBe(false)
  await expect(history(page).nth(3)).not.toHaveClass(/text-text-3/)

  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  // An undone step stays in History, dimmed, and Box2 is back where it was.
  await expect(history(page).nth(3)).toHaveClass(/text-text-3/)
  await expect.poll(async () => near(await partAt(page, 1), beside)).toBe(true)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(history(page).nth(3)).not.toHaveClass(/text-text-3/)
  await expect.poll(async () => near(await partAt(page, 1), beside)).toBe(false)
  await expect(errors(page)).toHaveCount(0)
})

test('several parts stack as one step: the last chosen is where they go, or they are clicked in the list', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  await addBox(page, '90')
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Box3', 'Move2'])
  await page.getByRole('button', { name: 'Fit view' }).click()
  const started = [await partAt(page, 1), await partAt(page, 2)]
  const moved = async () => [!near(await partAt(page, 1), started[0]), !near(await partAt(page, 2), started[1])]
  // Two chosen one by one: the first goes onto the last.
  await part(page, 'Box2').click()
  await part(page, 'Box3').click({ modifiers: ['ControlOrMeta'] })
  await command(page, 'Stack & Place')
  await expect(moves(page)).toHaveText('Moving Box2 onto Box3 · Top')
  await panel(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(panel(page)).toHaveCount(0)

  // Opened with nothing chosen: a part clicked in the list moves, Ctrl adds another, and a plain click is where they go.
  await clearSelection(page)
  await command(page, 'Stack & Place')
  await expect(moves(page)).toHaveText('Click the part to move (Ctrl-click for more), then where it goes.')
  await part(page, 'Box2').click()
  await part(page, 'Box3').click({ modifiers: ['ControlOrMeta'] })
  await expect(moves(page)).toHaveText('Moving Box2 and Box3. Click the face to stack onto, or a part in the list.')
  await part(page, 'Box').click()
  await expect(moves(page)).toHaveText('Moving Box2 and Box3 onto Box · Top')
  await panel(page).getByRole('button', { name: 'Cancel' }).click()

  // All three chosen in order: the first two go onto the last; picked again from the keyboard's face list.
  await clearSelection(page)
  await part(page, 'Box2').click()
  await part(page, 'Box3').click({ modifiers: ['ControlOrMeta'] })
  await part(page, 'Box').click({ modifiers: ['ControlOrMeta'] })
  await command(page, 'Stack & Place')
  await expect(moves(page)).toHaveText('Moving Box2 and Box3 onto Box · Top')
  await stackOnto(page, /^Box · Top/)
  await expect(moves(page)).toHaveText('Moving Box2 and Box3 onto Box · Top')
  await expect(place(page)).toBeEnabled()
  if (process.env.STACK_SHOTS) await page.screenshot({ path: `${process.env.STACK_SHOTS}/two-onto-top.png` })
  await place(page).click()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Box3', 'Move2', 'Stack'])
  await expect.poll(moved).toEqual([true, true])
  // One Undo takes both back.
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(history(page).nth(5)).toHaveClass(/text-text-3/)
  await expect(history(page).nth(4)).not.toHaveClass(/text-text-3/)
  await expect.poll(moved).toEqual([false, false])
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect.poll(moved).toEqual([true, true])
  await expect(errors(page)).toHaveCount(0)
})

test('with both parts chosen, the first goes onto the last', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  await part(page, 'Box2').click()
  await part(page, 'Box').click({ modifiers: ['ControlOrMeta'] })
  await command(page, 'Stack & Place')
  await expect(moves(page)).toHaveText('Moving Box2 onto Box · Top')
  await expect(place(page)).toBeEnabled()
  await expect(errors(page)).toHaveCount(0)
})

test('from the tool rail with nothing chosen: click the part, then where it goes, and it sits centred on top', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  const beside = await partAt(page, 1)
  const onTop = await partAt(page, 0)
  const rail = page.getByRole('toolbar', { name: 'Modeling tools' })
  const button = rail.getByRole('button', { name: 'Stack & Place', exact: true })
  await expect(button).toBeEnabled()
  await button.click()
  await expect(moves(page)).toHaveText('Click the part to move (Ctrl-click for more), then where it goes.')
  await expect(place(page)).toBeDisabled()
  // Its own button stays lit, not dimmed, and closes it.
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await button.click()
  await expect(panel(page)).toHaveCount(0)
  await button.click()

  await page.mouse.click(...beside)
  await expect(moves(page)).toHaveText('Moving Box2. Click the face to stack onto, or a part in the list.')
  await page.mouse.click(...onTop)
  await expect(moves(page)).toHaveText('Moving Box2 onto Box · Top')
  await expect(panel(page)).toContainText('Setting down Box2 · Bottom (chosen for you).')
  // All of it fits the inspector's width: with icons on Placement's buttons it scrolled sideways.
  expect(await page.getByRole('complementary', { name: 'Model inspector' }).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await expect(place(page)).toBeEnabled()
  await place(page).click()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Stack'])
  // Where it went: its bottom on Box's top, its middle over Box's.
  const [box, box2] = (await extents(page, [0, 1])) as number[][]
  expect(box2[2]).toBeCloseTo(box[5], 4)
  expect((box2[0] + box2[3]) / 2).toBeCloseTo((box[0] + box[3]) / 2, 4)
  expect((box2[1] + box2[4]) / 2).toBeCloseTo((box[1] + box[4]) / 2, 4)
  await expect(errors(page)).toHaveCount(0)
})

test('chosen all at once there is no last to stack onto, so the parts are clicked', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  await page.keyboard.press('ControlOrMeta+a')
  await expect(part(page, 'Box2')).toHaveAttribute('aria-pressed', 'true')
  await command(page, 'Stack & Place')
  await expect(moves(page)).toHaveText('Click the part to move (Ctrl-click for more), then where it goes.')
  await part(page, 'Box2').click()
  await part(page, 'Box').click()
  await expect(moves(page)).toHaveText('Moving Box2 onto Box · Top')
  await expect(errors(page)).toHaveCount(0)
})

test('a group whose first member is hidden stacks whole: the hidden part goes along', async () => {
  const { page } = await twoParts()
  await addBox(page, '90')
  await part(page, 'Box2').click()
  await part(page, 'Box3').click({ modifiers: ['ControlOrMeta'] })
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Group', exact: true }).click()
  await expect(bodies(page).getByRole('list', { name: 'Group' })).toBeVisible()
  await page.getByRole('button', { name: 'Hide Box2', exact: true }).click()
  await clearSelection(page)
  const before = (await extents(page, [1, 2])) as number[][]
  await command(page, 'Stack & Place')
  await part(page, 'Box3').click()
  await part(page, 'Box').click()
  await expect(moves(page)).toHaveText(/onto Box · Top$/)
  await expect(place(page)).toBeEnabled()
  await place(page).click()
  await expect(history(page).last()).toHaveText('Stack')
  // Both moved by the same amount, Box3 now standing on Box's top.
  const after = (await extents(page, [0, 1, 2])) as number[][]
  const moved = [1, 2].map((part) => [0, 1, 2].map((axis) => after[part][axis] - before[part - 1][axis]))
  moved[1].forEach((value, axis) => expect(value).toBeCloseTo(moved[0][axis], 4))
  expect(Math.hypot(...moved[0])).toBeGreaterThan(1)
  expect(after[2][2]).toBeCloseTo(after[0][5], 4)
  await expect(errors(page)).toHaveCount(0)
})

const close = (a: number, b: number) => Math.abs(a - b) < 1e-4

test('Beside or On top, and which point of the moving part lines up: its far side to the face\'s near edge', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  const onTop = await partAt(page, 0)
  await part(page, 'Box2').click()
  await command(page, 'Stack & Place')
  await page.mouse.click(...onTop)
  await expect(moves(page)).toHaveText('Moving Box2 onto Box · Top')
  await more(panel(page))
  const direction = panel(page).getByRole('radiogroup', { name: 'Stack direction' })
  await expect(direction.getByRole('radio', { name: 'On top' })).toHaveAttribute('aria-checked', 'true')
  // Beside: Box's side that faces Box2 (Box2 is along +X).
  await direction.getByRole('radio', { name: 'Beside' }).click()
  await expect(moves(page)).toHaveText('Moving Box2 onto Box · Right')
  await expect(direction.getByRole('radio', { name: 'Beside' })).toHaveAttribute('aria-checked', 'true')
  await direction.getByRole('radio', { name: 'On top' }).click()
  await expect(moves(page)).toHaveText('Moving Box2 onto Box · Top')

  // The face's left edge, Box2's right side on it: Box2 hangs off that edge, centred along the other way.
  await panel(page).getByRole('radiogroup', { name: 'Where on the face' }).getByRole('radio', { name: 'left', exact: true }).click()
  const own = panel(page).getByRole('radiogroup', { name: "Moving part's point" })
  // Until chosen, the moving part's point follows the face's.
  await expect(own.getByRole('radio', { name: 'left', exact: true })).toHaveAttribute('aria-checked', 'true')
  await own.getByRole('radio', { name: 'right', exact: true }).click()
  await expect(panel(page).getByRole('button', { name: 'Same' })).toBeVisible()
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await place(page).click()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Stack'])
  const [box, box2] = (await extents(page, [0, 1])) as number[][]
  expect(box2[2]).toBeCloseTo(box[5], 4)
  const flushX = close(box2[3], box[0]) || close(box2[0], box[3])
  const flushY = close(box2[4], box[1]) || close(box2[1], box[4])
  expect(flushX !== flushY, `Box2 ${box2} flush against one edge of Box ${box}`).toBe(true)
  const centredX = close(box2[0] + box2[3], box[0] + box[3])
  const centredY = close(box2[1] + box2[4], box[1] + box[4])
  expect(flushX ? centredY : centredX, 'and centred the other way').toBe(true)
  await expect(errors(page)).toHaveCount(0)
})

test('line up with a click: the moving part\'s middle goes to the face of another part that was picked', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  // A third box at x -40..-20: its Right face (x -20) is what Box2 lines up with.
  await addBox(page, '-40')
  await clearSelection(page)
  const onTop = await partAt(page, 0)
  await part(page, 'Box2').click()
  await command(page, 'Stack & Place')
  await page.mouse.click(...onTop)
  await expect(moves(page)).toHaveText('Moving Box2 onto Box · Top')
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await more(panel(page))
  const lineUp = panel(page).getByRole('button', { name: 'Line up with a click' })
  await lineUp.click()
  await expect(lineUp).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Planar face').selectOption({ label: 'Box3 · Right · 200 mm²' })
  await expect(lineUp).toHaveAttribute('aria-pressed', 'false')
  // Still onto Box's top: the pick lined up, it did not change the target.
  await expect(moves(page)).toHaveText('Moving Box2 onto Box · Top')
  await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
  await place(page).click()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Box3', 'Move2', 'Stack'])
  const [box, box2] = (await extents(page, [0, 1])) as number[][]
  expect((box2[0] + box2[3]) / 2).toBeCloseTo(-20, 4)
  expect((box2[1] + box2[4]) / 2).toBeCloseTo((box[1] + box[4]) / 2, 4)
  await expect(errors(page)).toHaveCount(0)
})
