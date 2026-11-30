import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, launch, test } from './helpers'

async function pullTop(page: Page, distance: string) {
  await page.getByLabel('Planar face').selectOption({ label: 'Top · 1200 mm²' })
  const field = page.getByLabel('Pull distance')
  await field.fill(distance)
  await field.press('Enter')
}

async function closeWindow(app: ElectronApplication, page: Page) {
  const closed = process.platform === 'darwin' ? page.waitForEvent('close') : app.waitForEvent('close')
  await page.evaluate(() => { void window.simplecad.windowClose() })
  await closed
}

test('unsaved work is autosaved, and offered back after a crash', async () => {
  const recovery = mkdtempSync(path.join(tmpdir(), 'scad-recovery-'))
  const env = { SIMPLECAD_RECOVERY_DIR: recovery, SIMPLECAD_AUTOSAVE_SECONDS: '1' }
  const first = await launch({ env })
  const status = first.page.getByTestId('engine-status')
  await expect(status).toHaveText(/24000 mm³/)
  await pullTop(first.page, '-2')
  await expect(status).toHaveText(/21600 mm³/)
  await expect.poll(() => readdirSync(recovery).filter((f) => f.endsWith('.scad3')).length, { timeout: 10_000 }).toBe(1)
  const child = first.app.process()
  if (process.platform === 'win32') {
    // Chromium's children can keep the Playwright transport open after the
    // Windows main process dies. Terminate this launch's entire process tree.
    await promisify(execFile)('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'])
  } else {
    expect(child.kill('SIGKILL')).toBe(true)
  }
  await expect.poll(() => child.exitCode !== null || child.signalCode !== null).toBe(true)

  const { app, page } = await launch({ env })
  const offer = page.getByRole('region', { name: 'Unsaved work from last time' })
  await expect(offer).toContainText('less than a minute ago')
  await offer.getByRole('button', { name: 'Recover' }).click()
  await expect(page.getByTestId('engine-status')).toHaveText(/Engine ready · 21600 mm³/)
  await expect(page.getByText('Recovered work •')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Model history' }).locator('li')).toHaveText(['Box', 'Pull'])
  await expect(offer).toBeHidden()

  // Closed without saving, on purpose: a clean exit, so no work is left to offer.
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 })
  await closeWindow(app, page)
  await expect.poll(() => readdirSync(recovery)).toEqual([])
})

test('a restarted engine starts from the kept base and undoes past it', async () => {
  const recovery = mkdtempSync(path.join(tmpdir(), 'scad-recovery-'))
  const { app, page } = await launch({ env: { SIMPLECAD_RECOVERY_DIR: recovery, SIMPLECAD_AUTOSAVE_SECONDS: '1', SIMPLECAD_ENGINE_DRILL: '1' } })
  let log = ''
  app.process().stderr?.on('data', (data) => { log += String(data) })
  const status = page.getByTestId('engine-status')
  await expect(status).toHaveText(/24000 mm³/)
  await pullTop(page, '-2')
  await expect(status).toHaveText(/21600 mm³/)
  await pullTop(page, '-2')
  await expect(status).toHaveText(/19200 mm³/)
  // The files say so on every system; on Windows the engine process's log never reaches the test.
  const session = () => readdirSync(recovery).find((f) => f.endsWith('.scad3'))
  await expect.poll(() => {
    try {
      return JSON.parse(readFileSync(path.join(recovery, `${session()}.base.json`), 'utf8')).edits
    } catch {
      return 0
    }
  }, { timeout: 10_000 }).toBe(2)
  const autosave = session()!
  expect(readdirSync(recovery).sort()).toEqual([autosave, `${autosave}.base`, `${autosave}.base.json`])
  // Nothing changed since, so the autosaves that follow write nothing.
  const written = statSync(path.join(recovery, autosave)).mtimeMs
  await page.waitForTimeout(2500)
  expect(statSync(path.join(recovery, autosave)).mtimeMs).toBe(written)
  await page.evaluate(() =>
    (window as unknown as { simplecadDrill: { crashEngine(): Promise<unknown> } }).simplecadDrill.crashEngine().catch(() => {}))
  await expect(page.getByTestId('engine-connections')).toHaveText('2')
  await expect(status).toHaveText(/19200 mm³/)
  // history.spec.ts checks starting from a base on every system.
  if (process.platform !== 'win32') await expect.poll(() => log).toContain('restored 2 edits, 2 of them from the base')
  const undo = page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Undo', exact: true })
  await undo.click()
  await expect(status).toHaveText(/21600 mm³/)
  await undo.click()
  await expect(status).toHaveText(/24000 mm³/)
  // An edit made over the steps the base holds ends it.
  await pullTop(page, '5')
  await expect(status).toHaveText(/30000 mm³/)
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 })
  await closeWindow(app, page)
  await expect.poll(() => readdirSync(recovery)).toEqual([])
})

