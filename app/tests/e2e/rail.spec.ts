// Every tool on the rail and in its groups' More menus, in four states (an empty project, one part, one part chosen,
// two parts chosen): a click opens something, or the tool is dimmed and says why. No button does nothing.
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { addBox, errors, expect, launch, test } from './helpers'

const states: { name: string; empty?: boolean; parts: number; choose: number }[] = [
  { name: 'an empty project', empty: true, parts: 0, choose: 0 },
  { name: 'one part', parts: 1, choose: 0 },
  { name: 'one part chosen', parts: 1, choose: 1 },
  { name: 'two parts chosen', parts: 2, choose: 2 }
]

const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')

/** Whether the click showed anything: a panel, a dialog (the sketch editor, a file chooser), a name field, a new step. */
async function opened(app: ElectronApplication, page: Page, steps: number) {
  if (await page.getByRole('region', { name: 'Tool' }).isVisible()) return 'panel'
  if (await page.getByRole('dialog').count()) return 'dialog'
  if (await page.getByRole('textbox', { name: /^Rename / }).count()) return 'rename'
  if (await history(page).count() !== steps) return 'step'
  if (await app.evaluate(() => (globalThis as { asked?: boolean }).asked === true)) return 'file chooser'
  return ''
}

/** Back to how the state started: what opened closed, a step taken back. */
async function putAway(app: ElectronApplication, page: Page, steps: number, name: string) {
  for (let tries = 0; tries < 4 && await opened(app, page, steps); tries++) {
    await app.evaluate(() => { (globalThis as { asked?: boolean }).asked = false })
    const close = page.getByRole('button', { name: 'Close tool' })
    if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape')
    else if (await close.isVisible()) await close.click()
    else if (await page.getByRole('textbox', { name: /^Rename / }).count()) await page.keyboard.press('Escape')
    else if (await history(page).count() > steps) {
      await page.getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Undo', exact: true }).click()
      await expect(history(page)).toHaveCount(steps)
    } else await page.keyboard.press('Escape')
  }
  expect(await opened(app, page, steps), `${name} put away`).toBe('')
}

async function choose(page: Page, count: number) {
  if (!count) return
  if (count === 1 && await page.getByRole('region', { name: 'Size and position' }).isVisible()) return
  if (count === 1) await page.getByRole('list', { name: 'Bodies' }).getByText('Box', { exact: true }).click()
  else {
    await page.locator('canvas').focus()
    await page.keyboard.press('ControlOrMeta+a')
  }
  await expect(page.getByRole('region', { name: 'Size and position' })).toBeVisible()
}

/** A dimmed rail button says why in its tooltip. */
async function saysWhy(page: Page, button: Locator, name: string) {
  await button.locator('..').hover()
  await expect(page.getByRole('tooltip'), `${name}: a reason`).toContainText(' · ')
  await page.mouse.move(400, 400)
}

for (const state of states) {
  test(`every rail tool, with ${state.name}, opens something or says why it can't`, { tag: '@viewport' }, async () => {
    test.setTimeout(240_000)
    const { app, page } = await launch({ empty: state.empty })
    if (state.parts === 2) await addBox(page, '60')
    await expect(page.getByRole('list', { name: 'Bodies' }).locator('li')).toHaveCount(state.parts)
    // A file chooser is answered "cancelled", and noted.
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => { (globalThis as { asked?: boolean }).asked = true; return { canceled: true, filePaths: [] } }
    })
    const steps = await history(page).count()
    const rail = page.getByRole('toolbar', { name: 'Modeling tools' })
    const silent: string[] = []
    // Every panel has its sticky row of actions at the bottom (one panel anatomy).
    const bare: string[] = []
    const footed = async (name: string) => {
      if (await opened(app, page, steps) === 'panel' && !await page.locator('[data-tool-panel] .panel-actions').count()) bare.push(name)
    }
    let [tried, dimmed] = [0, 0]

    for (const group of ['Create', 'Modify', 'Arrange', 'Combine', 'Inspect']) {
      const box = rail.getByRole('group', { name: group, exact: true })
      const names = (await box.locator('button[aria-label]').evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')!)))
        .filter((name) => !name.startsWith('More '))
      for (const name of names) {
        await choose(page, state.choose)
        const button = box.getByRole('button', { name, exact: true })
        if (await button.isDisabled()) { await saysWhy(page, button, name); dimmed++; continue }
        tried++
        await button.click()
        await expect.poll(() => opened(app, page, steps), { timeout: 5000 }).not.toBe('').catch(() => silent.push(name))
        await footed(name)
        await putAway(app, page, steps, name)
      }
      const more = box.getByRole('button', { name: `More ${group} tools` })
      if (!await more.count()) continue
      await more.click()
      const items = (await page.getByRole('menuitem').evaluateAll((all) => all.map((each) => ({
        text: each.textContent ?? '', disabled: each.getAttribute('aria-disabled') === 'true' || each.hasAttribute('data-disabled'),
        icon: !!each.querySelector('svg') }))))
      await page.keyboard.press('Escape')
      for (const { text, disabled, icon } of items) {
        const label = text.split(' · ')[0].replace(/(Ctrl|⌘|F\d+|Shift).*$/, '').trim()
        // Each entry has its picture (Vent, Rename and eleven others had none).
        expect(icon, `${group} › ${label}: an icon`).toBe(true)
        if (disabled) { expect(text, `${label}: a reason`).toContain(' · '); dimmed++; continue }
        tried++
        await choose(page, state.choose)
        await more.click()
        await page.getByRole('menuitem').filter({ hasText: label }).first().click()
        await expect.poll(() => opened(app, page, steps), { timeout: 5000 }).not.toBe('').catch(() => silent.push(`${group} › ${label}`))
        await footed(`${group} › ${label}`)
        await putAway(app, page, steps, label)
      }
    }
    expect(silent, 'tools that did nothing').toEqual([])
    expect(bare, 'panels without their actions row').toEqual([])
    // All 17 on the rail and 34 in the More menus were tried or said why not.
    console.log(`${state.name}: ${tried} opened, ${dimmed} dimmed with a reason`)
    expect(tried + dimmed).toBe(51)
    await expect(errors(page)).toHaveCount(0)
  })
}

// The Windows and macOS runners' screens shrink the window to about 1024 x 700. Every tool fits there without
// scrolling (at 28 px buttons it overflowed by 30 px, and the scrollbar was hidden, so Inspect's tools were out of
// reach with nothing to say so). Shorter windows than 800 x 600 show a thin scrollbar.
// With Undo and Redo in the top bar and 24 px buttons on a window up to 640 px high, it fits 800 x 600 too.
for (const size of ['1024x700', '800x600']) {
  test(`the whole rail fits a ${size.replace('x', ' x ')} window`, async () => {
    const { page } = await launch({ env: { SIMPLECAD_WINDOW: size } })
    const rail = page.getByRole('toolbar', { name: 'Modeling tools' })
    expect(await rail.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true)
    await expect(rail.getByRole('button', { name: 'More Inspect tools' })).toBeInViewport({ ratio: 1 })
  })
}

