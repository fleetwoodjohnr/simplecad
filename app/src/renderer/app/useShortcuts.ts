import { useEffect, useRef } from 'react'
import { commands, matchesShortcut, type CommandActions } from './commands'

/** The window's keys: command search, Escape to close the open tool, Enter to apply it, and each command's shortcut. */
export function useShortcuts(props: {
  busy: boolean
  /** The sketch editor handles its own keys. */
  sketchEditorOpen: boolean
  searchOpen: boolean
  /** Settings or a question: its keys are its own. */
  dialogOpen: boolean
  toggleSearch: () => void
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
    const handle = (event: KeyboardEvent) => {
      const { busy, sketchEditorOpen, searchOpen, dialogOpen, toggleSearch, escape, actions } = latest.current
      if (event.defaultPrevented || event.repeat || event.isComposing || sketchEditorOpen) return
      if (matchesShortcut(event, 'Mod-K')) {
        event.preventDefault()
        toggleSearch()
        return
      }
      if (searchOpen || dialogOpen || document.querySelector('[role="menu"]')) return
      if (!busy && escape && event.key === 'Escape') {
        event.preventDefault()
        escape()
        return
      }
      const typing = event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable=true]')
      // As 0.2.0's tools: Enter applies the open one, wherever the focus is but a field or a button of its own.
      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !typing &&
        // A segmented choice is a radio: Enter there applies, as it submits a form from a native radio.
        !(event.target instanceof HTMLElement && event.target.matches('button:not([role="radio"]), a, [role="menuitem"], summary'))) {
        const form = document.querySelector<HTMLFormElement>('[data-tool-panel] form')
        if (form) {
          event.preventDefault()
          form.requestSubmit()
          return
        }
      }
      // Text highlighted anywhere (a History message, say) is what Copy and Cut mean.
      const highlighted = !!window.getSelection()?.toString()
      for (const id of ['newBox', 'open', 'save', 'saveAs', 'importModel', 'undo', 'redo', 'fit', 'delete', 'selectAll', 'copy', 'cut', 'paste', 'duplicate', 'rename'] as const) {
        if (!actions[id].enabled || (typing && ['undo', 'redo', 'fit', 'delete', 'selectAll', 'copy', 'cut', 'paste', 'duplicate', 'rename'].includes(id)) ||
          (highlighted && (id === 'copy' || id === 'cut'))) continue
        // A Mac's delete key is Backspace.
        const backspace = id === 'delete' && event.key === 'Backspace' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
        if (!backspace && !matchesShortcut(event, commands[id].shortcut)) continue
        event.preventDefault()
        actions[id].run()
        return
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [])
}
