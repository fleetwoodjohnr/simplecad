// Align (brief §5): line parts up or space them out, previewed by pointing and applied by a click as one Undo. Each
// moved part gets a Move step, whose settings in History say exactly how far it went.
import type { Page } from '@playwright/test'
import { addBox, clearSelection, command, errors, expect, extents, launch, partAt, test } from './helpers'

const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const bodies = (page: Page) => page.getByRole('list', { name: 'Bodies', exact: true })
const part = (page: Page, name: string) => bodies(page).getByRole('button', { name, exact: true })
const panel = (page: Page) => page.getByRole('region', { name: 'Align' })
const moves = (page: Page) => panel(page).getByRole('status', { name: 'What moves' })
/** The parts Align lines up, in the order chosen. */
const chosen = (page: Page) => panel(page).getByRole('list', { name: 'Chosen parts' }).getByRole('listitem')
const button = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true })
const undone = /text-text-3/

/** Box (x 0 to 40), Box2 (x 60 to 80) and Box3 (x 90 to 110); the last two 20 × 20 × 10. Nothing chosen. */
async function threeParts(env: Record<string, string> = {}) {
  const launched = await launch({ env })
  const { page } = launched
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  await addBox(page, '60')
  await addBox(page, '90')
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Box3', 'Move2'])
  return launched
}

async function choose(page: Page, ...names: string[]) {
  await part(page, names[0]).click()
  // A click on the chosen part alone lets it go: make sure it is chosen.
  if (await part(page, names[0]).getAttribute('aria-pressed') !== 'true') await part(page, names[0]).click()
  for (const name of names.slice(1)) await part(page, name).click({ modifiers: ['ControlOrMeta'] })
}

/** The X distance the Move step `name` moved its part, as History's settings show it. */
async function movedX(page: Page, name: string) {
  await page.getByRole('button', { name: `Edit ${name}`, exact: true }).click()
  const value = await page.getByRole('form', { name, exact: true }).getByLabel('Move X').inputValue()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('form', { name, exact: true })).toHaveCount(0)
  return value
}

test('pointing previews, a click lines up as one Undo, and what is lined up already says so', { tag: '@viewport' }, async () => {
  const { page } = await threeParts()
  await choose(page, 'Box', 'Box2', 'Box3')
  await command(page, 'Align')
  await expect(chosen(page)).toHaveText(['Box', 'Box2', 'Box3'])

  await button(page, 'Left').hover()
  await expect(moves(page)).toHaveText('Moves Box2 and Box3; Box stays put.')
  await expect(page.locator('canvas')).toHaveAttribute('data-ghost', 'preview')
  await expect(history(page)).toHaveCount(5)
  if (process.env.ALIGN_SHOTS) await page.screenshot({ path: `${process.env.ALIGN_SHOTS}/preview-left.png` })
  // Off the buttons, the smallest move that lines them up shows again.
  await panel(page).getByRole('form', { name: 'Suggested alignment' }).hover()
  await expect(page.locator('canvas')).toHaveAttribute('data-ghost', 'preview')

  await button(page, 'Left').click()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Box3', 'Move2', 'Move3', 'Move4'])
  // The panel stays open after a click, with the same parts, and suggests the next alignment.
  await expect(chosen(page)).toHaveText(['Box', 'Box2', 'Box3'])
  await expect(panel(page).getByRole('form', { name: 'Suggested alignment' })).toContainText('Centres in Y')
  expect(await movedX(page, 'Move3')).toBe('-60')
  expect(await movedX(page, 'Move4')).toBe('-90')
  // Opening a step's settings from History closed Align. Again, on parts lined up already: nothing to do.
  await choose(page, 'Box', 'Box2', 'Box3')
  await command(page, 'Align')
  await button(page, 'Left').hover()
  await expect(moves(page)).toHaveText('Already lined up.')
  await button(page, 'Left').click()
  await expect(history(page)).toHaveCount(7)
  await expect(errors(page)).toHaveCount(0)

  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(history(page).nth(6)).toHaveClass(undone)
  await expect(history(page).nth(5)).toHaveClass(undone)
  await expect(history(page).nth(4)).not.toHaveClass(undone)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(history(page).nth(6)).not.toHaveClass(undone)
})

test('the button clicked loses the focus while its alignment is made: no error, and the next one is suggested', { tag: '@viewport' }, async () => {
  const { page } = await threeParts()
  await choose(page, 'Box', 'Box2', 'Box3')
  await command(page, 'Align')
  await button(page, 'Left').hover()
  await expect(moves(page)).toHaveText('Moves Box2 and Box3; Box stays put.')
  // As a slow machine does it: the focus goes before the change is back. Any error is kept, however briefly it shows.
  await button(page, 'Left').evaluate((left: HTMLElement) => {
    const said = new Set<string>()
    Object.assign(window, { said })
    new MutationObserver(() => document.querySelectorAll('[role=alert]').forEach((alert) => said.add(alert.textContent ?? '')))
      .observe(document.body, { subtree: true, childList: true, characterData: true })
    left.focus()
    left.click()
    left.blur()
  })
  await expect(history(page)).toHaveCount(7)
  await expect(panel(page).getByRole('form', { name: 'Suggested alignment' })).toContainText('Centres in Y')
  await expect(moves(page)).toHaveText('Moves Box2 and Box3; Box stays put.')
  await expect(page.locator('canvas')).toHaveAttribute('data-ghost', 'preview')
  expect(await page.evaluate(() => [...(window as unknown as { said: Set<string> }).said])).toEqual([])
})

