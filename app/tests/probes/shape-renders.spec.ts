// Probe, not part of the suite: renders each shape the Shape panel offers, as the app draws it, for the panel's pictures.
// Run from app/ after a build. Without WAYLAND_DISPLAY unset, Electron draws on the Wayland desktop even under xvfb-run:
//   env -u WAYLAND_DISPLAY XDG_SESSION_TYPE=x11 GDK_BACKEND=x11 xvfb-run -a -s "-screen 0 1600x1000x24" \
//     npx playwright test --config tests/probes/shape-renders.config.mts
// It writes src/renderer/assets/shapes/<kind>.png (transparent, 192 × 192, shown at 56 px); rebuild to ship them.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { command, expect, launch, pickShape, test } from '../e2e/helpers'

const out = path.resolve(__dirname, '../../src/renderer/assets/shapes')
const undone = /text-text-3/

test('render every shape', async () => {
  test.setTimeout(600_000)
  mkdirSync(out, { recursive: true })
  const { page } = await launch({ empty: true, env: { SIMPLECAD_WINDOW: '900x800' } })
  await expect(page.getByTestId('engine-status')).toHaveText(/Engine ready/)
  const toolbar = page.getByRole('toolbar', { name: 'Modeling tools' })
  const steps = page.getByRole('list', { name: 'Model history' }).locator('li')
  const canvas = page.locator('canvas')
  await command(page, 'Grid')
  await toolbar.getByRole('button', { name: 'Shape', exact: true }).click()
  const kinds = await page.getByRole('radiogroup', { name: 'Shape type' }).locator('[data-kind]')
    .evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute('data-kind')!))
  await page.keyboard.press('Escape')
  // SHAPES=kind,kind renders only those (new shapes), leaving the other pictures as they are.
  const only = process.env.SHAPES?.split(',')
  for (const kind of kinds.filter((each) => !only || only.includes(each))) {
    await toolbar.getByRole('button', { name: 'Shape', exact: true }).click()
    const form = page.getByRole('form', { name: 'Create shape' })
    await pickShape(form, kind)
    await form.getByRole('button', { name: 'Create', exact: true }).click()
    // Undone steps stay listed, greyed: the new one replaces them.
    await expect(steps).toHaveCount(1)
    await expect(steps.first()).not.toHaveClass(undone)
    await expect(form).toHaveCount(0)
    await page.keyboard.press('Escape')
    await command(page, 'Isometric view')
    await command(page, 'Fit view')
    await expect(canvas).toHaveAttribute('aria-busy', 'false')
    // The software GL context on Xvfb can start lost and come back a moment later: let it redraw.
    await page.waitForTimeout(2500)
    // Only the drawing: what is behind the canvas, the window's own background and the panels' shadows, are left out.
    const hidden = await page.addStyleTag({ content: 'html, body, body * { background: transparent !important; box-shadow: none !important; }' })
    const raw = path.join(out, `${kind}.raw.png`)
    await canvas.screenshot({ path: raw, omitBackground: true })
    await hidden.evaluate((style) => (style as Element).remove())
    execFileSync('magick', [raw, '-trim', '+repage', '-resize', '176x176', '-background', 'none', '-gravity', 'center', '-extent', '192x192',
      '-strip', '-define', 'png:compression-level=9', path.join(out, `${kind}.png`)])
    if (process.env.KEEP_RAW) execFileSync('cp', [raw, process.env.KEEP_RAW]); rmSync(raw)
    await toolbar.page().getByRole('toolbar', { name: 'Project' }).getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(steps.first()).toHaveClass(undone)
  }
})
