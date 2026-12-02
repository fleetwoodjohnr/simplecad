// Threads on shelled cylinders: a thread the wall can't take is refused and says what to change; one it can take is cut.
import type { Page } from '@playwright/test'
import { command, errors, expect, launch, test } from './helpers'

const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')

/** Chooses a face in the keyboard's face list. */
async function pickFace(page: Page, label: string) {
  await page.getByLabel('Planar face').focus()
  await page.getByLabel('Planar face').selectOption({ label })
}

/** A 30 tall cylinder made and shelled with the tools, its top open. */
async function shelledCylinder(radius: string, wall: string) {
  const launched = await launch({ empty: true })
  const { page } = launched
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await shape.getByLabel('Shape type').selectOption('cylinder')
  await shape.getByLabel('Radius').fill(radius)
  await shape.getByLabel('Height').fill('30')
  await shape.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(shape).toBeHidden()
  await page.keyboard.press('Escape')
  const top = await page.getByLabel('Planar face').locator('option').filter({ hasText: 'Top' }).first().textContent()
  await pickFace(page, top!)
  await command(page, 'Shell')
  const shell = page.getByRole('form', { name: 'Shell' })
  await shell.getByLabel('Wall thickness').fill(wall)
  await shell.getByRole('button', { name: 'Apply' }).click()
  await expect(history(page)).toHaveText(['Cylinder', 'Shell'])
  await page.keyboard.press('Escape')
  return launched
}

test('a thread the shelled wall cannot take says what to change and leaves no step; one that fits is cut', async () => {
  const { page } = await shelledCylinder('15', '1.5')
  await pickFace(page, 'Curved · 2827.43 mm²')
  await command(page, 'Thread')
  const thread = page.getByRole('form', { name: 'Thread' })
  await thread.getByLabel('Thread size').selectOption('P30')
  // The preview says it as soon as the size is chosen; Apply changes nothing.
  await expect(errors(page).first()).toContainText('the wall at this face to be at least')
  await expect(errors(page).first()).toContainText('M30x2 would fit')
  await thread.getByRole('button', { name: 'Apply' }).click()
  await expect(errors(page).first()).toContainText('Shell thickness')
  await expect(history(page)).toHaveText(['Cylinder', 'Shell'])
  await expect(thread).toBeVisible()
  if (process.env.THREAD_SHOTS) await page.screenshot({ path: `${process.env.THREAD_SHOTS}/refused.png` })

  // Left on "Closest standard size", the one that fits is cut.
  await thread.getByLabel('Thread size').selectOption('')
  await expect(errors(page)).toHaveCount(0)
  await thread.getByRole('button', { name: 'Apply' }).click()
  // Cutting this thread took 4.8 s on a CI Intel Mac.
  await expect(history(page)).toHaveCount(3, { timeout: 30_000 })
  // History says which size was cut, and why it isn't the closest.
  await expect(history(page).last()).toContainText('M30x2 chosen: the closest size, P30, cannot be made on this face.')
  await expect(errors(page)).toHaveCount(0)
  if (process.env.THREAD_SHOTS) await page.screenshot({ path: `${process.env.THREAD_SHOTS}/cut.png` })
})

// 0.6.0 refused this one: the closest size to the 11 mm bore was too fine to print, though a printable size fits.
test('the inside of a shelled cylinder threads with the settings as they come', async () => {
  const { page } = await shelledCylinder('7.5', '2')
  await pickFace(page, 'Curved · 967.61 mm²')
  await command(page, 'Thread')
  const thread = page.getByRole('form', { name: 'Thread' })
  await expect(thread).toBeVisible()
  await thread.getByRole('button', { name: 'Apply' }).click()
  // Cutting this thread took 4.8 s on a CI Intel Mac.
  await expect(history(page)).toHaveCount(3, { timeout: 30_000 })
  await expect(errors(page)).toHaveCount(0)
})
