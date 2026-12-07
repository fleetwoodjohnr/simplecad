// Part colours and opacity (brief §16): chosen in the Colour panel, shown before they are applied, kept through Undo, Redo and
// an engine restart, set for several parts at once, and never lost to the chosen part's own highlight.
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { addBox, command, errors, expect, launch, test } from './helpers'

const status = (page: Page) => page.getByTestId('engine-status')
const bodies = (page: Page) => page.getByRole('list', { name: 'Bodies', exact: true })
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selection tools' })
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Modeling tools' })
/** The solid parts drawn with a look of their own: each look and the parts that have it. */
const looks = async (page: Page) => JSON.parse((await page.locator('canvas').getAttribute('data-looks')) ?? '[]') as [string, number[]][]
const selection = async (page: Page) => JSON.parse((await page.locator('canvas').getAttribute('data-selection')) ?? '[]') as string[]

async function colourBox() {
  const launched = await launch()
  const { page } = launched
  await expect(status(page)).toContainText('24000 mm³')
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  await bar(page).getByRole('button', { name: 'Colour', exact: true }).click()
  return { ...launched, panel: page.getByRole('form', { name: 'Colour' }) }
}

test('a part takes a colour and an opacity, shown before they are applied, and keeps them through Undo, Redo and a restart', { tag: '@viewport' }, async () => {
  const { page, panel } = await colourBox()
  await panel.getByRole('button', { name: 'Use Red' }).click()
  await panel.getByLabel('Opacity (%)').fill('60')
  // In the view already, and nothing recorded until Apply.
  await expect.poll(() => looks(page)).toEqual([['#e5484d|0.6', [0]]])
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect(panel).toHaveCount(0)
  await expect.poll(() => looks(page)).toEqual([['#e5484d|0.6', [0]]])
  await expect(status(page)).toContainText('24000 mm³')

  await tools(page).page().getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => looks(page)).toEqual([])
  await tools(page).page().getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Redo', exact: true }).click()
  await expect.poll(() => looks(page)).toEqual([['#e5484d|0.6', [0]]])

  // The engine restarts and replays what was done.
  await page.evaluate(() =>
    (window as unknown as { simplecadDrill: { crashEngine(): Promise<unknown> } }).simplecadDrill.crashEngine().catch(() => {}))
  await expect(status(page)).toContainText('24000 mm³', { timeout: 30_000 })
  await expect.poll(() => looks(page), { timeout: 30_000 }).toEqual([['#e5484d|0.6', [0]]])

  // Back to the default look: one choice, and Undo takes that back too.
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  await bar(page).getByRole('button', { name: 'Colour', exact: true }).click()
  await panel.getByRole('button', { name: 'Reset to default' }).click()
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect.poll(() => looks(page)).toEqual([])
  await expect(errors(page)).toHaveCount(0)
})

