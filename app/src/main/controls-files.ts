import { dialog, type BrowserWindow } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { MOST_PROFILE_CHARACTERS } from '../shared/controls'

const filters = [{ name: 'SimpleCAD controls', extensions: ['json'] }]

/** Saves a controls profile where asked; resolves to the file's name, or nothing if cancelled. */
export async function saveControlsFile(window: BrowserWindow, text: unknown) {
  if (typeof text !== 'string' || !text || text.length > MOST_PROFILE_CHARACTERS) throw new Error('Invalid controls data.')
  const choice = await dialog.showSaveDialog(window, { defaultPath: 'SimpleCAD controls.json', filters, properties: ['showOverwriteConfirmation'] })
  if (choice.canceled || !choice.filePath) return
  await writeFile(choice.filePath, text, 'utf8')
  return path.basename(choice.filePath)
}

/** A controls profile's text, from a file chosen; not read at all if it is larger than a profile can be. The renderer
 * checks what it holds. */
export async function openControlsFile(window: BrowserWindow) {
  const choice = await dialog.showOpenDialog(window, { properties: ['openFile'], filters })
  if (choice.canceled || !choice.filePaths.length) return
  const target = choice.filePaths[0]
  if ((await stat(target)).size > MOST_PROFILE_CHARACTERS * 4) throw new Error('That file is too large to be a controls file.')
  return { name: path.basename(target), text: await readFile(target, 'utf8') }
}
