// SimpleCAD 0.4's arrow-key nudge. Up and Down push or pull a selected face; with bodies chosen, the arrows step
// them along the world axes nearest the screen's (Ctrl+Up and Down into it). A burst commits as one step
// 250 ms after the last arrow is let go; Escape drops it.
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { DisplayShape, ModelResult, Vec3, ViewFrame } from '@/shared/engine-protocol'
import { applyTransform, moveBodies, previewTransform } from '../state/engine'
import { NUDGE_STEP, worldAxes } from './nudge'
import type { Mutate } from './useProjectFiles'

export function useNudge({ nudgeBlocked, busy, busyRef, revision, model, selected, chosenBodies, distance, setDistance, setPreview, setNotice,
  readViewFrame, pull, mutate }: {
  /** A tool or dialog is open, and keeps the arrows. */
  nudgeBlocked: boolean
  busy: boolean
  busyRef: RefObject<boolean>
  revision?: number
  model?: ModelResult
  selected?: number
  chosenBodies: number[]
  /** A selected face's pull, which Up and Down step. */
  distance: string
  setDistance: (distance: string) => void
  setPreview: (shape?: DisplayShape) => void
  setNotice: (notice: string) => void
  readViewFrame: RefObject<(() => ViewFrame) | undefined>
  pull: (amount: number) => void
  mutate: Mutate
}) {
  /** An arrow-key nudge of bodies in progress; a face's lives in `distance`. */
  const [nudge, setNudge] = useState<{ bodies: number[]; offset: Vec3 }>()
  const [nudgeCommit, setNudgeCommit] = useState(0)
  const faceNudge = useRef(false)
  const nudgeAxes = useRef<[Vec3, Vec3, Vec3]>(undefined)
  const nudgeKeys = useRef(new Set<string>())
  const nudgeTimer = useRef(0)
  const cancelNudge = () => {
    window.clearTimeout(nudgeTimer.current)
    nudgeKeys.current.clear()
    nudgeAxes.current = undefined
    if (faceNudge.current) setDistance('')
    faceNudge.current = false
    if (nudge) setPreview(undefined)
    setNudge(undefined)
    setNotice('')
  }
  // The keys act on this render's state from the moment it is drawn (see useShortcuts), not after an effect re-attaches them.
  const handlers = useRef<{ down: (event: KeyboardEvent) => void; up: (event: KeyboardEvent) => void }>(undefined)
  const down = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && (nudge || faceNudge.current)) {
      event.preventDefault()
      cancelNudge()
      return
    }
    const direction = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as Record<string, string>)[event.key]
    if (!direction || event.defaultPrevented || event.isComposing) return
    const typing = event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable=true]')
    if (typing || nudgeBlocked || busy || revision === undefined || document.querySelector('[role="menu"]')) return
    if (event.repeat && !nudgeKeys.current.has(event.key)) return
    const depth = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey
    const plain = !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
    const vertical = direction === 'up' || direction === 'down'
    if (!plain && !(depth && vertical)) return
    const sign = direction === 'right' || direction === 'up' ? 1 : -1
    const step = (value: number, by: number) => Math.round((value + by * NUDGE_STEP) * 1e9) / 1e9
    // A clicked face is chosen with its part: Up and Down still push or pull the face, as in 0.5.1, and Left and
    // Right (or Ctrl+Up/Down) move the part.
    const faceFirst = selected !== undefined && (!chosenBodies.length ||
      (chosenBodies.length === 1 && chosenBodies[0] === model?.shape.faces[selected]?.body))
    if (!nudge && faceFirst && (!chosenBodies.length || (vertical && !depth))) {
      if (depth || !vertical) return
      faceNudge.current = true
      const amount = step(Number(distance) || 0, sign)
      setDistance(String(amount))
      setNotice(`${amount >= 0 ? 'Adding' : 'Removing'} ${Math.abs(amount).toFixed(2)} mm — arrows continue, Esc cancels`)
    } else {
      const bodies = nudge?.bodies ?? chosenBodies
      if (!bodies.length || faceNudge.current) return
      if (!nudgeAxes.current) {
        const view = readViewFrame.current?.()
        if (!view) return
        nudgeAxes.current = worldAxes(view)
      }
      const [right, up, forward] = nudgeAxes.current
      const axis = depth ? forward : vertical ? up : right
      const offset = (nudge?.offset ?? [0, 0, 0]).map((value, i) => step(value, axis[i] * sign)) as Vec3
      setNudge({ bodies, offset })
      setNotice(`Moving ${Math.hypot(...offset).toFixed(2)} mm — arrows continue, Esc cancels`)
    }
    event.preventDefault()
    nudgeKeys.current.add(event.key)
    window.clearTimeout(nudgeTimer.current)
  }
  const up = (event: KeyboardEvent) => {
    if (!nudgeKeys.current.delete(event.key) || nudgeKeys.current.size) return
    nudgeTimer.current = window.setTimeout(() => setNudgeCommit((n) => n + 1), 250)
  }
  handlers.current = { down, up }
  useEffect(() => {
    const down = (event: KeyboardEvent) => handlers.current?.down(event)
    const up = (event: KeyboardEvent) => handlers.current?.up(event)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])
  useEffect(() => {
    if (!nudge || nudge.bodies.length !== 1 || revision === undefined) return
    let active = true
    const values = nudge.offset.map(String) as [string, string, string]
    const timer = window.setTimeout(() => {
      void previewTransform(revision, { body: nudge.bodies[0], transform: { kind: 'move', values } })
        .then((next) => { if (active) setPreview(next) }, () => { if (active) setPreview(undefined) })
    }, 48)
    return () => { active = false; window.clearTimeout(timer) }
  }, [nudge, revision])
  useEffect(() => {
    if (!nudgeCommit || revision === undefined) return
    if (busyRef.current) {
      nudgeTimer.current = window.setTimeout(() => setNudgeCommit((n) => n + 1), 100)
      return
    }
    if (faceNudge.current) {
      faceNudge.current = false
      const amount = Number(distance)
      if (amount) pull(amount)
      else setDistance('')
      return
    }
    const done = nudge
    nudgeAxes.current = undefined
    setNudge(undefined)
    setPreview(undefined)
    if (!done || done.offset.every((value) => Math.abs(value) < 1e-9)) return setNotice('')
    const values = done.offset.map(String) as [string, string, string]
    mutate(() => done.bodies.length === 1
      ? applyTransform(revision, { body: done.bodies[0], transform: { kind: 'move', values } })
      : moveBodies(revision, done.bodies, done.offset))
  }, [nudgeCommit])
}

/** The arrow keys, for something being placed on a face: 0.25 mm across it (`which` 0) or up it (1) a press. */
export function usePlaceNudge(nudge?: (which: 0 | 1, by: number) => void) {
  const latest = useRef(nudge)
  latest.current = nudge
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      const [which, sign] = ({ ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, 1], ArrowDown: [1, -1] } as const)[event.key as 'ArrowLeft'] ?? []
      if (!latest.current || which === undefined || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable=true], [role=toolbar], [role=radiogroup], [role=menu], [role=dialog]')) return
      event.preventDefault()
      latest.current(which, sign * NUDGE_STEP)
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
}
