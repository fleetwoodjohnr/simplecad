// Probe, not part of the suite (Linux, Xvfb, libXtst): sends REAL X key events, which Playwright's keyboard cannot: it never reaches
// the Electron application menu. Not in the suite: to run it, copy both files into app/tests/e2e/ and change the helpers import to './helpers'. 2026-12-01 result: with nothing bound, Ctrl+R reloads the window
// (the default menu's Reload); with Ctrl+R bound to Grid in Settings, the page takes it first and the menu does not fire.
import { execFileSync } from 'node:child_process'
import { launch, expect, test } from '../../e2e/helpers'

test('real keys vs the default menu', async () => {
  const { app, page } = await launch()
  const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
  const real = (keys: string) => execFileSync('python3', ['-I', new URL('./press.py', import.meta.url).pathname, keys, String(bounds.x + 400), String(bounds.y + 300)], { env: process.env })
  const marker = () => page.evaluate(() => (window as unknown as { marker?: number }).marker).catch(() => 'gone')
  const grid = () => page.locator('canvas').getAttribute('data-grid')

  // A real Ctrl+R, nothing bound: does the menu's Reload take it?
  await page.evaluate(() => { (window as unknown as { marker: number }).marker = 1 })
  real('ctrl+r')
  await page.waitForTimeout(3000)
  console.log('RESULT A: after real Ctrl+R with nothing bound, marker =', await marker())
  await page.waitForTimeout(2000)

  // Bound to Grid: does the page take it first?
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('radio', { name: 'Controls' }).click()
  await settings.getByRole('button', { name: 'Change shortcut for Grid', exact: true }).click()
  await page.keyboard.press('Control+r')
  await settings.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.evaluate(() => { (window as unknown as { marker: number }).marker = 1 })
  const before = await grid()
  real('ctrl+r')
  await page.waitForTimeout(3000)
  console.log('RESULT B: Ctrl+R bound to Grid: marker =', await marker(), 'grid', before, '->', await grid().catch(() => 'gone'))
  expect(true).toBe(true)
})
