import { useEffect, useRef } from 'react'
import { safeInField } from '@/shared/controls'
import { COMMAND_IDS, isGlobalCommand, matchesShortcut, type CommandActions, type CommandId } from './commands'

/** The open tool's form. Fit & Clearance can stand open beside it, and has one of its own. */
export const toolForm = () => {
  const forms = [...document.querySelectorAll<HTMLFormElement>('[data-tool-panel] form')]
  return forms.find((form) => form.ariaLabel !== 'Fit & Clearance') ?? forms[0]
}

/** The window's keys: Escape to close the open tool, Enter to apply it, and each command's shortcut, as set (`shortcuts`
 * has the shortcut of every command, empty where it has none). A shortcut works as a person types in a field only for the
 * global commands (open, save, command search); the rest are for the view. */
export function useShortcuts(props: {
  busy: boolean
  /** The sketch editor handles its own keys. */
  sketchEditorOpen: boolean
  searchOpen: boolean
  /** Settings or a question: its keys are its own. */
  dialogOpen: boolean
  shortcuts: Record<CommandId, string>
  /** Closes the open tool; absent when none is open. */
  escape?: () => void
  actions: CommandActions
}) {
  // What the keys act on is this render's, from the moment it is drawn: an effect that attached the handler afresh after
  // each render ran a moment later, and a key pressed as a result appeared (a copy that had just finished) acted on the
  // state before it, still busy.
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    // A key, or a mouse button past the three main ones (Back, Forward...), which a command can have as its shortcut too.
    const handle = (event: KeyboardEvent | PointerEvent) => {
      const { busy, sketchEditorOpen, searchOpen, dialogOpen, shortcuts, escape, actions } = latest.current
      if (event.defaultPrevented || ('repeat' in event && event.repeat) || ('isComposing' in event && event.isComposing) || sketchEditorOpen) return
      const typing = event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable=true]')
      // Command search opens and closes wherever the keys are, but not on a key that types where text is being typed.
      if (shortcuts.search && matchesShortcut(event, shortcuts.search) && !(typing && !safeInField(shortcuts.search))) {
        event.preventDefault()
        actions.search.run()
        return
      }
      if (searchOpen || dialogOpen || document.querySelector('[role="menu"]')) return
      const key = 'key' in event ? event.key : ''
      if (!busy && escape && key === 'Escape') {
        event.preventDefault()
        escape()
        return
      }
      // As 0.2.0's tools: Enter applies the open one, wherever the focus is but a field or a button of its own.
      if (key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !typing &&
        // A segmented choice is a radio: Enter there applies, as it submits a form from a native radio.
        !(event.target instanceof HTMLElement && event.target.matches('button:not([role="radio"]), a, [role="menuitem"], summary'))) {
        const form = toolForm()
        if (form) {
          event.preventDefault()
          form.requestSubmit()
          return
        }
      }
      // Text highlighted anywhere (a History message, say) is what Copy and Cut mean.
      const highlighted = !!window.getSelection()?.toString()
      for (const id of COMMAND_IDS) {
        // Where text is being typed, only the global commands act, and only on keys that do not type.
        if (id === 'search' || !shortcuts[id] || !actions[id].enabled || (typing && (!isGlobalCommand(id) || !safeInField(shortcuts[id]))) ||
          (highlighted && (id === 'copy' || id === 'cut'))) continue
        // A Mac's delete key is Backspace.
        const backspace = id === 'delete' && key === 'Backspace' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
        if (!backspace && !matchesShortcut(event, shortcuts[id])) continue
        event.preventDefault()
        actions[id].run()
        return
      }
    }
    const press = (event: PointerEvent) => { if (event.button >= 3) handle(event) }
    window.addEventListener('keydown', handle)
    window.addEventListener('pointerdown', press)
    return () => {
      window.removeEventListener('keydown', handle)
      window.removeEventListener('pointerdown', press)
    }
  }, [])
}
