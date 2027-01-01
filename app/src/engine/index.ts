import { copyFileSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { freemem, totalmem } from 'node:os'
import path from 'node:path'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { checkRendererRequest, type BodyHealth, type EngineResponse, type EngineWarning, type Measurement, type MeshFormat, type ModelResult } from '../shared/engine-protocol'
import { defaultPrinter } from '../shared/printing'
import { EngineDocument, type Base, type Project, type Shape } from './document'
import { partsToSend } from '../shared/display'

interface PortLike {
  on(ev: 'message', cb: (e: { data: unknown; ports: PortLike[] }) => void): void
  postMessage(message: EngineResponse | EngineWarning): void
  start(): void
  close(): void
}

type AddonProject = { bodies: { id?: string; name: string; visible: boolean; shape: Shape | null }[]; notes: string[]; project: Project }
interface Addon {
  newProject(): AddonProject
  starterProject(): AddonProject
  openProject(data: Buffer): AddonProject
  exportMesh(format: MeshFormat, parts: ReturnType<EngineDocument['meshParts']>): Buffer
  exportStep(parts: Shape[]): Buffer
  measureShapes(parts: ReturnType<EngineDocument['measurementPicks']>): Measurement[]
  bodyHealth(shape: Shape, minFeature: number): Omit<BodyHealth, 'name'>
  setCalibration(profile?: string): void
  calibrationModel(): Buffer
  crash(): void
}

const parent = (process as unknown as { parentPort: PortLike }).parentPort
/** With SIMPLECAD_TIMING set, when each start-up stage finished, from the process start, for the test logs. */
const timing = (stage: string) => { if (process.env.SIMPLECAD_TIMING) console.error(`[timing] engine ${stage} at ${Math.round(performance.now())} ms`) }
timing('started')
const addon = require(process.env.SIMPLECAD_ENGINE_ADDON!) as Addon
timing('addon loaded')
const buffer = (data: Uint8Array) => Buffer.from(data.buffer, data.byteOffset, data.byteLength)
const opened = ({ bodies, notes, project }: AddonProject) => ({
  bodies: bodies.map(({ id, name, shape }) => ({ id, name, shape: shape ?? null })),
  visible: bodies.map((b) => b.visible), notes, project
})
const autosaveFile = process.env.SIMPLECAD_AUTOSAVE_FILE
/** The newest autosave kept as this session's base, so a restarted engine replays only the edits after it. */
const baseFile = autosaveFile && `${autosaveFile}.base`
function dropBase() {
  // The description first: a base without one is never read.
  if (baseFile) for (const file of [`${baseFile}.json`, baseFile]) rmSync(file, { force: true })
}
function readBase(): Base | undefined {
  try {
    return { meta: JSON.parse(readFileSync(`${baseFile}.json`, 'utf8')), data: readFileSync(baseFile!) }
  } catch {
    return undefined
  }
}
// A new project is empty. Most tests were written on the box it used to hold, and ask for it.
const newProject = () => process.env.SIMPLECAD_STARTER_BOX === '1' ? addon.starterProject() : addon.newProject()
const document = new EngineDocument(() => opened(newProject()), (data) => opened(addon.openProject(buffer(data))),
  () => {
    try { dropBase() } catch { /* the document's own check still refuses a base that does not match */ }
  })
timing('new project made')
let port: PortLike | null = null
let served = false

// The geometry lives outside the JavaScript heap, so V8 saw little reason to collect, and what the history let go
// stayed in memory: 3,000 moves on a copy of a 560-step project passed 4 GB. Every tenth request or replayed edit
// collects; what it frees goes on the next turn of the event loop.
setFlagsFromString('--expose-gc')
const collect = runInNewContext('gc') as () => void
let uncollected = 0
function reclaim() {
  if (++uncollected < 10) return false
  uncollected = 0
  collect()
  return true
}

/** While a session is replayed, which does not yet look unsaved: autosave must not remove its recovery file. */
let restoring = false
async function restore(...args: Parameters<EngineDocument['replay']>) {
  restoring = true
  try {
    const steps = document.replay(...args)
    let next
    while (!(next = steps.next()).done) if (reclaim()) await new Promise((resolve) => setImmediate(resolve))
    timing(`restored ${args[0].edits.length} edits, ${document.keptEdits} of them from the base`)
    return next.value
  } finally {
    restoring = false
  }
}

/** Named fits rebuild with the printer's saved calibration, as in SimpleCAD 0.4; read again after each save. */
function calibrate() {
  let profile: string | undefined
  try {
    profile = readFileSync(process.env.SIMPLECAD_PRINTER_PROFILE!, 'utf8')
  } catch {
    // Not calibrated.
  }
  try {
    addon.setCalibration(profile)
  } catch {
    // A damaged file is an uncalibrated printer, as 0.4's load_measurements has it.
    addon.setCalibration(undefined)
  }
}
calibrate()

/** The parts the window holds: those of the last model result it was sent. A large project's unchanged bodies are
 * not sent again on every step: copying UPS Atlas's whole mesh to the window cost each step 15–30 ms here, and as
 * much again there. */
let held = new Set<number>()
function forWindow(result: unknown) {
  if (!result || typeof result !== 'object' || !('checkpoint' in result) || !('shape' in result)) return result
  const { shape, ...rest } = result as ModelResult
  const parts = document.lastParts
  if (shape.ranges.length !== parts.length || shape.ranges.some((range, i) => range.body !== parts[i].body)) return result
  const out = partsToSend(parts, held)
  held = out.held
  return { ...rest, parts: out.sent }
}

async function onRenderer(channel: PortLike, data: unknown) {
  const rawId = data && typeof data === 'object' && 'id' in data ? data.id : undefined
  const id = typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId >= 0 ? rawId : -1
  const started = performance.now()
  try {
    const req = checkRendererRequest(data)
    let result
    switch (req.op) {
      case 'model': result = document.model(); break
      case 'reset': result = document.reset(req.revision); break
      case 'restore': result = await restore(req.checkpoint, req.data, req.imports, readBase()); break
      case 'open': result = document.open(req.data, req.name, req.revision, req.recovered); break
      case 'preview':
      case 'previewFace':
      case 'previewShape':
      case 'previewSavedStep':
      case 'previewTransform':
      case 'previewBodyOperation':
      case 'previewEdgeFinish':
      case 'previewHinge':
      case 'previewClipJoint':
      case 'previewThreadedConnection':
      case 'previewArrange':
      case 'previewOrganizer':
      case 'previewSectionReplace':
      case 'previewConstruction':
      case 'previewSketchSolid':
      case 'previewStack':
      case 'previewJoin':
      case 'previewLineUp': result = document.preview(req, req.revision); break
      case 'connectFaces': result = document.connectFaces(req.revision, req.bodies, req.threaded); break
      case 'suggestFits': result = document.suggestFits(req.revision, req.bodies, req.target); break
      case 'copyParts': result = document.copyParts(req.revision, req.bodies); break
      case 'apply':
      case 'applyFace':
      case 'applyStack':
      case 'applyJoin':
      case 'applyLineUp':
      case 'applyTransform':
      case 'applyBodyOperation':
      case 'applyEdgeFinish':
      case 'applyHinge':
      case 'applyClipJoint':
      case 'applyThreadedConnection':
      case 'applyConstruction':
      case 'applyArrange':
      case 'applyOrganizer':
      case 'applySectionReplace':
      case 'group':
      case 'plate':
      case 'threadGauges':
      case 'moveBodies':
      case 'ungroup':
      case 'appearance':
      case 'rename':
      case 'deleteBodies':
      case 'deleteStep':
      case 'importModel':
      case 'repairInput':
      case 'keepLastGood':
      case 'editSavedStep':
      case 'applySketchDraft':
      case 'applySketchSolid':
      case 'createShape': result = document.apply(req, req.revision); break
      case 'readSketch': result = document.readSketch(req.revision, req.sketchId); break
      case 'snapPoints': result = document.snapPoints(req.revision, req.body); break
      case 'closestPoint': result = document.closestPoint(req.revision, req.face, req.edge, req.point); break
      case 'deletePlan': result = document.deletePlan(req.revision, req, req.choice); break
      case 'solveSketch': result = document.solveSketch(req.revision, req.recipe); break
      case 'show': result = document.setVisible(req.body, req.visible, req.revision); break
      case 'save': result = new Uint8Array(document.save(req.revision)); break
      case 'measure': result = addon.measureShapes(document.measurementPicks(req.revision, req.picks)); break
      case 'roundFaces': result = document.roundFaces(req.revision, req.faces); break
      case 'extents': result = document.extents(req.revision, req.bodies); break
      case 'textFrame': result = document.textFrame(req.revision, req.face); break
      case 'switchFit': result = document.switchFit(req.revision, req.face, req.slideOnV); break
      case 'fittedKinds': result = document.fittedKinds(req.revision, req.face); break
      case 'holeSteps': result = document.holeSteps(req.revision, req.face); break
      case 'textureStep': result = document.isTextureOf(req.revision, req.face, req.step) ? 'yes' : ''; break
      case 'calibrate': calibrate(); result = ''; break
      case 'calibrationModel': result = new Uint8Array(addon.calibrationModel()); break
      case 'health': result = document.exportShapes(req.revision).map(({ name, shape }) => ({ name, ...addon.bodyHealth(shape, defaultPrinter.minFeature) })); break
      case 'export': result = new Uint8Array(req.format === 'step'
        ? addon.exportStep(document.exportShapes(req.revision).map(({ shape }) => shape))
        : addon.exportMesh(req.format, document.meshParts(req.revision))); break
      case 'saved': result = document.markSaved(req.revision); break
      case 'undo': result = document.step(-1, req.revision); break
      case 'redo': result = document.step(1, req.revision); break
      case 'restartEngine':
        // The newest work becomes the base the next engine starts from; a failed copy still leaves the older one.
        if (autosaveFile) autosave(autosaveFile)
        result = 'restarting'
        // After the reply. The window restores the session in the engine that is started in this one's place.
        setTimeout(() => process.exit(1), 100)
        break
      case 'crash':
        if (process.env.SIMPLECAD_ENGINE_DRILL !== '1') throw new Error('Not available')
        // A real segfault inside the OCCT shim, not an orderly exit.
        addon.crash()
    }
    const handled = performance.now()
    channel.postMessage({ id, ok: true, result: forWindow(result!) as NonNullable<typeof result> })
    if (!served) timing(`first request (${req.op}) answered`)
    // Each request's cost, by stage, for profiling a large project (SIMPLECAD_TIMING=1).
    else timing(`${req.op}: handled in ${Math.round(handled - started)} ms, posted in ${Math.round(performance.now() - handled)} ms`)
    served = true
    // After the reply, so the window does not wait on it.
    if (reclaim()) checkMemory()
    // The window shows the project first; the next request waits at most this long.
    if (req.op === 'open' || req.op === 'restore') setImmediate(() => document.warm())
  } catch (err) {
    channel.postMessage({ id, ok: false, error: (err as Error).message })
  }
}

// Unsaved work goes to this session's recovery file every so often, beside the requests: written whole and
// moved into place, so a crash mid-write leaves the last one. Saved work needs none.
/** The model last written: writing a large project holds up every request, so not again until it changes. */
let autosaved: number | undefined
function autosave(file: string) {
  if (restoring) return
  try {
    if (!document.unsaved) {
      autosaved = undefined
      warn('autosave', '')
      return rmSync(file, { force: true })
    }
    if (document.version === autosaved) return warn('autosave', '')
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(`${file}.part`, document.snapshot())
    renameSync(`${file}.part`, file)
    keepBase(file)
    autosaved = document.version
    warn('autosave', '')
  } catch (error) {
    // Autosave must never interrupt the work it protects, but the user has to know it is not protected.
    const reason = (error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'The disk is full.' : (error as Error).message
    warn('autosave', `SimpleCAD could not write its recovery copy. Save your project now: work since the last copy would be lost if SimpleCAD closed unexpectedly. ${reason}`)
  }
}

/** What the window has been told is wrong, so each thing is said once while it lasts. */
const warned = new Set<EngineWarning['warning']>()
function warn(warning: EngineWarning['warning'], message: string) {
  if (!port || warned.has(warning) === !!message) return
  if (message) warned.add(warning)
  else warned.delete(warning)
  port.postMessage({ warning, message })
}

/** Little memory left to the system, or half of it held by this engine: said before an edit fails for want of it. */
function checkMemory() {
  const limit = Number(process.env.SIMPLECAD_MEMORY_WARN_MB) * 1e6 || totalmem() / 2
  // macOS counts memory it can reclaim at once as in use, so only the engine's own size is judged there.
  const short = process.platform !== 'darwin' && freemem() < 400e6
  warn('memory', short || process.memoryUsage().rss > limit
    ? 'SimpleCAD is running short of memory. Save your project. Restarting the engine frees memory and keeps your work and its history.'
    : '')
}
/** The autosave just written is also the base when it holds the newest point: linked, so it costs no second write. */
function keepBase(file: string) {
  const meta = document.baseMeta()
  if (!meta) return
  dropBase()
  rmSync(`${baseFile}.part`, { force: true })
  try {
    linkSync(file, `${baseFile}.part`)
  } catch {
    // A file system without hard links.
    copyFileSync(file, `${baseFile}.part`)
  }
  renameSync(`${baseFile}.part`, baseFile!)
  writeFileSync(`${baseFile}.json.part`, JSON.stringify(meta))
  renameSync(`${baseFile}.json.part`, `${baseFile}.json`)
  document.keptBase(meta)
  timing(`base kept at edit ${meta.edits}`)
}
setInterval(() => {
  if (autosaveFile) autosave(autosaveFile)
  checkMemory()
}, Number(process.env.SIMPLECAD_AUTOSAVE_SECONDS) * 1000 || 90_000)

// One request at a time: a replay pauses, and nothing may see or change the half-restored session.
let requests = Promise.resolve()

parent.on('message', (e) => {
  const m = e.data as { type?: string }
  if (m?.type !== 'port') return
  port?.close()
  // A new window holds no parts yet, and has been warned of nothing.
  held = new Set()
  warned.clear()
  const channel = e.ports[0]
  port = channel
  channel.on('message', (ev) => { requests = requests.then(() => onRenderer(channel, ev.data)) })
  channel.start()
})
