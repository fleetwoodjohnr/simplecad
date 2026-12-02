// The suite's command registry (app/commands.ts in Simple Viz) arrives with the tools; for now, only how a
// shortcut is written, which the UI kit's tooltips and menus use.

export const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)

export function formatShortcut(s: string | undefined): string {
  if (!s) return ''
  return s
    .split(' ')
    .map((chord) =>
      chord
        .split('-')
        .map((k) => {
          if (k === 'Mod') return isMac ? '⌘' : 'Ctrl'
          if (k === 'Shift') return isMac ? '⇧' : 'Shift'
          if (k === 'Alt') return isMac ? '⌥' : 'Alt'
          if (k === 'Ctrl') return isMac ? '⌃' : 'Ctrl'
          if (k === 'Enter') return isMac ? '↩' : 'Enter'
          if (k === 'Space') return 'Space'
          if (k === 'Minus') return '-'
          if (k === 'Plus') return '+'
          // A mouse button, as a shortcut or a binding: Left button, Back button, Button 6.
          if (['Left', 'Middle', 'Right', 'Back', 'Forward'].includes(k)) return `${k} button`
          if (/^Button\d+$/.test(k)) return `Button ${k.slice(6)}`
          return k.length === 1 ? k.toUpperCase() : k
        })
        .join(isMac ? '' : '+')
    )
    .join(', ')
}

export { commands, COMMAND_IDS, DEFAULT_SHORTCUTS, isGlobalCommand, type CommandId } from '@/shared/commands'
import type { CommandId } from '@/shared/commands'
import { matchesShortcut as matches } from '@/shared/controls'

/** `hint` says what a disabled command is waiting for. */
export type CommandActions = Record<CommandId, { enabled: boolean; run: () => void; hint?: string }>

/** Whether a key press is `shortcut`, on this machine's modifier. */
export const matchesShortcut = (event: KeyboardEvent | MouseEvent, shortcut: string) => matches(event, shortcut, isMac)