test('a colour is chosen by hex, by red, green and blue, or from the colours used lately; a part drawn as X-ray keeps its X-ray', { tag: '@viewport' }, async () => {
  const { page, panel } = await colourBox()
  await panel.getByLabel('Hex colour').fill('#ff8800')
  await expect.poll(() => looks(page)).toEqual([['#ff8800|1', [0]]])
  await panel.getByLabel('Red', { exact: true }).fill('0')
  await expect(panel.getByLabel('Hex colour')).toHaveValue('#008800')
  await expect.poll(() => looks(page)).toEqual([['#008800|1', [0]]])
  // Not a colour: it isn't taken.
  await panel.getByLabel('Hex colour').fill('#12')
  await expect.poll(() => looks(page)).toEqual([['#008800|1', [0]]])
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect(panel).toHaveCount(0)

  // Used lately, offered again; another part takes it.
  await addBox(page, '60')
  await bodies(page).getByRole('button', { name: 'Box2', exact: true }).click()
  await bar(page).getByRole('button', { name: 'Colour', exact: true }).click()
  await panel.getByRole('button', { name: 'Recent colour #008800' }).click()
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect(panel).toHaveCount(0)
  await expect.poll(() => looks(page)).toEqual([['#008800|1', [0, 1]]])

  // Seen through, a part keeps its colour for when it is solid again, and shows as X-ray meanwhile.
  await bodies(page).getByRole('button', { name: 'Box2', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Show as X-ray' }).click()
  await expect.poll(() => looks(page)).toEqual([['#008800|1', [0]]])
  await expect(errors(page)).toHaveCount(0)
})

test('several chosen parts are coloured together, and a chosen part stays marked on any colour, amber included', { tag: '@viewport' }, async () => {
  const { page } = await launch()
  await expect(status(page)).toContainText('24000 mm³')
  await addBox(page, '60')
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  await bodies(page).getByRole('button', { name: 'Box2', exact: true }).click({ modifiers: ['ControlOrMeta'] })
  // With two parts chosen it is behind the bar's ⋯; command search finds it either way.
  await command(page, 'Colour')
  const panel = page.getByRole('form', { name: 'Colour' })
  await expect(panel).toContainText('Colour of 2 parts')
  await panel.getByRole('button', { name: 'Use Amber' }).click()
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect(panel).toHaveCount(0)
  await expect.poll(() => looks(page)).toEqual([['#e8a33a|1', [0, 1]]])
  // Chosen again, amber as they are: the mark is not amber, or it could not be seen.
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  await expect.poll(async () => (await selection(page))[0]).not.toBe('e8a33a')
  await expect.poll(async () => (await selection(page))[0]).toBe('3b82f6')
  // On the default grey it is amber again.
  await bar(page).getByRole('button', { name: 'Colour', exact: true }).click()
  await panel.getByRole('button', { name: 'Reset to default' }).click()
  await panel.getByRole('button', { name: 'Apply' }).click()
  await bodies(page).getByRole('button', { name: 'Box', exact: true }).click()
  await expect.poll(async () => (await selection(page))[0]).toBe('e8a33a')
  await expect(errors(page)).toHaveCount(0)
})

/** One file of a zip written with its sizes in the local header, as the 3MF is. */
function zipEntry(zip: Buffer, name: string): string {
  for (let at = zip.indexOf('PK\x03\x04'); at >= 0; at = zip.indexOf('PK\x03\x04', at + 4)) {
    const [method, compressed, length, extra] = [zip.readUInt16LE(at + 8), zip.readUInt32LE(at + 18), zip.readUInt16LE(at + 26), zip.readUInt16LE(at + 28)]
    if (zip.toString('utf8', at + 30, at + 30 + length) !== name) continue
    const data = zip.subarray(at + 30 + length + extra, at + 30 + length + extra + compressed)
    return (method === 8 ? inflateRawSync(data) : data).toString('utf8')
  }
  throw new Error(`${name} is not in the file`)
}

test('a 3MF export carries each part\'s colour and opacity', { tag: '@viewport' }, async () => {
  const { app, page, panel } = await colourBox()
  await panel.getByRole('button', { name: 'Use Red' }).click()
  await panel.getByLabel('Opacity (%)').fill('50')
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect(panel).toHaveCount(0)
  const scratch = await mkdtemp(path.join(os.tmpdir(), 'simplecad-colour-export-'))
  try {
    const target = path.join(scratch, 'Coloured.3mf')
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ filePath, canceled: false }) }, target)
    await page.getByRole('button', { name: 'File', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Export 3MF' }).click()
    await expect.poll(async () => (await readFile(target).catch(() => Buffer.alloc(0))).length).toBeGreaterThan(0)
    const model = zipEntry(await readFile(target), '3D/3dmodel.model')
    expect(model).toContain('displaycolor="#E5484D80"')
    expect(model).toMatch(/<object id="1" [^>]*pid="2" pindex="0"/)
    expect(model).toMatch(/<basematerials id="2">/)
    // An uncoloured part, after this one, has no material of its own.
    const other = path.join(scratch, 'Plain.stl')
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ filePath, canceled: false }) }, other)
    await page.getByRole('button', { name: 'File', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Export STL' }).click()
    await expect.poll(async () => (await readFile(other).catch(() => Buffer.alloc(0))).length).toBe(84 + 12 * 50)
    await expect(errors(page)).toHaveCount(0)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
})

