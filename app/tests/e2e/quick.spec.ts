// Fewer clicks: a letter for each everyday tool, the last tool again, search by other words, a shape's size ready to
// type, and the likeliest tool named and first beside what is clicked.
import type { Page } from '@playwright/test'
import { addBox, command, errors, expect, extents, launch, rimAt, test } from './helpers'

const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const tool = (page: Page) => page.getByRole('region', { name: 'Tool' })
const rail = (page: Page) => page.getByRole('toolbar', { name: 'Modeling tools' })
const shown = (page: Page) => expect(page.getByRole('toolbar', { name: 'Preview' })).toHaveAttribute('data-state', 'ready')

test('a letter opens a tool, Shift+R opens the last one again, and neither acts while typing @viewport', async () => {
  const { page } = await launch()
  await addBox(page, '60')
  await page.locator('canvas').focus()
  await page.keyboard.press('ControlOrMeta+a')
  for (const [key, name] of [['s', 'Stack & Place'], ['a', 'Align'], ['j', 'Join'], ['m', 'Move'], ['r', 'Rotate']]) {
    await page.keyboard.press(key)
    await expect(tool(page), key).toContainText(name)
    await page.keyboard.press('Escape')
    await expect(tool(page)).toHaveCount(0)
    await page.locator('canvas').focus()
  }
  await page.keyboard.press('Shift+R')
  await expect(tool(page)).toContainText('Rotate')
  await tool(page).locator('input').first().fill('')
  await page.keyboard.type('s')
  await expect(tool(page)).toContainText('Rotate')
  await page.keyboard.press('Escape')
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move'])
  await expect(errors(page)).toHaveCount(0)
})

test('search finds a tool by what it does, and leads with the ones last used @viewport', async () => {
  const { page } = await launch()
  await addBox(page, '60')
  await page.locator('canvas').focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.getByRole('dialog', { name: 'Command search' })
  await search.getByLabel('Search commands').fill('glue')
  await page.keyboard.press('Enter')
  await expect(tool(page)).toContainText('Join')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Command search' }).click()
  await expect(search.getByRole('listitem').first()).toContainText('Used lately')
  await expect(search.getByRole('listitem').first().getByRole('button')).toHaveAccessibleName('Join')
  await search.getByLabel('Search commands').fill('hollow')
  await expect(search.getByRole('listitem')).toHaveCount(1)
  await expect(search.getByRole('button', { name: 'Shell', exact: true })).toBeVisible()
})

test('a dialog opens where it stays, so a quick click lands on its buttons', async () => {
  const { page } = await launch()
  await page.getByRole('button', { name: 'Command search' }).click()
  const [first, last] = await page.getByRole('dialog', { name: 'Command search' }).evaluate((dialog: HTMLElement) => {
    const middle = () => { const box = dialog.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2] }
    // Its opening animation played again, held at its first moment and then ended.
    dialog.style.animation = 'none'
    dialog.getBoundingClientRect()
    dialog.style.animation = ''
    const [opening] = dialog.getAnimations()
    opening.pause()
    opening.currentTime = 0
    const start = middle()
    opening.finish()
    return [start, middle()]
  })
  expect(Math.hypot(first[0] - last[0], first[1] - last[1])).toBeLessThan(20)
})

test('a shape: click its picture, type its size, press Enter', async () => {
  const { page } = await launch()
  await rail(page).getByRole('button', { name: 'Shape', exact: true }).click()
  const form = page.getByRole('form', { name: 'Create shape' })
  await expect(form.getByLabel('Width')).toBeFocused()
  await form.getByRole('radio', { name: 'Pill', exact: true }).click()
  await expect(form.getByLabel('Width')).toBeFocused()
  // In sight whatever the window's size, however far down the picture was.
  await expect(form.getByLabel('Width')).toBeInViewport()
  await form.getByRole('radio', { name: 'Cylinder', exact: true }).click()
  await page.keyboard.type('7')
  await expect(form.getByLabel('Radius')).toHaveValue('7')
  await shown(page)
  await page.keyboard.press('Enter')
  await expect(history(page)).toHaveText(['Box', 'Cylinder'])
  const [size] = await extents(page, [1])
  expect(size![3] - size![0]).toBeCloseTo(14, 2)
})

test('the likeliest tool leads the bar, and the rail keeps the More tool last used', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await page.getByLabel('Planar face').selectOption({ label: 'Top · 1200 mm²' })
  await command(page, 'Shell')
  await shown(page)
  await page.keyboard.press('Enter')
  await expect(history(page)).toHaveCount(2)
  await page.mouse.click(...(await rimAt(page)).point)
  const bar = page.getByRole('toolbar', { name: 'Selection tools' })
  await expect(bar.locator('button[aria-label]').first()).toHaveAccessibleName('Lid')
  await expect(rail(page).getByRole('button', { name: 'Chamfer' })).toHaveCount(0)
  await command(page, 'Chamfer')
  await page.keyboard.press('Escape')
  const kept = rail(page).getByRole('group', { name: 'Modify' }).getByRole('button', { name: 'Chamfer', includeHidden: true })
  await expect(kept).toHaveCount(1)
  // A short window has no room for it.
  if (await page.evaluate(() => innerHeight > 860)) await expect(kept).toBeVisible()
  else await expect(kept).toBeHidden()
})
