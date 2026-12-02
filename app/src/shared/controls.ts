// Keyboard and mouse controls (brief §13): how a key or button press becomes a shortcut, what cannot be bound, what clashes,
// and how saved or shared settings are read. Pure, so the window, the settings page and the tests all use the same rules.
import { DEFAULT_MOUSE, MOUSE_ACTION_IDS, mouseActions, type MouseActionId } from './commands'

/** The parts of a key event that matter, so that tests can make one. */
export interface KeyLike { key: string; code: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock', 'OS', 'Hyper', 'Super'])
/** What the physical keys that change when Shift is held are called, whatever the layout types on them. */
const PUNCTUATION: Record<string, string> = {
  Minus: 'Minus', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`',
  Comma: ',', Period: '.', Slash: '/', IntlBackslash: '\\'
}
const NAMED = ['Back', 'Forward', 'Delete', 'Backspace', 'Enter', 'Escape', 'Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp',
  'PageDown', 'Insert', 'Minus', 'Plus', ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`)]
const NAMED_BY_LOWER = new Map(NAMED.map((name) => [name.toLowerCase(), name]))
/** A mouse press: the part of the event that matters. */
export interface MouseLike { button: number; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }
const BUTTONS = ['Left', 'Middle', 'Right', 'Back', 'Forward']
/** The buttons past Forward, as the first four are named by their position: Button6, Button7... */
const EXTRA_BUTTON = /^Button(\d{1,2})$/i
const buttonName = (button: number) => BUTTONS[button] ?? `Button${button + 1}`
const PRINTABLE = /^[\p{L}\p{N}=\[\]\\;'`,./]$/u

/** The key itself, written the one way: a letter in capitals, a digit or punctuation mark as its own key (Shift+1 is
 * Shift and 1, not "!"), a named key by its name. None for a modifier alone. */
function keyToken(event: KeyLike): string | undefined {
  // Option on a Mac types other characters (∑, ß) or a dead key: with Alt held, a letter is the key it is on.
  if (event.altKey && /^Key[A-Z]$/.test(event.code)) return event.code.slice(3)
  if (MODIFIER_KEYS.has(event.key) || event.key === 'Dead' || event.key === 'Unidentified') return
  if (event.key === ' ') return 'Space'
  if (event.key.length > 1) return NAMED_BY_LOWER.get(event.key.toLowerCase()) ?? event.key
  if (/^\p{L}$/u.test(event.key)) return event.key.toUpperCase()
  // With Shift or Alt held, what a digit or punctuation key types depends on the layout: the key itself is what counts.
  if ((event.shiftKey || event.altKey) && event.code) {
    const digit = /^Digit(\d)$/.exec(event.code)?.[1]
    if (digit) return digit
    if (PUNCTUATION[event.code]) return PUNCTUATION[event.code]
  }
  if (event.key === '-') return 'Minus'
  if (event.key === '+') return 'Plus'
  return event.key
}

/** The shortcut a key press makes, as `Mod-Shift-Z` (Mod: Command on a Mac, Ctrl elsewhere); none for a modifier alone, or
 * where the other modifier (Ctrl on a Mac, the Windows key) is held, which shortcuts do not use. */
export function shortcutOf(event: KeyLike, mac: boolean): string | undefined {
  const key = keyToken(event)
  const [main, other] = mac ? [event.metaKey, event.ctrlKey] : [event.ctrlKey, event.metaKey]
  if (!key || other) return
  return [main && 'Mod', event.shiftKey && 'Shift', event.altKey && 'Alt', key].filter(Boolean).join('-')
}

/** Text split into its modifiers (Mod, Shift, Alt, in any case) and its last part, or none where it is not so written. */
function split(text: unknown): { mods: string[]; key: string } | undefined {
  if (typeof text !== 'string' || !text.trim()) return
  const parts = text.trim().split('-')
  const key = parts.pop()
  const mods = parts.map((part) => part.toLowerCase())
  if (!key || mods.some((mod) => !['mod', 'shift', 'alt'].includes(mod)) || new Set(mods).size !== mods.length) return
  return { mods, key }
}
const write = (mods: string[], token: string) =>
  [mods.includes('mod') && 'Mod', mods.includes('shift') && 'Shift', mods.includes('alt') && 'Alt', token].filter(Boolean).join('-')
const extraButton = (key: string) => {
  const found = EXTRA_BUTTON.exec(key)
  return found && Number(found[1]) >= 6 && Number(found[1]) <= 20 ? `Button${Number(found[1])}` : undefined
}

/** A shortcut written the one way (`Mod-Shift-Z`), or none where it does not read as one. */
export function cleanShortcut(text: unknown): string | undefined {
  const parts = split(text)
  if (!parts) return
  const { mods, key } = parts
  const token = /^\p{L}$/u.test(key) ? key.toUpperCase() : NAMED_BY_LOWER.get(key.toLowerCase()) ?? extraButton(key) ?? (PRINTABLE.test(key) ? key : undefined)
  return token ? write(mods, token) : undefined
}

/** A mouse binding written the one way (`Mod-Shift-Left`), or none where it does not read as one. */
export function cleanMouseBinding(text: unknown): string | undefined {
  const parts = split(text)
  const button = parts && (BUTTONS.find((name) => name.toLowerCase() === parts.key.toLowerCase()) ?? extraButton(parts.key))
  return parts && button ? write(parts.mods, button) : undefined
}

export function matchesShortcut(event: KeyLike | MouseLike, shortcut: string, mac: boolean): boolean {
  // A mouse button past the three main ones is a shortcut too: Back, Forward, Button6...
  const made = 'button' in event ? (event.button >= 3 ? mouseBindingOf(event, mac) : undefined) : shortcutOf(event, mac)
  const wanted = cleanShortcut(shortcut)
  return made !== undefined && wanted !== undefined && made.toLowerCase() === wanted.toLowerCase()
}

const SYSTEM = new Set(['Mod-Q', 'Mod-W', 'Mod-M', 'Mod-H', 'F11', 'Alt-F4'])

/** Why a shortcut cannot be given to a command (the window or the system uses it), or none. */
export function reservedReason(shortcut: string): string | undefined {
  const clean = cleanShortcut(shortcut)
  if (!clean) return 'That is not a shortcut.'
  const key = clean.split('-').pop()!
  if (clean === 'Backspace') return 'Backspace already deletes, as Delete does.'
  if (['Left', 'Middle', 'Right'].includes(key)) return `The ${key.toLowerCase()} button is the view's: set it under Mouse in the list.`
  if (['Escape', 'Enter', 'Tab'].includes(key)) return `${key} is used by the window.`
  if (key.startsWith('Arrow')) return 'The arrow keys move parts and cannot be given to a command.'
  if (SYSTEM.has(clean)) return 'The system uses that one.'
}

/** Whether a shortcut can act while a text field has the keys: it must not be one that types or edits text, so not a letter, digit,
 * punctuation mark, Space or editing key alone (or with Shift); with Ctrl/Command or Alt, a function key or an extra mouse button it can. */
export function safeInField(shortcut: string): boolean {
  const parts = split(shortcut)
  if (!parts) return false
  return parts.mods.includes('mod') || parts.mods.includes('alt') || /^F\d+$/i.test(parts.key) || /^(back|forward|button\d+)$/i.test(parts.key)
}

/** The command that already has `shortcut` (not `id` itself), where one does. */
export function conflictOf(effective: Record<string, string>, id: string, shortcut: string): string | undefined {
  const wanted = cleanShortcut(shortcut)?.toLowerCase()
  if (!wanted) return
  return Object.entries(effective).find(([other, text]) => other !== id && text && cleanShortcut(text)?.toLowerCase() === wanted)?.[0]
}

/** Each command's shortcut: what was set, else its default; empty where it has none. */
export function effectiveShortcuts(ids: readonly string[], defaults: Record<string, string | undefined>, overrides: Record<string, string>): Record<string, string> {
  return Object.fromEntries(ids.map((id) => [id, overrides[id] ?? defaults[id] ?? '']))
}

/** The shortcuts a settings file or a profile holds, kept where they are sound: known commands, shortcuts that are
 * shortcuts and not reserved, none given to two commands. Where one is asked for that another command has by default, the
 * one asking has it and the other goes without; where two ask, the first keeps it. What was left out is said. */
export function sanitiseShortcuts(raw: unknown, ids: readonly string[], defaults: Record<string, string | undefined>): { overrides: Record<string, string>; dropped: string[] } {
  const overrides: Record<string, string> = {}
  const dropped: string[] = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { overrides, dropped }
  const known = new Set(ids)
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!known.has(id)) { dropped.push(`${id}: there is no such command`); continue }
    if (value === '') { overrides[id] = ''; continue }
    const clean = cleanShortcut(value)
    if (!clean) { dropped.push(`${id}: ${JSON.stringify(value)} is not a shortcut`); continue }
    const reserved = reservedReason(clean)
    if (reserved) { dropped.push(`${id}: ${clean}. ${reserved}`); continue }
    const other = conflictOf(effectiveShortcuts(ids, defaults, overrides), id, clean)
    if (other && other in overrides) { dropped.push(`${id}: ${clean} is already ${other}'s`); continue }
    if (other) overrides[other] = ''
    if (clean !== defaults[id]) overrides[id] = clean
    else if (id in overrides) delete overrides[id]
  }
  return { overrides, dropped }
}

