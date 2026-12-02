// Copied parts on the system clipboard (brief item 10): their project as a web custom format, and their names as plain
// text. What's read back is anything any program put there: the engine checks it as it checks an imported file.
import { clipboard, ClipboardItem } from 'electron'
import { MAX_PROJECT_BYTES } from '../shared/engine-protocol'

const PARTS = 'web application/x-simplecad-parts'

export async function writeParts(data: unknown, names: unknown): Promise<void> {
  if (!(data instanceof Uint8Array) || !data.length || data.length > MAX_PROJECT_BYTES || typeof names !== 'string' || names.length > 4096) {
    throw new Error('These parts are too large to copy.')
  }
  await clipboard.write([new ClipboardItem({ 'text/plain': names, [PARTS]: new Blob([data as Uint8Array<ArrayBuffer>]) })])
}

export async function readParts(): Promise<Uint8Array | undefined> {
  const item = (await clipboard.read()).find((item) => item.types.includes(PARTS))
  if (!item) return
  const blob = await item.getType(PARTS) as Blob
  if (blob.size > MAX_PROJECT_BYTES) throw new Error('The copied parts are too large to paste.')
  return new Uint8Array(await blob.arrayBuffer())
}
