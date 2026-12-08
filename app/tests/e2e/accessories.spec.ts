// The accessory rail and the slide switch's knob cap and guard (0.9), and shape settings saved as profiles.
import type { Page } from '@playwright/test'
import { copyFileSync, existsSync } from 'node:fs'
import { command, errors, expect, extents, launch, partAt, pickShape, scratchDir, test } from './helpers'

const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const shapeTool = (page: Page) => page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true })
const create = (page: Page) => page.getByRole('form', { name: 'Create shape' })
const near = (found: number[] | null, wanted: number[]) =>
  expect(found!.map((value) => Math.round(value * 1000) / 1000 + 0)).toEqual(wanted)

test('a rail from the Shape panel, its settings saved as a profile that lasts a restart, and edited from History', { tag: '@viewport' }, async () => {
  const userData = scratchDir('scad-profiles-')
  const first = await launch({ userData })
  let page = first.page
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  await shapeTool(page).click()
  await pickShape(create(page), 'accessory_rail')
  const form = create(page)
  const profile = form.getByLabel('Profile', { exact: true })
  // The standard comes with the app; Weaver's narrower slots too.
  await profile.selectOption('Weaver (slot spacing varies: measure yours)')
  await expect(form.getByLabel('Slot width')).toHaveValue('4.57')
  await profile.selectOption('Picatinny (MIL-STD-1913)')
  await expect(form.getByLabel('Slot width')).toHaveValue('5.23')
  await expect(form.getByLabel('Slot spacing')).toHaveValue('10.01')

  // Twelve millimetre slots, saved under a name.
  await form.getByLabel('Slot spacing').fill('12')
  await form.getByRole('button', { name: 'Save as…' }).click()
  await form.getByLabel('Profile name').fill('Twelve')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(profile).toHaveValue('Twelve')
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(history(page)).toHaveText(['Box', 'Rail'])
  // MIL-STD-1913's 21.21 mm wide, 9.32 mm high, the 100 mm long the panel starts at.
  near((await extents(page, [1]))[0], [-50, -10.605, 0, 50, 10.605, 9.32])
  const before = await page.getByTestId('engine-status').innerText()

  // History edits it: the spacing it was made with, changed.
  await page.getByRole('button', { name: 'Edit Rail', exact: true }).click()
  const edit = page.getByRole('form', { name: 'Edit Rail', exact: true })
  await expect(edit.getByLabel('Slot spacing')).toHaveValue('12')
  await edit.getByLabel('Slot spacing').fill('20')
  await edit.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(edit).toHaveCount(0)
  await expect(page.getByTestId('engine-status')).not.toHaveText(before)
  await expect(history(page)).toHaveText(['Box', 'Rail'])

  // The switch's cap and guard, at their measured defaults.
  for (const kind of ['switch_knob', 'switch_guard']) {
    await shapeTool(page).click()
    await pickShape(create(page), kind)
    await create(page).getByRole('button', { name: 'Create', exact: true }).click()
    await expect(create(page)).toHaveCount(0)
  }
  await expect(history(page)).toHaveText(['Box', 'Rail', 'Knob cap', 'Switch guard'])
  const [knob, guard] = await extents(page, [2, 3])
  near(knob, [-4.5, -3.5, 0, 4.5, 3.5, 6.6])
  near(guard, [-11.6, -4.6, 0, 11.6, 4.6, 5.5])
  await expect(errors(page)).toHaveCount(0)

  // Kept across a restart: chosen again, it gives the same settings; then deleted. The model is left unsaved: exit
  // without the save question (preferences were written when the profile was saved).
  const exited = new Promise((resolve) => first.app.process().once('exit', resolve))
  await first.app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await exited
  page = (await launch({ userData })).page
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  await shapeTool(page).click()
  await pickShape(create(page), 'accessory_rail')
  await create(page).getByLabel('Profile', { exact: true }).selectOption('Twelve')
  await expect(create(page).getByLabel('Slot spacing')).toHaveValue('12')
  await expect(create(page).getByLabel('Length', { exact: true })).toHaveValue('100')
  await create(page).getByRole('button', { name: 'Delete profile Twelve' }).click()
  await expect(create(page).getByLabel('Profile', { exact: true }).locator('option', { hasText: 'Twelve' })).toHaveCount(0)
  // Another shape has profiles of its own: none yet.
  await pickShape(create(page), 'box')
  await expect(create(page).getByLabel('Profile', { exact: true })).toHaveText('None saved yet')
  await expect(errors(page)).toHaveCount(0)
})