const MODS = ['Mod', 'Shift', 'Alt']
/** The binding a mouse press makes, as `Mod-Shift-Left` (none where the other modifier is held). */
export function mouseBindingOf(event: MouseLike, mac: boolean): string | undefined {
  const [main, other] = mac ? [event.metaKey, event.ctrlKey] : [event.ctrlKey, event.metaKey]
  if (other) return
  return [main && 'Mod', event.shiftKey && 'Shift', event.altKey && 'Alt', buttonName(event.button)].filter(Boolean).join('-')
}

/** What OrbitControls must be asked for so that a drag does `action`: it turns a press to a pan, and a pan to a turn, where
 * Shift, Ctrl or Command is held, so the other is asked for there. Zooming is not swapped. */
export function controlsAction(action: 'orbit' | 'pan' | 'zoom', swapHeld: boolean): 'ROTATE' | 'PAN' | 'DOLLY' {
  if (action === 'zoom') return 'DOLLY'
  return (action === 'orbit') !== swapHeld ? 'ROTATE' : 'PAN'
}

export type MouseBindings = Record<MouseActionId, string[]>
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const mouseKey = (binding: string) => cleanMouseBinding(binding)?.toLowerCase() ?? binding.toLowerCase()

/** Each mouse action's bindings: what was set, else its defaults. */
export function effectiveMouse(overrides: Partial<Record<string, string[]>>): MouseBindings {
  return Object.fromEntries(MOUSE_ACTION_IDS.map((id) => [id, overrides[id] ?? DEFAULT_MOUSE[id]])) as MouseBindings
}

