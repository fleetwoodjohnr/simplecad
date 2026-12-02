import { useEffect, useState, type ReactNode } from 'react'
import { COMMAND_IDS, DEFAULT_SHORTCUTS, MOUSE_ACTION_IDS, commands, isGlobalCommand, mouseActions, type CommandId, type MouseActionId } from '@/shared/commands'
import {
  cleanShortcut, conflictOf, effectiveMouse, effectiveShortcuts, mouseBindingOf, mouseConflict, readProfile, reservedReason, shortcutOf, writeProfile
} from '@/shared/controls'
import type { Preferences } from '@/shared/preferences'
import { Btn, inputCls } from '../ui'
import { formatShortcut, isMac } from './commands'

type Controls = Pick<Preferences, 'shortcuts' | 'mouse'>
/** What is being recorded: a command's shortcut (a key, or a mouse button past the main three), or a mouse action's binding. */
type Recording = { kind: 'key'; id: CommandId } | { kind: 'mouse'; id: MouseActionId; add: boolean }
/** `id`: the row it is about, where it shows (the rest show at the top). */
interface Message { id?: string; text: string; take?: { label: string; run: () => void } }

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((each, at) => each.toLowerCase() === b[at].toLowerCase())

/** Settings > Controls: every command's shortcut and what each mouse button does, searchable, recorded by pressing them,
 * with clashes named, reset, and profiles to share. Nothing is applied until Settings is (`onChange` edits its copy). */
