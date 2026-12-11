import type { Preferences } from './preferences'
import type { ExportFormat, ModelImport } from './engine-protocol'

export interface OfferedProject { name: string; data: Uint8Array; token: string }
export interface RecentProject { file: string; name: string; folder: string; missing: boolean }
/** A printer's fit clearances (fits.json keys) and Normal thread clearance, mm; calibrated once measured. */
export interface Calibration { calibrated: boolean; fits: Record<string, number>; thread: number }

/** What preload exposes to the page as `window.simplecad`. */
export interface SimpleCadApi {
  platform: string
  openProject(): Promise<OfferedProject | undefined>
  pendingProject(): Promise<OfferedProject | undefined>
  acceptProject(token: string): Promise<void>
  /** The last projects opened or saved, newest first; only these open by path. */
  recentProjects(): Promise<RecentProject[]>
  openRecentProject(file: string): Promise<OfferedProject>
  forgetRecentProject(file: string): Promise<void>
  onProjectRequested(run: () => void): () => void
  openModel(): Promise<ModelImport | undefined>
  /** Writes to the session's file, or asks where; resolves to the file's name, or nothing if cancelled. */
  saveProject(data: Uint8Array, saveAs: boolean): Promise<string | undefined>
  saveExport(data: Uint8Array, format: ExportFormat): Promise<string | undefined>
  /** Saves a controls profile (`controls.ts`) where asked; resolves to the file's name, or nothing if cancelled. */
  saveControls(text: string): Promise<string | undefined>
  /** The text of a controls profile chosen from a file, or nothing if cancelled; its contents are checked by the caller. */
  openControls(): Promise<{ name: string; text: string } | undefined>
  /** Writes the model as 3MF and opens it in a slicer; resolves to the slicer's name. */
  sendToSlicer(data: Uint8Array): Promise<string>
  /** Hands the saved project file to Simple Vault, which adds it to a vault. */
  sendToVault(): Promise<{ ok: true } | { ok: false; error: string }>
  /** Copied parts on the system clipboard, with their names as plain text for other programs; read back, or undefined
   * when the clipboard holds something else. */
  writeParts(data: Uint8Array, names: string): Promise<void>
  readParts(): Promise<Uint8Array | undefined>
  readCalibration(): Promise<Calibration>
  saveCalibration(measured: Pick<Calibration, 'fits' | 'thread'>): Promise<void>
  confirmDiscard(): Promise<boolean>
  /** The session no longer has a file: the next Save asks where. */
  newFile(): Promise<void>
  /** How long ago a session that did not end cleanly left unsaved work, if one did. */
  pendingRecovery(): Promise<string | undefined>
  /** That work, to open as unsaved; the session then has no file. */
  recoverWork(): Promise<{ name: string; data: Uint8Array } | undefined>
  discardRecovery(): Promise<void>
  /** Closing with unsaved work, the user chose Save: save, then close. Returns the unsubscribe. */
  onSaveAndClose(run: () => void): () => void
  legacyPreferences(): Promise<Preferences | undefined>
  /** `quiet`: the automatic check, at most once a day and silent unless there is an update. */
  checkForUpdates(quiet?: boolean): Promise<void>
  windowMinimize(): Promise<void>
  windowToggleMaximize(): Promise<void>
  windowClose(): Promise<void>
}
