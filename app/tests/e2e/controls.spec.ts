// Controls (brief §13): Settings > Controls sets each command's shortcut and what each mouse button does, refuses what clashes
// and says why, resets one or all, keeps them across a restart, shares them as a file, and stands down while typing.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { addBox, command, errors, expect, launch, quitCleanly, scratchDir, test } from './helpers'

/** The main modifier is Command on a Mac and Ctrl elsewhere, and the page shows shortcuts as each platform writes them. */
const mac = process.platform === 'darwin'
const mod = mac ? 'Meta' : 'Control'
/** `Ctrl+Shift+Z` as the page shows it here: that, or ⌘⇧Z on a Mac. */
const shown = (text: string) => mac
  ? text.split('+').map((part) => ({ Ctrl: '⌘', Shift: '⇧', Alt: '⌥' } as Record<string, string>)[part] ?? part).join('')
  : text
const bodies = (page: Page) => page.getByRole('list', { name: 'Bodies', exact: true })
const history = (page: Page) => page.getByRole('list', { name: 'Model history' }).locator('li')
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' })
const canvas = (page: Page) => page.locator('canvas')

async function openControls(page: Page) {
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click()
  await settings(page).getByRole('radio', { name: 'Controls' }).click()
}
const shortcutRow = (page: Page, label: string) =>
  settings(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: `Change shortcut for ${label}`, exact: true }) })
const mouseRow = (page: Page, label: string) =>
  settings(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: `Change ${label}`, exact: true }) })
const change = (page: Page, label: string) => page.getByRole('button', { name: `Change shortcut for ${label}`, exact: true }).click()
const apply = async (page: Page) => {
  await settings(page).getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(settings(page)).toHaveCount(0)
}
const camera = async (page: Page) =>
  JSON.parse((await canvas(page).getAttribute('data-camera')) ?? '{}') as { position: number[]; target: number[] }
const distance = async (page: Page) => {
  const { position, target } = await camera(page)
  return Math.hypot(...position.map((value, i) => value - target[i]))
}
const grid = (page: Page) => canvas(page).getAttribute('data-grid')
/** The window point of an empty corner of the view. */
const corner = async (page: Page): Promise<[number, number]> => {
  const box = (await canvas(page).boundingBox())!
  return [box.x + 10, box.y + 10]
}
async function drag(page: Page, button: 'left' | 'right', modifiers: ('Alt' | 'Shift')[] = []) {
  const box = (await canvas(page).boundingBox())!
  const [x, y] = await corner(page)
  for (const key of modifiers) await page.keyboard.down(key)
  await page.mouse.move(x, y)
  await page.mouse.down({ button })
  // To the opposite corner: a box that takes in every part.
  await page.mouse.move(box.x + box.width - 10, box.y + box.height - 10, { steps: 8 })
  await page.mouse.up({ button })
  for (const key of modifiers) await page.keyboard.up(key)
}
const turned = async (page: Page, act: () => Promise<void>) => {
  const before = (await camera(page)).position
  await act()
  await page.waitForTimeout(300)
  const after = (await camera(page)).position
  return Math.hypot(...after.map((value, i) => value - before[i]))
}