// Like a thread on a shaft: a knob cap or guard sized to a lever and placed on it, from a click on the lever's end. A
// box stands in for the lever here (engine/scad/tests/accessories.rs fits one on a turned switch).
test('a knob cap and a guard fit themselves to a lever clicked in the view, each one Undo', { tag: '@viewport' }, async () => {
  const { app, page } = await launch({ empty: true })
  // Two of them, 4 mm along X, 3 along Y, standing 5 mm up: the second 30 mm along X.
  for (const at of ['0', '30']) {
    await shapeTool(page).click()
    await pickShape(create(page), 'box')
    for (const [label, value] of [['Width', '4'], ['Depth', '3'], ['Height', '5']]) await create(page).getByLabel(label).fill(value)
    await create(page).getByRole('button', { name: 'Create', exact: true }).click()
    await expect(create(page)).toBeHidden()
    if (at === '0') continue
    await command(page, 'Move')
    const move = page.getByRole('form', { name: 'Move', exact: true })
    await move.getByLabel('Body').selectOption({ index: 1 })
    await move.getByLabel('X (mm)').fill(at)
    await move.getByRole('button', { name: 'Apply' }).click()
    await expect(move).toHaveCount(0)
  }
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Fit view' }).click()
  const levers = await extents(page, [0, 1])
  // The cap slides along X on the first (no turn), the guard along Y on the second (a quarter turn, in the same Undo).
  for (const [kind, label, slide, size, on] of [['switch_knob', 'Knob cap', 'X', '4.00 × 3.00', 0], ['switch_guard', 'Switch guard', 'Y', '3.00 × 4.00', 1]] as const) {
    await shapeTool(page).click()
    await pickShape(create(page), kind)
    await expect(create(page).locator(`[data-kind="${kind}"]`)).toHaveText(label)
    const fit = create(page).getByRole('group', { name: 'Fit to a switch' })
    await fit.getByRole('button', { name: 'Pick the lever’s end' }).click()
    await expect(fit.getByRole('button', { name: /Click the lever’s end/ })).toHaveAttribute('aria-pressed', 'true')
    // The published point itself: nothing is chosen, so no pull handle sits there, and partAt's 20 px aside runs off
    // a 4 mm box in an 800 x 600 window.
    const [x, y] = await partAt(page, on)
    await page.mouse.click(x - 20, y)
    await fit.getByRole('radio', { name: slide }).click()
    await expect(fit).toContainText(`Lever ${size} mm, standing 5.00 mm out.`)
    if (kind === 'switch_knob') {
      await expect(create(page).getByLabel('Lever width')).toHaveValue('4')
      await expect(create(page).getByLabel('Socket depth')).toHaveValue('3.5')
    } else {
      // The 9 mm cap, 1.8 mm of travel and 0.3 mm each side.
      await expect(create(page).getByLabel('Opening width')).toHaveValue('11.4')
    }
    await expect(page.getByTestId('engine-status')).toHaveAttribute('data-preview', 'shown')
    await create(page).getByRole('button', { name: 'Create', exact: true }).click()
    await expect(create(page)).toBeHidden()
  }
  // The guard's turn is a Rotate step of its own, as 0.9.0 reads it too.
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Knob cap', 'Switch guard', 'Rotate'])
  const [cap, guard] = await extents(page, [2, 3])
  const middle = (box: number[] | null) => [(box![0] + box![3]) / 2, (box![1] + box![4]) / 2]
  const mm = (values: number[]) => values.map((n) => Math.round(n * 1000) / 1000 + 0)
  const [[x0, y0], [x1, y1]] = levers.map(middle)
  // The cap's socket 3.5 mm down over the lever's top; 9 × 7 and 6.6 high with its ridges.
  near(cap, mm([x0 - 4.5, y0 - 3.5, levers[0]![5] - 3.5, x0 + 4.5, y0 + 3.5, levers[0]![5] + 3.1]))
  // The guard on what the lever stands out of (here the floor it stands on), its 11.4 mm opening along Y, tabs and all.
  near(guard, mm([x1 - 5.45, y1 - 13.3, levers[1]![2], x1 + 5.45, y1 + 13.3, levers[1]![2] + 5.5]))
  // Saved, and the turned guard is one step to undo.
  const target = `${scratchDir('simplecad-switch-fit-')}/Fitted.scad3`
  await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ filePath, canceled: false }) }, target)
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Save As/ }).click()
  await expect.poll(() => existsSync(target)).toBe(true)
  if (process.env.SWITCH_FIT_KEEP) copyFileSync(target, process.env.SWITCH_FIT_KEEP)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(history(page).nth(5)).toHaveClass(/text-text-3/)
  await expect(history(page).nth(4)).toHaveClass(/text-text-3/)
  await expect(history(page).nth(3)).not.toHaveClass(/text-text-3/)
  await expect(errors(page)).toHaveCount(0)
})
