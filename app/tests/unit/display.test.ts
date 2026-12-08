import { describe, expect, it } from 'vitest'
import { colourDistance, effectiveModes, initialViews, pickThrough, rangesIn, seeThrough, selectionColour, withParts } from '@/renderer/viewport/display'

const keys = ['a', 'b', 'c']

describe('view settings', () => {
  it('draws every part solid with edges until told otherwise', () => {
    expect(effectiveModes(keys, initialViews)).toEqual(['edges', 'edges', 'edges'])
  })

  it('changes one or several parts without the others, and forgets the default', () => {
    const views = withParts(initialViews, ['a', 'c'], 'xray')
    expect(effectiveModes(keys, views)).toEqual(['xray', 'edges', 'xray'])
    expect(withParts(views, ['a'], 'edges').parts).toEqual({ c: 'xray' })
  })

  it('puts the project mode over the parts and gives each its own again when it is off', () => {
    const own = withParts(initialViews, ['b'], 'solid')
    const all = { ...own, all: 'wireframe' as const }
    expect(effectiveModes(keys, all)).toEqual(['wireframe', 'wireframe', 'wireframe'])
    expect(effectiveModes(keys, { ...all, all: undefined })).toEqual(['edges', 'solid', 'edges'])
  })

  it('lets a tool change only the parts it names, for only as long as it asks', () => {
    const views = withParts(initialViews, ['c'], 'wireframe')
    expect(effectiveModes(keys, { ...views, all: 'solid' }, { bodies: [0, 2], mode: 'xray' })).toEqual(['xray', 'solid', 'xray'])
    expect(effectiveModes(keys, views)).toEqual(['edges', 'edges', 'wireframe'])
  })

  it('keeps a part drawn as before when parts are added or removed around it', () => {
    const views = withParts(initialViews, ['b'], 'xray')
    expect(effectiveModes(['new', 'b'], views)).toEqual(['edges', 'xray'])
    expect(effectiveModes(['c', 'a', 'b'], views)).toEqual(['edges', 'edges', 'xray'])
  })

  it('lists the ranges to draw in each mode, leaving out parts being dragged', () => {
    const shape = { ranges: [0, 1, 2, 3].map((body) => ({ body, indices: [body, body + 1] as [number, number], edges: [body, body + 1] as [number, number] })) }
    const modes = effectiveModes(keys, withParts(initialViews, ['b'], 'xray'))
    expect(rangesIn(shape, modes, ['solid', 'edges']).map((r) => r.body)).toEqual([0, 2, 3])
    expect(rangesIn(shape, modes, ['solid', 'edges'], [2]).map((r) => r.body)).toEqual([0, 3])
    expect(rangesIn(shape, modes, ['xray']).map((r) => r.body)).toEqual([1])
  })

  it('takes the nearest solid part under a click, and a see-through one only when nothing solid is there', () => {
    expect(pickThrough([1, 0], ['edges', 'xray'])).toBe(1)
    expect(pickThrough([1, 0], ['wireframe', 'xray'])).toBe(0)
    expect(pickThrough([0, 1], ['solid', 'edges'])).toBe(0)
    expect([seeThrough('xray'), seeThrough('wireframe'), seeThrough('solid'), seeThrough(undefined)]).toEqual([true, true, false, false])
  })

  describe('how a part is picked out on any colour', () => {
    const AMBER = 0xe8a33a
    const BLUE = 0x3b82f6

    it('is the usual blue on the default colour and on colours far from it', () => {
      expect(selectionColour([])).toBe(BLUE)
      expect(selectionColour([undefined])).toBe(BLUE)
      expect(selectionColour(['#e8a33a'])).toBe(BLUE)
      expect(selectionColour(['#101010', undefined])).toBe(BLUE)
    })

    it('turns to amber when the part is blue or nearly', () => {
      expect(selectionColour(['#3b82f6'])).toBe(AMBER)
      expect(selectionColour(['#4a8cf0'])).toBe(AMBER)
    })

    it('finds a third colour when the parts chosen are blue and amber between them', () => {
      const third = selectionColour(['#e8a33a', '#3b82f6'])
      expect([AMBER, BLUE]).not.toContain(third)
    })

    it('always stands well apart from every part chosen', () => {
      for (const colour of ['#e8a33a', '#3b82f6', '#ffffff', '#000000', '#ff00ff', '#9aa1ab', '#a9b3c1', '#80ff00']) {
        expect(colourDistance(selectionColour([colour]), colour)).toBeGreaterThan(90)
      }
    })
  })
})