test('a shortcut is changed, works on its new key and the old one stops; a clash is refused with its reason; reset puts it back', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(canvas(page)).toHaveAttribute('data-grid', 'shown')
  await openControls(page)

  // Search narrows the list to what matches, by name or by keys.
  const all = await page.getByRole('button', { name: /^Change shortcut for / }).count()
  expect(all).toBeGreaterThan(30)
  await settings(page).getByLabel('Search controls').fill('grid')
  await expect(page.getByRole('button', { name: 'Change shortcut for Grid', exact: true })).toBeVisible()
  expect(await page.getByRole('button', { name: /^Change shortcut for / }).count()).toBeLessThan(5)
  await settings(page).getByLabel('Search controls').fill(shown('Ctrl+Shift+Z'))
  await expect(page.getByRole('button', { name: 'Change shortcut for Redo', exact: true })).toBeVisible()
  await settings(page).getByLabel('Search controls').fill('')

  // Grid has none; give it G.
  await expect(shortcutRow(page, 'Grid')).toContainText('None')
  await change(page, 'Grid')
  await page.keyboard.press(mod)
  await page.keyboard.press('g')
  await expect(shortcutRow(page, 'Grid').locator('kbd')).toHaveText('G')

  // A clash is refused, with the command that has it; nothing changes until it is given.
  await change(page, 'Grid')
  await page.keyboard.press(`${mod}+z`)
  await expect(settings(page).getByRole('status')).toContainText(`${shown('Ctrl+Z')} is already Undo's`)
  await settings(page).getByRole('button', { name: 'Dismiss' }).click()
  await expect(shortcutRow(page, 'Grid').locator('kbd')).toHaveText('G')
  await expect(shortcutRow(page, 'Undo').locator('kbd')).toHaveText(shown('Ctrl+Z'))

  // The keys the window needs are reserved, and say so; Escape ends the recording without closing Settings.
  await change(page, 'Grid')
  await page.keyboard.press('Enter')
  await expect(settings(page).getByRole('status')).toContainText('Enter is used by the window')
  await page.keyboard.press('ArrowLeft')
  await expect(settings(page).getByRole('status')).toContainText('arrow keys')
  await page.keyboard.press('Escape')
  await expect(settings(page)).toBeVisible()
  await expect(shortcutRow(page, 'Grid').locator('kbd')).toHaveText('G')
  await expect(page.getByText('Press the keys for Grid')).toHaveCount(0)

  // Shifted digits are the key itself, not what a layout types on it.
  await change(page, 'Fit selection')
  await page.keyboard.press('Shift+1')
  await expect(shortcutRow(page, 'Fit selection').locator('kbd')).toHaveText(shown('Shift+1'))

  // Fit view moves from F to H.
  await change(page, 'Fit view')
  await page.keyboard.press('h')
  await expect(shortcutRow(page, 'Fit view').locator('kbd')).toHaveText('H')
  await apply(page)

  await page.keyboard.press('g')
  await expect(canvas(page)).toHaveAttribute('data-grid', 'hidden')
  await page.keyboard.press('g')
  await expect(canvas(page)).toHaveAttribute('data-grid', 'shown')
  const box = (await canvas(page).boundingBox())!
  const before = await distance(page)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100)
  await expect.poll(() => distance(page)).toBeLessThan(before * 0.9)
  const zoomed = await distance(page)
  await page.keyboard.press('f')
  await page.waitForTimeout(500)
  expect(await distance(page)).toBeCloseTo(zoomed, 1)
  await page.keyboard.press('h')
  await expect.poll(async () => (await distance(page)) / zoomed).toBeGreaterThan(1.05)

  // Reset one: Fit view is F again and H does nothing; reset all: Grid has none and G does nothing.
  await openControls(page)
  await expect(shortcutRow(page, 'Fit view').locator('kbd')).toHaveText('H')
  await page.getByRole('button', { name: 'Reset shortcut for Fit view', exact: true }).click()
  await expect(shortcutRow(page, 'Fit view').locator('kbd')).toHaveText('F')
  await settings(page).getByRole('button', { name: 'Reset all', exact: true }).click()
  await settings(page).getByRole('button', { name: /^Reset all \d+ to default$/ }).click()
  await expect(shortcutRow(page, 'Grid')).toContainText('None')
  await expect(shortcutRow(page, 'Fit selection')).toContainText('None')
  await apply(page)
  await page.keyboard.press('g')
  await page.waitForTimeout(300)
  await expect(canvas(page)).toHaveAttribute('data-grid', 'shown')
  await expect(errors(page)).toHaveCount(0)
})

test('shortcuts last across a restart, and stand down while typing in a field', { tag: '@viewport' }, async () => {
  const userData = scratchDir('scad-controls-')
  const first = await launch({ userData })
  await openControls(first.page)
  await change(first.page, 'Grid')
  await first.page.keyboard.press('g')
  await apply(first.page)
  await first.page.keyboard.press('g')
  await expect(canvas(first.page)).toHaveAttribute('data-grid', 'hidden')
  await quitCleanly(first.app)
  // Hidden, as it was left (that is kept across a restart too), and the new key still works.
  const { page } = await launch({ userData })
  await expect(canvas(page)).toHaveAttribute('data-grid', 'hidden')
  await page.keyboard.press('g')
  await expect(canvas(page)).toHaveAttribute('data-grid', 'shown')

  // In a text field the letter is typed, and the view's shortcut waits.
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  await page.keyboard.press('F2')
  const field = page.getByLabel('Rename Box')
  await expect(field).toBeFocused()
  await field.fill('')
  await page.keyboard.type('gg')
  await expect(field).toHaveValue('gg')
  await expect(canvas(page)).toHaveAttribute('data-grid', 'shown')
  await field.press('Escape')
  await expect(errors(page)).toHaveCount(0)
})