export function ControlsSettings({ controls, onChange }: { controls: Controls; onChange: (controls: Controls) => void }) {
  const [query, setQuery] = useState('')
  const [recording, setRecording] = useState<Recording>()
  const [message, setMessage] = useState<Message>()
  const [askReset, setAskReset] = useState(false)
  const effective = effectiveShortcuts(COMMAND_IDS, DEFAULT_SHORTCUTS, controls.shortcuts)
  const mouse = effectiveMouse(controls.mouse)

  const setShortcut = (id: CommandId, shortcut: string, takenFrom?: CommandId) => {
    const shortcuts = { ...controls.shortcuts, [id]: shortcut }
    if (takenFrom) shortcuts[takenFrom] = ''
    // What is back to the default, or to none where there is none, is not a setting.
    for (const [each, value] of Object.entries(shortcuts)) if (value === (DEFAULT_SHORTCUTS[each] ?? '')) delete shortcuts[each]
    onChange({ ...controls, shortcuts })
    setRecording(undefined)
    setMessage(undefined)
  }
  const setBindings = (id: MouseActionId, bindings: string[], takenFrom?: MouseActionId, binding?: string) => {
    const next = { ...controls.mouse, [id]: bindings }
    if (takenFrom && binding) next[takenFrom] = mouse[takenFrom].filter((each) => each.toLowerCase() !== binding.toLowerCase())
    for (const [each, value] of Object.entries(next)) if (sameList(value ?? [], mouseActions[each as MouseActionId].defaults as unknown as string[])) delete next[each as MouseActionId]
    onChange({ ...controls, mouse: next })
    setRecording(undefined)
    setMessage(undefined)
  }

  const chooseKey = (id: CommandId, text: string) => {
    const clean = cleanShortcut(text)
    if (!clean) return
    const reserved = reservedReason(clean)
    if (reserved) return setMessage({ id, text: `${formatShortcut(clean)}: ${reserved}` })
    const other = conflictOf(effective, id, clean) as CommandId | undefined
    if (!other) return setShortcut(id, clean)
    setRecording(undefined)
    setMessage({
      id,
      text: `${formatShortcut(clean)} is already ${commands[other].label}'s.`,
      take: { label: `Give it to ${commands[id].label}`, run: () => setShortcut(id, clean, other) }
    })
  }
  const chooseMouse = (id: MouseActionId, add: boolean, binding: string) => {
    if (!/(^|-)(Left|Middle|Right)$/.test(binding)) return setMessage({ id, text: 'Back, Forward and the other extra buttons are for commands; the view takes the left, middle and right.' })
    const other = mouseConflict(mouse, id, binding)
    const bindings = add ? [...mouse[id].filter((each) => each !== binding), binding] : [binding]
    if (!other) return setBindings(id, bindings)
    setRecording(undefined)
    setMessage({
      id,
      text: `${formatShortcut(binding)} is already ${mouseActions[other].label}'s, and two ${mouseActions[id].kind === 'drag' ? 'drags' : 'clicks'} cannot share it.`,
      take: { label: `Give it to ${mouseActions[id].label}`, run: () => setBindings(id, bindings, other, binding) }
    })
  }

  // Recording a key: every key goes to it, Escape cancels it (and, being taken here, does not close Settings). A mouse
  // button past the main three is recorded the same way, from anywhere.
  useEffect(() => {
    if (recording?.kind !== 'key') return
    const key = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat) return
      if (event.key === 'Escape') return setRecording(undefined)
      const made = shortcutOf(event, isMac)
      if (made) chooseKey(recording.id, made)
    }
    const press = (event: PointerEvent) => {
      if (event.button < 3) return setRecording(undefined)
      // Taken here: Settings does not see a press outside it as a click away.
      event.preventDefault()
      event.stopPropagation()
      const made = mouseBindingOf(event, isMac)
      if (made) chooseKey(recording.id, made)
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', press, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', press, true)
    }
  })
  useEffect(() => {
    if (recording?.kind !== 'mouse') return
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setRecording(undefined)
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [recording])

  const exportProfile = async () => {
    try {
      const name = await window.simplecad.saveControls(writeProfile(controls.shortcuts, controls.mouse))
      if (name) setMessage({ text: `Saved ${name}.` })
    } catch (error) {
      setMessage({ text: (error as Error).message })
    }
  }
  const importProfile = async () => {
    try {
      const file = await window.simplecad.openControls()
      if (!file) return
      const read = readProfile(file.text, COMMAND_IDS, DEFAULT_SHORTCUTS)
      if ('error' in read) return setMessage({ text: read.error })
      onChange({ shortcuts: read.shortcuts, mouse: read.mouse })
      setMessage({ text: `Read ${file.name}.${read.dropped.length ? ` Left out: ${read.dropped.join('; ')}.` : ''}` })
    } catch (error) {
      setMessage({ text: (error as Error).message })
    }
  }

  const needle = query.trim().toLowerCase()
  const shown = (label: string, ...texts: string[]) => !needle || [label, ...texts].some((text) => text.toLowerCase().includes(needle))
  const mouseRows = MOUSE_ACTION_IDS.filter((id) => shown(mouseActions[id].label, ...mouse[id].map(formatShortcut), 'mouse'))
  const keyRows = COMMAND_IDS.filter((id) => shown(commands[id].label, formatShortcut(effective[id]), 'keyboard shortcut'))
  const overridden = Object.keys(controls.shortcuts).length + Object.keys(controls.mouse).length

  const row = (key: string, label: ReactNode, current: ReactNode, buttons: ReactNode, recordingHere?: ReactNode) =>
    <li key={key} className="grid gap-1 border-b border-border py-2 last:border-0">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1">{label}</span>
        <span className="flex shrink-0 items-center gap-1">{buttons}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1">{current}</div>
      {recordingHere}
      {message?.id === key && notice(message)}
    </li>
  const notice = (shown: Message) => <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-hover px-2 py-1.5">
    <span>{shown.text}</span>
    <span className="flex gap-1">
      {shown.take && <Btn type="button" size="sm" onClick={shown.take.run}>{shown.take.label}</Btn>}
      <Btn type="button" size="sm" variant="ghost" onClick={() => setMessage(undefined)}>Dismiss</Btn>
    </span>
  </div>
  const chip = (text: string) => <kbd key={text} className="rounded border border-border bg-hover px-1.5 py-0.5 text-xs">{formatShortcut(text)}</kbd>

  return <div className="grid gap-3 text-sm">
    <p className="text-text-2">
      Press Change, then the keys. Shortcuts work in the view and stand down while you type in a field; those marked work in fields too.
      Escape cancels.
    </p>
    <div className="flex flex-wrap items-center gap-2">
      <input type="search" aria-label="Search controls" placeholder="Search controls" className={`${inputCls} min-w-40 flex-1`} value={query}
        onChange={(event) => setQuery(event.target.value)} />
      <Btn type="button" size="sm" onClick={() => void importProfile()}>Import…</Btn>
      <Btn type="button" size="sm" onClick={() => void exportProfile()}>Export…</Btn>
      {askReset
        ? <Btn type="button" size="sm" variant="primary" onClick={() => { onChange({ shortcuts: {}, mouse: {} }); setAskReset(false); setMessage({ text: 'Every control is back to its default.' }) }}>
          Reset all {overridden} to default
        </Btn>
        : <Btn type="button" size="sm" disabled={!overridden} onClick={() => setAskReset(true)}>Reset all</Btn>}
    </div>
    {message && !message.id && notice(message)}

    {mouseRows.length > 0 && <section aria-label="Mouse">
      <h3 className="pb-1 font-medium">Mouse</h3>
      <ul>
        {mouseRows.map((id) => {
          const action = mouseActions[id]
          const here = recording?.kind === 'mouse' && recording.id === id ? recording : undefined
          const changed = !sameList(mouse[id], action.defaults as unknown as string[])
          return row(id, <>{action.label} <span className="whitespace-nowrap text-text-3">· {action.kind}</span></>,
            mouse[id].length ? mouse[id].map(chip) : <span className="text-text-3">None</span>,
            <>
              <Btn type="button" size="sm" aria-label={`Change ${action.label}`} onClick={() => { setMessage(undefined); setRecording({ kind: 'mouse', id, add: false }) }}>Change</Btn>
              <Btn type="button" size="sm" aria-label={`Add to ${action.label}`} onClick={() => { setMessage(undefined); setRecording({ kind: 'mouse', id, add: true }) }}>Add</Btn>
              <Btn type="button" size="sm" variant="ghost" aria-label={`Reset ${action.label}`} disabled={!changed}
                onClick={() => setBindings(id, [...action.defaults])}>Reset</Btn>
            </>,
            here && <div role="button" tabIndex={0} aria-label={`Press the button for ${action.label}`} autoFocus
              className="rounded-md border border-dashed border-accent px-2 py-3 text-center text-text-2"
              onContextMenu={(event) => event.preventDefault()}
              onPointerDown={(event) => {
                event.preventDefault()
                const made = mouseBindingOf(event.nativeEvent, isMac)
                if (made) chooseMouse(id, here.add, made)
                else setMessage({ id, text: isMac ? 'Control-click is a right click on a Mac: use Command, Shift or Option with the button.' : 'The Windows key cannot be used with the mouse here: use Ctrl, Shift or Alt.' })
              }}>
              Press a mouse button here, with {isMac ? 'Command, Shift or Option' : 'Ctrl, Shift or Alt'} held if you like. Escape cancels.
            </div>)
        })}
      </ul>
    </section>}

    {keyRows.length > 0 && <section aria-label="Keyboard">
      <h3 className="pb-1 font-medium">Keyboard and extra buttons</h3>
      <ul>
        {keyRows.map((id) => {
          const here = recording?.kind === 'key' && recording.id === id
          const label = commands[id].label
          return row(id, <>{label}{isGlobalCommand(id) && <span className="whitespace-nowrap text-text-3" title="Works while typing in a field too"> · works in fields</span>}</>,
            effective[id] ? chip(effective[id]) : <span className="text-text-3">None</span>,
            <>
              <Btn type="button" size="sm" aria-label={`Change shortcut for ${label}`} onClick={() => { setMessage(undefined); setRecording({ kind: 'key', id }) }}>Change</Btn>
              <Btn type="button" size="sm" variant="ghost" aria-label={`Remove shortcut for ${label}`} disabled={!effective[id]}
                onClick={() => setShortcut(id, '')}>Remove</Btn>
              <Btn type="button" size="sm" variant="ghost" aria-label={`Reset shortcut for ${label}`} disabled={!(id in controls.shortcuts)}
                onClick={() => {
                  const original = DEFAULT_SHORTCUTS[id]
                  const other = original ? conflictOf(effective, id, original) as CommandId | undefined : undefined
                  if (other) {
                    setMessage({ id, text: `${formatShortcut(original)} is ${commands[other].label}'s now.`, take: { label: `Give it back to ${label}`, run: () => setShortcut(id, original!, other) } })
                  } else {
                    const shortcuts = { ...controls.shortcuts }
                    delete shortcuts[id]
                    onChange({ ...controls, shortcuts })
                  }
                }}>Reset</Btn>
            </>,
            here && <div className="rounded-md border border-dashed border-accent px-2 py-2 text-center text-text-2">
              Press the keys for {label}, or a mouse button past the left, middle and right. Escape cancels.
            </div>)
        })}
      </ul>
    </section>}
    {!mouseRows.length && !keyRows.length && <p className="text-text-2">No matching controls</p>}
    <p className="text-text-3">The arrow keys, Enter, Escape and the keys your system uses cannot be given to a command. Gizmo handles use the left button.</p>
  </div>
}
