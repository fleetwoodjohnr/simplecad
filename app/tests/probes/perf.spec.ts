// Probe, not part of the suite: how long everyday actions take, on the starter box or on a copy of a real project.
//   npm run build && PERF_PROJECT=/path/to/project.scad3 PERF_OUT=/path/to/result.json \
//     npx playwright test -c tests/probes/perf.config.mts
// Without PERF_PROJECT it measures the starter box. The project is copied first and Save goes to a scratch file.
// Under Xvfb the picture is drawn in software, so a frame's time there is not a real screen's; the pointing cost is the
// window's own work and is comparable.
import { copyFileSync, existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { expect, launch, scratchDir, test } from '../e2e/helpers'

const result: Record<string, unknown> = {}
const round = (v: number) => Math.round(v * 10) / 10
const spread = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q: number) => round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))])
  return { n: values.length, p50: at(0.5), p95: at(0.95), max: at(1) }
}

/** The longest any one step may take: a step that can't happen fails soon instead of hanging. */
const WAIT = Number(process.env.PERF_WAIT ?? 30_000)

test('how long everyday actions take', async () => {
  test.setTimeout(600_000)
  const project = process.env.PERF_PROJECT
  const began = performance.now()
  const { app, page } = await launch()
  result.start = round(performance.now() - began)
  const status = page.getByTestId('engine-status')
  const canvas = page.locator('canvas')
  const settle = async () => {
    await expect(status).toHaveText(/Engine ready/, { timeout: WAIT })
    await expect(canvas).toHaveAttribute('aria-busy', 'false', { timeout: WAIT })
  }
  const time = async (name: string, run: () => Promise<unknown>) => {
    const from = performance.now()
    await run()
    result[name] = round(performance.now() - from)
    console.log(`${name}: ${String(result[name])} ms`)
  }
  const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const steps = page.getByRole('list', { name: 'Model history' }).locator('li')
  const parts = page.getByRole('list', { name: 'Bodies', exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  const redo = page.getByRole('button', { name: 'Redo', exact: true })
  if (project) {
    const copy = path.join(scratchDir('scad-perf-'), 'project.scad3')
    copyFileSync(project, copy)
    await app.evaluate(({ dialog }, from) => { dialog.showOpenDialog = async () => ({ filePaths: [from], canceled: false }) }, copy)
    const before = await steps.count()
    await time('open', async () => {
      await page.keyboard.press('Control+o')
      await expect.poll(() => steps.count(), { timeout: WAIT, intervals: [20] }).not.toBe(before)
      await settle()
    })
  }
  await settle()
  result.steps = await steps.count()

  // Pointing: the window's own cost of finding what is under the pointer, over a grid of places.
  const box = (await canvas.boundingBox())!
  const hovers: number[] = []
  for (let i = 1; i < 12; i++) {
    for (let j = 1; j < 9; j++) {
      await canvas.evaluate((el) => { delete (el as HTMLElement).dataset.hoverMs })
      await page.mouse.move(box.x + box.width * i / 12, box.y + box.height * j / 9)
      const ms = await canvas.evaluate((el) => new Promise<number>((resolve) => {
        const look = (tries: number) => {
          const value = (el as HTMLElement).dataset.hoverMs
          if (value !== undefined || tries > 60) resolve(Number(value ?? NaN))
          else requestAnimationFrame(() => look(tries + 1))
        }
        look(0)
      }))
      if (Number.isFinite(ms)) hovers.push(ms)
    }
  }
  result.pointing = spread(hovers)
  console.log('pointing', JSON.stringify(result.pointing))
  result.orbitFrame = spread(await orbit(page, box))
  console.log('orbit', JSON.stringify(result.orbitFrame))

  // A part nudged with the keyboard, to the step in History; then Undo.
  const first = parts.getByRole('button', { name: /^(?!Hide |Show |Delete )/ }).first()
  const moves: number[] = [], undos: number[] = []
  for (let i = 0; i < 5; i++) {
    // Undo may let go of the selection.
    if (await first.getAttribute('aria-pressed') !== 'true') await first.click()
    await blur()
    const live = await steps.count() - (i ? 1 : 0)
    let from = performance.now()
    await page.keyboard.press('ArrowRight')
    await expect(redo).toBeDisabled({ timeout: WAIT })
    await expect.poll(() => steps.count(), { timeout: WAIT, intervals: [10] }).toBe(live + 1)
    await settle()
    moves.push(performance.now() - from)
    await expect(undo).toBeEnabled({ timeout: WAIT })
    from = performance.now()
    // The keys: a click on Undo would leave the arrow keys to its toolbar.
    await page.keyboard.press('Control+z')
    await expect(redo).toBeEnabled({ timeout: WAIT })
    await settle()
    undos.push(performance.now() - from)
  }
  result.nudge = spread(moves)
  result.undo = spread(undos)
  console.log('nudge', JSON.stringify(result.nudge), 'undo', JSON.stringify(result.undo))

  // The delete question, or the delete itself where nothing uses the part.
  if (await first.getAttribute('aria-pressed') !== 'true') await first.click()
  await blur()
  const asked = page.getByRole('dialog').or(page.getByRole('alertdialog'))
  await time('deleteQuestion', async () => {
    const count = await parts.locator('li').count()
    await page.keyboard.press('Delete')
    await expect.poll(async () => await asked.count() > 0 || await parts.locator('li').count() < count, { timeout: WAIT, intervals: [20] }).toBe(true)
  })
  result.deleteAsked = await asked.count() > 0
  await page.keyboard.press('Escape')
  await settle()

  const saved = path.join(scratchDir('scad-perf-save-'), 'saved.scad3')
  await app.evaluate(({ dialog }, to) => { dialog.showSaveDialog = async () => ({ filePath: to, canceled: false }) }, saved)
  await time('saveAs', async () => {
    await page.keyboard.press('Control+Shift+s')
    await expect.poll(() => existsSync(saved), { timeout: WAIT, intervals: [20] }).toBe(true)
    await settle()
  })
  console.log(JSON.stringify(result, null, 1))
  if (process.env.PERF_OUT) writeFileSync(process.env.PERF_OUT, JSON.stringify(result, null, 1))
})

/** Milliseconds between frames while the view is turned by a drag. */
async function orbit(page: Page, box: { x: number; y: number; width: number; height: number }) {
  await page.evaluate(() => {
    const times: number[] = []
    let last = performance.now()
    const tick = (now: number) => { times.push(now - last); last = now; frame = requestAnimationFrame(tick) }
    let frame = requestAnimationFrame(tick)
    ;(window as unknown as { stopFrames: () => number[] }).stopFrames = () => { cancelAnimationFrame(frame); return times.slice(1) }
  })
  await page.mouse.move(box.x + 30, box.y + box.height - 80)
  await page.mouse.down()
  for (let i = 0; i < 40; i++) await page.mouse.move(box.x + 30 + i * 6, box.y + box.height - 80 - i * 2)
  await page.mouse.up()
  return page.evaluate(() => (window as unknown as { stopFrames: () => number[] }).stopFrames())
}