test('a mouse button is moved: orbit on the right button turns the view there and not on the left, and the box and menu still work', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await addBox(page, '50')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(400)
  // As it has been: a left drag turns the view, a right drag draws a box and chooses what it takes in.
  expect(await turned(page, () => drag(page, 'left'))).toBeGreaterThan(5)
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(400)
  expect(await turned(page, () => drag(page, 'right'))).toBeLessThan(0.01)
  const bar = page.getByRole('toolbar', { name: 'Selection tools' })
  await expect(bar.getByRole('button', { name: 'Subtract', exact: true })).toBeVisible()
  await page.mouse.click(...await corner(page))

  // Orbit to the right button: the right is Box select's, which is said, and given only if asked.
  await openControls(page)
  await expect(mouseRow(page, 'Orbit')).toContainText('Left button')
  await page.getByRole('button', { name: 'Change Orbit', exact: true }).click()
  const pad = page.getByRole('button', { name: 'Press the button for Orbit' })
  await pad.click({ button: 'right' })
  await expect(settings(page).getByRole('status')).toContainText("Right button is already Box select's, and two drags cannot share it")
  await settings(page).getByRole('button', { name: 'Give it to Orbit' }).click()
  await expect(mouseRow(page, 'Orbit').locator('kbd')).toHaveText(['Right button'])
  await expect(mouseRow(page, 'Box select')).toContainText('None')
  // Box select goes to Alt and the left button, which nothing else has.
  await page.getByRole('button', { name: 'Change Box select', exact: true }).click()
  await page.getByRole('button', { name: 'Press the button for Box select' }).click({ button: 'left', modifiers: ['Alt'] })
  await expect(mouseRow(page, 'Box select').locator('kbd')).toHaveText([shown('Alt+Left button')])
  // The extra buttons are for commands.
  await page.getByRole('button', { name: 'Change Pan', exact: true }).click()
  await page.getByRole('button', { name: 'Press the button for Pan' }).evaluate((el) => el.dispatchEvent(new PointerEvent('pointerdown', { button: 3, bubbles: true })))
  await expect(settings(page).getByRole('status')).toContainText('Back, Forward and the other extra buttons are for commands')
  await page.keyboard.press('Escape')
  await expect(settings(page)).toBeVisible()
  await apply(page)

  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(400)
  expect(await turned(page, () => drag(page, 'left'))).toBeLessThan(0.01)
  expect(await turned(page, () => drag(page, 'right'))).toBeGreaterThan(5)
  // Alt and the left button draws the box now, and chooses both parts.
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(400)
  await page.mouse.click(...await corner(page))
  await expect(bar).toHaveCount(0)
  expect(await turned(page, () => drag(page, 'left', ['Alt']))).toBeLessThan(0.01)
  await expect(bar.getByRole('button', { name: 'Subtract', exact: true })).toBeVisible()
  await page.mouse.click(...await corner(page))

  // A short right click still opens the menu, though the right button turns the view too.
  const [x, y] = await (async () => {
    const box = (await canvas(page).boundingBox())!
    return [box.x + box.width / 2, box.y + box.height / 2] as const
  })()
  await page.mouse.click(x, y, { button: 'right' })
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(errors(page)).toHaveCount(0)
})

