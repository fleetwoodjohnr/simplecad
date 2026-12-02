// Copy, Cut, Paste and Duplicate: a paste is a new part with its own history, chosen as it arrives and undone in one
// go; it works into another project and after the engine restarts, whatever is on the clipboard by then.
import type { ElectronApplication, Page } from '@playwright/test'
import { addBox, command, errors, expect, launch, stackOnto, test } from './helpers'

const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const partList = (page: Page) => page.getByRole('list', { name: 'Bodies', exact: true })
const part = (page: Page, name: string) => partList(page).getByRole('button', { name, exact: true })
const status = (page: Page) => page.getByTestId('engine-status')
const undo = (page: Page) => page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Undo', exact: true })
/** Something else on the clipboard, as another program would leave it. */
const otherCopy = (app: ElectronApplication) => app.evaluate(({ clipboard }) => clipboard.writeText('a note from elsewhere'))

/** The first box (24000 mm³) and a second, 20 × 20 × 10, beside it. */
async function twoBoxes() {
  const launched = await launch()
  await expect(status(launched.page)).toContainText('24000 mm³')
  await otherCopy(launched.app)
  await addBox(launched.page, '60')
  await expect(status(launched.page)).toContainText('28000 mm³')
  return launched
}

test('Copy and Paste make a new, chosen part with its own history, and one Undo takes it back', { tag: '@viewport' }, async () => {
  const { page } = await twoBoxes()
  await part(page, 'Box2').click()
  await page.keyboard.press('ControlOrMeta+c')
  await expect(page.getByText('Copied Box2.')).toBeVisible()
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move'])

  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.getByText('Pasted Box3.')).toBeVisible()
  await expect(part(page, 'Box3')).toHaveAttribute('aria-pressed', 'true')
  await expect(part(page, 'Box2')).toHaveAttribute('aria-pressed', 'false')
  await expect(status(page)).toContainText('32000 mm³')
  // The box, its move, and the move that sets the copy beside the rest.
  await expect(history(page)).toHaveCount(6)

  await page.keyboard.press('ControlOrMeta+v')
  await expect(part(page, 'Box4')).toBeVisible()
  await expect(status(page)).toContainText('36000 mm³')
  await undo(page).click()
  await expect(part(page, 'Box4')).toHaveCount(0)
  await expect(part(page, 'Box3')).toBeVisible()
  await expect(status(page)).toContainText('32000 mm³')
  await expect(errors(page)).toHaveCount(0)
})

test('a copy pastes into a new project, and a restarted engine brings back what was pasted, not what is copied now', { tag: '@viewport' }, async () => {
  const { app, page } = await twoBoxes()
  await part(page, 'Box2').click()
  await page.keyboard.press('ControlOrMeta+c')
  await expect(page.getByText('Copied Box2.')).toBeVisible()
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }) })
  await page.keyboard.press('ControlOrMeta+n')
  await expect(part(page, 'Box2')).toHaveCount(0)
  await expect(status(page)).toContainText('24000 mm³')

  await page.keyboard.press('ControlOrMeta+v')
  await expect(part(page, 'Box2')).toBeVisible()
  await expect(status(page)).toContainText('28000 mm³')
  const steps = await history(page).allTextContents()

  await otherCopy(app)
  await page.evaluate(() =>
    (window as unknown as { simplecadDrill: { crashEngine(): Promise<unknown> } }).simplecadDrill.crashEngine().catch(() => {}))
  await expect(undo(page)).toBeEnabled({ timeout: 30_000 })
  await expect(status(page)).toContainText('28000 mm³', { timeout: 30_000 })
  await expect(history(page)).toHaveText(steps)
  await expect(part(page, 'Box2')).toBeVisible()

  // What's on the clipboard now isn't parts: nothing is added.
  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.getByText('There’s nothing copied from SimpleCAD to paste.')).toBeVisible()
  await expect(history(page)).toHaveText(steps)
  await undo(page).click()
  await expect(part(page, 'Box2')).toHaveCount(0)
})

