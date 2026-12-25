import { describe, expect, it } from 'vitest'
import { searchable, searchTools } from '@/renderer/app/CommandSearch'
import { selectionTools, type SelectionKind } from '@/renderer/app/ContextBar'
import { commands } from '@/renderer/app/commands'

// 0.6.0's ribbon keeps only Shape, Sketch, Import, Measure and Print: every other tool has to be found in search.
describe('command search', () => {
  it('lists every command and every tool the selection bar offers', () => {
    const kinds: SelectionKind[] = ['face', 'curvedFace', 'edge', 'part', 'parts', 'manyParts', 'group']
    // Command search itself is the one command not listed in its own results.
    for (const id of [...Object.keys(commands).filter((id) => id !== 'search'), ...selectionTools(kinds)]) expect(searchable).toContain(id)
  })
})

describe('finding a tool by other words', () => {
  it('takes what other programs call it, or what it is for', () => {
    for (const [query, tool] of [['glue', 'join'], ['attach', 'join'], ['hollow', 'shell'], ['round', 'fillet'], ['bevel', 'chamfer'], ['drill', 'hole'],
      ['lid', 'matchingPart'], ['engrave', 'text'], ['Stack', 'stack'], ['print check', 'printCheck']] as const) {
      expect(searchTools(query)[0], query).toBe(tool)
    }
    expect(searchTools('zzz')).toEqual([])
  })

  it('puts a tool of that very name before one it is only another word for', () => {
    expect(searchTools('cut')[0]).toBe('cut')
    expect(searchTools('cut')).toContain('subtract')
    expect(searchTools('fit')[0]).toBe('fit')
  })

  it('offers the tools last used first, and all of them', () => {
    const all = searchTools('', ['hole', 'stack'])
    expect(all.slice(0, 2)).toEqual(['hole', 'stack'])
    expect([...all].sort()).toEqual([...searchable].sort())
  })
})
