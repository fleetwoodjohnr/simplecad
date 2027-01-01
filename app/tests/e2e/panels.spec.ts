// Every tool panel at several window sizes: as tall as what it holds, at most one scroll area (the panel's), and its
// main buttons reachable without scrolling.
import type { Page } from '@playwright/test'
import { addBox, expect, launch, test } from './helpers'

/** A tool by its command search name, with the face or parts to choose first, if it needs them. */
const tools: { name: string; face?: string; parts?: string[]; joint?: string }[] = [
  { name: 'Shape' }, { name: 'Drawer Organizer' }, { name: 'Measure' }, { name: 'Move' }, { name: 'Rotate' }, { name: 'Scale' }, { name: 'Mirror' },
  { name: 'Rectangular Pattern' }, { name: 'Circular Pattern' }, { name: 'Combine' }, { name: 'Split' }, { name: 'Draft' },
  { name: 'Fillet' }, { name: 'Chamfer' }, { name: 'Hinge' }, { name: 'Clip Joint' }, { name: 'Threaded Connection' },
  { name: 'Arrange' }, { name: 'Midplane' }, { name: 'Plane at Angle' }, { name: 'Axis' }, { name: 'Point' },
  { name: 'Section Replace' }, { name: 'Print check' }, { name: 'Fit & Clearance' },
  { name: 'Hole', face: 'Box · Top' }, { name: 'Shell', face: 'Box · Top' }, { name: 'Text', face: 'Box · Top' },
  { name: 'Face Texture', face: 'Box · Top' }, { name: 'Offset Plane', face: 'Box · Top' }, { name: 'Vent', face: 'Box · Top' },
  { name: 'Stack & Place', face: 'Box2 · Bottom' }, { name: 'Align', parts: ['Box', 'Box2'] }, { name: 'Connect', parts: ['Box', 'Box2'] },
  // The two longest joint panels, with everything under More… open.
  { name: 'Connect', parts: ['Box', 'Box2'], joint: 'Screws' }, { name: 'Connect', parts: ['Box', 'Box2'], joint: 'Hook & slot' }
]