/** The drag a press makes: the action whose binding is exactly this button and these modifiers. */
export function dragActionFor(mouse: MouseBindings, binding: string): 'orbit' | 'pan' | 'zoom' | 'boxSelect' | 'boxAdd' | undefined {
  return MOUSE_ACTION_IDS.find((id) => mouseActions[id].kind === 'drag' && mouse[id].some((each) => same(each, binding))) as ReturnType<typeof dragActionFor>
}

/** The click a press makes: Select, Add to the selection or the Context menu. */
export function clickActionFor(mouse: MouseBindings, binding: string): 'select' | 'multiSelect' | 'contextMenu' | undefined {
  return MOUSE_ACTION_IDS.find((id) => mouseActions[id].kind === 'click' && mouse[id].some((each) => same(each, binding))) as ReturnType<typeof clickActionFor>
}

/** The action that already has `binding` (not `id` itself, and of the same kind: a click and a drag may share one). */
export function mouseConflict(mouse: MouseBindings, id: MouseActionId, binding: string): MouseActionId | undefined {
  const wanted = mouseKey(binding)
  return MOUSE_ACTION_IDS.find((other) => other !== id && mouseActions[other].kind === mouseActions[id].kind && mouse[other].some((each) => mouseKey(each) === wanted))
}

/** The mouse settings a settings file or a profile holds, kept where they are sound: known actions, bindings that are
 * bindings of the three main buttons (the extra buttons are for commands), none given to two actions of a kind. An action
 * given a binding another has by default takes it from that one; where two ask, the first keeps it. What was left out is said. */
