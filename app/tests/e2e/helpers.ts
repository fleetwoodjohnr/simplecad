import { inflateRawSync } from 'node:zlib'
import { _electron as electron, expect, test as base, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const open = new Set<ElectronApplication>()
/** The profile and recovery folders launch made, removed after the test: each launch's Chromium profile is several
 * MB, and a few hundred runs fill a tmpfs /tmp. */
const scratch = new Set<string>()
export const scratchDir = (prefix: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  scratch.add(dir)
  return dir
}

/** After every test, an app it left running is closed (killed if that hangs), as in the rest of the suite. */
export const test = base.extend<{ cleanup: void }>({
  cleanup: [
    async ({}, use) => {
      await use()
      for (const a of open) {
        let child: ReturnType<ElectronApplication['process']> | undefined
        try {
          child = a.process()
        } catch {
          /* a test that quit the app itself */
        }
        const exited = !child || child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : once(child, 'exit').then(() => {})
        // What a test copied is left behind on Windows and macOS when the app exits, for the next test to paste.
        await Promise.race([a.evaluate(({ app, clipboard }) => { clipboard.clear(); app.exit(0) }).catch(() => {}), new Promise((r) => setTimeout(r, 5000))])
        try {
          if (child?.exitCode === null) child.kill('SIGKILL')
        } catch {
          /* already gone */
        }
        // A closing Chromium still writes to its profile: remove the folders only once it is gone.
        await Promise.race([exited, delay(5000)])
      }
      open.clear()
      for (const dir of scratch) {
        try {
          // SCAD_KEEP_SAVES=folder keeps the projects a test saved, to open them in another version.
          const keep = process.env.SCAD_KEEP_SAVES
          if (keep) for (const name of readdirSync(dir).filter((file) => file.endsWith('.scad3'))) copyFileSync(path.join(dir, name), path.join(keep, name))
          rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
        } catch {
          /* a stray writer still holds it: tmp's own cleanup gets it */
        }
      }
      scratch.clear()
    },
    { auto: true }
  ]
})
export { expect } from '@playwright/test'

export interface Launched {
  app: ElectronApplication
  page: Page
}

/** Quit through the app's lifecycle and wait for the OS process, which can exit
 * before Electron's debug connection reports that the browser context closed. */
export async function quitCleanly(application: ElectronApplication) {
  const child = application.process()
  const timeout = new AbortController()
  try {
    const [code] = await Promise.race([
      Promise.all([
        once(child, 'exit', { signal: timeout.signal }),
        application.evaluate(({ app }) => { setImmediate(() => app.quit()) }).catch((error: Error) => {
          if (!error.message.includes('has been closed')) throw error
        })
      ]).then(([exit]) => exit),
      delay(12000, undefined, { signal: timeout.signal }).then(() => {
        throw new Error('SimpleCAD did not exit after Quit.')
      })
    ])
    if (code !== 0) throw new Error(`SimpleCAD exited with code ${code}.`)
    open.delete(application)
  } finally {
    timeout.abort()
  }
}

/** Makes a 40 × 30 × 20 box, as a user would, in an empty project. */
export async function addFirstBox(page: Page) {
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await shape.getByRole('button', { name: 'Create' }).click()
  await expect(shape).toBeHidden()
  await expect(page.getByTestId('engine-status')).toContainText('24000 mm³')
}

/** New projects start with the 40 × 30 × 20 box most tests are written on; `empty` starts them as users get them. */
export async function launch(opts: { env?: Record<string, string>; args?: string[]; userData?: string; empty?: boolean } = {}): Promise<Launched> {
  const userData = opts.userData ?? scratchDir('scad-profile-')
  // SCAD_PACKAGED=path/to/binary runs the specs against an electron-builder output instead of the dev build.
  const packaged = process.env.SCAD_PACKAGED
  const args = opts.args ?? []
  const app = await electron.launch({
    ...(packaged ? { executablePath: packaged, args } : { args: ['.', ...args] }),
    // Never the user's own recovery folder, which SimpleCAD 0.4 shares.
    // SCAD_WINDOW=1024x700 runs as on the Windows and macOS runners, whose small screens shrink the window.
    env: { ...process.env, ...(process.env.SCAD_WINDOW ? { SIMPLECAD_WINDOW: process.env.SCAD_WINDOW } : {}), SIMPLECAD_TIMING: '1', SIMPLECAD_UPDATE_CHECK: '0', SIMPLECAD_STARTER_BOX: opts.empty ? '0' : '1', SIMPLECAD_RECOVERY_DIR: scratchDir('scad-recovery-'), SIMPLECAD_LEGACY_SETTINGS: path.join(userData, 'legacy-settings.json'), SIMPLECAD_PRINTER_PROFILE: path.join(userData, 'printer-profile.json'), ...opts.env, SIMPLECAD_USER_DATA: userData }
  })
  if (process.env.SCAD_DEBUG) {
    app.process().stdout?.on('data', (d) => process.stdout.write(`main: ${d}`))
    app.process().stderr?.on('data', (d) => process.stdout.write(`main! ${d}`))
  } else {
    // Start-up and save stages, so a slow runner shows where its time went.
    const launched = Date.now()
    app.process().stderr?.on('data', (d) => {
      for (const line of String(d).split('\n')) if (line.startsWith('[timing]')) console.log(`${line} (test +${Date.now() - launched} ms)`)
    })
  }
  open.add(app)
  const page = await app.firstWindow()
  // SCAD_TEST_SIMULATE_NO_WEBGL=1 runs as on CI's Intel macOS VM, where no WebGL context can be created; there the
  // workflow leaves out the @viewport tests. (Its reload costs the launcher's one-time project hand-off.)
  if (process.env.SCAD_TEST_SIMULATE_NO_WEBGL === '1') {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
        return /^webgl/.test(type) ? null : Reflect.apply(getContext, this, [type, options])
      } as typeof getContext
    })
    await page.reload()
  }
  // A CSP violation or an uncaught error in the page fails the test, as in the rest of the suite.
  page.on('pageerror', (e) => {
    throw e
  })
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy/.test(m.text())) throw new Error(m.text())
  })
  // firstWindow resolves before the geometry worker has delivered the initial model.
  // Use the same startup condition and budget as the suite's warm-up launch.
  await page.getByTestId('engine-status').filter({ hasText: 'Engine ready' }).waitFor({ timeout: 60_000 })
  return { app, page }
}