test('a mouse button past the main three can run a command: Back is Undo', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await openControls(page)
  await change(page, 'Undo')
  // Playwright's mouse has no back button, so the press is sent as the browser would.
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { button: 3, bubbles: true })))
  await expect(shortcutRow(page, 'Undo').locator('kbd')).toHaveText('Back button')
  await change(page, 'Redo')
  await page.evaluate((onMac) => document.body.dispatchEvent(new PointerEvent('pointerdown', { button: 4, ctrlKey: !onMac, metaKey: onMac, bubbles: true })), mac)
  await expect(shortcutRow(page, 'Redo').locator('kbd')).toHaveText(shown('Ctrl+Forward button'))
  await apply(page)

  await addBox(page, '50')
  await expect(history(page)).toHaveText(['Box', 'Box2', 'Move'])
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { button: 3, bubbles: true })))
  await expect(history(page).filter({ hasText: 'Move' })).toHaveClass(/text-text-3/)
  // Ctrl and Forward redoes; Forward alone does not.
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { button: 4, bubbles: true })))
  await page.waitForTimeout(300)
  await expect(history(page).filter({ hasText: 'Move' })).toHaveClass(/text-text-3/)
  await page.evaluate((onMac) => document.body.dispatchEvent(new PointerEvent('pointerdown', { button: 4, ctrlKey: !onMac, metaKey: onMac, bubbles: true })), mac)
  await expect(history(page).filter({ hasText: 'Move' })).not.toHaveClass(/text-text-3/)
  await expect(errors(page)).toHaveCount(0)
})

test('controls are shared as a file: written with a version, and read back as untrusted, with what was left out said', { tag: '@viewport' }, async () => {
  const { app, page } = await launch()
  const folder = scratchDir('scad-controls-file-')
  const mine = path.join(folder, 'mine.json')
  await openControls(page)
  await change(page, 'Grid')
  await page.keyboard.press('g')
  await page.getByRole('button', { name: 'Change Pan', exact: true }).click()
  await page.getByRole('button', { name: 'Press the button for Pan' }).click({ button: 'middle', modifiers: ['Shift'] })
  await expect(settings(page).getByRole('status')).toContainText(`${shown('Shift+Middle button')} is already Orbit's`)
  await settings(page).getByRole('button', { name: 'Give it to Pan' }).click()
  await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ filePath, canceled: false }) }, mine)
  await settings(page).getByRole('button', { name: 'Export…' }).click()
  await expect(settings(page).getByRole('status')).toContainText('Saved mine.json')
  const written = JSON.parse(await readFile(mine, 'utf8'))
  expect(written).toMatchObject({ format: 'simplecad-controls', version: 1, shortcuts: { toggleGrid: 'G' }, mouse: { pan: ['Shift-Middle'], orbit: ['Left'] } })

  // Everything back to default, then the file back in.
  await settings(page).getByRole('button', { name: 'Reset all', exact: true }).click()
  await settings(page).getByRole('button', { name: /^Reset all \d+ to default$/ }).click()
  await expect(shortcutRow(page, 'Grid')).toContainText('None')
  const open = (file: string) => app.evaluate(({ dialog }, filePath) => { dialog.showOpenDialog = async () => ({ filePaths: [filePath], canceled: false }) }, file)
  await open(mine)
  await settings(page).getByRole('button', { name: 'Import…' }).click()
  await expect(settings(page).getByRole('status')).toContainText('Read mine.json.')
  await expect(shortcutRow(page, 'Grid').locator('kbd')).toHaveText('G')
  await expect(mouseRow(page, 'Pan').locator('kbd')).toHaveText([shown('Shift+Middle button')])

  // A file with some of it unusable gives the rest, and names what it left out.
  const mixed = path.join(folder, 'mixed.json')
  await writeFile(mixed, JSON.stringify({
    format: 'simplecad-controls', version: 1,
    shortcuts: { toggleWireframe: 'Alt-W', ghost: 'Q', fit: 'Escape' }, mouse: { zoom: ['Back'], select: 'Left' }
  }))
  await open(mixed)
  await settings(page).getByRole('button', { name: 'Import…' }).click()
  const status = settings(page).getByRole('status')
  await expect(status).toContainText('Read mixed.json. Left out:')
  await expect(status).toContainText('ghost')
  await expect(status).toContainText('fit')
  await expect(status).toContainText('zoom')
  await expect(shortcutRow(page, 'Wireframe').locator('kbd')).toHaveText(shown('Alt+W'))
  await expect(shortcutRow(page, 'Fit view').locator('kbd')).toHaveText('F')

  // Not a controls file, a newer one, and one far too large are each refused with the reason, and change nothing.
  for (const [name, text, said] of [
    ['other.json', JSON.stringify({ format: 'something else', version: 1 }), 'not a SimpleCAD controls file'],
    ['newer.json', JSON.stringify({ format: 'simplecad-controls', version: 7, shortcuts: {} }), 'newer SimpleCAD'],
    ['huge.json', JSON.stringify({ format: 'simplecad-controls', version: 1, shortcuts: {}, pad: 'x'.repeat(900_000) }), 'too large']
  ] as const) {
    const file = path.join(folder, name)
    await writeFile(file, text)
    await open(file)
    await settings(page).getByRole('button', { name: 'Import…' }).click()
    await expect(status).toContainText(said)
    await expect(shortcutRow(page, 'Wireframe').locator('kbd')).toHaveText(shown('Alt+W'))
  }
  await expect(errors(page)).toHaveCount(0)
})