export function sanitiseMouse(raw: unknown): { overrides: Partial<Record<MouseActionId, string[]>>; dropped: string[] } {
  const overrides: Partial<Record<MouseActionId, string[]>> = {}
  const dropped: string[] = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { overrides, dropped }
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!(id in mouseActions)) { dropped.push(`${id}: there is no such mouse action`); continue }
    if (!Array.isArray(value)) { dropped.push(`${id}: not a list of bindings`); continue }
    const action = id as MouseActionId
    const kept: string[] = []
    for (const each of value) {
      const clean = cleanMouseBinding(each)
      if (!clean || !/(^|-)(Left|Middle|Right)$/.test(clean)) { dropped.push(`${id}: ${JSON.stringify(each)} is not a binding of the left, middle or right button`); continue }
      if (!kept.some((have) => same(have, clean))) kept.push(clean)
    }
    const effective = effectiveMouse(overrides)
    const taken = kept.filter((binding) => {
      const holder = mouseConflict({ ...effective, [action]: [] }, action, binding)
      if (!holder) return true
      if (holder in overrides) { dropped.push(`${id}: ${binding} is already ${holder}'s`); return false }
      overrides[holder] = effective[holder].filter((have) => mouseKey(have) !== mouseKey(binding))
      effective[holder] = overrides[holder]!
      return true
    })
    // Nothing asked for was usable: the action keeps what it had. Asking for what it has already is no change.
    if (value.length && !taken.length) continue
    if (taken.length === DEFAULT_MOUSE[action].length && taken.every((binding, at) => same(binding, DEFAULT_MOUSE[action][at]))) delete overrides[action]
    else overrides[action] = taken
  }
  return { overrides, dropped }
}

const FORMAT = 'simplecad-controls'
const VERSION = 1
/** The most a controls file can hold: far more than every command's shortcut. */
export const MOST_PROFILE_CHARACTERS = 200_000

/** The file a person can share: what they set, with a format and a version. */
export function writeProfile(shortcuts: Record<string, string>, mouse: Partial<Record<string, string[]>>): string {
  return JSON.stringify({ format: FORMAT, version: VERSION, shortcuts, mouse }, null, 2)
}

/** A controls file, read as what it is, untrusted: not too large, a controls file of a version this reads, every entry
 * checked as saved settings are. */
export function readProfile(text: string, ids: readonly string[], defaults: Record<string, string | undefined>):
  { shortcuts: Record<string, string>; mouse: Partial<Record<MouseActionId, string[]>>; dropped: string[] } | { error: string } {
  if (text.length > MOST_PROFILE_CHARACTERS) return { error: 'That file is too large to be a controls file.' }
  let data: unknown
  try { data = JSON.parse(text) } catch { return { error: 'That file is not a SimpleCAD controls file.' } }
  if (!data || typeof data !== 'object' || Array.isArray(data) || (data as { format?: unknown }).format !== FORMAT) {
    return { error: 'That file is not a SimpleCAD controls file.' }
  }
  const { version, shortcuts, mouse } = data as { version?: unknown; shortcuts?: unknown; mouse?: unknown }
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { error: 'That file is not a SimpleCAD controls file.' }
  if (version > VERSION) return { error: 'That file is from a newer SimpleCAD and cannot be read.' }
  const keys = sanitiseShortcuts(shortcuts, ids, defaults)
  const buttons = sanitiseMouse(mouse)
  return { shortcuts: keys.overrides, mouse: buttons.overrides, dropped: [...keys.dropped, ...buttons.dropped] }
}