/** The window points the viewport publishes on edges while picking them, those well inside the canvas, once they
 * and the canvas have settled: a panel opening resizes the canvas and moves every edge. */
export async function edgePoints(page: Page): Promise<[number, number][]> {
  const canvas = page.locator('canvas')
  const read = async () => {
    const box = (await canvas.boundingBox())!
    const anchors = JSON.parse((await canvas.getAttribute('data-edge-anchors')) ?? '[]') as ([number, number] | null)[]
    return anchors.filter((p): p is [number, number] => !!p && p[0] > box.x + 20 && p[0] < box.x + box.width - 20 &&
      p[1] > box.y + 20 && p[1] < box.y + box.height - 20)
  }
  let last = ''
  await expect.poll(async () => {
    const points = JSON.stringify(await read())
    const settled = points !== '[]' && points === last
    last = points
    return settled
  }, { intervals: [150] }).toBe(true)
  return JSON.parse(last)
}

/** Alerts but the 3D view's own startup error: what a step reports going wrong, also where no WebGL can start. */
export const errors = (page: Page) => page.getByRole('alert').filter({ hasNotText: 'Unable to initialize the 3D view' })

/** A handle's centre once the view has placed it (on its next frame; hidden until then) and it has stopped moving. */
export async function handleAt(handle: Locator): Promise<[number, number]> {
  await expect(handle).toBeVisible()
  let last = ''
  await expect.poll(async () => {
    const now = JSON.stringify(await handle.boundingBox())
    const same = now === last
    last = now
    return same
  }, { intervals: [100] }).toBe(true)
  const box = JSON.parse(last) as { x: number; y: number; width: number; height: number }
  return [box.x + box.width / 2, box.y + box.height / 2]
}

/** Each part's exact box in the model as it stands, by index: [x0, y0, z0, x1, y1, z1]. Asked while a change is still
 * landing, the engine answers "The model changed" (every CI runner hit this after a typed move): it asks again. */
export async function extents(page: Page, bodies: number[]): Promise<(number[] | null)[]> {
  for (let tries = 0; ; tries++) {
    try {
      return await page.evaluate((list) => (window as unknown as { simplecadDrill: { extentsNow(list: number[]): Promise<(number[] | null)[]> } })
        .simplecadDrill.extentsNow(list), bodies)
    } catch (failure) {
      if (tries >= 20 || !String(failure).includes('The model changed')) throw failure
      await page.waitForTimeout(100)
    }
  }
}