test('closing with unsaved work asks: Cancel keeps the window, Save saves and then closes', async () => {
  const { app, page } = await launch()
  await expect(page.getByTestId('engine-status')).toHaveText(/24000 mm³/)
  await pullTop(page, '5')
  await expect(page.getByText('Untitled •')).toBeVisible()

  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 2 })
  await page.evaluate(() => window.simplecad.windowClose())
  await page.waitForTimeout(500)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)

  const target = await app.evaluate(({ app: electron, dialog }) => {
    const file = `${electron.getPath('userData')}/closing.scad3`
    dialog.showMessageBoxSync = () => 0
    dialog.showSaveDialog = async () => ({ filePath: file, canceled: false })
    return file
  })
  await closeWindow(app, page)
  expect(existsSync(target)).toBe(true)
})

test('explicit Quit cleans a discarded autosave before the application exits', async () => {
  const recovery = mkdtempSync(path.join(tmpdir(), 'scad-recovery-'))
  const { app, page } = await launch({ env: { SIMPLECAD_RECOVERY_DIR: recovery, SIMPLECAD_AUTOSAVE_SECONDS: '1' } })
  const status = page.getByTestId('engine-status')
  await expect(status).toHaveText(/24000 mm³/)
  await pullTop(page, '-2')
  await expect(status).toHaveText(/21600 mm³/)
  await expect.poll(() => readdirSync(recovery).filter((f) => f.endsWith('.scad3')).length).toBe(1)
  const closed = app.waitForEvent('close')
  await app.evaluate(({ app: electron, dialog }) => {
    dialog.showMessageBoxSync = () => 1
    setImmediate(() => electron.quit())
  })
  await closed
  expect(readdirSync(recovery)).toEqual([])
})

test('a recovery copy that cannot be written is reported, with Save, until writing works again', async () => {
  const recovery = mkdtempSync(path.join(tmpdir(), 'scad-recovery-'))
  const saved = path.join(mkdtempSync(path.join(tmpdir(), 'scad-saved-')), 'kept.scad3')
  const { app, page } = await launch({ env: { SIMPLECAD_RECOVERY_DIR: recovery, SIMPLECAD_AUTOSAVE_SECONDS: '1' } })
  const status = page.getByTestId('engine-status')
  await expect(status).toHaveText(/24000 mm³/)
  await pullTop(page, '-2')
  await expect(status).toHaveText(/21600 mm³/)
  const session = () => readdirSync(recovery).find((f) => f.endsWith('.scad3'))
  await expect.poll(session, { timeout: 10_000 }).toBeDefined()
  // A folder where the next copy is written first makes that write fail, as a full disk would.
  const blocked = path.join(recovery, `${session()}.part`)
  mkdirSync(blocked)
  await pullTop(page, '-2')
  const warning = page.getByRole('alert').filter({ hasText: 'recovery copy' })
  await expect(warning).toContainText('Save your project now', { timeout: 10_000 })
  rmdirSync(blocked)
  await expect(warning).toBeHidden({ timeout: 10_000 })
  // Failing again, it is reported again, and Save writes the project.
  mkdirSync(blocked)
  await pullTop(page, '-2')
  await expect(warning).toBeVisible({ timeout: 10_000 })
  await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ filePath, canceled: false }) }, saved)
  await warning.getByRole('button', { name: 'Save now' }).click()
  await expect.poll(() => existsSync(saved)).toBe(true)
  // Saved work needs no recovery copy.
  await expect(warning).toBeHidden({ timeout: 10_000 })
  rmdirSync(blocked)
})

test('running short of memory is reported, and restarting the engine keeps the model and its history', async () => {
  const recovery = mkdtempSync(path.join(tmpdir(), 'scad-recovery-'))
  // Any engine process is over a limit of 1 MB.
  const { page } = await launch({ env: { SIMPLECAD_RECOVERY_DIR: recovery, SIMPLECAD_AUTOSAVE_SECONDS: '1', SIMPLECAD_MEMORY_WARN_MB: '1' } })
  const status = page.getByTestId('engine-status')
  await expect(status).toHaveText(/24000 mm³/)
  await pullTop(page, '-2')
  await expect(status).toHaveText(/21600 mm³/)
  const warning = page.getByRole('alert').filter({ hasText: 'memory' })
  await expect(warning).toContainText('Save your project', { timeout: 10_000 })
  await warning.getByRole('button', { name: 'Restart engine' }).click()
  await expect(page.getByTestId('engine-connections')).toHaveText('2')
  await expect(status).toHaveText(/21600 mm³/)
  await expect(page.getByRole('list', { name: 'Model history' }).locator('li')).toHaveText(['Box', 'Pull'])
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(status).toHaveText(/24000 mm³/)
  // The new engine is over the limit too, and says so; once dismissed it is not said again while that lasts.
  await expect(warning).toBeVisible({ timeout: 10_000 })
  await warning.getByRole('button', { name: 'Dismiss' }).click()
  await page.waitForTimeout(2500)
  await expect(warning).toBeHidden()
})