/** What is wrong with the open panel: scroll areas inside it, and main buttons out of reach. */
const faults = (page: Page) => page.evaluate(() => {
  const panel = document.querySelector<HTMLElement>('[data-tool-panel]')
  if (!panel) return ['no panel']
  const found: string[] = []
  for (const element of panel.querySelectorAll<HTMLElement>('*')) {
    const style = getComputedStyle(element)
    if (/(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1 && element.clientHeight > 0 &&
      !element.matches('textarea, select')) {
      found.push(`inner scroll: ${element.tagName.toLowerCase()} ${element.getAttribute('aria-label') ?? ''} ${element.scrollHeight}>${element.clientHeight}`)
    }
    if (element.scrollWidth > element.clientWidth + 1 && /(auto|scroll|hidden)/.test(style.overflowX) && element.clientWidth > 40 &&
      !element.matches('input, select, textarea, .truncate, [class*="truncate"]')) {
      found.push(`clipped sideways: ${element.tagName.toLowerCase()} ${element.getAttribute('aria-label') ?? ''} ${element.scrollWidth}>${element.clientWidth}`)
    }
  }
  // In the inspector (0.9), which scrolls: the panel only has to fit its width.
  const frame = panel.getBoundingClientRect()
  const inspector = panel.closest('aside')?.getBoundingClientRect()
  if (!inspector) found.push('panel not in the inspector')
  else if (frame.left < inspector.left - 1 || frame.right > inspector.right + 1) found.push('panel wider than the inspector')
  const buttons = [...panel.querySelectorAll<HTMLButtonElement>('button')].filter((button) =>
    /^(Apply|Create|Place|Cancel|Close|Done|Cut thread|Save measurements)$/.test(button.textContent?.trim() ?? ''))
  for (const button of buttons) {
    const box = button.getBoundingClientRect()
    if (box.bottom > frame.bottom + 1 || box.top < frame.top - 1) found.push(`out of reach: ${button.textContent}`)
  }
  return found
})

/** Print check and Fit & Clearance stay open beside tools: close them so each tool is measured on its own. */
async function closeBeside(page: Page) {
  const region = page.getByRole('region', { name: 'Tool' })
  for (let i = 0; i < 3 && await region.getByRole('button', { name: 'Close' }).count(); i++) {
    await region.getByRole('button', { name: 'Close' }).last().click()
  }
}

for (const { size, scale } of [{ size: '800x600', scale: 1 }, { size: '1600x1000', scale: 1 }, { size: '1600x1000', scale: 2 }]) {
  test(`every tool panel fits at ${size}${scale > 1 ? ` scaled ${scale * 100}%` : ''}`, { tag: '@viewport' }, async () => {
    test.setTimeout(180_000)
    const { page } = await launch({ env: { SIMPLECAD_WINDOW: size }, ...(scale > 1 ? { args: [`--force-device-scale-factor=${scale}`] } : {}) })
    await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
    await addBox(page, '60')
    const wrong: string[] = []
    for (const { name, face, parts, joint } of tools) {
      await page.keyboard.press('Escape')
      await closeBeside(page)
      await page.getByRole('button', { name: 'More actions' }).click()
      const clear = page.getByRole('menuitem', { name: 'Clear selection' })
      if (await clear.isEnabled()) await clear.click()
      else await page.keyboard.press('Escape')
      if (face) {
        const select = page.getByLabel('Planar face')
        await select.focus()
        const value = await select.locator('option').filter({ hasText: face }).first().getAttribute('value')
        await select.selectOption(value!)
      }
      if (parts) {
        const list = page.getByRole('list', { name: 'Bodies', exact: true })
        await list.getByRole('button', { name: parts[0], exact: true }).click()
        for (const part of parts.slice(1)) await list.getByRole('button', { name: part, exact: true }).click({ modifiers: ['ControlOrMeta'] })
        if (process.env.PANEL_SHOTS) await page.screenshot({ path: `${process.env.PANEL_SHOTS}/${size}-${scale}-bar-${parts.length}-parts.png` })
      }
      await page.getByRole('button', { name: 'Command search' }).click()
      const search = page.getByRole('dialog', { name: 'Command search' })
      await search.getByLabel('Search commands').fill(name)
      const entry = search.getByRole('button', { name, exact: true })
      if (!(await entry.count()) || !(await entry.isEnabled())) {
        wrong.push(`${name}: could not be opened`)
        await page.keyboard.press('Escape')
        continue
      }
      await entry.click()
      await expect(search).toHaveCount(0)
      if (joint) {
        await page.getByRole('region', { name: 'Connect' }).getByRole('button', { name: joint, exact: true }).click()
        await page.getByRole('form', { name: 'Clip Joint' }).getByText('More…').click()
      }
      // Once it has settled: a panel is placed again as what it holds arrives.
      let found: string[] = ['not checked']
      await expect.poll(async () => (found = await faults(page)).length, { timeout: 2000 }).toBe(0).catch(() => {})
      for (const fault of found) wrong.push(`${joint ?? name}: ${fault}`)
      if (process.env.PANEL_SHOTS) await page.screenshot({ path: `${process.env.PANEL_SHOTS}/${size}-${scale}-${(joint ?? name).replace(/\W+/g, '-')}.png` })
    }
    expect(wrong).toEqual([])
  })
}

test('with two panels open, the tool\'s Apply stays at the bottom of the one scroll area', { tag: '@viewport' }, async () => {
  const { page } = await launch({ env: { SIMPLECAD_WINDOW: '800x600' } })
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  const open = async (name: string) => {
    await page.getByRole('button', { name: 'Command search' }).click()
    const search = page.getByRole('dialog', { name: 'Command search' })
    await search.getByLabel('Search commands').fill(name)
    await search.getByRole('button', { name, exact: true }).click()
  }
  // The face list shows while it has the focus.
  await page.getByLabel('Planar face').focus()
  await page.getByLabel('Planar face').selectOption({ label: 'Top · 1200 mm²' })
  await open('Fit & Clearance')
  await open('Text')
  const apply = page.getByRole('form', { name: 'Text settings' }).getByRole('button', { name: 'Apply' })
  await expect(apply).toBeVisible()
  expect((await faults(page)).filter((fault) => !/out of reach: (Save measurements|Close)/.test(fault))).toEqual([])
})

test('Settings keeps Apply and Cancel in view while its settings scroll', { tag: '@viewport' }, async () => {
  const { page } = await launch({ env: { SIMPLECAD_WINDOW: '800x600' } })
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  for (const name of ['Apply', 'Cancel']) await expect(dialog.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
  // Scrolled to the end, they are still there.
  await dialog.getByRole('button', { name: 'Check now' }).scrollIntoViewIfNeeded()
  await expect(dialog.getByRole('button', { name: 'Apply', exact: true })).toBeInViewport({ ratio: 1 })
})