/** Clears the selection, as the status bar's ⋯ menu does. */
export async function clearSelection(page: Page) {
  await page.getByRole('button', { name: 'More actions' }).click()
  const clear = page.getByRole('menuitem', { name: 'Clear selection' })
  if (await clear.isEnabled()) await clear.click()
  else await page.keyboard.press('Escape')
}

/** With Stack open: where to put the parts, chosen from the keyboard's face list. */
export async function stackOnto(page: Page, face: string | RegExp) {
  const faces = page.getByLabel('Planar face')
  await faces.focus()
  await faces.selectOption({ label: (await faces.locator('option', { hasText: face }).first().innerText()).trim() })
  await faces.blur()
}

/** Opens a tool through command search, as 0.6.0's short ribbon leaves most of them (S, or the search button). */
export async function command(page: Page, label: string) {
  await page.getByRole('button', { name: 'Command search' }).click()
  const search = page.getByRole('dialog', { name: 'Command search' })
  await search.getByLabel('Search commands').fill(label)
  await search.getByRole('button', { name: label, exact: true }).click()
  // A dialog that stays open once was seen on a CI Mac and not explained: if it does again, say what it held.
  await expect(search).toHaveCount(0).catch(async (error) => {
    const held = await search.evaluate((dialog) => JSON.stringify({
      query: dialog.querySelector('input')?.value,
      results: [...dialog.querySelectorAll('li button')].map((b) => `${b.textContent}${(b as HTMLButtonElement).disabled ? ' (dimmed)' : ''}`),
      focus: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
    })).catch(() => 'it had gone')
    throw new Error(`Command search stayed open after choosing "${label}": ${held}\n${String(error)}`)
  })
}

/** The middle of the starter box's rim at its +X side, once it is shelled with 2 mm walls, and how wide it looks. */
export async function rimAt(page: Page): Promise<{ point: [number, number]; width: number }> {
  let sides: number[][] = []
  await expect.poll(async () => {
    const edges = JSON.parse((await page.locator('canvas').getAttribute('data-edge-anchors')) ?? '[]') as (number[] | null)[]
    const now = [40, 38].flatMap((x) => edges.filter((edge) => edge?.slice(2).join() === `${x},15,20`) as number[][])
    const still = now.length === 2 && now.join() === sides.join()
    sides = now
    return still
  }, { intervals: [150] }).toBe(true)
  const [outer, inner] = sides
  return { point: [(outer[0] + inner[0]) / 2, (outer[1] + inner[1]) / 2], width: Math.hypot(outer[0] - inner[0], outer[1] - inner[1]) }
}

/** Where part `index` shows in the window: the view publishes a point on each part's top face on small models. */
export async function partAt(page: Page, index: number): Promise<[number, number]> {
  const canvas = page.locator('canvas')
  await expect(canvas).toHaveAttribute('data-body-anchors', new RegExp(`"${index}"`))
  // Once the view has settled (it frames a model as it arrives): the same point twice, 150 ms apart, and inside the
  // view. On CI a point was seen published far off the view (1921, -866 in a 1056 x 798 view) for seconds; a hover
  // move has the view drawn, and so published, again.
  const view = (await canvas.boundingBox())!
  let last = ''
  let nudge = 0
  await expect.poll(async () => {
    const now = (await canvas.getAttribute('data-body-anchors')) ?? ''
    const point = now ? (JSON.parse(now) as Record<string, [number, number]>)[index] : undefined
    const inside = !!point && point[0] >= view.x && point[0] <= view.x + view.width && point[1] >= view.y && point[1] <= view.y + view.height
    const same = inside && now === last
    last = now
    if (!inside) await page.mouse.move(view.x + view.width / 2 + (nudge++ % 2) * 30, view.y + view.height / 2)
    return same
  }, { intervals: [150], timeout: 15_000 }).toBe(true)
  // Beside the face's pull handle, which sits on the published point once the face is chosen.
  const [x, y] = JSON.parse(last)[index] as [number, number]
  return [x + 20, y]
}

/** Saves the project as `name` in a scratch folder, and says where. */
export async function saveAs(app: ElectronApplication, page: Page, name: string) {
  const target = path.join(scratchDir('simplecad-saves-'), name)
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
  }, target)
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Save As/ }).click()
  await expect(page.getByText(name, { exact: true })).toBeVisible()
  return target
}

