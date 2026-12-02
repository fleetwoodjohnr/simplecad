import { describe, expect, it } from 'vitest'
import { DEFAULT_MOUSE } from '@/shared/commands'
import {
  cleanMouseBinding, conflictOf, controlsAction, dragActionFor, effectiveMouse, effectiveShortcuts, matchesShortcut, mouseBindingOf,
  mouseConflict, readProfile, reservedReason, safeInField, sanitiseMouse, sanitiseShortcuts, shortcutOf, writeProfile
} from '@/shared/controls'

const press = (key: string, code: string, extra: Partial<{ shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) =>
  ({ key, code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...extra })

describe('a key pressed becomes a shortcut', () => {
  it('names the main modifier Mod, whichever key it is on this machine', () => {
    expect(shortcutOf(press('z', 'KeyZ', { ctrlKey: true }), false)).toBe('Mod-Z')
    expect(shortcutOf(press('z', 'KeyZ', { metaKey: true }), true)).toBe('Mod-Z')
    expect(shortcutOf(press('Z', 'KeyZ', { ctrlKey: true, shiftKey: true }), false)).toBe('Mod-Shift-Z')
    expect(shortcutOf(press('f', 'KeyF'), false)).toBe('F')
    expect(shortcutOf(press('Delete', 'Delete'), false)).toBe('Delete')
    expect(shortcutOf(press('F2', 'F2'), false)).toBe('F2')
    expect(shortcutOf(press(' ', 'Space', { altKey: true }), false)).toBe('Alt-Space')
  })

  it('takes a shifted key by the key itself, not by what it types on this layout', () => {
    // Shift+1 types "!" on a US keyboard and "&" on a French one: both are Shift and the 1 key.
    expect(shortcutOf(press('!', 'Digit1', { shiftKey: true }), false)).toBe('Shift-1')
    expect(shortcutOf(press('&', 'Digit1', { shiftKey: true }), false)).toBe('Shift-1')
    expect(shortcutOf(press('+', 'Equal', { shiftKey: true }), false)).toBe('Shift-=')
    expect(shortcutOf(press('_', 'Minus', { shiftKey: true }), false)).toBe('Shift-Minus')
    expect(shortcutOf(press('?', 'Slash', { shiftKey: true, ctrlKey: true }), false)).toBe('Mod-Shift-/')
    // And one that is not a character at all.
    expect(shortcutOf(press('ArrowUp', 'ArrowUp', { shiftKey: true }), false)).toBe('Shift-ArrowUp')
  })

  it('says nothing for a modifier alone, and nothing for a key combination it cannot keep', () => {
    for (const key of ['Shift', 'Control', 'Alt', 'Meta']) expect(shortcutOf(press(key, `${key}Left`, { shiftKey: key === 'Shift' }), false)).toBeUndefined()
    // The other modifier (Ctrl on a Mac, the Windows key elsewhere) is not one a shortcut can use.
    expect(shortcutOf(press('z', 'KeyZ', { ctrlKey: true }), true)).toBeUndefined()
    expect(shortcutOf(press('z', 'KeyZ', { metaKey: true }), false)).toBeUndefined()
  })

  it('matches the keys it was recorded from, and no others', () => {
    const undo = press('z', 'KeyZ', { ctrlKey: true })
    expect(matchesShortcut(undo, 'Mod-Z', false)).toBe(true)
    expect(matchesShortcut(press('Z', 'KeyZ', { ctrlKey: true, shiftKey: true }), 'Mod-Z', false)).toBe(false)
    expect(matchesShortcut(press('Z', 'KeyZ', { ctrlKey: true, shiftKey: true }), 'Mod-Shift-Z', false)).toBe(true)
    expect(matchesShortcut(press('!', 'Digit1', { shiftKey: true }), 'Shift-1', false)).toBe(true)
    expect(matchesShortcut(press('f', 'KeyF', { altKey: true }), 'F', false)).toBe(false)
    expect(matchesShortcut(press('f', 'KeyF', { metaKey: true }), 'F', false)).toBe(false)
    expect(matchesShortcut(press('-', 'Minus', { ctrlKey: true }), 'Mod-Minus', false)).toBe(true)
  })
})

describe('what cannot be bound, and what clashes', () => {
  it('keeps the keys the window itself needs, and those the system takes', () => {
    for (const reserved of ['Escape', 'Enter', 'Tab', 'ArrowUp', 'Mod-ArrowDown', 'Shift-ArrowLeft', 'Mod-Q', 'Mod-W', 'F11', 'Alt-F4']) {
      expect(reservedReason(reserved), reserved).toBeTruthy()
    }
    for (const free of ['F', 'Mod-Shift-X', 'F2', 'Shift-1', 'Alt-Space']) expect(reservedReason(free), free).toBeUndefined()
  })

  it('names the command that already has a shortcut, in whatever case it was written', () => {
    const effective = { undo: 'Mod-Z', fit: 'F', hole: '' }
    expect(conflictOf(effective, 'hole', 'F')).toBe('fit')
    expect(conflictOf(effective, 'hole', 'mod-z')).toBe('undo')
    expect(conflictOf(effective, 'fit', 'F')).toBeUndefined()
    expect(conflictOf(effective, 'hole', 'G')).toBeUndefined()
  })
})

describe('settings saved or shared become shortcuts', () => {
  const ids = ['undo', 'redo', 'fit', 'hole', 'measure'] as const
  const defaults = { undo: 'Mod-Z', redo: 'Mod-Shift-Z', fit: 'F' }

  it('start from the defaults, and old settings that never had any shortcuts load with exactly those', () => {
    expect(sanitiseShortcuts(undefined, ids, defaults)).toEqual({ overrides: {}, dropped: [] })
    expect(effectiveShortcuts(ids, defaults, {})).toEqual({ undo: 'Mod-Z', redo: 'Mod-Shift-Z', fit: 'F', hole: '', measure: '' })
  })

  it('keep what is valid, written the one way, and drop the rest with the reason', () => {
    const { overrides, dropped } = sanitiseShortcuts(
      { hole: 'mod-shift-h', measure: 'M', fit: '', ghost: 'G', undo: 'Mod-', redo: 'Escape', extra: 5 }, ids, defaults)
    expect(overrides).toEqual({ hole: 'Mod-Shift-H', measure: 'M', fit: '' })
    expect(dropped.join('|')).toMatch(/ghost/)
    expect(dropped.join('|')).toMatch(/undo/)
    expect(dropped.join('|')).toMatch(/redo/)
    expect(sanitiseShortcuts('nope', ids, defaults).overrides).toEqual({})
  })

  it('settle a clash one way: the command given the shortcut keeps it, the one that had it by default goes without', () => {
    const { overrides, dropped } = sanitiseShortcuts({ hole: 'F', measure: 'F' }, ids, defaults)
    // Both ask for F, and fit has it by default: the first asked keeps it; the second, and fit, lose it.
    expect(overrides).toEqual({ hole: 'F', fit: '' })
    expect(dropped.join('|')).toMatch(/measure/)
    expect(effectiveShortcuts(ids, defaults, overrides)).toMatchObject({ hole: 'F', fit: '', measure: '' })
  })
})

describe('a profile is a file that can be shared', () => {
  const ids = ['undo', 'fit', 'hole'] as const
  const defaults = { undo: 'Mod-Z', fit: 'F' }

  it('goes out and comes back as it was, with a version', () => {
    const text = writeProfile({ hole: 'H', fit: '' }, {})
    expect(JSON.parse(text)).toMatchObject({ format: 'simplecad-controls', version: 1, shortcuts: { hole: 'H', fit: '' }, mouse: {} })
    expect(readProfile(text, ids, defaults)).toEqual({ shortcuts: { hole: 'H', fit: '' }, mouse: {}, dropped: [] })
  })

  it('is read as untrusted: size, shape and every entry are checked, and what was left out is said', () => {
    expect(readProfile('not json', ids, defaults)).toEqual({ error: 'That file is not a SimpleCAD controls file.' })
    expect(readProfile('[1,2]', ids, defaults)).toEqual({ error: 'That file is not a SimpleCAD controls file.' })
    expect(readProfile(JSON.stringify({ format: 'something else', version: 1, shortcuts: {} }), ids, defaults)).toHaveProperty('error')
    expect(readProfile(JSON.stringify({ format: 'simplecad-controls', version: 99, shortcuts: {} }), ids, defaults))
      .toEqual({ error: 'That file is from a newer SimpleCAD and cannot be read.' })
    expect(readProfile('x'.repeat(300_000), ids, defaults)).toEqual({ error: 'That file is too large to be a controls file.' })
    const found = readProfile(JSON.stringify({ format: 'simplecad-controls', version: 1, shortcuts: { hole: 'H', other: 'O', undo: 'Escape' } }), ids, defaults)
    expect(found).toMatchObject({ shortcuts: { hole: 'H' } })
    expect((found as { dropped: string[] }).dropped).toHaveLength(2)
  })
})

const click = (button: number, extra: Partial<{ shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) =>
  ({ button, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...extra })

describe('a mouse press becomes a binding', () => {
  it('names the button and the modifiers held, Mod being Command on a Mac and Ctrl elsewhere', () => {
    expect(mouseBindingOf(click(0), false)).toBe('Left')
    expect(mouseBindingOf(click(1), false)).toBe('Middle')
    expect(mouseBindingOf(click(2, { shiftKey: true }), false)).toBe('Shift-Right')
    expect(mouseBindingOf(click(0, { ctrlKey: true }), false)).toBe('Mod-Left')
    expect(mouseBindingOf(click(0, { metaKey: true }), true)).toBe('Mod-Left')
    expect(mouseBindingOf(click(0, { ctrlKey: true, shiftKey: true, altKey: true }), false)).toBe('Mod-Shift-Alt-Left')
    expect(mouseBindingOf(click(3), false)).toBe('Back')
    expect(mouseBindingOf(click(4, { altKey: true }), false)).toBe('Alt-Forward')
    expect(mouseBindingOf(click(5), false)).toBe('Button6')
  })

  it('has none where the other modifier is held (Ctrl on a Mac is a right click; the Windows key is not used)', () => {
    expect(mouseBindingOf(click(0, { ctrlKey: true }), true)).toBeUndefined()
    expect(mouseBindingOf(click(0, { metaKey: true }), false)).toBeUndefined()
  })

  it('reads a written binding back the one way, or not at all', () => {
    expect(cleanMouseBinding('shift-left')).toBe('Shift-Left')
    expect(cleanMouseBinding('Alt-Mod-Right')).toBe('Mod-Alt-Right')
    expect(cleanMouseBinding('Back')).toBe('Back')
    expect(cleanMouseBinding('Button9')).toBe('Button9')
    for (const bad of ['', 'Wheel', 'Shift-', 'Left-Left', 'Shift-Shift-Left', 'Button1', 'Button99', 5, undefined]) expect(cleanMouseBinding(bad), String(bad)).toBeUndefined()
  })
})

describe('how a drag turns the view, with OrbitControls swapping turn and pan under Shift, Ctrl or Command', () => {
  it('asks it for the other gesture where a swapping modifier is held, so the gesture meant is the one made', () => {
    expect(controlsAction('orbit', false)).toBe('ROTATE')
    expect(controlsAction('orbit', true)).toBe('PAN')
    expect(controlsAction('pan', false)).toBe('PAN')
    expect(controlsAction('pan', true)).toBe('ROTATE')
    // Zooming by dragging is not swapped.
    expect(controlsAction('zoom', false)).toBe('DOLLY')
    expect(controlsAction('zoom', true)).toBe('DOLLY')
  })

  it('finds the drag a press makes from the bindings, exactly: the modifiers must be the ones bound', () => {
    const mouse = effectiveMouse({})
    expect(dragActionFor(mouse, 'Left')).toBe('orbit')
    expect(dragActionFor(mouse, 'Middle')).toBe('pan')
    expect(dragActionFor(mouse, 'Shift-Left')).toBe('pan')
    expect(dragActionFor(mouse, 'Mod-Left')).toBe('pan')
    expect(dragActionFor(mouse, 'Shift-Middle')).toBe('orbit')
    expect(dragActionFor(mouse, 'Right')).toBe('boxSelect')
    expect(dragActionFor(mouse, 'Shift-Right')).toBe('boxAdd')
    expect(dragActionFor(mouse, 'Alt-Left')).toBeUndefined()
    expect(dragActionFor(effectiveMouse({ orbit: ['Right'], boxSelect: [] }), 'Right')).toBe('orbit')
    expect(dragActionFor(effectiveMouse({ orbit: ['Right'], boxSelect: [] }), 'Left')).toBeUndefined()
  })

  it('starts with the controls the window had before they could be set', () => {
    expect(DEFAULT_MOUSE.select).toEqual(['Left'])
    expect(DEFAULT_MOUSE.multiSelect).toEqual(['Shift-Left', 'Mod-Left'])
    expect(DEFAULT_MOUSE.contextMenu).toEqual(['Right', 'Shift-Right', 'Mod-Right'])
  })
})

describe('what a mouse binding clashes with', () => {
  const mouse = effectiveMouse({})

  it('names the drag that has it: two drags cannot share a button and modifiers', () => {
    expect(mouseConflict(mouse, 'pan', 'Left')).toBe('orbit')
    expect(mouseConflict(mouse, 'orbit', 'Right')).toBe('boxSelect')
    expect(mouseConflict(mouse, 'orbit', 'Alt-Left')).toBeUndefined()
    expect(mouseConflict(mouse, 'orbit', 'Left')).toBeUndefined()
  })

  it('lets a click share with a drag, not with another click', () => {
    // Select is a click and orbit a drag, both on Left: that is how it has always worked.
    expect(mouseConflict(mouse, 'zoom', 'Right')).toBe('boxSelect')
    expect(mouseConflict(mouse, 'select', 'Shift-Left')).toBe('multiSelect')
    expect(mouseConflict(mouse, 'contextMenu', 'Left')).toBe('select')
    expect(mouseConflict(mouse, 'select', 'Alt-Middle')).toBeUndefined()
    expect(mouseConflict(mouse, 'select', 'Middle')).toBeUndefined()
  })
})

describe('mouse settings saved or shared', () => {
  it('start from the defaults, and old settings with none load with exactly those', () => {
    expect(sanitiseMouse(undefined)).toEqual({ overrides: {}, dropped: [] })
    expect(effectiveMouse({}).orbit).toEqual(['Left', 'Shift-Middle'])
  })

  it('keep what is sound, written the one way, and say what was left out', () => {
    const { overrides, dropped } = sanitiseMouse({ orbit: ['right', 'Back'], pan: [], ghost: ['Left'], select: 'Left', zoom: ['Wheel'] })
    // Back and Forward are for commands: a drag or a click on the view takes the three main buttons.
    expect(overrides).toEqual({ orbit: ['Right'], pan: [], boxSelect: [] })
    expect(dropped.join('|')).toMatch(/ghost/)
    expect(dropped.join('|')).toMatch(/Back/)
    expect(dropped.join('|')).toMatch(/Wheel/)
    expect(sanitiseMouse(5).overrides).toEqual({})
  })

  it('give a binding to one drag only, and one click only: the first asked keeps it, the default holder goes without', () => {
    const { overrides, dropped } = sanitiseMouse({ orbit: ['Right'], zoom: ['Right'] })
    expect(overrides).toEqual({ orbit: ['Right'], boxSelect: [] })
    expect(dropped.join('|')).toMatch(/zoom/)
    expect(effectiveMouse(overrides).boxSelect).toEqual([])
    expect(effectiveMouse(overrides).orbit).toEqual(['Right'])
  })
})

describe('a command can have a mouse button as its shortcut', () => {
  it('is read like any shortcut, and matches only that press', () => {
    expect(matchesShortcut(click(3), 'Back', false)).toBe(true)
    expect(matchesShortcut(click(3, { ctrlKey: true }), 'Back', false)).toBe(false)
    expect(matchesShortcut(click(4, { ctrlKey: true }), 'mod-forward', false)).toBe(true)
    // The three main buttons are the view's, not a command's.
    expect(matchesShortcut(click(0), 'Left', false)).toBe(false)
    expect(reservedReason('Left')).toBeTruthy()
    expect(reservedReason('Back')).toBeUndefined()
    expect(reservedReason('Alt-Button7')).toBeUndefined()
  })
})

describe('what a shortcut may do while a field has the keys', () => {
  it('lets a key that types text, and Shift with one, wait: only Ctrl/Command or Alt, a function key or an extra button act', () => {
    for (const typed of ['S', '/', '1', 'Shift-1', 'Shift-G', 'Space', 'Delete', 'Backspace', 'Home', 'F']) expect(safeInField(typed), typed).toBe(false)
    for (const safe of ['Mod-S', 'Mod-Shift-Z', 'Alt-G', 'Alt-Space', 'F5', 'F12', 'Back', 'Forward', 'Button6', 'Shift-Back']) expect(safeInField(safe), safe).toBe(true)
  })
})

describe('Option on a Mac types other characters; the key is what counts', () => {
  it('records and matches Option and a letter by the key, whatever it types', () => {
    expect(shortcutOf(press('∑', 'KeyW', { altKey: true }), true)).toBe('Alt-W')
    expect(shortcutOf(press('Dead', 'KeyE', { altKey: true }), true)).toBe('Alt-E')
    expect(shortcutOf(press('ß', 'KeyS', { altKey: true, shiftKey: true }), true)).toBe('Shift-Alt-S')
    expect(shortcutOf(press('w', 'KeyW', { altKey: true }), false)).toBe('Alt-W')
    expect(matchesShortcut(press('∑', 'KeyW', { altKey: true }), 'Alt-W', true)).toBe(true)
    expect(matchesShortcut(press('Dead', 'KeyE', { altKey: true }), 'alt-e', true)).toBe(true)
    // A modifier alone is still nothing, and an Option-less letter is as before.
    expect(shortcutOf(press('Alt', 'AltLeft', { altKey: true }), true)).toBeUndefined()
    expect(shortcutOf(press('w', 'KeyW'), true)).toBe('W')
  })
})

describe('Backspace', () => {
  it('already deletes, as Delete does, and so is not offered to another command', () => {
    expect(reservedReason('Backspace')).toMatch(/Delete/)
    expect(reservedReason('Mod-Backspace')).toBeUndefined()
    expect(sanitiseShortcuts({ undo: 'Backspace' }, ['undo', 'delete'], { undo: 'Mod-Z', delete: 'Delete' }).dropped.join()).toMatch(/Backspace/)
  })
})
