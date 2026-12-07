import { useState } from 'react'
import { SNAP_KINDS, type Preferences, type SnapKind } from '@/shared/preferences'
import { Btn, Modal, Segmented, inputCls } from '../ui'
import { ControlsSettings } from './ControlsSettings'
import { version } from '../../../package.json'

const snapChoices: Record<SnapKind, string> = {
  vertex: 'Corners', intersection: 'Edge crossings', center: 'Circle and arc centres', reference: 'Construction geometry',
  origin: 'Origin', midpoint: 'Edge midpoints', face: 'Face centres', part: 'Part centres', axis: 'Cylinder axes',
  edge: 'Points on edges', grid: 'Grid points', surface: 'Points on faces'
}

export function PreferencesDialog({ current, onApply, onClose, start = 'general' }: {
  /** The tab it opens on: the shortcut sheet opens it on Controls. */
  start?: 'general' | 'controls'
  current: Preferences
  onApply: (preferences: Preferences) => void
  onClose: () => void
}) {
  const [next, setNext] = useState(current)
  const [section, setSection] = useState<'general' | 'controls'>(start)
  const set = (patch: Partial<Preferences>) => setNext((previous) => ({ ...previous, ...patch }))
  // Apply and Cancel sit in the dialog's own footer, which stays while the settings scroll.
  return <Modal title="Settings" open onOpenChange={(open) => { if (!open) onClose() }} footer={<>
    <Btn type="button" onClick={onClose}>Cancel</Btn>
    <Btn type="submit" form="settings" variant="primary">Apply</Btn>
  </>}>
    <Segmented label="Settings section" value={section} onChange={setSection}
      options={[{ value: 'general', label: 'General' }, { value: 'controls', label: 'Controls' }]} />
    {section === 'controls' && <div className="pt-3">
      <ControlsSettings controls={next} onChange={(controls) => set(controls)} />
    </div>}
    <form id="settings" className="grid gap-3 pt-3 text-sm" onSubmit={(event) => { event.preventDefault(); onApply(next) }}>
      {section === 'general' && <>
      <label className="grid gap-1">Theme
        <select aria-label="Theme" className={inputCls} value={next.theme}
          onChange={(event) => set({ theme: event.target.value as Preferences['theme'] })}>
          <option value="system">Follow system</option><option value="light">Light</option><option value="dark">Dark</option>
        </select>
      </label>
      <label className="grid gap-1">Display units
        <select aria-label="Display units" className={inputCls} value={next.displayUnit}
          onChange={(event) => set({ displayUnit: event.target.value as Preferences['displayUnit'] })}>
          <option value="mm">Millimetres</option><option value="cm">Centimetres</option>
          <option value="m">Metres</option><option value="in">Inches</option>
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={next.snap} onChange={(event) => set({ snap: event.target.checked })} />
        Snap when dragging
      </label>
      <label className="grid gap-1">Move increment (mm)
        <input type="number" min="0.01" max="100" step="any" className={inputCls} required value={next.moveStep}
          onChange={(event) => set({ moveStep: Number(event.target.value) })} />
      </label>
      <label className="grid gap-1">Rotation increment (°)
        <input type="number" min="1" max="180" step="any" className={inputCls} required value={next.rotationSnap}
          onChange={(event) => set({ rotationSnap: Number(event.target.value) })} />
      </label>
      <fieldset className="grid gap-1.5 border-t border-border pt-3">
        <legend className="pb-1 font-medium">Snapping</legend>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
          {SNAP_KINDS.map((kind) => <label key={kind} className="flex items-center gap-2">
            <input type="checkbox" checked={!next.snapOff.includes(kind)}
              onChange={(event) => set({ snapOff: event.target.checked ? next.snapOff.filter((off) => off !== kind) : [...next.snapOff, kind] })} />
            {snapChoices[kind]}
          </label>)}
        </div>
        <label className="grid gap-1">Snap distance (pixels)
          <input type="number" min="6" max="60" step="1" className={inputCls} required value={next.snapRadius}
            onChange={(event) => set({ snapRadius: Number(event.target.value) })} />
        </label>
        <p className="text-text-2">Hold Shift while measuring to take the point under the pointer without snapping.</p>
      </fieldset>
      <fieldset className="grid gap-1.5 border-t border-border pt-3">
        <legend className="pb-1 font-medium">Updates</legend>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={next.updateCheck} onChange={(event) => set({ updateCheck: event.target.checked })} />
          Check for updates automatically
        </label>
        <div className="flex items-center justify-between gap-2 text-text-2">
          <span>Version {version}</span>
          <Btn type="button" size="sm" onClick={() => void window.simplecad.checkForUpdates()}>Check now</Btn>
        </div>
      </fieldset>
      </>}
    </form>
  </Modal>
}