/** A 20 × 20 × 10 box beside the first, `x` mm along, made with the Shape and Move tools. */
export async function addBox(page: Page, x: string) {
  await page.getByRole('toolbar', { name: 'Modeling tools' }).getByRole('button', { name: 'Shape', exact: true }).click()
  const shape = page.getByRole('form', { name: 'Create shape' })
  await pickShape(shape, 'box')
  for (const [label, value] of [['Width', '20'], ['Depth', '20'], ['Height', '10']]) await shape.getByLabel(label).fill(value)
  await shape.getByRole('button', { name: 'Create', exact: true }).click()
  await command(page, 'Move')
  const move = page.getByRole('form', { name: 'Move', exact: true })
  await move.getByLabel('Body').selectOption({ index: (await move.getByLabel('Body').locator('option').count()) - 1 })
  await move.getByLabel('X (mm)').fill(x)
  await move.getByRole('button', { name: 'Apply' }).click()
  // The move done first: on a slow machine, an Escape or a click while it runs does something else.
  await expect(move).toHaveCount(0)
  await page.keyboard.press('Escape')
}

/** Opens a tool panel's More… settings, where 0.6.0's short panels keep the less used ones. */
export async function more(form: import('@playwright/test').Locator) {
  const folded = form.locator('details:not([open]) > summary')
  while (await folded.count()) await folded.first().click()
}

/** A command's button in command search, to check it is offered (enabled or not); Escape closes search after. */
export async function searchCommand(page: Page, label: string) {
  await page.getByRole('button', { name: 'Command search' }).click()
  const search = page.getByRole('dialog', { name: 'Command search' })
  await search.getByLabel('Search commands').fill(label)
  return search.getByRole('button', { name: label, exact: true })
}

/** Chooses a shape in the Create shape panel by its kind, as the engine names it (box, vent_plate…). */
export async function pickShape(form: import('@playwright/test').Locator, kind: string) {
  const tile = form.getByRole('radiogroup', { name: 'Shape type' }).locator(`[data-kind="${kind}"]`)
  await tile.click()
  await expect(tile).toHaveAttribute('aria-checked', 'true')
}

/** How the whole project is drawn: the toolbar's switch, or in a narrow window (CI's), the same choices in the Views menu. */
export function viewAll(page: Page) {
  const group = page.getByRole('radiogroup', { name: 'View all parts' })
  const views = page.getByRole('button', { name: 'Views', exact: true })
  const inMenu = async <T>(name: string, run: (item: import('@playwright/test').Locator) => Promise<T>) => {
    await views.click()
    const result = await run(page.getByRole('menu', { name: 'Views' }).getByRole('menuitemcheckbox', { name, exact: true }))
    if (await page.getByRole('menu', { name: 'Views' }).isVisible()) await views.click()
    return result
  }
  return {
    choose: async (name: string) => (await group.isVisible())
      ? group.getByRole('radio', { name, exact: true }).click()
      : inMenu(name, (item) => item.click()),
    expectChosen: async (name: string) => expect.poll(async () => (await group.isVisible())
      ? group.getByRole('radio', { name, exact: true }).getAttribute('aria-checked')
      : inMenu(name, (item) => item.getAttribute('aria-checked'))).toBe('true')
  }
}

/** A hole's or joint's distance field ("from left"). Only the chosen one's numbers show, so it is chosen first. */
export async function distanceField(positions: Locator, name: string, n: number, words = 'from left'): Promise<Locator> {
  const pick = positions.getByRole('button', { name: `${name} ${n}`, exact: true })
  if (await pick.count()) await pick.click()
  return positions.getByLabel(`${name} ${n} ${words} (mm)`)
}
/** Both its distances, typed. */
export async function placeSpot(positions: Locator, name: string, n: number, left: string, bottom: string) {
  for (const [words, value] of [['from left', left], ['from bottom', bottom]]) {
    const field = await distanceField(positions, name, n, words)
    await field.fill(value)
    await field.press('Enter')
    await expect(field).toHaveValue(value)
  }
}

/** One file of a zip written with its sizes in the local header, as the 3MF is. */
export function zipEntry(zip: Buffer, name: string): string {
  for (let at = zip.indexOf('PK\x03\x04'); at >= 0; at = zip.indexOf('PK\x03\x04', at + 4)) {
    const [method, compressed, length, extra] = [zip.readUInt16LE(at + 8), zip.readUInt32LE(at + 18), zip.readUInt16LE(at + 26), zip.readUInt16LE(at + 28)]
    if (zip.toString('utf8', at + 30, at + 30 + length) !== name) continue
    const data = zip.subarray(at + 30 + length + extra, at + 30 + length + extra + compressed)
    return (method === 8 ? inflateRawSync(data) : data).toString('utf8')
  }
  throw new Error(`${name} is not in the file`)
}
