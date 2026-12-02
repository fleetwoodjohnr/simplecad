// Face textures: one step can cover several faces, and a textured face leads back to its step to edit or remove.
import type { Page } from '@playwright/test'
import { addBox, command, errors, expect, launch, test } from './helpers'

const status = (page: Page) => page.getByTestId('engine-status')
const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const volume = async (page: Page) => Number(/([\d.]+) mm³/.exec((await status(page).textContent()) ?? '')?.[1])

/** The starter box, with a raised grid on its top and front faces from one step. */
async function texturedBox() {
  const launched = await launch()
  const { page } = launched
  await expect(status(page)).toContainText('24000 mm³')
  const faces = page.getByLabel('Planar face')
  const choose = async (label: RegExp) => {
    await faces.focus()
    await faces.selectOption({ label: (await faces.locator('option', { hasText: label }).first().innerText()).trim() })
    await faces.blur()
  }
  await choose(/^Top/)
  await command(page, 'Face Texture')
  const panel = page.getByRole('form', { name: 'Face Texture settings' })
  await panel.getByLabel('Pattern').selectOption('grid')
  await panel.getByText('Other faces of this part', { exact: false }).click()
  await panel.getByRole('list', { name: 'Other faces to texture' }).getByLabel(/^Front/).check()
  await expect(status(page)).toHaveAttribute('data-preview', 'shown')
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect(panel).toHaveCount(0)
  await expect(history(page)).toHaveText(['Box', 'Face Texture'])
  return { ...launched, choose }
}

test('one Texture step covers the faces chosen, and any of them leads back to it', { tag: '@viewport' }, async () => {
  const { page, choose } = await texturedBox()
  // Both faces carry it: more material than the top alone could add (a top is 1200 mm², a front 800).
  const both = await volume(page)
  expect(both).toBeGreaterThan(24000)
  const bar = page.getByRole('toolbar', { name: 'Selection tools' })

  // From the front, which was ticked, and from the top.
  for (const side of [/^Front/, /^Top/]) {
    await choose(side)
    await expect(bar.getByRole('button', { name: 'Edit texture', exact: true })).toBeVisible()
    await expect(bar.getByRole('button', { name: 'Remove texture', exact: true })).toBeVisible()
  }
  // A face it doesn't touch has no texture to edit.
  await choose(/^Back/)
  await expect(bar.getByRole('button', { name: 'Hole', exact: true })).toBeVisible()
  // The lookup waits a moment, then tries the one Texture step: give it time to have said no.
  await page.waitForTimeout(2500)
  await expect(bar.getByRole('button', { name: 'Edit texture', exact: true })).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

test('Edit texture changes the step for every face it covers; Remove texture takes it off them all', { tag: '@viewport' }, async () => {
  const { page, choose } = await texturedBox()
  const bar = page.getByRole('toolbar', { name: 'Selection tools' })
  const before = await volume(page)

  await choose(/^Front/)
  await bar.getByRole('button', { name: 'Edit texture', exact: true }).click()
  const panel = page.getByRole('form', { name: 'Face Texture settings' })
  await expect(panel.getByLabel('Size')).toHaveValue('3 mm')
  await panel.getByLabel('Size').fill('5 mm')
  await expect(status(page)).toHaveAttribute('data-preview', 'shown')
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect(panel).toHaveCount(0)
  await expect(history(page)).toHaveText(['Box', 'Face Texture'])
  // A coarser pattern: less material, on both faces.
  await expect.poll(() => volume(page)).not.toBe(before)

  await choose(/^Top/)
  await bar.getByRole('button', { name: 'Remove texture', exact: true }).click()
  await expect(history(page)).toHaveText(['Box'])
  await expect(status(page)).toContainText('24000 mm³')
  await expect(errors(page)).toHaveCount(0)
})

test('the other faces ticked are the chosen part\'s own, on a second part too, and they replay after the engine restarts', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  // A second part, 20 × 20 × 10 beside the first: its faces are numbered after the first part's.
  await addBox(page, '60')
  await expect(status(page)).toContainText('28000 mm³')
  const faces = page.getByLabel('Planar face')
  const choose = async (label: RegExp) => {
    await faces.focus()
    await faces.selectOption({ label: (await faces.locator('option', { hasText: label }).first().innerText()).trim() })
    await faces.blur()
  }
  await choose(/^Box2 · Top/)
  await command(page, 'Face Texture')
  const panel = page.getByRole('form', { name: 'Face Texture settings' })
  await panel.getByLabel('Pattern').selectOption('grid')
  await panel.getByText('Other faces of this part', { exact: false }).click()
  await panel.getByRole('list', { name: 'Other faces to texture' }).getByLabel(/^Box2 · Front/).check()
  await expect(status(page)).toHaveAttribute('data-preview', 'shown')
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect(panel).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
  await expect(history(page).last()).toContainText('Face Texture')

  // The first box is as it was; the second took the texture on both faces.
  const whole = await status(page).textContent()
  const hide = (name: string) => page.getByRole('button', { name: `Hide ${name}`, exact: true })
  const show = (name: string) => page.getByRole('button', { name: `Show ${name}`, exact: true })
  await hide('Box2').click()
  await expect(status(page)).toContainText('24000 mm³')
  await show('Box2').click()
  await hide('Box').click()
  await expect.poll(() => volume(page)).toBeGreaterThan(4000 + 1)
  const both = await volume(page)
  await show('Box').click()
  await expect(status(page)).toHaveText(whole!)

  // The same step replays as it was made, after the engine restarts.
  await page.evaluate(() =>
    (window as unknown as { simplecadDrill: { crashEngine(): Promise<unknown> } }).simplecadDrill.crashEngine().catch(() => {}))
  await expect(status(page)).toHaveText(whole!, { timeout: 30_000 })
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move', 'Face Texture'])
  await hide('Box').click()
  await expect.poll(() => volume(page)).toBe(both)
  await expect(errors(page)).toHaveCount(0)
})

