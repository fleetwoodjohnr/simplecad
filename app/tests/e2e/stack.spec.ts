// Stack (brief §5): choose the parts, then click where they go. The face to set down is chosen for you.
import type { Page } from '@playwright/test'
import { addBox, command, errors, expect, launch, partAt, stackOnto, test } from './helpers'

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
  await launched.page.getByRole('button', { name: 'More actions' }).click()
  const clear = launched.page.getByRole('menuitem', { name: 'Clear selection' })
  if (await clear.isEnabled()) await clear.click()
  else await launched.page.keyboard.press('Escape')
  await expect(launched.page.locator('canvas')).not.toHaveAttribute('data-handles', /./)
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
  await expect(panel(page).getByRole('radio', { name: 'Top', exact: true })).toHaveAttribute('aria-checked', 'true')
  if (process.env.STACK_SHOTS) await page.screenshot({ path: `${process.env.STACK_SHOTS}/onto-top.png` })

  // A click on the moving part, where it was, sets that face down instead.
  await page.mouse.click(...beside)
  await expect(panel(page)).toContainText('Setting down Box2 · Top.')
  await panel(page).getByRole('button', { name: 'Choose for me' }).click()
  await expect(panel(page)).toContainText('Setting down Box2 · Bottom (chosen for you).')

  // Beside it instead: the side facing that way is set down.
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

test('several parts stack as one step, chosen from the list and the keyboard', { tag: '@viewport' }, async () => {
  const { page } = await twoParts()
  await addBox(page, '90')
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Box3', 'Move2'])
  await page.getByRole('button', { name: 'Fit view' }).click()
  const started = [await partAt(page, 1), await partAt(page, 2)]
  const moved = async () => [!near(await partAt(page, 1), started[0]), !near(await partAt(page, 2), started[1])]
  await part(page, 'Box2').click()
  await part(page, 'Box3').click({ modifiers: ['ControlOrMeta'] })
  await command(page, 'Stack & Place')
  await expect(moves(page)).toContainText('Moving Box2 and Box3')
  // A part chosen in the list: onto its top.
  await part(page, 'Box').click()
  await expect(moves(page)).toHaveText('Moving Box2 and Box3 onto Box · Top')
  await panel(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(panel(page)).toHaveCount(0)

  await part(page, 'Box2').click()
  await part(page, 'Box3').click({ modifiers: ['ControlOrMeta'] })
  await command(page, 'Stack & Place')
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
