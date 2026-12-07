// Naming and views (brief §19 and the viewport's own switches): a part or group is renamed in place, everything that names it
// follows and Undo takes it back; and the view has its standard directions, a parallel projection, fit-to-selection and
// switches for the grid and for snapping.
import type { Page } from '@playwright/test'
import { addBox, command, errors, expect, launch, test } from './helpers'

const status = (page: Page) => page.getByTestId('engine-status')
const bodies = (page: Page) => page.getByRole('list', { name: 'Bodies', exact: true })
const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Modeling tools' })

test('a part is renamed where it stands: F2 or the menu, Enter or Escape, with its steps, Undo and a restart', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await addBox(page, '60')
  await expect(status(page)).toContainText('28000 mm³')
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move'])

  // F2 on the chosen part; Escape leaves the name as it is.
  await bodies(page).getByRole('button', { name: 'Box2', exact: true }).click()
  await page.keyboard.press('F2')
  const field = page.getByLabel('Rename Box2')
  await expect(field).toBeFocused()
  await field.fill('Lid')
  await field.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(bodies(page).getByRole('button', { name: 'Box2', exact: true })).toBeVisible()

  // A name already taken is refused and said, and stays to be fixed.
  await page.keyboard.press('F2')
  await page.getByLabel('Rename Box2').fill('Box')
  await page.getByLabel('Rename Box2').press('Enter')
  await expect(page.getByRole('alert')).toContainText('already a part or group called "Box"')
  await page.getByLabel('Rename Box2').fill('Lid')
  await page.getByLabel('Rename Box2').press('Enter')
  await expect(bodies(page).getByRole('button', { name: 'Lid', exact: true })).toBeVisible()
  await expect(bodies(page).getByRole('button', { name: 'Box2', exact: true })).toHaveCount(0)
  await expect(status(page)).toContainText('28000 mm³')
  // The steps that made it read as it does; the one that moved it follows too (it names the part).
  await expect(history(page)).toHaveText(['Box', 'Lid', 'Move'])

  // From the menu too, and one Undo takes each back.
  await bodies(page).getByRole('button', { name: 'Lid', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename Lid' }).click()
  await page.getByLabel('Rename Lid').fill('Cover')
  await page.getByLabel('Rename Lid').press('Enter')
  await expect(bodies(page).getByRole('button', { name: 'Cover', exact: true })).toBeVisible()
  await tools(page).page().getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(bodies(page).getByRole('button', { name: 'Lid', exact: true })).toBeVisible()
  await tools(page).page().getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(bodies(page).getByRole('button', { name: 'Cover', exact: true })).toBeVisible()

  // Hidden and coloured as it was, after the engine restarts and replays the rename.
  await page.getByRole('button', { name: 'Hide Cover', exact: true }).click()
  await page.evaluate(() =>
    (window as unknown as { simplecadDrill: { crashEngine(): Promise<unknown> } }).simplecadDrill.crashEngine().catch(() => {}))
  await expect(bodies(page).getByRole('button', { name: 'Cover', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Show Cover', exact: true })).toBeVisible()
  await expect(errors(page)).toHaveCount(0)
})

/** Where the camera is and what it looks at, as the view publishes them. */
const camera = async (page: Page) =>
  JSON.parse((await page.locator('canvas').getAttribute('data-camera')) ?? '{}') as { position: number[]; target: number[] }
const away = async (page: Page) => {
  const { position, target } = await camera(page)
  return position.map((value, i) => value - target[i])
}
/** Once the view has framed what arrived: the same camera twice, 150 ms apart. A slow runner (an Apple silicon Mac in CI) was seen
 * choosing Front view while the first framing was still moving the camera, and reading its distance from before it. */
const settled = async (page: Page) => {
  let last = ''
  await expect.poll(async () => {
    const now = (await page.locator('canvas').getAttribute('data-camera')) ?? ''
    // Not the camera before the first framing, which sits on its target (distance 0) and holds still: that was the Mac failure.
    const framed = now !== '' && Math.hypot(...await away(page)) > 0
    const same = framed && now === last
    last = now
    return same
  }, { intervals: [150], timeout: 15_000 }).toBe(true)
}
const views = (page: Page) => page.getByRole('button', { name: 'Views', exact: true })
const choose = async (page: Page, name: string) => {
  await views(page).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

test('the standard views look from each side, keeping the distance, and are commands too', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await settled(page)
  const start = await away(page)
  const distance = Math.hypot(...start)
  // [name, the axis it looks along, and from which end]
  for (const [name, axis, sign] of [['Front view', 1, -1], ['Back view', 1, 1], ['Left view', 0, -1], ['Right view', 0, 1], ['Top view', 2, 1], ['Bottom view', 2, -1]] as const) {
    await choose(page, name)
    // Along that axis, from that end; across the others, none. When it is not, the numbers are in the failure: one Apple
    // silicon CI Mac stops short of the side, and the camera and the window are what tells how.
    await expect.poll(async () => (await away(page)).map((value, i) => i === axis ? value * sign / distance > 0.99 : Math.abs(value) / distance < 0.01).join(), { timeout: 15_000 })
      .toBe('true,true,true')
      .catch(async (error: Error) => {
        const window = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio])
        throw new Error(`${name}: camera ${JSON.stringify(await camera(page))}, away ${JSON.stringify(await away(page))}, distance at the start ${distance}, window ${window}\n${error.message}`)
      })
    expect(Math.abs(Math.hypot(...await away(page)) - distance) / distance).toBeLessThan(0.001)
  }
  await choose(page, 'Isometric view')
  await expect.poll(async () => (await away(page)).map((value) => Math.round(value / distance * 100) / 100).join()).toBe('0.58,-0.58,0.58')
  // Searched for like any command.
  await command(page, 'Front view')
  await expect.poll(async () => Math.abs((await away(page))[1]) / distance).toBeGreaterThan(0.99)
  await expect(errors(page)).toHaveCount(0)
})

test('Fit selection frames the chosen part; the parallel view draws every part its own size; the grid and snapping switch off and on', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await addBox(page, '200')
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  await page.getByRole('button', { name: 'Fit view' }).click()
  const all = (await camera(page)).target[0]
  // Nothing chosen to fit but the part: it is Box2 (at X 200 to 220) that the view then looks at.
  await bodies(page).getByRole('button', { name: 'Box2', exact: true }).click()
  await choose(page, 'Fit selection')
  await expect.poll(async () => (await camera(page)).target[0]).toBeGreaterThan(all + 40)
  await expect.poll(async () => (await camera(page)).target[0]).toBeGreaterThan(195)

  // Parallel: the camera goes far off and looks through a narrow view; back, it is where it was.
  const canvas = page.locator('canvas')
  await expect(canvas).toHaveAttribute('data-projection', 'perspective')
  const near = Math.hypot(...await away(page))
  await views(page).click()
  await page.getByRole('menuitemcheckbox', { name: 'Parallel view' }).click()
  await expect(canvas).toHaveAttribute('data-projection', 'parallel')
  await expect.poll(async () => Math.hypot(...await away(page))).toBeGreaterThan(near * 20)
  await views(page).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Parallel view' })).toBeChecked()
  await page.getByRole('menuitemcheckbox', { name: 'Parallel view' }).click()
  await expect(canvas).toHaveAttribute('data-projection', 'perspective')
  await expect.poll(async () => Math.abs(Math.hypot(...await away(page)) - near) / near).toBeLessThan(0.01)

  // The grid, and snapping moves to steps: each a switch, shown as one.
  await expect(canvas).toHaveAttribute('data-grid', 'shown')
  await views(page).click()
  await page.getByRole('menuitemcheckbox', { name: 'Grid' }).click()
  await expect(canvas).toHaveAttribute('data-grid', 'hidden')
  await views(page).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Grid' })).not.toBeChecked()
  await page.getByRole('menuitemcheckbox', { name: 'Grid' }).click()
  await expect(canvas).toHaveAttribute('data-grid', 'shown')
  await views(page).click()
  const snap = page.getByRole('menuitemcheckbox', { name: 'Snap to steps' })
  const before = await snap.getAttribute('aria-checked')
  await snap.click()
  await views(page).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Snap to steps' })).not.toHaveAttribute('aria-checked', before!)
  await page.keyboard.press('Escape')
  await expect(errors(page)).toHaveCount(0)
})

test('in the parallel view the wheel zooms by narrowing the view, not by moving the camera in, and a part can still be moved', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  const canvas = page.locator('canvas')
  await views(page).click()
  await page.getByRole('menuitemcheckbox', { name: 'Parallel view' }).click()
  await expect(canvas).toHaveAttribute('data-projection', 'parallel')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(300)
  const fov = async () => Number(await canvas.getAttribute('data-fov'))
  const distance = Math.hypot(...await away(page))
  const narrow = await fov()
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, -100)
  // Zoomed in: the view is narrower (about 0.95 of it for each notch), the camera where it was, so the parts are no
  // nearer on one side than the other than they were.
  await expect.poll(fov).toBeLessThan(narrow * 0.7)
  expect(Math.abs(Math.hypot(...await away(page)) - distance) / distance).toBeLessThan(0.001)
  // Out again past where it began, and Fit view takes it back to its own width.
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 100)
  await expect.poll(fov).toBeGreaterThan(narrow * 0.9)
  await page.getByRole('button', { name: 'Fit view' }).click()
  await expect.poll(fov).toBeCloseTo(narrow, 2)

  // A chosen part has its arrows as large on screen as in perspective, and dragging one still moves it.
  await page.getByRole('button', { name: 'Fit view' }).click()
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  const arrow = async () => {
    const { x } = JSON.parse((await canvas.getAttribute('data-handles')) ?? '{}') as { x?: [number, number] }
    const [mine] = Object.values(JSON.parse((await canvas.getAttribute('data-body-anchors')) ?? '{}')) as [number, number][]
    return x && mine ? { arrow: x, part: mine, length: Math.hypot(x[0] - mine[0], x[1] - mine[1]) } : undefined
  }
  await expect.poll(async () => (await arrow())?.length ?? 0).toBeGreaterThan(5)
  const inParallel = (await arrow())!
  await views(page).click()
  await page.getByRole('menuitemcheckbox', { name: 'Parallel view' }).click()
  await expect(canvas).toHaveAttribute('data-projection', 'perspective')
  await page.waitForTimeout(500)
  const inPerspective = (await arrow())!
  expect(inParallel.length / inPerspective.length).toBeGreaterThan(0.4)
  expect(inParallel.length / inPerspective.length).toBeLessThan(2.5)
  await views(page).click()
  await page.getByRole('menuitemcheckbox', { name: 'Parallel view' }).click()
  await expect(canvas).toHaveAttribute('data-projection', 'parallel')
  await page.waitForTimeout(500)
  const now = (await arrow())!
  const along = [(now.arrow[0] - now.part[0]) / now.length, (now.arrow[1] - now.part[1]) / now.length]
  await page.mouse.move(now.arrow[0], now.arrow[1])
  await page.mouse.down()
  await page.mouse.move(now.arrow[0] + along[0] * 50, now.arrow[1] + along[1] * 50, { steps: 8 })
  await page.mouse.up()
  await expect(history(page)).toHaveText(['Box', 'Move'])
  await tools(page).page().getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(history(page).filter({ hasText: 'Move' })).toHaveClass(/text-text-3/)

  // Back in perspective, the part is the size it was on screen, and the view as wide as it was.
  await views(page).click()
  await page.getByRole('menuitemcheckbox', { name: 'Parallel view' }).click()
  await expect(canvas).toHaveAttribute('data-projection', 'perspective')
  await expect.poll(fov).toBeCloseTo(35, 3)
  await expect(errors(page)).toHaveCount(0)
})

