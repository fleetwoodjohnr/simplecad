import { describe, expect, it } from 'vitest'
import { COMMAND_IDS, DEFAULT_SHORTCUTS, MOUSE_ACTION_IDS, commands, mouseActions } from '@/shared/commands'
import { cleanShortcut, conflictOf, effectiveShortcuts, reservedReason } from '@/shared/controls'

// Brief §13: every action it lists can be given keys or a mouse button. Each is mapped here to the command or mouse action
// that carries it, so a registry that loses one fails.
const covered: Record<string, { commands?: string[]; mouse?: string[] }> = {
  Orbit: { mouse: ['orbit'] },
  Pan: { mouse: ['pan'] },
  Zoom: { mouse: ['zoom'] },
  Select: { mouse: ['select'] },
  'Multi-select': { mouse: ['multiSelect', 'boxSelect', 'boxAdd'] },
  Move: { commands: ['move'] },
  Rotate: { commands: ['rotate'] },
  Scale: { commands: ['scale'] },
  Delete: { commands: ['delete'] },
  'Copy/paste': { commands: ['copy', 'cut', 'paste'] },
  Duplicate: { commands: ['duplicate'] },
  'Undo/redo': { commands: ['undo', 'redo'] },
  Stack: { commands: ['stack'] },
  Align: { commands: ['lineUp'] },
  Measure: { commands: ['measure'] },
  'Create holes': { commands: ['hole'] },
  'Create connectors': { commands: ['connect'] },
  'Toggle X-ray': { commands: ['toggleXray'] },
  'Toggle wireframe': { commands: ['toggleWireframe'] },
  'Toggle object visibility': { commands: ['toggleVisibility', 'hide'] },
  'Switch camera perspectives': { commands: ['viewFront', 'viewBack', 'viewLeft', 'viewRight', 'viewTop', 'viewBottom', 'viewIsometric', 'toggleParallel'] },
  'Fit selection/project': { commands: ['fitSelection', 'fit'] },
  'Toggle snapping': { commands: ['toggleSnap'] }
}

describe('the registry carries every action the brief lists (§13)', () => {
  for (const [action, ids] of Object.entries(covered)) {
    it(action, () => {
      for (const id of ids.commands ?? []) expect(COMMAND_IDS, `${action}: ${id}`).toContain(id)
      for (const id of ids.mouse ?? []) expect(MOUSE_ACTION_IDS, `${action}: ${id}`).toContain(id)
    })
  }
})

describe('the defaults are sound', () => {
  it('give every command a label, and no shortcut to two commands', () => {
    for (const id of COMMAND_IDS) expect(commands[id].label, id).toBeTruthy()
    const seen = new Map<string, string>()
    for (const id of COMMAND_IDS) {
      const shortcut = DEFAULT_SHORTCUTS[id]
      if (!shortcut) continue
      expect(cleanShortcut(shortcut), `${id}: ${shortcut}`).toBe(shortcut)
      expect(seen.get(shortcut.toLowerCase()), `${id} and ${seen.get(shortcut.toLowerCase())} share ${shortcut}`).toBeUndefined()
      seen.set(shortcut.toLowerCase(), id)
    }
    expect(conflictOf(effectiveShortcuts(COMMAND_IDS, DEFAULT_SHORTCUTS, {}), 'hole', 'Mod-Z')).toBe('undo')
  })

  it('never give a command a key the window keeps for itself', () => {
    // Backspace is Delete's second key (a Mac has no Delete key), and Backspace is reserved for that reason.
    for (const id of COMMAND_IDS) {
      const shortcut = DEFAULT_SHORTCUTS[id]
      if (shortcut) expect(reservedReason(shortcut), `${id}: ${shortcut}`).toBeUndefined()
    }
  })

  it('give every mouse action a label, a kind, and no binding to two of a kind', () => {
    const seen = new Map<string, string>()
    for (const id of MOUSE_ACTION_IDS) {
      expect(mouseActions[id].label).toBeTruthy()
      for (const binding of mouseActions[id].defaults) {
        const key = `${mouseActions[id].kind}:${binding.toLowerCase()}`
        expect(seen.get(key), `${id} and ${seen.get(key)} share ${binding}`).toBeUndefined()
        seen.set(key, id)
      }
    }
  })
})
