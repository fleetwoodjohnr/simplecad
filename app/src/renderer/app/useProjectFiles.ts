// New, open, save, export, import and recovery: everything that reads or writes a project file.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ExportFormat, ModelResult } from '@/shared/engine-protocol'
import type { OfferedProject } from '@/shared/ipc-types'
import { exportModel, importModel, markSaved, openProject, resetModel, saveModel } from '../state/engine'

/** Runs a change to the model, one at a time; `reframe` fits the view to the result, and `keep` names the chosen
 * parts to keep chosen after it. */
export type Mutate = (run: () => Promise<ModelResult | undefined>, reframe?: boolean, keep?: number[]) => void

export function useProjectFiles({ busy, dirty, revision, mutate }: {
  busy: boolean
  /** The shown model differs from the saved file. */
  dirty: boolean
  revision?: number
  mutate: Mutate
}) {
  const [fileName, setFileName] = useState('Untitled')
  const [projectRequested, setProjectRequested] = useState(true)
  /** How long ago a crashed session left unsaved work, while that is on offer. */
  const [recovery, setRecovery] = useState<string>()
  /** Set once the close is allowed, so the unsaved-work guard lets it through. */
  const closing = useRef(false)
  // Layout effects run as the screen changes, so a close right after a save or an edit goes by what the title shows.
  // A guard added and removed by an ordinary effect ran after it: a close just after saving still asked.
  const dirtyNow = useRef(dirty)
  useLayoutEffect(() => { dirtyNow.current = dirty }, [dirty])
  useLayoutEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (closing.current || !dirtyNow.current) return
      event.preventDefault()
      event.returnValue = false
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [])
  const start = () => {
    if (revision === undefined) return
    mutate(async () => {
      if (dirty && !await window.simplecad.confirmDiscard()) return
      // Save must not write the new model over the file open until now.
      await window.simplecad.newFile()
      const next = await resetModel(revision)
      setFileName('Untitled')
      return next
    }, true)
  }

  const open = () => {
    if (revision === undefined) return
    mutate(async () => {
      if (dirty && !await window.simplecad.confirmDiscard()) return
      const file = await window.simplecad.openProject()
      return file ? finishOpen(revision, file) : undefined
    }, true)
  }
  /** A project from the recent list (the start screen's). */
  const openRecent = (target: string) => {
    if (revision === undefined) return
    mutate(async () => {
      if (dirty && !await window.simplecad.confirmDiscard()) return
      return finishOpen(revision, await window.simplecad.openRecentProject(target))
    }, true)
  }
  const finishOpen = async (revision: number, file: OfferedProject) => {
    const next = await openProject(revision, file.data, file.name)
    await window.simplecad.acceptProject(file.token)
    setFileName(file.name)
    return next
  }
  useEffect(() => window.simplecad.onProjectRequested(() => setProjectRequested(true)), [])
  useEffect(() => {
    if (busy || revision === undefined || !projectRequested) return
    setProjectRequested(false)
    mutate(async () => {
      const file = await window.simplecad.pendingProject()
      if (!file || (dirty && !await window.simplecad.confirmDiscard())) return
      return finishOpen(revision, file)
    }, true)
  }, [busy, dirty, projectRequested, revision])

  // Marked saved only once the file is written: a cancelled dialog or a failed write leaves the work unsaved.
  // `after` runs once the file is written (sending it to Simple Vault, say).
  const save = (saveAs: boolean, close = false, after?: () => Promise<void>) => {
    if (revision === undefined) return
    mutate(async () => {
      const name = await window.simplecad.saveProject(await saveModel(revision), saveAs)
      if (!name) return
      setFileName(name)
      const next = await markSaved(revision)
      await after?.()
      if (close) {
        closing.current = true
        void window.simplecad.windowClose()
      }
      return next
    })
  }
  const saveRef = useRef(save)
  const exportProject = (format: ExportFormat) => {
    if (revision === undefined) return
    mutate(async () => {
      await window.simplecad.saveExport(await exportModel(revision, format), format)
      return undefined
    })
  }
  const importSolid = () => {
    if (revision === undefined) return
    mutate(async () => {
      const file = await window.simplecad.openModel()
      return file ? importModel(revision, file) : undefined
    }, true)
  }
  saveRef.current = save
  // The close box can ask while something is still running, a save included; it waits rather than being dropped.
  const [saveAndClose, setSaveAndClose] = useState(false)
  useEffect(() => window.simplecad.onSaveAndClose(() => setSaveAndClose(true)), [])
  useEffect(() => {
    if (!saveAndClose || busy) return
    setSaveAndClose(false)
    saveRef.current(false, true)
  }, [saveAndClose, busy])

  // Offered once, beside the work rather than in front of it (SimpleCAD 0.4's recovery_bar.py says why).
  useEffect(() => { void window.simplecad.pendingRecovery().then(setRecovery) }, [])
  const recover = () => {
    if (revision === undefined) return
    setRecovery(undefined)
    mutate(async () => {
      if (dirty && !await window.simplecad.confirmDiscard()) return
      const work = await window.simplecad.recoverWork()
      if (!work) return
      const next = await openProject(revision, work.data, work.name, true)
      setFileName('Recovered work')
      return next
    }, true)
  }
  const discardRecovery = () => {
    setRecovery(undefined)
    void window.simplecad.discardRecovery()
  }
  return { fileName, start, open, openRecent, save, saveRef, exportProject, importSolid, recovery, recover, discardRecovery }
}
