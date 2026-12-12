import { errors, expect, launch, pickShape, test } from './helpers'

test('Architectural shapes have photo presets and keep their corner orientation in profiles and History', { tag: '@viewport' }, async () => {
  const { page } = await launch({ empty: true })
  const tools = page.getByRole('toolbar', { name: 'Modeling tools' })
  await tools.getByRole('button', { name: 'Shape', exact: true }).click()
  const form = page.getByRole('form', { name: 'Create shape' })
  await pickShape(form, 'ornate_frame')
  const profile = form.getByLabel('Profile', { exact: true })
  for (const [w, h] of [[4, 6], [5, 7], [8, 10]]) {
    await profile.selectOption(w + ' × ' + h + ' in')
    await expect(form.getByLabel('Photo width')).toHaveValue(w + 'in')
    await expect(form.getByLabel('Photo height')).toHaveValue(h + 'in')
  }
  for (const kind of ['ornate_molding', 'ionic_pillar', 'ornate_pillar', 'scroll_corner', 'floral_corner']) {
    await pickShape(form, kind)
  }
  const corner = form.getByRole('button', { name: 'Bottom right' })
  await corner.click()
  await form.getByRole('button', { name: 'Save as…' }).click()
  await form.getByLabel('Profile name').fill('Lower')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await form.getByRole('button', { name: 'Top left' }).click()
  await profile.selectOption('Lower')
  await expect(corner).toHaveAttribute('aria-pressed', 'true')
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(form).toBeHidden({ timeout: 60_000 })
  const edit = page.getByRole('button', { name: 'Edit Floral corner', exact: true })
  await edit.click()
  const panel = page.getByRole('form', { name: 'Edit Floral corner' })
  await expect(panel.getByRole('button', { name: 'Bottom right' })).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('button', { name: 'Top right' }).click()
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect(panel).toBeHidden({ timeout: 60_000 })
  await edit.click()
  await expect(panel.getByRole('button', { name: 'Top right' })).toHaveAttribute('aria-pressed', 'true')
  await expect(errors(page)).toHaveCount(0)
})