test('turning and panning stay what they are bound to, though Shift, Ctrl and Command swap them in the camera controls', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  const box = (await canvas(page).boundingBox())!
  const middle: [number, number] = [box.x + box.width / 2, box.y + box.height / 2]
  /** Drags from the middle with `button` and the keys held; what changed: where the camera looks, and where it is. */
  const dragged = async (button: 'left' | 'middle', keys: string[] = []) => {
    await page.getByRole('button', { name: 'Fit view' }).click()
    await page.waitForTimeout(400)
    const before = await camera(page)
    for (const key of keys) await page.keyboard.down(key)
    await page.mouse.move(...middle)
    await page.mouse.down({ button })
    await page.mouse.move(middle[0] + 80, middle[1] + 50, { steps: 8 })
    await page.mouse.up({ button })
    for (const key of keys) await page.keyboard.up(key)
    await page.waitForTimeout(300)
    const after = await camera(page)
    const by = (a: number[], b: number[]) => Math.hypot(...a.map((value, i) => value - b[i]))
    return { looked: by(after.target, before.target), moved: by(after.position, before.position) }
  }
  const turns = (change: { looked: number; moved: number }) => change.looked < 0.01 && change.moved > 5
  const pans = (change: { looked: number; moved: number }) => change.looked > 1
  // As it has been: the left button turns, Shift or Ctrl with it pans, the middle pans, Shift with it turns.
  expect(turns(await dragged('left'))).toBe(true)
  expect(pans(await dragged('left', ['Shift']))).toBe(true)
  expect(pans(await dragged('left', [mod]))).toBe(true)
  expect(pans(await dragged('middle'))).toBe(true)
  expect(turns(await dragged('middle', ['Shift']))).toBe(true)

  // Turning given to Shift and the left button, and panning to the left alone: each does what it says, not what
  // the camera controls would do with the modifier.
  await openControls(page)
  await page.getByRole('button', { name: 'Change Orbit', exact: true }).click()
  await page.getByRole('button', { name: 'Press the button for Orbit' }).click({ button: 'left', modifiers: ['Shift'] })
  await settings(page).getByRole('button', { name: 'Give it to Orbit' }).click()
  await page.getByRole('button', { name: 'Change Pan', exact: true }).click()
  // Orbit gave up the left button when it took Shift and left, so Pan takes it with nothing to say.
  await page.getByRole('button', { name: 'Press the button for Pan' }).click({ button: 'left' })
  await expect(mouseRow(page, 'Orbit').locator('kbd')).toHaveText([shown('Shift+Left button')])
  await expect(mouseRow(page, 'Pan').locator('kbd')).toHaveText(['Left button'])
  await apply(page)
  expect(pans(await dragged('left'))).toBe(true)
  expect(turns(await dragged('left', ['Shift']))).toBe(true)
  // Neither is bound to the middle button now.
  const idle = await dragged('middle')
  expect(idle.looked + idle.moved).toBeLessThan(0.01)
  await expect(errors(page)).toHaveCount(0)
})