test('with the first chosen as the reference, it stays put', { tag: '@viewport' }, async () => {
  const { page } = await threeParts()
  await choose(page, 'Box2', 'Box')
  await command(page, 'Align')
  await panel(page).getByRole('radio', { name: 'First chosen' }).click()
  await button(page, 'Right').hover()
  await expect(moves(page)).toHaveText('Moves Box; Box2 stays put.')
  await button(page, 'Right').click()
  await expect(history(page)).toHaveCount(6)
  // Box's right side, at 40, goes to Box2's, at 80.
  expect(await movedX(page, 'Move3')).toBe('40')
  await expect(errors(page)).toHaveCount(0)
})

test('parts selected all at once have no first or last to line up with', { tag: '@viewport' }, async () => {
  const { page } = await threeParts()
  await page.keyboard.press('ControlOrMeta+a')
  await expect(part(page, 'Box3')).toHaveAttribute('aria-pressed', 'true')
  await command(page, 'Align')
  await expect(panel(page).getByRole('radiogroup', { name: 'Line up with' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // Chosen again one at a time, there is an order.
  await choose(page, 'Box2', 'Box')
  await command(page, 'Align')
  await expect(panel(page).getByRole('radio', { name: 'First chosen' })).toBeVisible()
})

test('spacing: even gaps need three; a set gap works from the first, with two', { tag: '@viewport' }, async () => {
  const { page } = await threeParts()
  await choose(page, 'Box', 'Box2')
  await command(page, 'Align')
  await expect(button(page, 'Space along X')).toBeDisabled()
  await expect(button(page, 'Space along X')).toHaveAttribute('title', /three parts or groups/)
  await panel(page).getByLabel('Gap (mm)').fill('5')
  await expect(button(page, 'Space along X')).toBeEnabled()
  await page.keyboard.press('Escape')

  await choose(page, 'Box', 'Box2', 'Box3')
  await command(page, 'Align')
  // Even: 110 long, 80 of parts, two gaps of 15, so Box2 goes from 60 to 55.
  await button(page, 'Space along X').click()
  await expect(history(page)).toHaveCount(6)
  expect(await movedX(page, 'Move3')).toBe('-5')
  // Five apart: Box2 to 45 and Box3 to 70.
  await choose(page, 'Box', 'Box2', 'Box3')
  await command(page, 'Align')
  await panel(page).getByLabel('Gap (mm)').fill('5')
  await button(page, 'Space along X').click()
  await expect(history(page)).toHaveCount(8)
  expect(await movedX(page, 'Move4')).toBe('-10')
  expect(await movedX(page, 'Move5')).toBe('-20')
  await expect(errors(page)).toHaveCount(0)
})

test('a group with a hidden member lines up whole: the hidden part goes along', async () => {
  const { page } = await threeParts()
  await choose(page, 'Box2', 'Box3')
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Group', exact: true }).click()
  const group = bodies(page).getByRole('list', { name: 'Group' })
  await expect(group).toBeVisible()
  await page.getByRole('button', { name: 'Hide Box3', exact: true }).click()
  await clearSelection(page)
  await command(page, 'Align')
  await group.getByRole('button', { name: 'Box2', exact: true }).click()
  await part(page, 'Box').click()
  await expect(chosen(page)).toHaveText(['Group', 'Box'])
  await button(page, 'Left').click()
  // The group's left, 60, goes to 0: Box3, hidden, keeps its 30 mm from Box2.
  await expect.poll(async () => ((await extents(page, [1, 2])) as number[][]).map((box) => Math.round(box[0]) + 0)).toEqual([0, 30])
  await expect(errors(page)).toHaveCount(0)
})

test('a group lines up as one, and replays after the engine restarts', { tag: '@viewport' }, async () => {
  const { page } = await threeParts({ SIMPLECAD_ENGINE_DRILL: '1' })
  await choose(page, 'Box2', 'Box3')
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Group', exact: true }).click()
  await expect(bodies(page).getByRole('list', { name: 'Group' })).toBeVisible()
  // A plain click on a member takes the whole group; Box is added to it.
  await bodies(page).getByRole('list', { name: 'Group' }).getByRole('button', { name: 'Box3', exact: true }).click()
  if (await bodies(page).getByRole('list', { name: 'Group' }).getByRole('button', { name: 'Box2', exact: true }).getAttribute('aria-pressed') !== 'true') {
    await bodies(page).getByRole('list', { name: 'Group' }).getByRole('button', { name: 'Box3', exact: true }).click()
  }
  await part(page, 'Box').click({ modifiers: ['ControlOrMeta'] })
  await command(page, 'Align')
  await expect(chosen(page)).toHaveText(['Group', 'Box'])
  await button(page, 'Left').click()
  await expect(history(page).filter({ hasText: /^Move\d*$/ })).toHaveCount(4)
  // The group's own left, 60, goes to 0: both move 60, and keep their places in the group.
  const names = await history(page).filter({ hasText: /^Move\d*$/ }).allTextContents()
  for (const name of names.slice(-2)) expect(await movedX(page, name.trim())).toBe('-60')

  const before = await history(page).allTextContents()
  await page.evaluate(() =>
    (window as unknown as { simplecadDrill: { crashEngine(): Promise<unknown> } }).simplecadDrill.crashEngine().catch(() => {}))
  await expect(page.getByTestId('engine-connections')).toHaveText('2')
  await expect(history(page)).toHaveText(before)
  // The connection is counted before the project is back, and History ignores a click until then.
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled({ timeout: 30_000 })
  expect(await movedX(page, names.at(-1)!.trim())).toBe('-60')
  await expect(errors(page)).toHaveCount(0)
})

test('Align from the tool rail opens with nothing chosen, in the inspector, and plain clicks add parts or take them away', { tag: '@viewport' }, async () => {
  const { page } = await threeParts({ SIMPLECAD_WINDOW: '1024x728' })
  const rail = page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('group', { name: 'Arrange', exact: true })
  const align = rail.getByRole('button', { name: 'Align', exact: true })
  await clearSelection(page)
  await expect(align).toBeEnabled()
  await align.click()
  await expect(panel(page)).toBeVisible()
  await expect(moves(page)).toHaveText('Click two or more parts to line up.')
  await expect(button(page, 'Left')).toBeDisabled()
  // In the inspector, beside the view rather than over it.
  await expect(page.getByRole('complementary', { name: 'Model inspector' }).getByRole('region', { name: 'Align' })).toBeVisible()
  const [shown, view] = [(await panel(page).boundingBox())!, (await page.locator('canvas').boundingBox())!]
  expect(shown.x).toBeGreaterThanOrEqual(view.x + view.width - 1)
  // Every alignment has a picture.
  for (const name of ['Left', 'Centre in X', 'Right', 'Front', 'Back', 'Bottom', 'Top', 'Space along X']) {
    await expect(button(page, name).locator('svg')).toHaveCount(1)
  }
  if (process.env.ALIGN_SHOTS) await page.screenshot({ path: `${process.env.ALIGN_SHOTS}/ribbon-align.png` })
  // No Ctrl needed while Align is open: a click adds a part, and a second click on it takes it away.
  await part(page, 'Box').click()
  await part(page, 'Box2').click()
  await expect(chosen(page)).toHaveText(['Box', 'Box2'])
  await part(page, 'Box3').click()
  await expect(chosen(page)).toHaveText(['Box', 'Box2', 'Box3'])
  await part(page, 'Box3').click()
  await expect(chosen(page)).toHaveText(['Box', 'Box2'])
  await part(page, 'Box3').click()
  // Each chosen part is a chip, and its × leaves it out as a second click does.
  await expect(chosen(page)).toHaveText(['Box', 'Box2', 'Box3'])
  await panel(page).getByRole('button', { name: 'Leave Box3 out' }).click()
  await expect(chosen(page)).toHaveText(['Box', 'Box2'])
  await expect(chosen(page)).toHaveText(['Box', 'Box2'])
  await part(page, 'Box3').click()
  await button(page, 'Left').click()
  await expect(history(page)).toHaveCount(7)
  expect(await movedX(page, 'Move3')).toBe('-60')
  await expect(panel(page)).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

test('with Align open, parts clicked in the view are added, and the lined-up part sits where it should', { tag: '@viewport' }, async () => {
  const { page } = await threeParts()
  await page.getByRole('button', { name: 'Fit view' }).click()
  await clearSelection(page)
  await command(page, 'Align')
  await expect(panel(page)).toBeVisible()
  for (const index of [1, 2]) await page.mouse.click(...await partAt(page, index))
  await expect(chosen(page)).toHaveText(['Box2', 'Box3'])
  await button(page, 'Left').click()
  await expect(history(page)).toHaveCount(6)
  // Box3's left side, at 90, comes to Box2's, at 60; nothing else about it changes.
  const [box2, box3] = (await extents(page, [1, 2])) as number[][]
  expect(box3[0]).toBeCloseTo(box2[0], 4)
  expect(box3[0]).toBeCloseTo(60, 4)
  expect(box3[1]).toBeCloseTo(box2[1], 4)
  expect(box3[5]).toBeCloseTo(10, 4)
  await expect(errors(page)).toHaveCount(0)
})
