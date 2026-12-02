// Probe, not part of the suite (kept in build/probe): a long mixed session driven through the packaged window with the
// keyboard and the bar: moves, pushes and pulls, holes, duplicates, deletes, undo and redo; then the engine is killed and the
// session recovered, and what it shows is compared with what it showed before.
import { expect, launch, partAt, test } from '../e2e/helpers'

test('a long mixed session, an engine kill, and recovery', async () => {
  test.setTimeout(10_000_000)
  const total = Number(process.env.PROBE_OPS ?? 40)
  const { app, page } = await launch({ env: { SIMPLECAD_ENGINE_DRILL: '1', SIMPLECAD_AUTOSAVE_SECONDS: '30' } })
  const status = page.getByTestId('engine-status')
  await expect(status).toHaveText(/Engine ready/)
  const history = page.getByRole('list', { name: 'Model history' }).locator('li')
  const bodies = page.getByRole('list', { name: 'Bodies', exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  const canvas = page.locator('canvas')
  const bar = page.getByRole('toolbar', { name: 'Selection tools' })
  const memory = () => app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ name: m.name ?? m.type, mb: Math.round(m.memory.workingSetSize / 1024) })))
  const report = async (label: string) => {
    const all = await memory()
    console.log(`${label}: engine ${all.find((m) => m.name === 'SimpleCAD geometry engine')?.mb} MB, all ${all.reduce((sum, m) => sum + m.mb, 0)} MB`)
  }
  const idle = async () => { await expect(canvas).toHaveAttribute('aria-busy', 'false'); await page.waitForTimeout(30) }
  const names = async () => (await bodies.getByRole('button').evaluateAll((els) => els.map((e) => e.textContent ?? ''))).filter((n) => n && !/^(Hide|Show|Delete) /.test(n))
  // A seeded generator (mulberry32), so a run can be repeated.
  let seed = 12345
  const random = (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
  }
  const counts: Record<string, number> = {}
  let refused = 0
  const settle = async () => { await expect(status).toHaveText(/Engine ready/, { timeout: 60_000 }); await idle() }
  const choose = async (index = 0) => {
    const all = await bodies.getByRole('button', { name: /^(?!Hide |Show |Delete )/ }).all()
    const part = all[Math.min(index, all.length - 1)]
    if (await part.getAttribute('aria-pressed') !== 'true') await part.click()
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  }
  let lap = Date.now()
  const spent: Record<string, { n: number; ms: number; failed: number }> = {}
  for (let i = 1; i <= total; i++) {
    const began = Date.now()
    const before = await history.count()
    const parts = (await names()).length
    let op = ['move', 'move', 'move', 'move', 'pull', 'pull', 'hole', 'duplicate', 'duplicate', 'delete', 'undo', 'redo'][random(12)]
    if (parts >= 5 && op === 'duplicate') op = 'delete'
    if (parts <= 1 && op === 'delete') op = 'move'
    counts[op] = (counts[op] ?? 0) + 1
    try {
      if (op === 'move') {
        await choose(random(parts))
        await page.keyboard.press(['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'][random(4)] === 'ArrowUp' ? 'ArrowRight' : ['ArrowRight', 'ArrowLeft'][random(2)])
        await expect.poll(() => history.count(), { intervals: [20, 20, 50], timeout: 3_000 }).toBeGreaterThan(before)
      } else if (op === 'pull') {
        await page.mouse.click(...await partAt(page, 0))
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
        await page.keyboard.press(random(2) ? 'ArrowUp' : 'ArrowDown')
        await expect.poll(() => history.count(), { intervals: [20, 20, 50], timeout: 3_000 }).toBeGreaterThan(before)
      } else if (op === 'hole') {
        await page.mouse.click(...await partAt(page, 0))
        await bar.getByRole('button', { name: 'Hole', exact: true }).click({ timeout: 5_000 })
        await page.keyboard.press('Enter')
        await expect.poll(() => history.count(), { intervals: [50, 100], timeout: 3_000 }).toBeGreaterThan(before)
      } else if (op === 'duplicate') {
        await choose(random(parts))
        await page.keyboard.press('ControlOrMeta+d')
        await expect.poll(async () => (await names()).length, { timeout: 3_000 }).toBeGreaterThan(parts)
      } else if (op === 'delete') {
        await choose(parts - 1)
        await page.keyboard.press('Delete')
        const ask = page.getByRole('dialog').getByRole('button', { name: /^Delete (those|them|the steps)/ })
        if (await ask.count()) await ask.first().click()
        await expect.poll(async () => (await names()).length, { timeout: 3_000 }).toBeLessThan(parts)
      } else {
        const wanted = op === 'undo' ? 'Undo' : 'Redo'
        const button = page.getByRole('button', { name: wanted, exact: true })
        if (await button.isEnabled()) { await page.keyboard.press(op === 'undo' ? 'ControlOrMeta+z' : 'ControlOrMeta+Shift+z') } else { refused++ }
      }
    } catch (error) {
      // An operation the model would not take (a pull with nothing chosen, a hole where none fits): count it, and go on.
      refused++
      if (spent[op]) spent[op].failed++
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      if (refused > total / 2) throw error
    }
    await settle()
    spent[op] = spent[op] ?? { n: 0, ms: 0, failed: 0 }
    spent[op].n++
    spent[op].ms += Date.now() - began
    if (i % 100 === 0) {
      console.log('by operation (count, mean ms):', JSON.stringify(Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, `${v.n}, ${Math.round(v.ms / v.n)}`]))))
      await report(`${i} operations (${((Date.now() - lap) / 100).toFixed(0)} ms each), ${await history.count()} history entries, ${(await names()).length} parts`)
      lap = Date.now()
    }
  }
  console.log('operations', JSON.stringify(counts), 'refused', refused)
  const shown = async () => ({ parts: await names(), volume: await status.innerText(), steps: await history.count() })
  const was = await shown()
  console.log('before the kill', JSON.stringify(was))
  const killed = Date.now()
  await page.evaluate(() => (window as unknown as { simplecadDrill: { crashEngine(): Promise<unknown> } }).simplecadDrill.crashEngine().catch(() => {}))
  await expect(status).toHaveText(/Engine ready/, { timeout: 600_000 })
  await expect.poll(async () => (await shown()).steps, { timeout: 600_000 }).toBe(was.steps)
  const now = await shown()
  console.log(`recovered in ${((Date.now() - killed) / 1000).toFixed(1)} s`, JSON.stringify(now))
  expect(now.parts).toEqual(was.parts)
  expect(now.volume).toBe(was.volume)
  await report('after recovery')
  for (let i = 0; i < 20 && (await undo.isEnabled()); i++) { await page.keyboard.press('ControlOrMeta+z'); await settle() }
  await expect(page.getByRole('alert').filter({ hasNotText: 'Unable to initialize the 3D view' })).toHaveCount(0)
})