test('a key that types is not taken while typing: Command search on "/" opens from the view and lets "/" be typed in a field', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await openControls(page)
  await change(page, 'Command search')
  await page.keyboard.press('/')
  await expect(shortcutRow(page, 'Command search').locator('kbd')).toHaveText('/')
  await apply(page)
  const search = page.getByRole('dialog', { name: 'Command search' })

  // In the view it opens; in its own field "/" is typed, and nothing closes.
  await page.keyboard.press('/')
  await expect(search).toBeVisible()
  await search.getByLabel('Search commands').press('/')
  await expect(search.getByLabel('Search commands')).toHaveValue('/')
  await expect(search).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(search).toHaveCount(0)

  // In the rename field it is a character.
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  await page.keyboard.press('F2')
  const field = page.getByLabel('Rename Box')
  await expect(field).toBeFocused()
  await field.fill('')
  await page.keyboard.type('a/b')
  await expect(field).toHaveValue('a/b')
  await expect(search).toHaveCount(0)
  await field.press('Escape')

  // The same in Settings' own search box, and a key with Ctrl still works there (Save is Ctrl+S).
  await openControls(page)
  await settings(page).getByLabel('Search controls').press('/')
  await expect(settings(page).getByLabel('Search controls')).toHaveValue('/')
  await expect(search).toHaveCount(0)
  await expect(errors(page)).toHaveCount(0)
})

test('X-ray, Wireframe and Hide or show parts each run, and run back', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  const mode = (name: string) => page.getByRole('radiogroup', { name: 'View all parts' }).getByRole('radio', { name })
  await expect(mode('As set')).toHaveAttribute('aria-checked', 'true')
  await command(page, 'X-ray')
  await expect(mode('X-ray')).toHaveAttribute('aria-checked', 'true')
  await command(page, 'X-ray')
  await expect(mode('As set')).toHaveAttribute('aria-checked', 'true')
  await command(page, 'Wireframe')
  await expect(mode('Wire')).toHaveAttribute('aria-checked', 'true')
  await command(page, 'X-ray')
  await expect(mode('X-ray')).toHaveAttribute('aria-checked', 'true')
  await command(page, 'X-ray')
  await expect(mode('As set')).toHaveAttribute('aria-checked', 'true')

  // Hides the chosen part; the hidden part can be chosen again, and the same command shows it.
  await expect(page.getByRole('button', { name: 'Hide Box', exact: true })).toBeVisible()
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  await command(page, 'Hide or show parts')
  await expect(page.getByRole('button', { name: 'Show Box', exact: true })).toBeVisible()
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  await command(page, 'Hide or show parts')
  await expect(page.getByRole('button', { name: 'Hide Box', exact: true })).toBeVisible()
  await expect(errors(page)).toHaveCount(0)
})

test('zoom by dragging works in perspective and in the parallel view, where it narrows the view and leaves the camera', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await openControls(page)
  await page.getByRole('button', { name: 'Change Zoom by dragging', exact: true }).click()
  await page.getByRole('button', { name: 'Press the button for Zoom by dragging' }).click({ button: 'left', modifiers: ['Alt'] })
  await expect(mouseRow(page, 'Zoom by dragging').locator('kbd')).toHaveText([shown('Alt+Left button')])
  await apply(page)
  const box = (await canvas(page).boundingBox())!
  const middle: [number, number] = [box.x + box.width / 2, box.y + box.height / 2]
  // The camera controls' zoom drag is slow (about 3% for 120 px): eight drags.
  const zoomUp = async () => {
    await page.keyboard.down('Alt')
    for (let i = 0; i < 8; i++) {
      await page.mouse.move(...middle)
      await page.mouse.down()
      await page.mouse.move(middle[0], middle[1] - 120, { steps: 8 })
      await page.mouse.up()
    }
    await page.keyboard.up('Alt')
    await page.waitForTimeout(300)
  }
  const fov = async () => Number(await canvas(page).getAttribute('data-fov'))
  const start = await distance(page)
  await zoomUp()
  expect(await distance(page)).toBeLessThan(start * 0.9)

  await page.getByRole('button', { name: 'Views', exact: true }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Parallel view' }).click()
  await expect(canvas(page)).toHaveAttribute('data-projection', 'parallel')
  await page.getByRole('button', { name: 'Fit view' }).click()
  await page.waitForTimeout(400)
  const [width, far] = [await fov(), await distance(page)]
  await zoomUp()
  expect(await fov()).toBeLessThan(width * 0.7)
  expect(Math.abs((await distance(page)) - far) / far).toBeLessThan(0.001)
  await expect(errors(page)).toHaveCount(0)
})