test('Cut takes a part away and Paste brings it back; Cancel on a part others use keeps it, still copied', { tag: '@viewport' }, async () => {
  const { page } = await twoBoxes()
  await part(page, 'Box2').click()
  await page.keyboard.press('ControlOrMeta+x')
  await expect(part(page, 'Box2')).toHaveCount(0)
  await expect(page.getByText('Cut Box2.')).toBeVisible()
  await expect(status(page)).toContainText('24000 mm³')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(part(page, 'Box2')).toBeVisible()
  await expect(status(page)).toContainText('28000 mm³')

  // Stack the first box onto Box2: that step now uses Box2.
  await part(page, 'Box').click()
  await command(page, 'Stack & Place')
  await stackOnto(page, /^Box2 · Top/)
  const stack = page.getByRole('region', { name: 'Stack & Place' })
  await expect(status(page)).toHaveAttribute('data-preview', 'shown')
  await stack.getByRole('button', { name: 'Place', exact: true }).click()
  await expect(history(page).last()).toContainText('Stack')
  const before = await history(page).allTextContents()
  await part(page, 'Box2').click()
  await page.keyboard.press('ControlOrMeta+x')
  const ask = page.getByRole('dialog', { name: 'Delete Box2?' })
  await expect(ask).toBeVisible()
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(ask).toHaveCount(0)
  await expect(part(page, 'Box2')).toBeVisible()
  await expect(history(page)).toHaveText(before)
  await page.keyboard.press('ControlOrMeta+v')
  await expect(part(page, 'Box3')).toBeVisible()
  await expect(errors(page)).toHaveCount(0)
})

test('keys typed in a field stay with the field, nothing pastes while a tool is open, and Duplicate keeps the clipboard', { tag: '@viewport' }, async () => {
  const { app, page } = await twoBoxes()
  await part(page, 'Box2').click()
  await page.keyboard.press('ControlOrMeta+c')
  await expect(page.getByText('Copied Box2.')).toBeVisible()
  await command(page, 'Move')
  const move = page.getByRole('form', { name: 'Move', exact: true })
  // In a field, Ctrl+V pastes text: the copy's names, which it also put on the clipboard.
  const x = move.getByLabel('X (mm)')
  await x.fill('')
  await x.press('ControlOrMeta+v')
  await expect(x).toHaveValue('Box2')
  // Out of the field, with the tool still open: nothing pastes either. A paste would land well within this second.
  await x.fill('0')
  await x.blur()
  await page.keyboard.press('ControlOrMeta+v')
  await page.keyboard.press('ControlOrMeta+x')
  await page.waitForTimeout(1000)
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move'])
  await page.keyboard.press('Escape')
  // With the tool closed, the same keys paste: the parts were there all along.
  await page.keyboard.press('ControlOrMeta+v')
  await expect(part(page, 'Box3')).toBeVisible()

  await otherCopy(app)
  await part(page, 'Box2').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(part(page, 'Box4')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.getByText('There’s nothing copied from SimpleCAD to paste.')).toBeVisible()
  await expect(part(page, 'Box5')).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

test('a shortcut pressed the instant a result appears acts on that result, not on the state before it', { tag: '@viewport' }, async () => {
  const { app, page } = await twoBoxes()
  await part(page, 'Box2').click()
  await app.evaluate(({ dialog }) => {
    ;(globalThis as { __asked?: number }).__asked = 0
    dialog.showMessageBox = async () => { (globalThis as { __asked?: number }).__asked!++; return { response: 1, checkboxChecked: false } }
  })
  // The keys are sent from the page, so that "New" goes in as the page changes to say "Copied": at that moment the page
  // has the new state but the key handler still holds the old one (the copy was still running).
  await page.evaluate(() => new Promise<void>((resolve) => {
    const mac = /Mac/.test(navigator.platform)
    const key = (letter: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: letter, ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true }))
    const watcher = new MutationObserver(() => {
      if (!document.body.textContent?.includes('Copied Box2.')) return
      watcher.disconnect()
      key('n')
      resolve()
    })
    watcher.observe(document.body, { subtree: true, childList: true, characterData: true })
    key('c')
  }))
  await expect.poll(() => app.evaluate(() => (globalThis as { __asked?: number }).__asked), { timeout: 10_000 }).toBe(1)
  await expect(part(page, 'Box2')).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

