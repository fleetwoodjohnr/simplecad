// The start screen (0.9): in an empty, unsaved project, the ways to begin and the last projects opened. It sits in the
// view and blocks nothing: any tool or shortcut works around it.
import { useEffect, useState } from 'react'
import { FileInput, FolderOpen, LayoutDashboard, Shapes, X } from 'lucide-react'
import type { RecentProject } from '@/shared/ipc-types'
import { IconBtn, cx } from '../ui'

const start = 'flex flex-col items-center gap-1.5 rounded-xl border border-border bg-panel px-3 py-3 text-xs font-medium hover:border-accent hover:bg-accent-soft disabled:pointer-events-none disabled:opacity-40'

export function StartScreen({ ready, onShape, onOrganizer, onOpen, onImport, onRecent }: {
  ready: boolean; onShape: () => void; onOrganizer: () => void; onOpen: () => void; onImport: () => void; onRecent: (file: string) => void
}) {
  const [recent, setRecent] = useState<RecentProject[]>()
  useEffect(() => { void window.simplecad.recentProjects().then(setRecent, () => setRecent([])) }, [])
  const forget = (file: string) => void window.simplecad.forgetRecentProject(file).then(() => setRecent((now) => now?.filter((each) => each.file !== file)))
  return (
    <section aria-label="Start" className="w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-border bg-elev/95 p-4 shadow-lg backdrop-blur">
      <h2 className="mb-3 text-[15px] font-semibold">Start a project</h2>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={start} disabled={!ready} onClick={onShape}><Shapes className="size-5 text-accent-ink" aria-hidden />New shape</button>
        <button type="button" className={start} disabled={!ready} onClick={onOrganizer}><LayoutDashboard className="size-5 text-accent-ink" aria-hidden />Drawer organizer</button>
        <button type="button" className={start} disabled={!ready} onClick={onOpen}><FolderOpen className="size-5 text-accent-ink" aria-hidden />Open…</button>
        <button type="button" className={start} disabled={!ready} onClick={onImport}><FileInput className="size-5 text-accent-ink" aria-hidden />Import…</button>
      </div>
      {!!recent?.length && <>
        <h3 className="mb-1 mt-4 text-[11px] font-semibold uppercase tracking-wide text-text-3">Recent projects</h3>
        <ul aria-label="Recent projects" className="grid gap-0.5">
          {recent.map(({ file, name, folder, missing }) => <li key={file} className="group flex items-center gap-1">
            <button type="button" disabled={!ready || missing} title={missing ? `${file} is gone` : file} onClick={() => onRecent(file)}
              className={cx('flex min-w-0 flex-1 items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-hover disabled:pointer-events-none', missing && 'opacity-45')}>
              <span className="truncate">{name}</span>
              <span className="min-w-0 truncate text-[11px] text-text-3">{missing ? 'missing' : folder}</span>
            </button>
            <IconBtn size="sm" label={`Remove ${name} from the list`} onClick={() => forget(file)}><X className="size-3.5" /></IconBtn>
          </li>)}
        </ul>
      </>}
    </section>
  )
}
