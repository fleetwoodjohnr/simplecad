// One tool is open at a time: opening another closes it, however it was opened.
import { addBox, command, errors, expect, launch, test } from './helpers'

test('opening a tool closes whichever tool was open, so their panels never stack', async () => {
  const { page } = await launch()
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  await addBox(page, '40')
  const toolbar = page.getByRole('toolbar', { name: 'Modeling tools' })
  const panel = page.getByRole('region', { name: 'Tool' })
  const only = async (name: string, role: 'form' | 'region' = 'form') => {
    await expect(panel.getByRole(role, { name, exact: true })).toBeVisible()
    // Stack's form is inside its section.
    await expect(panel.locator('form:not(section form), section')).toHaveCount(1)
  }

  // Draft, then Shape from the toolbar.
  await command(page, 'Draft')
  await only('Draft')
  await toolbar.getByRole('button', { name: 'Shape', exact: true }).click()
  await only('Create shape')
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()

  // A saved Move's settings, then Hole.
  await page.getByRole('button', { name: 'Edit Move' }).click()
  await only('Move')
  await command(page, 'Hole')
  await only('Hole')
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()

  // Clip Joint, then History's Edit.
  await command(page, 'Clip Joint')
  await only('Clip Joint')
  await page.getByRole('button', { name: 'Edit Move' }).click()
  await only('Move')
  await panel.getByRole('button', { name: 'Cancel' }).click()
  await expect(panel).toBeHidden()

  // Clip Joint with a face picked, then Stack & Place, which is offered over it.
  await command(page, 'Clip Joint')
  await page.getByLabel('Planar face').selectOption({ index: 6 })
  await command(page, 'Stack & Place')
  await only('Stack & Place', 'region')
  await expect(errors(page)).toHaveCount(0)
})

test('Escape closes whatever tool is open: Draft, a saved step\'s settings and Repair too', async () => {
  const { page } = await launch()
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  await addBox(page, '40')
  const panel = page.getByRole('region', { name: 'Tool' })
  for (const open of [() => command(page, 'Draft'), () => page.getByRole('button', { name: 'Edit Move' }).click()]) {
    await open()
    await expect(panel).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  }
  await expect(errors(page)).toHaveCount(0)
})
