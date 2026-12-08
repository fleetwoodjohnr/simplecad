import { describe, expect, it } from 'vitest'
import { shapeIcons } from '@/renderer/app/shapeIcons'

describe('the Shape gallery icons', () => {
  it('draw every shape with faces and lines, inside a box of their own', () => {
    for (const [kind, { viewBox, paths }] of Object.entries(shapeIcons)) {
      const box = viewBox.split(' ').map(Number)
      expect(box.every(Number.isFinite) && box[2] > 0 && box[3] > 0, kind).toBe(true)
      expect(paths.some((path) => path.shade !== undefined), `${kind} has faces`).toBe(true)
      expect(paths.some((path) => path.shade === undefined), `${kind} has lines`).toBe(true)
      expect(paths.every((path) => !path.d.includes('NaN')), `${kind} has no NaN`).toBe(true)
    }
  })

  it('shade a box\'s top lightest, its left side next and its right side darkest', () => {
    const shades = shapeIcons.box.paths.flatMap((path) => path.shade === undefined ? [] : [path.shade])
    expect(shades).toHaveLength(3)
    // Drawn far to near, top last: right and left sides (in either order), then the top.
    expect(shades[2]).toBeLessThan(Math.min(shades[0], shades[1]))
    expect(Math.max(shades[0], shades[1])).toBeGreaterThan(Math.min(shades[0], shades[1]))
  })
})
