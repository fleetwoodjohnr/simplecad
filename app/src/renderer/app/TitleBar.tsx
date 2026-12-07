// The window's one slim bar (0.9): the mark, the File menu and the project's name on the left; how the model is shown,
// command search and the theme on the right; and drawn window controls where the system does not draw its own.

import { useEffect, useState, type ReactNode } from 'react'
import { Minus, Moon, Square, Sun, X } from 'lucide-react'
import { IconBtn } from '../ui'
import logo from '../../../resources/icon.svg'

function useOverlayInset(): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const wco = (navigator as Navigator & { windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect(): DOMRect; addEventListener(t: string, f: () => void): void; removeEventListener(t: string, f: () => void): void } }).windowControlsOverlay
    if (!wco) return
    const update = () => setInset(wco.visible ? Math.max(0, window.innerWidth - wco.getTitlebarAreaRect().right) : 0)
    update()
    wco.addEventListener('geometrychange', update)
    return () => wco.removeEventListener('geometrychange', update)
  }, [])
  return inset
}

export function TitleBar({ dark, onToggleTheme, project, dirty, file, edit, view }: {
  dark: boolean; onToggleTheme: () => void; project: string; dirty: boolean; file: ReactNode; edit: ReactNode; view: ReactNode
}) {
  const isMac = window.simplecad.platform === 'darwin'
  const inset = useOverlayInset()
  const customControls = !isMac && inset === 0

  return (
    <header className="drag @container flex h-11 shrink-0 items-center gap-1 border-b border-border bg-panel pr-2" style={{ paddingLeft: isMac ? 80 : 10, paddingRight: inset ? inset + 8 : undefined }}>
      <img src={logo} alt="" width={20} height={20} className="mr-1" />
      <div role="toolbar" aria-label="Project" className="flex min-w-0 flex-1 items-center gap-1">
        <div className="no-drag flex items-center">{file}</div>
        <span className="ml-1 min-w-0 truncate rounded-md px-2 py-1 text-xs text-text-2" title={project}>
          {dirty ? `${project} •` : project}
        </span>
        <div className="no-drag flex items-center gap-0.5">{edit}</div>
        <div className="h-full flex-1" />
        <div className="no-drag flex items-center gap-0.5">{view}</div>
      </div>
      <div className="no-drag ml-1 flex items-center gap-0.5 border-l border-border pl-1">
        <IconBtn label={dark ? 'Light mode' : 'Dark mode'} onClick={onToggleTheme} data-testid="theme-toggle">
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </IconBtn>
      </div>
      {customControls && (
        <div className="no-drag -mr-2 ml-2 flex h-full items-stretch">
          <button aria-label="Minimize" onClick={() => window.simplecad.windowMinimize()} className="flex w-11 items-center justify-center text-text-2 hover:bg-hover">
            <Minus className="size-4" />
          </button>
          <button aria-label="Maximize" onClick={() => window.simplecad.windowToggleMaximize()} className="flex w-11 items-center justify-center text-text-2 hover:bg-hover">
            <Square className="size-3.5" />
          </button>
          <button aria-label="Close window" onClick={() => window.simplecad.windowClose()} className="flex w-11 items-center justify-center text-text-2 hover:bg-[#e81123] hover:text-white">
            <X className="size-4" />
          </button>
        </div>
      )}
    </header>
  )
}
