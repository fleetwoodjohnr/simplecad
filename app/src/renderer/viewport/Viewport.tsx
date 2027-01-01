import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react'
import {
  AmbientLight, AxesHelper, HemisphereLight, BackSide, Box3, BufferGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, GridHelper, LineBasicMaterial, LineSegments,
  MOUSE, Material, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Plane, PlaneGeometry, Quaternion, Raycaster, Scene,
  Vector2, Vector3, WebGLRenderer
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { ArrowUpDown, Move, RotateCw, Scaling } from 'lucide-react'
import type { DisplayShape, SnapCandidate, Vec3, ViewFrame } from '@/shared/engine-protocol'
import { DEFAULT_PART_COLOUR, SELECTION_COLOUR, defaultMode, pickThrough, rangesIn, seeThrough, selectionColour, type PartLook, type ViewMode } from './display'
import { isMac } from '../app/commands'
import { clickActionFor, controlsAction, dragActionFor, effectiveMouse, mouseBindingOf, type MouseBindings } from '@/shared/controls'
import { bodiesInRect, edgeGeometry, faceAtTriangle, facePrism, indexedGeometry, indicesOf, pickByRuns, surfaceGeometry } from './geometry'
import { crossings, kindLabel, nearRay, nearestSnap, onAxis, onGrid, partSnaps, type PartSnaps, type Segment, type SnapKind, type SnapPoint } from './snapping'
import { viewportTransform, type TransformView } from './transform'

/** A handle dragged on the model, shown at each of its points: along `axis` it reads millimetres along it;
 * without one, millimetres dragged on screen at its depth (a round's radius). Drags snap to 0.25 mm, Shift for free,
 * Ctrl for 0.05 mm, as 0.2.0's did. */
export interface ModelHandle {
  key: string
  label: string
  at: Vec3[]
  axis?: Vec3
  /** What the drag reads beside the cursor. */
  reading: (value: number) => string
  onDrag?: (value: number, commit: boolean) => void
  /** Dragged across a plane instead: its two directions, each 1 mm long, and how far along each (`reading` gets the
   * distance). `reach` is how near, in mm along each, a snap may catch (the same on screen both ways): none with Shift
   * held. `pressed` is where it was pressed, from `at`. */
  across?: [Vec3, Vec3]
  /** Half the width and half the height of what it moves, as directions in the model: a press anywhere in that box
   * drags it too, not only one on its dot. */
  grab?: [Vec3, Vec3]
  icon?: 'move' | 'turn' | 'size'
  /** Which way to stand clear of `at` on screen, so handles don't pile up on something small. */
  lift?: Vec3
  /** The one whose numbers show. */
  chosen?: boolean
  onAcross?: (first: number, second: number, commit: boolean, reach: [number, number], pressed: [number, number]) => void
  /** How a placed joint rates: its dot's colour. */
  tone?: 'ok' | 'thin' | 'invalid'
  /** Ticked, to be worked on with others (drawn ringed), and what Ctrl or Cmd with a click does to that. */
  ticked?: boolean
  onTick?: () => void
  onCancel: () => void
}

/** The camera's field of view, degrees: in perspective, and as narrow as makes a view parallel to the eye. */
const PERSPECTIVE_FOV = 35
const PARALLEL_FOV = 1
/** How far a lifted handle stands clear, on screen. */
const LIFT_PIXELS = 24
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
/** Where a ray meets the plane through `at` along two directions at right angles, in mm along each. */
function alongPlane(at: Vec3, [first, second]: [Vec3, Vec3], origin: Vec3, direction: Vec3): [number, number] | undefined {
  const normal = new Vector3(...first).cross(new Vector3(...second)).toArray()
  const depth = dot(at.map((v, i) => v - origin[i]), normal) / dot(direction, normal)
  if (!Number.isFinite(depth) || depth <= 0) return undefined
  const from = origin.map((v, i) => v + direction[i] * depth - at[i])
  return [dot(from, first), dot(from, second)]
}

/** How near, on screen, a dragged joint snaps. */
const SNAP_PIXELS = 8
const icons = { move: Move, turn: RotateCw, size: Scaling } as const
const tones = { ok: 'bg-success', thin: 'bg-warn', invalid: 'bg-danger' } as const

/** The step a drag snaps to: 0.25 mm, free with Shift, 0.05 mm with Ctrl. */
export const snapStep = (event: { shiftKey: boolean; ctrlKey: boolean }) => event.shiftKey ? 0 : event.ctrlKey ? 0.05 : 0.25
export const snapped = (value: number, step: number) => Math.round((step ? Math.round(value / step) * step : value) * 100) / 100

interface Props {
  /** Guidance over an empty view; it takes no clicks. */
  hint?: string
  shape?: DisplayShape
  shown?: DisplayShape
  selected?: number
  /** The parts a Stack is moving: their ghosts stay where they were, and clicks there pick them only when nothing
   * else is under the pointer. */
  placingBodies?: number[]
  transform?: TransformView
  /** How each body is drawn, by index (`display.ts`); bodies it does not list are drawn the default way. */
  modes: ViewMode[]
  /** Each body's own colour and opacity, by index; a part without any looks as parts do by default. Parts drawn
   * see-through or as wireframe keep their own look: opacity and X-ray are two settings. */
  looks?: (PartLook | undefined)[]
  xrayOpacity: number
  /** A standard view: the camera goes round to look from this side when `key` changes, keeping its distance. */
  look?: { key: number; from: Vec3 }
  /** The view is parallel (orthographic): a very narrow view from far away, so parts are drawn the size they are. */
  parallel?: boolean
  /** The reference grid shows (it does unless this says not). */
  showGrid?: boolean
  /** Section view: the parts past `at` along the axis (or short of it, flipped) are cut away; nothing there is picked. */
  section?: { axis: 0 | 1 | 2; at: number; flip: boolean }
  /** What each button does (Settings > Controls); its defaults where not given. */
  mouse?: MouseBindings
  /** The parts the next Fit view frames (all of them, when none). */
  fitBodies?: number[]
  /** The view's own controls while it needs them, in its bottom left corner. */
  corner?: ReactNode
  /** In the middle of an empty view: the start screen. */
  welcome?: ReactNode
  canPull: boolean
  frame: number
  readViewFrame: RefObject<(() => ViewFrame) | undefined>
  /** A click: the face under it (none on empty space), and whether Shift, Ctrl or Cmd was held to add. */
  onSelect: (face?: number, point?: Vec3, adding?: boolean) => void
  /** A click on empty space while a tool has something to apply; unset, it is a pick of nothing. */
  onFinish?: () => void
  /** A box dragged from empty space: the bodies it took (right to left: any it touches), and whether to add them. */
  onBoxSelect?: (bodies: number[], adding: boolean) => void
  /** A double-click on a part. */
  onOpenBody?: (body: number) => void
  /** The chosen parts, tinted (a gizmo on them tints them itself). */
  chosen?: number[]
  /** Combine's parts by what they do: the kept part (tinted as chosen) and the tools, drawn see-through in the
   * operation's colour over the model or its preview. Clicks pick the model under a preview while it is set. */
  roles?: { kept?: number; tools: number[]; operation: string }
  /** 0.2.0's point-to-point Measure: the pointer snaps to corners, centres, midpoints and face centres; a click picks
   * the snapped point. The points picked so far are drawn with the line between them and its length. */
  measurePoints?: { points: Vec3[]; format: (mm: number) => string; onPick: (snap: SnapPoint) => void }
  /** What the pointer snaps to (`snapping.ts`): a part's points, fetched once, reference points, the kinds switched
   * off and how near in pixels. */
  snaps?: { load: (body: number) => Promise<SnapCandidate[]>; off: SnapKind[]; radius: number; references: Vec3[]
    /** Each listed part's exact box, [x0, y0, z0, x1, y1, z1], for a drag's magnets. */
    boxes?: (bodies: number[]) => Promise<(number[] | null)[]> }
  /** Words at model points, kept in place as the view turns: Stack & Place's guide lengths ("Left 3 mm"). */
  labels?: { at: Vec3; text: string }[]
  onDrag: (distance: number, commit: boolean) => void
  onDragCancel: () => void
  onError: (error: string) => void
  /** A right click that did not drag (a drag turns the view): the face under it, or none, and where it was. */
  onContextMenu?: (face: number | undefined, x: number, y: number) => void
  /** Tools for the selection, shown beside the selected face (docked at the bottom when it is off screen). */
  overlay?: ReactNode
  /** While set, a click picks the model edge under it (display edge index) instead of a face. */
  onPickEdge?: (edge: number, point: Vec3) => void
  pickedEdges?: number[]
  /** Closed rings drawn over the model: a face pattern's usable region. */
  outline?: Vec3[][]
  /** The outline is part of what the view is framed for. */
  fitOutline?: boolean
  /** Bodies of the displayed shape tinted red: those a face pattern could not fit. */
  marked?: number[]
  /** Handles dragged on the model: an edge's round, a split plane's. */
  handles?: ModelHandle[]
  /** Text's flat letters where they are being put, over the model until the exact shape is built: their middle, their
   * own two directions (as long as they are scaled), and their triangles from the middle. */
  letters?: { at: Vec3; x: Vec3; y: Vec3; points: [number, number][]; indices: number[] }
  /** Lengths typed on the model, each kept at its point as the view turns. */
  dimensions?: { key: string; at: Vec3; field: ReactNode }[]
  /** A plane drawn through the model (Split's): its centre, normal and half-size. */
  plane?: { centre: Vec3; normal: Vec3; size: number }
  /** A click within a few pixels of an edge, while nothing is open: that edge, and whether to add. */
  onSelectEdge?: (edge: number, point: Vec3, adding: boolean) => void
}

export function Viewport(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const handle = useRef<HTMLButtonElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const reading = useRef<HTMLSpanElement>(null)
  /** The swept volume shown while the handle is dragged: blue adds material, red removes it. */
  const sweep = useRef<{ start(): void; update(distance: number): void; stop(): void }>(undefined)
  const current = useRef(props)
  current.current = props
  const sync = useRef<() => void>(() => {})
  const axis = useRef(new Vector2())
  const drag = useRef<{ pointer: number; start: Vector2; projection: Vector2; escape: (e: KeyboardEvent) => void } | null>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const handleReading = useRef<HTMLSpanElement>(null)
  /** From model points to the view: where a point shows, and how many millimetres a pixel is at its depth. */
  const view = useRef<{ screen(point: Vec3): Vector2; mmPerPx(point: Vec3): number; ray(x: number, y: number): { origin: Vec3; direction: Vec3 } }>(undefined)
  /** The handle being dragged: `at` and its directions as they were when pressed, where on them it was pressed, and how
   * far it has come. */
  const handleDrag = useRef<{ key: string; pointer: number; start: Vector2; at: Vec3; axis?: Vec3; across?: [Vec3, Vec3]; from: number[]; moved: number[]; mmPerPx: number; escape: (e: KeyboardEvent) => void; tick?: boolean } | null>(null)
  const grab = useRef<(e: PointerEvent, key: string) => void>(() => {})

  useEffect(() => {
    const el = host.current!
    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      current.current.onError('Unable to initialize the 3D view. Check that WebGL is available.')
      return
    }
    current.current.onError('')
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    renderer.localClippingEnabled = true
    const canvas = renderer.domElement
    el.appendChild(canvas)
    canvas.dataset.docFocus = ''
    canvas.tabIndex = 0
    canvas.setAttribute('aria-label', '3D view')
    canvas.setAttribute('aria-busy', 'true')
    const scene = new Scene()
    // Faces told apart by which way they face: a sky above and a ground below (tops light, walls mid, undersides dark),
    // and a key light above and left of the eye that turns with it. One light at the eye lit a top and a front wall
    // alike from the standard corner, so a texture's raised tops and walls vanished into the face in the Solid view.
    scene.add(new AmbientLight(0xffffff, 0.45))
    const sky = new HemisphereLight(0xffffff, 0x7d8596, 1.25)
    sky.position.set(0, 0, 1)
    scene.add(sky)
    const light = new DirectionalLight(0xffffff, 1.5)
    scene.add(light, light.target)
    const keyOffset = new Vector3()
    const camera = new PerspectiveCamera(PERSPECTIVE_FOV, 1, 0.1, 10_000)
    camera.up.set(0, 0, 1)
    const controls = new OrbitControls(camera, canvas)
    // What a press does is decided in `press` from the bindings in Settings (by default: left drag turns the view, Shift
    // or Ctrl+left and middle pan it, a right drag draws the selection box, a short right click opens the menu); only
    // that press's button is given to OrbitControls.
    controls.mouseButtons = { LEFT: -1 as MOUSE, MIDDLE: -1 as MOUSE, RIGHT: -1 as MOUSE }
    const mousePlan = () => current.current.mouse ?? effectiveMouse({})
    // A middle press would otherwise start the browser's autoscroll.
    const noAutoscroll = (event: MouseEvent) => { if (event.button === 1) event.preventDefault() }
    canvas.addEventListener('mousedown', noAutoscroll)
    const viewFrame = () => {
      camera.updateMatrixWorld()
      return {
        direction: camera.getWorldDirection(new Vector3()).toArray(),
        up: new Vector3(0, 1, 0).applyQuaternion(camera.quaternion).normalize().toArray()
      }
    }
    const readViewFrame = current.current.readViewFrame
    readViewFrame.current = viewFrame
    const grid = new GridHelper(200, 40, 0x888895, 0x474751)
    grid.rotation.x = Math.PI / 2
    grid.position.z = -0.02
    grid.material.transparent = true
    grid.material.opacity = 0.45
    scene.add(grid)
    // X red, Y green, Z blue, from the origin; shown with the grid.
    const axes = new AxesHelper(25)
    scene.add(axes)

    const body = new Mesh(new BufferGeometry(), new MeshStandardMaterial({
      color: DEFAULT_PART_COLOUR, roughness: 0.7, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
    }))
    const committed = new Mesh(new BufferGeometry(), body.material)
    let committedShape: DisplayShape | undefined
    pickByRuns(body, () => displayed?.faceTriStart)
    pickByRuns(committed, () => committedShape?.faceTriStart)
    /** The meshes of the solid parts that have a look of their own, one for each look. */
    let lookMeshes: Mesh[] = []
    const lookKey = (look?: PartLook) => look ? `${look.color ?? ''}|${look.opacity ?? 1}` : ''
    // A tint, not paint: the face's own shading shows through it.
    const highlight = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: SELECTION_COLOUR, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))
    const hover = new Mesh(new BufferGeometry(), new MeshBasicMaterial({
      color: SELECTION_COLOUR, transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }))
    hover.frustumCulled = false
    // Where a previewed body starts (a typed Move or Rotate, Stack & Place), faint behind the preview.
    const ghost = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: 0x8a93a3, transparent: true, opacity: 0.22, depthWrite: false }))
    ghost.renderOrder = 1
    let ghostKey = ''
    // Combine's tools, as 0.2.0 coloured a cut: red cut away, green joined, blue kept where they overlap.
    const toolGhost = new Mesh(new BufferGeometry(), new MeshBasicMaterial({
      color: 0xe5484d, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }))
    toolGhost.renderOrder = 2
    let toolGhostKey = ''
    const prism = new Mesh(new BufferGeometry(), new MeshBasicMaterial({
      color: 0x3b82f6, transparent: true, opacity: 0.35, depthTest: false, depthWrite: false, side: DoubleSide
    }))
    prism.renderOrder = 2
    prism.visible = false
    let swept: ReturnType<typeof facePrism> | undefined
    sweep.current = {
      start() {
        const { shape, selected } = current.current
        if (!shape || selected === undefined) return
        swept = facePrism(shape, selected, shape.faces[selected].normal)
        prism.geometry.dispose()
        prism.geometry = swept.geometry
      },
      update(distance) {
        if (!swept) return
        swept.update(distance)
        prism.material.color.set(distance < 0 ? 0xe5484d : 0x3b82f6)
        prism.visible = distance !== 0
        canvas.dataset.prism = distance > 0 ? 'pull' : distance < 0 ? 'push' : ''
        draw()
      },
      stop() {
        swept = undefined
        prism.visible = false
        canvas.dataset.prism = ''
        draw()
      }
    }
    const edges = pickByRuns(new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0x292b30 })), () => displayed?.edgeStart)
    const chosen = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: SELECTION_COLOUR, depthTest: false }))
    chosen.renderOrder = 3
    let chosenKey = ''
    // The edge a click would take, lit under the pointer as a face is.
    const edgeHover = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0x8db8ff, depthTest: false }))
    edgeHover.renderOrder = 3
    edgeHover.visible = false
    /** Which edge each line segment of the displayed shape belongs to, made on the first edge pick. */
    let segmentEdge: { shape: DisplayShape; owner: Uint32Array } | undefined
    const edgeOf = (shape: DisplayShape, segment: number) => {
      if (segmentEdge?.shape !== shape) {
        const owner: number[] = []
        for (let edge = 0; edge + 1 < shape.edgeStart.length; edge++) {
          for (let p = shape.edgeStart[edge]; p + 1 < shape.edgeStart[edge + 1]; p++) owner.push(edge)
        }
        segmentEdge = { shape, owner: Uint32Array.from(owner) }
      }
      return segmentEdge.owner[segment]
    }
    const outline = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0x3b82f6, depthTest: false }))
    outline.renderOrder = 3
    const letters = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.75, depthTest: false, side: DoubleSide }))
    letters.renderOrder = 3
    letters.matrixAutoUpdate = false
    letters.visible = false
    let lettersOf: [number, number][] | undefined
    let outlineRings: Vec3[][] | undefined
    const marked = new Mesh(new BufferGeometry(), new MeshBasicMaterial({
      color: 0xe5484d, transparent: true, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }))
    let markedKey = ''
    const parts = new Mesh(new BufferGeometry(), new MeshBasicMaterial({
      color: SELECTION_COLOUR, transparent: true, opacity: 0.22, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }))
    let partsKey = ''
    const plane = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial({
      color: 0x3b82f6, transparent: true, opacity: 0.2, side: DoubleSide, depthWrite: false
    }))
    plane.renderOrder = 2
    plane.visible = false
    // What is drawn: the parts by how they are shown. `body` and `edges` hold the whole displayed shape, numbered as
    // the engine numbers it, for picking and highlights; they are never drawn (a raycast finds hidden objects too).
    body.visible = false
    edges.visible = false
    const solidParts = new Mesh(new BufferGeometry(), body.material)
    const xrayParts = new Mesh(new BufferGeometry(), new MeshStandardMaterial({
      color: 0x8fa6c9, roughness: 0.7, metalness: 0.05, transparent: true, opacity: 0.3, depthWrite: false, side: DoubleSide,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
    }))
    const partEdges = new LineSegments(new BufferGeometry(), edges.material)
    // See-through parts are read by their lines, often against the background: a mid blue shows on light and dark.
    const wireEdges = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0x6d8fd1 }))
    let modeKey = ''
    // Section view: the model's materials share one list of planes, empty while it is off (three.js reads it each frame).
    const sectionPlanes: Plane[] = []
    const sectionPlane = new Plane()
    const cut = (material: Material | Material[]) => { for (const each of [material].flat()) each.clippingPlanes = sectionPlanes }
    // The insides of what is cut, flat slate (blue is the selection's), so a cut reads as solid rather than hollow.
    // ponytail: no true caps; the back faces show through the cut. Stencil caps if solid-looking cuts are wanted.
    const insides = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: 0x5b6472, side: BackSide }))
    for (const mesh of [body, solidParts, xrayParts, partEdges, wireEdges, highlight, hover, parts, insides]) cut(mesh.material)
    const cleared = (point: Vector3) => !sectionPlanes.length || sectionPlane.distanceToPoint(point) >= 0
    scene.add(insides)
    scene.add(body, solidParts, xrayParts, partEdges, wireEdges, highlight, hover, edges, ghost, toolGhost, prism, chosen, edgeHover, outline, letters, marked, parts, plane)
    // The selection box, drawn over the view while dragged from empty space.
    // Measure's snap indicator, rubber band and length, drawn over the view in window pixels.
    const measureLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    measureLayer.setAttribute('class', 'pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible')
    measureLayer.dataset.testid = 'measure-layer'
    el.append(measureLayer)
    /** The snap drawn under the pointer, and the window point it was found at. */
    let measureSnap: (SnapPoint & { x: number; y: number }) | undefined
    /** Each part's snap points for the shown shape, fetched the first time they are wanted. */
    let snapParts: { shape: DisplayShape; parts: Map<number, PartSnaps | 'loading'> } | undefined
    const snapsOf = (shape: DisplayShape, index: number): PartSnaps | undefined => {
      if (snapParts?.shape !== shape) snapParts = { shape, parts: new Map() }
      const held = snapParts.parts.get(index)
      if (held) return held === 'loading' ? undefined : held
      const wanted = snapParts
      wanted.parts.set(index, 'loading')
      void current.current.snaps?.load(index).then((candidates) => {
        if (snapParts !== wanted) return
        wanted.parts.set(index, partSnaps(shape, index, candidates))
        // What the pointer rests on may now have more to snap to.
        hoverSoon()
      }, () => wanted.parts.delete(index))
      return undefined
    }
    /** The shown parts' exact boxes, asked for all at once the first time a drag wants one. */
    let exactBoxes: { shape: DisplayShape; boxes?: Map<number, { low: Vec3; high: Vec3 }> } | undefined
    const boxOf = (shape: DisplayShape, index: number) => {
      if (exactBoxes?.shape !== shape) {
        const wanted: NonNullable<typeof exactBoxes> = exactBoxes = { shape }
        const bodies = shape.ranges.map((range) => range.body)
        void current.current.snaps?.boxes?.(bodies).then((all) => {
          if (exactBoxes !== wanted) return
          wanted.boxes = new Map(bodies.flatMap((body, i) => {
            const box = all[i]
            // To a nanometre: the engine's box carries the shape's 1e-7 mm tolerance, which a snapped move kept.
            const exact = box?.map((v) => Math.round(v * 1e6) / 1e6)
            return exact ? [[body, { low: exact.slice(0, 3) as Vec3, high: exact.slice(3, 6) as Vec3 }]] : []
          }))
        }, () => undefined)
      }
      return exactBoxes.boxes?.get(index)
    }
    const area = document.createElement('div')
    area.className = 'pointer-events-none absolute z-10 hidden border border-accent bg-accent/10'
    area.dataset.testid = 'selection-box'
    el.append(area)
    let hovered: number | undefined
    let hoveredEdge: number | undefined
    let displayed: DisplayShape | undefined
    let frame = -1
    /** Half the size of what the view was last framed for. */
    let framed = 0
    let sideKey = -1
    let parallelNow = false
    let animation = 0

    // The view's size and place in the window, measured when it resizes: reading them while drawing laid out the
    // whole window again on every frame, which cost UPS Atlas's steps 50 ms.
    let width = el.clientWidth
    let height = el.clientHeight
    let bounds = canvas.getBoundingClientRect()
    const toScreen = (point: Vector3) => {
      point.project(camera)
      return new Vector2((point.x + 1) * width / 2, (1 - point.y) * height / 2)
    }
    view.current = {
      screen: (point) => toScreen(new Vector3(...point)),
      mmPerPx: (point) => 2 * camera.position.distanceTo(new Vector3(...point)) * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, height),
      ray: (x, y) => {
        const rect = canvas.getBoundingClientRect()
        camera.updateMatrixWorld()
        ray.setFromCamera(new Vector2((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2), camera)
        return { origin: ray.ray.origin.toArray(), direction: ray.ray.direction.toArray() }
      }
    }
    /** The handle whose box is under a window point, seen from its front. */
    const grabAt = (x: number, y: number) => current.current.handles?.find(({ at, across, grab: box }) => {
      if (!box || !across) return false
      const { origin, direction } = view.current!.ray(x, y)
      if (new Vector3(...across[0]).cross(new Vector3(...across[1])).dot(new Vector3(...direction)) >= 0) return false
      const on = alongPlane(at[0], across, origin, direction)
      const from = on && across[0].map((v, i) => v * on[0] + across[1][i] * on[1])
      return !!from && box.every((half) => Math.abs(dot(from, half)) <= dot(half, half))
    })
    /** Each model handle's buttons at their points; hidden off screen. */
    const placeHandles = () => {
      for (const button of frameRef.current?.querySelectorAll<HTMLButtonElement>('button[data-model-handle]') ?? []) {
        const handle = current.current.handles?.find((h) => h.key === button.dataset.modelHandle)
        const point = handle?.at[Number(button.dataset.index)]
        if (!point) continue
        const at = toScreen(new Vector3(...point))
        if (handle.lift) at.add(toScreen(new Vector3(...point).add(new Vector3(...handle.lift))).sub(at).normalize().multiplyScalar(LIFT_PIXELS))
        button.hidden = at.x < 0 || at.x > width || at.y < 0 || at.y > height
        button.style.left = `${at.x}px`
        button.style.top = `${at.y}px`
      }
      for (const label of frameRef.current?.querySelectorAll<HTMLElement>('[data-dimension]') ?? []) {
        const point = current.current.dimensions?.find((each) => each.key === label.dataset.dimension)?.at
        if (!point) continue
        const at = toScreen(new Vector3(...point))
        label.style.visibility = at.x < 0 || at.x > width || at.y < 0 || at.y > height ? 'hidden' : ''
        label.style.left = `${at.x}px`
        label.style.top = `${at.y}px`
      }
    }
    /** Handles that appear outside the view (it had been turned or moved away, then a hole or joint is edited) are
     * brought into it by sliding the view, once as they appear: not while one is dragged, and not when the user turns
     * the view afterwards. */
    let shownHandles = ''
    const bringHandles = () => {
      const handles = current.current.handles ?? []
      const key = handles.map((h) => h.key).join()
      if (key === shownHandles || handleDrag.current) return
      shownHandles = key
      const dots = handles.flatMap((h) => h.at)
      if (!dots.some((dot) => { const at = toScreen(new Vector3(...dot)); return at.x < 0 || at.x > width || at.y < 0 || at.y > height })) return
      // Their middle to the view's middle. Depth is measured along the view: the straight-line distance to a point far
      // off it is much longer, and the view overshot. Dots behind the camera come to the distance the view turns about.
      const middle = dots.reduce((sum, dot) => sum.add(new Vector3(...dot)), new Vector3()).divideScalar(dots.length)
      const forward = camera.getWorldDirection(new Vector3())
      const ahead = middle.clone().sub(camera.position).dot(forward)
      const by = middle.sub(camera.position.clone().addScaledVector(forward, ahead > 0 ? ahead : camera.position.distanceTo(controls.target)))
      camera.position.add(by)
      controls.target.add(by)
      controls.update()
      draw()
    }
    /** Beside the face, clear of the drag handle and inside the view; docked at the bottom without a point. */
    let held: { chosen: string; reach: ReturnType<typeof transform.reach> } | undefined
    const placeBar = (at?: Vector2) => {
      const panel = bar.current
      if (!panel) return
      // ponytail: the view's corner controls are one row, so a fixed 44 px keeps panels above them; measure them if
      // they ever wrap.
      const floor = height - (current.current.corner ? 44 : 0)
      // Its size as last observed (read once for a panel not yet observed).
      if (panelSize?.panel !== panel) panelSize = { panel, w: panel.offsetWidth, h: panel.offsetHeight }
      const { w, h } = panelSize
      const clamp = (v: number, max: number) => Math.max(8, Math.min(v, max - 8))
      // The bar stays off the part's arrows and rings, and off the face's pull handle: centred over them (a model on
      // the plate leaves room above it, where the bar covers least of it and of the parts beside it), else under them,
      // else docked at the bottom. Beside the face it covered the X arrow (and the part's middle) in a small window.
      // While a step runs the handles go but the same parts stay chosen: the bar keeps its place instead of jumping.
      const chosen = String(current.current.chosen ?? [])
      const reach = transform.reach()
      if (reach || held?.chosen !== chosen) held = { chosen, reach }
      const gizmo = held.reach
      // The other shown parts' points (their top faces' middles): in a small window the bar above one part covered the
      // next, so a Shift-click on it hit the bar.
      const others = (tops?.points ?? []).filter(([index]) => !current.current.chosen?.includes(index)).map(([, point]) => {
        const v = point.clone().project(camera)
        return new Vector2((v.x + 1) / 2 * width, (1 - v.y) / 2 * height)
      })
      let x: number, y: number
      if (gizmo && gizmo.x >= 0 && gizmo.x <= width && gizmo.y >= 0 && gizmo.y <= height) {
        x = clamp(gizmo.x - w / 2, width - w)
        const covers = (p: Vector2, top: number, margin: number) => p.x > x - margin && p.x < x + w + margin && p.y > top - margin && p.y < top + h + margin
        const clear = (top: number) => top >= 8 && top + h <= floor - 8 && !(at && covers(at, top, 20)) && !others.some((p) => covers(p, top, 12))
        y = [gizmo.y - gizmo.r - 8 - h, gizmo.y + gizmo.r + 8].find(clear) ?? floor - h - 12
      } else {
        x = at ? clamp(at.x + 24, width - w) : Math.max(8, (width - w) / 2)
        y = at ? clamp(at.y + 24, height - h) : floor - h - 12
        // Kept into the view, it can land on the point it sits beside (a handle): then above it, else to its left.
        const covers = () => !!at && at.x > x - 20 && at.x < x + w + 20 && at.y > y - 20 && at.y < y + h + 20
        if (covers()) y = clamp(at!.y - 24 - h, height - h)
        if (covers()) x = clamp(at!.x - 24 - w, width - w)
      }
      const [left, top] = [`${x}px`, `${y}px`]
      if (panel.style.left !== left) panel.style.left = left
      if (panel.style.top !== top) panel.style.top = top
    }
    let panelSize: { panel: HTMLElement; w: number; h: number } | undefined
    // The bar's own size changes: keep it inside the view.
    const sized = new ResizeObserver((entries) => {
      const box = entries.at(-1)?.borderBoxSize?.[0]
      if (box && bar.current) panelSize = { panel: bar.current, w: box.inlineSize, h: box.blockSize }
      draw()
    })
    let watched: Element | null = null
    /** While edges can be picked or clicked, a window point on each of the first edges, for scripted picks. */
    // The guide labels, as spans over the view.
    const labelLayer = document.createElement('div')
    labelLayer.className = 'pointer-events-none absolute inset-0 z-10'
    labelLayer.dataset.testid = 'guide-labels'
    el.append(labelLayer)
    const placeLabels = () => {
      const labels = current.current.labels ?? []
      while (labelLayer.children.length > labels.length) labelLayer.lastElementChild!.remove()
      while (labelLayer.children.length < labels.length) {
        const span = document.createElement('span')
        span.className = 'absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-elev/95 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-accent-ink shadow'
        labelLayer.append(span)
      }
      labels.forEach(({ at, text }, i) => {
        const span = labelLayer.children[i] as HTMLElement
        const [x, y] = toView(at)
        if (span.textContent !== text) span.textContent = text
        span.style.left = `${x}px`
        span.style.top = `${y - 4}px`
      })
    }
    /** A model point in view pixels. */
    const toView = (point: Vec3) => {
      const at = new Vector3(...point).project(camera)
      return [(at.x + 1) / 2 * bounds.width, (1 - at.y) / 2 * bounds.height] as [number, number]
    }
    /** The snap under window point (x, y): the best of what is near it, by `snapping.ts`, from the part under it
     * (fetched the first time), crossings of straight edges there, the origin, reference points, and on empty space
     * the grid; else the surface or edge point under the pointer itself. `raw`, as with Shift, takes only that. */
    const snapAt = (x: number, y: number, raw = false): SnapPoint | undefined => {
      const shape = current.current.shape
      const settings = current.current.snaps
      if (!shape || !settings || displayed !== shape) return
      const hit = faceAt(x, y)
      // Off every face but on an edge (a silhouette): that edge's part.
      const edge = hit ? undefined : edgeAt(x, y)
      const owner = hit ? shape.faces[hit.face].body
        : edge && shape.ranges.find(({ edges }) => edge.edge >= edges[0] && edge.edge < edges[1])?.body
      const own: SnapPoint | undefined = hit ? { point: hit.point.toArray() as Vec3, kind: 'surface', body: owner, face: hit.face }
        : edge ? { point: edge.point, kind: 'edge', body: owner, edge: edge.edge } : undefined
      const pointer: [number, number] = [x - bounds.left, y - bounds.top]
      if (raw) return own
      const candidates: SnapPoint[] = []
      // The parts the ray passes through: the one taken, and any behind it whose edges may cross its own.
      const under = new Set(owner === undefined ? [] : [owner])
      for (const { face } of lastHits) {
        if (under.size < 4) under.add(shape.faces[face].body)
      }
      // `edgeAt` may have run since: the pointer's ray again, for the points near it.
      const rect = canvas.getBoundingClientRect()
      camera.updateMatrixWorld()
      ray.setFromCamera(new Vector2((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2), camera)
      const [from, along] = [ray.ray.origin.toArray() as Vec3, ray.ray.direction.toArray() as Vec3]
      // Millimetres per millimetre of depth that `radius` pixels reach, a little generously.
      const reach = 2 * Math.tan((camera.fov * Math.PI) / 360) * (settings.radius + 4) / Math.max(1, rect.height) * 1.15
      const lines: Segment[] = []
      for (const index of under) {
        const part = snapsOf(shape, index)
        if (!part) continue
        if (index === owner) {
          for (const snap of part.points) if (nearRay(snap.point, from, along, reach)) candidates.push(snap)
          for (const axis of part.axes) candidates.push(onAxis(axis, from, along))
        }
        for (const line of part.lines) {
          const middle: Vec3 = [(line.a[0] + line.b[0]) / 2, (line.a[1] + line.b[1]) / 2, (line.a[2] + line.b[2]) / 2]
          const half = Math.hypot(line.b[0] - line.a[0], line.b[1] - line.a[1], line.b[2] - line.a[2]) / 2
          if (nearRay(middle, from, along, reach, half) && nearOnScreen(line, pointer, settings.radius)) lines.push(line)
        }
      }
      candidates.push(...crossings(lines), { point: [0, 0, 0], kind: 'origin' },
        ...settings.references.map((point): SnapPoint => ({ point, kind: 'reference' })))
      const ground = !own && onGrid(from, along)
      if (ground) candidates.push(ground)
      const placed = candidates.map((snap) => ({ ...snap, at: toView(snap.point) }))
      const found = nearestSnap(own ? [...placed, { ...own, at: pointer }] : placed, pointer, settings.radius, new Set(settings.off))
      if (!found) return
      const { at: _, ...snap } = found
      return snap
    }
    const nearOnScreen = (line: Segment, [px, py]: [number, number], reach: number) => {
      const [a, b] = [toView(line.a), toView(line.b)]
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
      const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / Math.max(1e-9, dx * dx + dy * dy)))
      return Math.hypot(a[0] + dx * t - px, a[1] + dy * t - py) <= reach
    }
    const glyph = (kind: SnapKind, [x, y]: [number, number]) => ({
      vertex: `<rect x="${x - 2.5}" y="${y - 2.5}" width="5" height="5" fill="none" stroke-width="1.6"/>`,
      intersection: `<path d="M${x - 3} ${y - 3}L${x + 3} ${y + 3}M${x - 3} ${y + 3}L${x + 3} ${y - 3}" stroke-width="1.6"/>`,
      part: `<rect x="${x - 2.5}" y="${y - 2.5}" width="5" height="5" stroke-width="1"/>`,
      axis: `<path d="M${x} ${y - 4}V${y + 4}" stroke-width="1.6" stroke-dasharray="3 1.5"/>`,
      origin: `<path d="M${x - 4} ${y}H${x + 4}M${x} ${y - 4}V${y + 4}" stroke-width="1.6"/>`,
      reference: `<path d="M${x} ${y - 3.5}L${x + 3.5} ${y + 3}L${x - 3.5} ${y + 3}Z" fill="none" stroke-width="1.6"/>`,
      grid: `<path d="M${x - 3} ${y}H${x + 3}M${x} ${y - 3}V${y + 3}" stroke-width="1"/>`,
      center: `<circle cx="${x}" cy="${y}" r="2.5" fill="none" stroke-width="1.6"/>`,
      midpoint: `<path d="M${x} ${y - 3}L${x + 3} ${y}L${x} ${y + 3}L${x - 3} ${y}Z" fill="none" stroke-width="1.6"/>`,
      edge: `<path d="M${x - 2.5} ${y}H${x + 2.5}" stroke-width="1.6"/>`,
      face: `<circle cx="${x}" cy="${y}" r="1.3" stroke-width="2.6"/>`,
      surface: `<circle cx="${x}" cy="${y}" r="1.3" stroke-width="2.6"/>`
    })[kind]
    /** The picked points, the hovered snap, the dashed line to it and the length at its middle (0.2.0's overlay). */
    const drawMeasure = () => {
      const measuring = current.current.measurePoints
      if (!measuring) {
        if (measureLayer.innerHTML) measureLayer.innerHTML = ''
        return
      }
      const { points, format } = measuring
      const end = points.length === 1 ? measureSnap?.point : points[1]
      const parts: string[] = []
      if (points[0] && end) {
        const [a, b] = [toView(points[0]), toView(end)]
        const length = format(Math.hypot(...[0, 1, 2].map((i) => end[i] - points[0][i])))
        parts.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${points.length === 2 ? 'var(--accent)' : 'var(--text-2)'}" stroke-width="1.6" ${points.length === 2 ? '' : 'stroke-dasharray="5 4"'}/>`)
        const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        const width = 12 + length.length * 6.6
        parts.push(`<g data-testid="measure-length"><rect x="${mx - width / 2}" y="${my - 10}" width="${width}" height="20" rx="8" fill="var(--elev)" stroke="var(--border)"/>` +
          `<text x="${mx}" y="${my + 4}" text-anchor="middle" font-size="11.5" fill="var(--text)">${length}</text></g>`)
      }
      points.forEach((point, i) => {
        const at = toView(point)
        parts.push(`<g stroke="var(--accent)"><circle cx="${at[0]}" cy="${at[1]}" r="6.5" stroke-width="2" fill="${i === 0 ? 'var(--accent)' : 'none'}"/></g>`)
      })
      if (measureSnap && points.length < 2) {
        const at = toView(measureSnap.point)
        parts.push(`<g data-snap="${measureSnap.kind}" stroke="var(--accent)" fill="var(--accent)"><circle cx="${at[0]}" cy="${at[1]}" r="6.5" fill="none" stroke-width="2"/>${glyph(measureSnap.kind, at)}</g>`)
        const word = kindLabel[measureSnap.kind]
        const [lx, ly] = [at[0] + 12, at[1] - 22]
        parts.push(`<g data-testid="snap-label"><rect x="${lx}" y="${ly}" width="${10 + word.length * 6.4}" height="18" rx="6" fill="var(--elev)" stroke="var(--border)"/>` +
          `<text x="${lx + 5}" y="${ly + 13}" font-size="11.5" fill="var(--text)">${word}</text></g>`)
      }
      const html = parts.join('')
      if (measureLayer.innerHTML !== html) measureLayer.innerHTML = html
    }
    const publishEdges = () => {
      const shape = current.current.shape
      if ((!current.current.onPickEdge && !current.current.onSelectEdge && !current.current.measurePoints) || !shape || displayed !== shape) {
        delete canvas.dataset.edgeAnchors
        return
      }
      const rect = bounds
      const anchors: (number[] | null)[] = []
      for (let edge = 0; edge + 1 < shape.edgeStart.length && edge < 64; edge++) {
        const [first, end] = [shape.edgeStart[edge], shape.edgeStart[edge + 1]]
        if (end - first < 2) { anchors.push(null); continue }
        const middle = first + Math.floor((end - first - 1) / 2)
        const world = new Vector3().fromArray(shape.edgePoints, middle * 3).lerp(new Vector3().fromArray(shape.edgePoints, middle * 3 + 3), 0.5)
        const point = world.clone().project(camera)
        // The window point, then the model point it shows, so a script can find an edge by where it is.
        anchors.push([Math.round(rect.left + (point.x + 1) / 2 * rect.width), Math.round(rect.top + (1 - point.y) / 2 * rect.height),
          ...world.toArray().map((v) => Math.round(v * 1000) / 1000)])
      }
      const text = JSON.stringify(anchors)
      if (canvas.dataset.edgeAnchors !== text) canvas.dataset.edgeAnchors = text
    }
    /** On small models, a point on each shown part's top face in window points, for scripted clicks (as edge
     * anchors are): the middle of a face, clear of its edges. */
    let tops: { shape: DisplayShape; points: [number, Vector3][] } | undefined
    const publishBodies = () => {
      const shape = displayed
      if (!shape || shape.ranges.length > 64) {
        delete canvas.dataset.bodyAnchors
        return
      }
      if (tops?.shape !== shape) {
        const best = new Map<number, (typeof shape.faces)[number]>()
        for (const face of shape.faces) {
          const held = best.get(face.body)
          const score = (f: typeof face) => (f.planar ? f.normal[2] : -2) * 1e6 + f.area
          if (!held || score(face) > score(held)) best.set(face.body, face)
        }
        tops = { shape, points: [...best].map(([index, face]) => [index, new Vector3(...face.anchor)]) }
      }
      const rect = bounds
      const anchors = Object.fromEntries(tops.points.map(([index, point]) => {
        const at = point.clone().project(camera)
        return [index, [Math.round(rect.left + (at.x + 1) / 2 * rect.width), Math.round(rect.top + (1 - at.y) / 2 * rect.height)]]
      }))
      const text = JSON.stringify(anchors)
      if (canvas.dataset.bodyAnchors !== text) canvas.dataset.bodyAnchors = text
    }
    const draw = () => {
      if (animation) return
      animation = requestAnimationFrame(() => {
        animation = 0
        // Up and to the left of the eye, by half and a third of the way to what it looks at.
        const reachToTarget = camera.position.distanceTo(controls.target)
        keyOffset.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(0.5 * reachToTarget)
          .addScaledVector(new Vector3().setFromMatrixColumn(camera.matrixWorld, 0), -0.35 * reachToTarget)
        light.position.copy(camera.position).add(keyOffset)
        light.target.position.copy(controls.target)
        // A parallel view is a very narrow one from far away: the parts are never as far as the camera is.
        const reach = camera.position.distanceTo(controls.target)
        const [near, far] = parallelNow ? [Math.max(0.1, reach * 0.05), Math.max(10_000, reach * 4)] : [0.1, 10_000]
        if (camera.near !== near || camera.far !== far) {
          camera.near = near
          camera.far = far
          camera.updateProjectionMatrix()
        }
        renderer.render(scene, camera)
        canvas.dataset.calls = String(renderer.info.render.calls)
        canvas.dataset.fov = String(Math.round(camera.fov * 1e5) / 1e5)
        // The renderer brings the camera's matrices up to date only when it draws (not while its context is lost);
        // what is published and drawn over the view below is projected through them, as a click's raycast is.
        camera.updateMatrixWorld()
        transform.publish()
        drawMeasure()
        placeLabels()
        publishEdges()
        publishBodies()
        // Where the camera is and what it turns about, for scripted checks of the mouse.
        const rounded = (v: Vector3) => v.toArray().map((n) => Math.round(n * 1000) / 1000)
        const view = JSON.stringify({ position: rounded(camera.position), target: rounded(controls.target) })
        if (canvas.dataset.camera !== view) canvas.dataset.camera = view
        const busy = String(!displayed)
        if (canvas.getAttribute('aria-busy') !== busy) canvas.setAttribute('aria-busy', busy)
        placeHandles()
        queueMicrotask(bringHandles)
        if (bar.current !== watched) {
          if (watched) sized.unobserve(watched)
          watched = bar.current
          if (watched) sized.observe(watched)
        }
        const button = handle.current
        const { selected, shape, canPull } = current.current
        if (!button) return
        const face = selected === undefined ? undefined : shape?.faces[selected]
        button.hidden = !face || !canPull
        if (!face) {
          // A clicked edge: beside its round handle, which a bar docked at the bottom covered in a small window.
          const first = current.current.handles?.[0]?.at[0]
          const point = first && toScreen(new Vector3(...first))
          return placeBar(point && point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height ? point : undefined)
        }
        const start = new Vector3(...face.anchor)
        const normal = new Vector3(...face.normal)
        const position = toScreen(start.clone())
        const direction = toScreen(start.add(normal)).sub(position)
        axis.current.copy(direction)
        const length = direction.length()
        const offscreen = position.x < 0 || position.x > width || position.y < 0 || position.y > height
        button.hidden ||= length < 0.1 || offscreen
        button.style.left = `${position.x}px`
        button.style.top = `${position.y}px`
        placeBar(offscreen ? undefined : position)
      })
    }
    controls.addEventListener('change', draw)
    const transform = viewportTransform(canvas, camera, scene, body.material, edges.material, draw,
      (enabled) => { controls.enabled = enabled }, () => bounds,
      // A drag's magnets: a part's points but for kinds switched off, once they are fetched.
      (shape, index) => snapsOf(shape, index)?.points.filter((snap) => !current.current.snaps?.off.includes(snap.kind)) ?? [], boxOf)

    /** Light up face `face` of the displayed shape under the pointer; undefined clears it. */
    const showHover = (face?: number) => {
      const { shape, selected } = current.current
      if (face === selected || !shape || displayed !== shape) face = undefined
      if (face === hovered) return
      hovered = face
      // For scripted clicks: which face a click here would take.
      canvas.dataset.hoverFace = face === undefined ? '' : String(face)
      hover.visible = face !== undefined
      if (face !== undefined) {
        hover.geometry.setAttribute('position', body.geometry.getAttribute('position'))
        hover.geometry.setIndex(body.geometry.index)
        hover.geometry.setDrawRange(shape!.faceTriStart[face] * 3, (shape!.faceTriStart[face + 1] - shape!.faceTriStart[face]) * 3)
      }
      draw()
    }
    /** Light up edge `edge` of the displayed shape under the pointer; undefined clears it. */
    const showEdgeHover = (edge?: number) => {
      const shape = current.current.shape
      if (!shape || displayed !== shape) edge = undefined
      if (edge === hoveredEdge) return
      hoveredEdge = edge
      edgeHover.geometry.dispose()
      edgeHover.geometry = edge !== undefined ? edgeGeometry(shape!, [[edge, edge + 1]]) : new BufferGeometry()
      edgeHover.visible = edge !== undefined
      canvas.dataset.hoverEdge = edge === undefined ? '' : String(edge)
      draw()
    }

    sync.current = () => {
      const { shape, shown, selected, modes, placingBodies, transform: tool } = current.current
      const next = shown ?? shape
      let outgrown = false
      if (displayed !== next) {
        hovered = undefined
        hover.visible = false
        hoveredEdge = undefined
        edgeHover.visible = false
        hover.geometry.dispose()
        hover.geometry = new BufferGeometry()
        body.geometry.dispose()
        edges.geometry.dispose()
        body.geometry = next ? surfaceGeometry(next) : new BufferGeometry()
        edges.geometry = next ? edgeGeometry(next) : new BufferGeometry()
        displayed = next
        // The first shape of an empty project is kept in sight as it is made: there is nothing else to look at yet.
        if (shown && !shape?.ranges.length) {
          const box = new Box3().setFromObject(body)
          camera.updateMatrixWorld()
          outgrown = box.getSize(new Vector3()).length() / 2 > framed && [0, 1, 2, 3, 4, 5, 6, 7].some((corner) => {
            const at = new Vector3(corner & 1 ? box.max.x : box.min.x, corner & 2 ? box.max.y : box.min.y, corner & 4 ? box.max.z : box.min.z).project(camera)
            return Math.max(Math.abs(at.x), Math.abs(at.y), at.z) > 1
          })
        }
      }
      const ghostBodies = shown ? placingBodies ?? (tool?.body === undefined ? undefined : [tool.body]) : undefined
      const roles = current.current.roles
      const pickShape = ghostBodies || roles ? shape : undefined
      if (pickShape !== committedShape) {
        committed.geometry.dispose()
        committed.geometry = pickShape ? surfaceGeometry(pickShape) : new BufferGeometry()
        committedShape = pickShape
      }
      const ghostRanges = pickShape?.ranges.filter(({ body: index }) => ghostBodies?.includes(index)) ?? []
      const key = ghostRanges.length ? `${ghostRanges.map(({ indices }) => indices).join('|')}:${committed.geometry.id}` : ''
      if (key !== ghostKey) {
        ghost.geometry.dispose()
        ghost.geometry = ghostRanges.length ? indexedGeometry(committed.geometry, indicesOf(pickShape!, ghostRanges)) : new BufferGeometry()
        ghostKey = key
      }
      ghost.visible = !!ghostRanges.length
      const toolRanges = roles && pickShape ? pickShape.ranges.filter(({ body: index }) => roles.tools.includes(index)) : []
      const toolKey = toolRanges.length ? `${roles!.operation}:${toolRanges.map(({ indices }) => indices).join('|')}:${committed.geometry.id}` : ''
      if (toolKey !== toolGhostKey) {
        toolGhost.geometry.dispose()
        const parts = toolRanges.map(({ indices }) => pickShape!.indices.subarray(...indices))
        const joined = new Uint32Array(parts.reduce((n, part) => n + part.length, 0))
        parts.reduce((at, part) => { joined.set(part, at); return at + part.length }, 0)
        toolGhost.geometry = toolRanges.length ? indexedGeometry(committed.geometry, joined) : new BufferGeometry()
        toolGhost.material.color.setHex(roles?.operation === 'cut' ? 0xe5484d : roles?.operation === 'join' ? 0x3fbf7f : 0x3b82f6)
        toolGhostKey = toolKey
      }
      toolGhost.visible = !!toolKey
      canvas.dataset.roles = roles ? JSON.stringify({ kept: roles.kept ?? null, tools: roles.tools, operation: roles.operation }) : ''
      // A live drag (transform.ts) owns the flag while it lasts.
      if (!canvas.dataset.ghost || canvas.dataset.ghost === 'preview') {
        canvas.dataset.ghost = ghostRanges.length ? 'preview' : ''
      }
      const text = current.current.letters
      letters.visible = !!text
      canvas.dataset.letters = text ? text.at.map((v) => Math.round(v * 1000) / 1000).join() : ''
      if (text) {
        if (text.points !== lettersOf) {
          lettersOf = text.points
          letters.geometry.dispose()
          letters.geometry = new BufferGeometry()
          letters.geometry.setAttribute('position', new Float32BufferAttribute(text.points.flatMap(([u, v]) => [u, v, 0]), 3))
          letters.geometry.setIndex(text.indices)
        }
        const [x, y] = [new Vector3(...text.x), new Vector3(...text.y)]
        letters.matrix.makeBasis(x, y, x.clone().cross(y).normalize()).setPosition(...text.at)
        letters.matrixWorldNeedsUpdate = true
      }
      if (current.current.outline !== outlineRings) {
        outlineRings = current.current.outline
        const points: number[] = []
        for (const ring of outlineRings ?? []) {
          for (let i = 0; i + 1 < ring.length; i++) points.push(...ring[i], ...ring[i + 1])
        }
        outline.geometry.dispose()
        outline.geometry = new BufferGeometry()
        outline.geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
      }
      /** Tint `bodies` of the displayed shape with `mesh`; returns the key it now shows. */
      const tint = (mesh: Mesh, bodies: number[], key: string) => {
        const nextKey = bodies.length ? `${bodies.join(',')}:${body.geometry.id}` : ''
        if (nextKey === key) return key
        mesh.geometry.dispose()
        const runs = next!.ranges.filter((range) => bodies.includes(range.body)).map((range) => next!.indices.subarray(...range.indices))
        const indices = new Uint32Array(runs.reduce((total, run) => total + run.length, 0))
        runs.reduce((at, run) => { indices.set(run, at); return at + run.length }, 0)
        mesh.geometry = nextKey ? indexedGeometry(body.geometry, indices) : new BufferGeometry()
        return nextKey
      }
      markedKey = tint(marked, next ? current.current.marked ?? [] : [], markedKey)
      partsKey = tint(parts, next && displayed === shape ? current.current.chosen ?? [] : [], partsKey)
      // A group drag (Arrange) moves bodies of the preview; any other moves the model's.
      const dragged = tool ? tool.bodies ?? [tool.body] : []
      const modeOf = (index: number) => modes[index] ?? defaultMode
      const transforming = transform.set(tool?.bodies ? next : shown ? undefined : shape, body.geometry, tool,
        { edges: dragged.some((index) => modeOf(index) !== 'solid'), seeThrough: dragged.length > 0 && dragged.every((index) => seeThrough(modeOf(index))) })
      marked.visible = !!markedKey && !transforming
      parts.visible = !!partsKey && !transforming
      const split = current.current.plane
      plane.visible = !!split
      if (split) {
        plane.position.fromArray(split.centre)
        plane.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...split.normal).normalize()))
        plane.scale.setScalar(split.size)
      }
      // Kept: where the signed distance is positive. Unflipped, what lies past `at` along the axis goes.
      const section = current.current.section
      sectionPlanes.length = 0
      insides.visible = !!section
      if (section) {
        const normal = new Vector3().setComponent(section.axis, section.flip ? 1 : -1)
        sectionPlane.set(normal, section.flip ? -section.at : section.at)
        sectionPlanes.push(sectionPlane)
      }
      canvas.dataset.section = section ? JSON.stringify(section) : ''
      const picking = !!current.current.onPickEdge
      // While parts are dragged the drag draws them; the others stay as they are.
      const skip = transforming ? dragged : []
      const looks = current.current.looks ?? []
      const nextModeKey = `${body.geometry.id}:${modes.join(',')}:${skip.join(',')}:${picking}:${looks.map(lookKey).join(';')}`
      if (nextModeKey !== modeKey) {
        modeKey = nextModeKey
        const wanted = (kinds: ViewMode[]) => next ? rangesIn(next, modes, kinds, skip) : []
        const surface = (mesh: Mesh, kinds: ViewMode[], only: (range: { body: number }) => boolean = () => true) => {
          const ranges = wanted(kinds).filter(only)
          mesh.geometry.dispose()
          mesh.geometry = ranges.length ? indexedGeometry(body.geometry, indicesOf(next!, ranges)) : new BufferGeometry()
        }
        const lines = (mesh: LineSegments, kinds: ViewMode[]) => {
          mesh.geometry.dispose()
          mesh.geometry = next ? edgeGeometry(next, wanted(kinds).map((range) => range.edges)) : new BufferGeometry()
        }
        // Solid parts with a colour or an opacity of their own are drawn apart, one mesh for each look.
        const own = (index: number) => looks[index]?.color || (looks[index]?.opacity ?? 1) < 1 ? lookKey(looks[index]) : ''
        surface(solidParts, ['solid', 'edges'], (range) => !own(range.body))
        for (const mesh of lookMeshes) {
          scene.remove(mesh)
          mesh.geometry.dispose()
          ;(mesh.material as MeshStandardMaterial).dispose()
        }
        lookMeshes = []
        const byLook = new Map<string, DisplayShape["ranges"]>()
        for (const range of wanted(['solid', 'edges'])) {
          const key = own(range.body)
          if (key) byLook.set(key, [...(byLook.get(key) ?? []), range])
        }
        for (const [key, ranges] of byLook) {
          const [colour, opacity] = key.split('|')
          const see = Number(opacity) < 1
          const mesh = new Mesh(indexedGeometry(body.geometry, indicesOf(next!, ranges)), new MeshStandardMaterial({
            color: colour || DEFAULT_PART_COLOUR, roughness: 0.7, metalness: 0.05, transparent: see, opacity: Number(opacity), depthWrite: !see,
            polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, clippingPlanes: sectionPlanes
          }))
          mesh.renderOrder = see ? 1 : 0
          scene.add(mesh)
          lookMeshes.push(mesh)
        }
        canvas.dataset.looks = JSON.stringify([...byLook].map(([key, ranges]) => [key, ranges.map((range) => range.body)]))
        surface(xrayParts, ['xray'])
        surface(insides, ['solid', 'edges'])
        // While edges are being picked, every part shows its own.
        lines(partEdges, picking ? ['solid', 'edges'] : ['edges'])
        lines(wireEdges, ['xray', 'wireframe'])
        // For scripted checks: how each shown body is drawn; the triangles drawn solid and see-through, and the edge
        // segments drawn dark and blue.
        canvas.dataset.display = next ? JSON.stringify(Object.fromEntries(next.ranges.map((range) => [range.body, modeOf(range.body)]))) : ''
        canvas.dataset.drawn = [solidParts, xrayParts].map((mesh) => (mesh.geometry.index?.count ?? 0) / 3)
          .concat([partEdges, wireEdges].map((mesh) => (mesh.geometry.getAttribute('position')?.count ?? 0) / 2)).join(',')
      }
      xrayParts.material.opacity = current.current.xrayOpacity
      // Picked edges show while a tool picks them, and a clicked edge while it is the selection.
      const picked = displayed === shape ? current.current.pickedEdges ?? [] : []
      const pickedKey = picked.length && shape ? `${picked.join(',')}:${shape.edgeStart.length}` : ''
      if (pickedKey !== chosenKey) {
        chosen.geometry.dispose()
        chosen.geometry = pickedKey && shape ? edgeGeometry(shape, picked.map((edge) => [edge, edge + 1])) : new BufferGeometry()
        chosenKey = pickedKey
      }
      canvas.dataset.pickedEdges = String(picked.length)
      // What marks the chosen parts and the chosen face is blue, unless the part is nearly that colour.
      const looksNow = current.current.looks ?? []
      parts.material.color.setHex(selectionColour((current.current.chosen ?? []).map((index) => looksNow[index]?.color)))
      highlight.material.color.setHex(selectionColour([shape && selected !== undefined && shape.faces[selected] ? looksNow[shape.faces[selected].body]?.color : undefined]))
      // For scripted checks: what marks the chosen parts, and the chosen face.
      canvas.dataset.selection = JSON.stringify([parts.material.color.getHexString(), highlight.material.color.getHexString()])
      highlight.visible = !!shape && selected !== undefined && displayed === shape
      highlight.geometry.dispose()
      highlight.geometry = new BufferGeometry()
      if (highlight.visible && shape && selected !== undefined) {
        highlight.geometry.setAttribute('position', body.geometry.getAttribute('position'))
        highlight.geometry.setIndex(body.geometry.index)
        const first = shape.faceTriStart[selected]
        highlight.geometry.setDrawRange(first * 3, (shape.faceTriStart[selected + 1] - first) * 3)
        highlight.frustumCulled = false
      }
      if (next && (outgrown || frame !== current.current.frame)) {
        frame = current.current.frame
        const box = new Box3()
        // Fit view starts the parallel view over at its own width.
        if (parallelNow && camera.fov !== PARALLEL_FOV) {
          camera.fov = PARALLEL_FOV
          camera.updateProjectionMatrix()
        }
        const fit = outgrown ? undefined : current.current.fitBodies
        if (fit?.length && next) {
          const at = new Vector3()
          for (const range of next.ranges.filter(({ body: index }) => fit.includes(index))) {
            for (let i = range.indices[0]; i < range.indices[1]; i++) box.expandByPoint(at.fromArray(next.positions, next.indices[i] * 3))
          }
        } else box.setFromObject(body)
        if (current.current.fitOutline) for (const ring of current.current.outline ?? []) for (const point of ring) box.expandByPoint(new Vector3(...point))
        // An empty project is framed for a part of a few centimetres at the origin.
        if (box.isEmpty()) box.setFromCenterAndSize(new Vector3(20, 15, 10), new Vector3(40, 30, 20))
        const radius = framed = box.getSize(new Vector3()).length() / 2
        box.getCenter(controls.target)
        camera.position.copy(controls.target).addScaledVector(new Vector3(1, -1, 1).normalize(),
          // By its narrower side: beside a drawer's plan it is taller than it is wide.
          radius / Math.sin(Math.atan(Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, el.clientWidth / (el.clientHeight || 1)))) * 1.15)
        controls.update()
      }
      // How the view looks: parallel or in perspective, from a standard side, with the grid or without it.
      const parallel = !!current.current.parallel
      if (parallel !== parallelNow) {
        parallelNow = parallel
        // The camera goes as far (or as near) as keeps the parts the size they look: the wheel then narrows or widens the
        // view instead of moving the camera, or perspective would come back as it zoomed in.
        const wide = Math.tan((camera.fov * Math.PI) / 360)
        const next = parallel ? PARALLEL_FOV : PERSPECTIVE_FOV
        const away = camera.position.clone().sub(controls.target)
        camera.position.copy(controls.target).addScaledVector(away, wide / Math.tan((next * Math.PI) / 360))
        camera.fov = next
        controls.enableZoom = !parallel
        camera.updateProjectionMatrix()
        controls.update()
      }
      const look = current.current.look
      if (look && look.key !== sideKey) {
        sideKey = look.key
        const distance = camera.position.distanceTo(controls.target)
        camera.position.copy(controls.target).addScaledVector(new Vector3(...look.from).normalize(), distance)
        controls.update()
      }
      grid.visible = current.current.showGrid !== false
      axes.visible = grid.visible
      canvas.dataset.projection = parallelNow ? 'parallel' : 'perspective'
      canvas.dataset.grid = grid.visible ? 'shown' : 'hidden'
      draw()
    }

    const resize = () => {
      width = el.clientWidth
      height = el.clientHeight
      renderer.setSize(width, height)
      bounds = canvas.getBoundingClientRect()
      camera.aspect = width / Math.max(1, height)
      camera.updateProjectionMatrix()
      draw()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    // A lost graphics context (a driver reset, sleep, a software GL starting up) comes back empty: three.js sets itself
    // up again (its listener is first), but nothing would draw until the view was touched.
    canvas.addEventListener('webglcontextrestored', () => draw())
    const ray = new Raycaster()
    const down = new Vector2()
    /** A selection box being dragged with the right button: where it started, and whether it adds. */
    let box: { x: number; y: number; adding: boolean; button: number } | undefined
    /** A zoom drag in the parallel view, where the camera controls' own zoom is off: it narrows or widens the view. */
    let zoomDrag: { y: number } | undefined
    const endBox = () => {
      box = undefined
      area.classList.add('hidden')
    }
    const press = (e: PointerEvent) => {
      const held = e.button === 0 ? grabAt(e.clientX, e.clientY) : undefined
      if (held) {
        e.stopImmediatePropagation()
        grab.current(e, held.key)
        return
      }
      down.set(e.clientX, e.clientY)
      const { onBoxSelect, onPickEdge, shape } = current.current
      const binding = mouseBindingOf(e, isMac)
      const drag = binding ? dragActionFor(mousePlan(), binding) : undefined
      // OrbitControls takes this press's button only, and turns and pans swapped where Shift, Ctrl or Command is held.
      const asked = drag === 'orbit' || drag === 'pan' || drag === 'zoom' ? MOUSE[controlsAction(drag, e.shiftKey || e.ctrlKey || e.metaKey)] : -1 as MOUSE
      controls.mouseButtons = { LEFT: -1 as MOUSE, MIDDLE: -1 as MOUSE, RIGHT: -1 as MOUSE, [(['LEFT', 'MIDDLE', 'RIGHT'] as const)[e.button]]: asked }
      if (drag === 'zoom' && parallelNow) {
        zoomDrag = { y: e.clientY }
        canvas.setPointerCapture(e.pointerId)
      }
      // A box drag draws a box anywhere, over the model too (a right press during a handle drag cancels the drag
      // and never gets here); released within 4 px, it is a click instead.
      if ((drag !== 'boxSelect' && drag !== 'boxAdd') || !onBoxSelect || onPickEdge || !shape || displayed !== shape) return
      box = { x: e.clientX, y: e.clientY, adding: drag === 'boxAdd', button: e.button }
    }
    const drawBox = (e: PointerEvent) => {
      if (!box) return
      const rect = canvas.getBoundingClientRect()
      const [left, right] = [Math.min(box.x, e.clientX), Math.max(box.x, e.clientX)]
      const [top, bottom] = [Math.min(box.y, e.clientY), Math.max(box.y, e.clientY)]
      Object.assign(area.style, { left: `${left - rect.left}px`, top: `${top - rect.top}px`, width: `${right - left}px`, height: `${bottom - top}px` })
      // Right to left takes what it touches: dashed, as 0.2.0 drew it.
      area.style.borderStyle = e.clientX < box.x ? 'dashed' : 'solid'
      area.classList.toggle('hidden', right - left < 4 && bottom - top < 4)
    }
    /** Every face the last `faceAt` ray passed through, front first. */
    let lastHits: { face: number }[] = []
    /** The model face under a window point, or undefined. */
    const faceAt = (x: number, y: number) => {
      const { shape, placingBodies } = current.current
      if (!shape || (displayed !== shape && committedShape !== shape)) return
      const rect = canvas.getBoundingClientRect()
      camera.updateMatrixWorld()
      ray.setFromCamera(new Vector2((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2), camera)
      const hits: { face: number; point: Vector3 }[] = []
      const moving: { face: number; point: Vector3 }[] = []
      for (const hit of ray.intersectObject(displayed === shape ? body : committed)) {
        if (hit.faceIndex == null || !cleared(hit.point)) continue
        const face = faceAtTriangle(shape.faceTriStart, hit.faceIndex)
        if (face === undefined) continue
        ;(placingBodies?.includes(shape.faces[face]?.body) ? moving : hits).push({ face, point: hit.point })
      }
      // Where to put them comes first; a click on a moving part alone picks the face to set down.
      if (!hits.length) hits.push(...moving)
      lastHits = hits
      // A click goes through see-through parts to a solid one behind them.
      return hits.length ? hits[pickThrough(hits.map((hit) => shape.faces[hit.face].body), current.current.modes)] : undefined
    }
    /** The model edge nearest a window point, within a few pixels, or undefined. */
    const edgeAt = (x: number, y: number) => {
      const shape = current.current.shape
      if (!shape || displayed !== shape) return
      const rect = canvas.getBoundingClientRect()
      camera.updateMatrixWorld()
      ray.setFromCamera(new Vector2((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2), camera)
      // Six pixels, in model units at the orbit target's depth.
      const depth = camera.position.distanceTo(controls.target)
      ray.params.Line.threshold = depth * Math.tan((camera.fov * Math.PI) / 360) * 2 * 6 / Math.max(1, rect.height)
      const hit = ray.intersectObject(edges).find((each) => cleared(each.point))
      return hit?.index === undefined ? undefined : { edge: edgeOf(shape, hit.index / 2), point: hit.point.toArray() as Vec3 }
    }
    /** The edge a click here takes, as 0.2.0: an edge has a pick zone wider than its line, and wins over the face it
     * bounds, not one in front of it. Only while edges can be clicked. */
    const edgeOver = (x: number, y: number, face?: { point: Vector3 }) => {
      if (!current.current.onSelectEdge || current.current.shape !== displayed) return
      const depth = camera.position.distanceTo(controls.target)
      const inFront = (at: Vector2) => {
        const edge = edgeAt(at.x, at.y)
        return edge && (!face || camera.position.distanceTo(new Vector3(...edge.point)) <= camera.position.distanceTo(face.point) + depth * 0.01)
          ? edge : undefined
      }
      const pointer = new Vector2(x, y)
      const edge = inFront(pointer)
      if (!edge || !face) return edge
      // On a narrow face (a thin wall's rim) an edge has the outer quarter, and the face keeps the middle: with both
      // edges' zones across it, no click would reach it.
      const rect = canvas.getBoundingClientRect()
      const fromPointer = (point: Vec3) => {
        const at = new Vector3(...point).project(camera)
        return new Vector2(rect.left + (at.x + 1) / 2 * rect.width, rect.top + (1 - at.y) / 2 * rect.height).sub(pointer)
      }
      const near = fromPointer(edge.point)
      const off = near.length()
      const opposite = off < 1 ? undefined : inFront(pointer.clone().addScaledVector(near, -6 / off))
      const far = opposite && fromPointer(opposite.point)
      return far && near.dot(far) < -0.7 * off * far.length() && off > (off + far.length()) / 4 ? undefined : edge
    }
    const pick = (e: PointerEvent) => {
      zoomDrag = undefined
      const shape = current.current.shape
      const clicked = (() => {
        const binding = mouseBindingOf(e, isMac)
        return binding ? clickActionFor(mousePlan(), binding) : undefined
      })()
      if (box && e.button === box.button) {
        const started = box
        endBox()
        if (down.distanceTo(new Vector2(e.clientX, e.clientY)) > 4 && shape && displayed === shape) {
          const rect = canvas.getBoundingClientRect()
          camera.updateMatrixWorld()
          const viewProjection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
          const within = {
            left: Math.min(started.x, e.clientX) - rect.left, right: Math.max(started.x, e.clientX) - rect.left,
            top: Math.min(started.y, e.clientY) - rect.top, bottom: Math.max(started.y, e.clientY) - rect.top
          }
          current.current.onBoxSelect?.(bodiesInRect(shape, viewProjection.elements, rect.width, rect.height, within, e.clientX < started.x), started.adding)
          return
        }
      }
      if (clicked === 'contextMenu' && current.current.onContextMenu && !transform.claimed() &&
        down.distanceTo(new Vector2(e.clientX, e.clientY)) <= 4) {
        current.current.onContextMenu(faceAt(e.clientX, e.clientY)?.face, e.clientX, e.clientY)
        return
      }
      const selecting = clicked === 'select' || clicked === 'multiSelect'
      if (selecting && current.current.measurePoints && down.distanceTo(new Vector2(e.clientX, e.clientY)) <= 4) {
        // As 0.2.0: the snap the indicator shows, if the pointer has moved 3 pixels or less since.
        const shown = measureSnap && Math.hypot(e.clientX - measureSnap.x, e.clientY - measureSnap.y) <= 3 ? measureSnap : undefined
        const snap = shown ?? snapAt(e.clientX, e.clientY, e.shiftKey)
        if (snap) current.current.measurePoints.onPick(snap)
        return
      }
      if (selecting && current.current.onPickEdge && down.distanceTo(new Vector2(e.clientX, e.clientY)) <= 4) {
        const hit = edgeAt(e.clientX, e.clientY)
        if (hit) current.current.onPickEdge(hit.edge, hit.point)
        return
      }
      if (!selecting || transform.claimed() || down.distanceTo(new Vector2(e.clientX, e.clientY)) > 4) return
      const picked = faceAt(e.clientX, e.clientY)
      if (!picked && clicked === 'select' && current.current.onFinish) {
        // A preview can reach past the model it is of: a click on that is not on empty space.
        const rect = canvas.getBoundingClientRect()
        ray.setFromCamera(new Vector2((e.clientX - rect.left) / rect.width * 2 - 1, 1 - (e.clientY - rect.top) / rect.height * 2), camera)
        if (!ray.intersectObject(body).some((hit) => cleared(hit.point))) current.current.onFinish()
        return
      }
      if (shape !== displayed && shape !== committedShape) return
      const edge = edgeOver(e.clientX, e.clientY, picked)
      if (edge) {
        current.current.onSelectEdge!(edge.edge, edge.point, clicked === 'multiSelect')
        return
      }
      current.current.onSelect(picked?.face, picked?.point.toArray(), clicked === 'multiSelect')
    }
    const open = (e: MouseEvent) => {
      const shape = current.current.shape
      // Two quick Shift-clicks are two toggles, not a double-click. The gizmo sits on the part's middle; a
      // double-click there moves nothing, so it still opens the part.
      const plain = e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey
      const picked = plain ? faceAt(e.clientX, e.clientY) : undefined
      if (picked && shape) current.current.onOpenBody?.(shape.faces[picked.face].body)
    }
    // Hover: at most one pick per frame, and none while a button is held (orbiting).
    let pointer: { x: number; y: number; raw: boolean } | null = null
    let hoverFrame = 0
    const move = (e: PointerEvent) => {
      drawBox(e)
      if (zoomDrag) {
        // Down widens the view (zooms out) and up narrows it, at the rate of the camera controls' own zoom drag.
        camera.fov = Math.min(PARALLEL_FOV * 8, Math.max(PARALLEL_FOV / 400, camera.fov * 0.95 ** (-(e.clientY - zoomDrag.y) * 0.01)))
        zoomDrag.y = e.clientY
        camera.updateProjectionMatrix()
        draw()
      }
      pointer = e.buttons ? null : { x: e.clientX, y: e.clientY, raw: e.shiftKey }
      if (!pointer) {
        showEdgeHover(undefined)
        return showHover(undefined)
      }
      hoverSoon()
    }
    /** Held, Shift snaps to nothing but what is under the pointer; the indicator follows as it goes down and up. */
    const shift = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' || !pointer || !current.current.measurePoints) return
      pointer = { ...pointer, raw: e.type === 'keydown' }
      hoverSoon()
    }
    window.addEventListener('keydown', shift)
    window.addEventListener('keyup', shift)
    function hoverSoon() {
      hoverFrame ||= requestAnimationFrame(() => {
        hoverFrame = 0
        if (!pointer) return
        const started = performance.now()
        if (current.current.measurePoints) {
          const snap = snapAt(pointer.x, pointer.y, pointer.raw)
          measureSnap = snap && { ...snap, x: pointer.x, y: pointer.y }
          canvas.dataset.measureSnap = snap ? JSON.stringify({ kind: snap.kind, point: snap.point.map((v) => Math.round(v * 1000) / 1000) }) : ''
          // What the snap is on lights up.
          showEdgeHover(snap?.edge)
          showHover(snap?.edge === undefined ? snap?.face : undefined)
          draw()
          canvas.dataset.hoverMs = (performance.now() - started).toFixed(2)
          return
        }
        const held = !!grabAt(pointer.x, pointer.y)
        canvas.style.cursor = held ? 'grab' : ''
        if (held) {
          showEdgeHover(undefined)
          return showHover(undefined)
        }
        // The edge a click would take lights up instead of its face.
        const face = faceAt(pointer.x, pointer.y)
        const edge = edgeOver(pointer.x, pointer.y, face)
        showEdgeHover(edge?.edge)
        showHover(edge ? undefined : face?.face)
        // What one hover costs, for the performance check.
        canvas.dataset.hoverMs = (performance.now() - started).toFixed(2)
      })
    }
    const leave = () => {
      pointer = null
      showEdgeHover(undefined)
      showHover(undefined)
    }
    // Capturing, so a box can be started before the orbit controls see the press.
    canvas.addEventListener('pointerdown', press, true)
    /** The wheel in a parallel view: the view narrows (or widens) about 5% a notch, as the camera would have moved in. */
    const zoomParallel = (event: WheelEvent) => {
      if (!parallelNow) return
      event.preventDefault()
      const notches = (event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY) * 0.01
      camera.fov = Math.min(PARALLEL_FOV * 8, Math.max(PARALLEL_FOV / 400, camera.fov * 0.95 ** -notches))
      camera.updateProjectionMatrix()
      draw()
    }
    canvas.addEventListener('wheel', zoomParallel, { passive: false })
    canvas.addEventListener('pointerup', pick)
    canvas.addEventListener('pointercancel', endBox)
    canvas.addEventListener('dblclick', open)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerleave', leave)
    sync.current()
    return () => {
      observer.disconnect()
      sized.disconnect()
      cancelAnimationFrame(animation)
      transform.dispose()
      controls.dispose()
      canvas.removeEventListener('pointerdown', press, true)
      canvas.removeEventListener('wheel', zoomParallel)
      canvas.removeEventListener('mousedown', noAutoscroll)
      canvas.removeEventListener('pointerup', pick)
      canvas.removeEventListener('pointercancel', endBox)
      canvas.removeEventListener('dblclick', open)
      area.remove()
      measureLayer.remove()
      labelLayer.remove()
      canvas.removeEventListener('pointermove', move)
      window.removeEventListener('keydown', shift)
      window.removeEventListener('keyup', shift)
      canvas.removeEventListener('pointerleave', leave)
      cancelAnimationFrame(hoverFrame)
      sweep.current = undefined
      for (const object of [body, edges, highlight, hover, grid, ghost, toolGhost, prism, chosen, edgeHover, outline, letters, marked, parts, plane]) {
        object.geometry.dispose()
        object.material.dispose()
      }
      committed.geometry.dispose()
      renderer.dispose()
      canvas.remove()
      sync.current = () => {}
      view.current = undefined
      readViewFrame.current = undefined
    }
  }, [])

  useEffect(() => sync.current(), [props.shape, props.shown, props.selected, String(props.modes), props.xrayOpacity, props.frame, props.canPull, String(props.placingBodies), props.transform, !props.overlay, !props.onPickEdge, !props.onSelectEdge, props.pickedEdges, props.outline, props.marked, String(props.chosen), JSON.stringify(props.roles), JSON.stringify(props.measurePoints?.points ?? null), JSON.stringify(props.labels ?? null), props.plane, props.handles, props.letters, props.dimensions, JSON.stringify(props.looks ?? null), props.look?.key, props.parallel, props.showGrid, String(props.fitBodies), JSON.stringify(props.section ?? null)])

  /** The handle rides along the face normal with the drag, carrying the distance beside it. */
  const follow = (distance?: number) => {
    const button = handle.current
    const label = reading.current
    if (!button || !label) return
    const offset = distance === undefined ? undefined : drag.current?.projection.clone().multiplyScalar(distance)
    button.style.marginLeft = offset ? `${offset.x}px` : ''
    button.style.marginTop = offset ? `${offset.y}px` : ''
    label.hidden = distance === undefined
    label.textContent = distance === undefined ? '' : `${distance > 0 ? '+' : ''}${distance} mm`
    if (distance === undefined) sweep.current?.stop()
    else sweep.current?.update(distance)
  }
  const end = () => {
    if (drag.current) window.removeEventListener('keydown', drag.current.escape, true)
    drag.current = null
    follow()
    bar.current?.classList.remove('invisible')
  }
  const move = (e: ReactPointerEvent<HTMLButtonElement>, commit: boolean) => {
    const active = drag.current
    if (!active || active.pointer !== e.pointerId) return
    const delta = new Vector2(e.clientX, e.clientY).sub(active.start)
    const distance = snapped(delta.dot(active.projection) / active.projection.lengthSq(), snapStep(e))
    if (commit) end()
    else follow(distance)
    props.onDrag(distance, commit)
  }

  const endHandle = () => {
    if (handleDrag.current) window.removeEventListener('keydown', handleDrag.current.escape, true)
    handleDrag.current = null
    if (handleReading.current) handleReading.current.hidden = true
  }
  const startHandle = (e: Pick<PointerEvent, 'button' | 'pointerId' | 'clientX' | 'clientY' | 'ctrlKey' | 'metaKey'>, button: HTMLButtonElement, key: string, index: number) => {
    const handle = props.handles?.find((h) => h.key === key)
    const at = handle?.at[index]
    if (e.button !== 0 || !handle || !at || !view.current) return
    const perMmAlong = (axis: Vec3) => view.current!.screen(at.map((v, i) => v + axis[i]) as Vec3).sub(view.current!.screen(at))
    if (handle.axis && perMmAlong(handle.axis).lengthSq() < 0.01) return
    // Seen edge on, a plane has no two directions to drag along.
    if (handle.across && Math.abs(perMmAlong(handle.across[0]).cross(perMmAlong(handle.across[1]))) < 0.05) return
    const from = onHandle({ at, axis: handle.axis, across: handle.across }, e.clientX, e.clientY)
    if (!from) return
    const pointer = e.pointerId
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      endHandle()
      current.current.handles?.find((h) => h.key === key)?.onCancel()
      if (button.hasPointerCapture(pointer)) button.releasePointerCapture(pointer)
    }
    window.addEventListener('keydown', escape, true)
    // Ctrl or Cmd with a click that doesn't move ticks the dot (or unticks it); moved, it is the drag it always was.
    const tick = (e.ctrlKey || e.metaKey) && !!handle.onTick
    handleDrag.current = { key, pointer, start: new Vector2(e.clientX, e.clientY), at, axis: handle.axis, across: handle.across, from, moved: from.map(() => 0), mmPerPx: view.current.mmPerPx(at), escape, tick }
    button.setPointerCapture(pointer)
  }
  grab.current = (e, key) => {
    const button = frameRef.current?.querySelector<HTMLButtonElement>(`button[data-model-handle="${key}"][data-index="0"]`)
    if (button) startHandle(e, button, key, 0)
  }
  /** Where a window point falls on a handle's line or plane, in mm from the handle; nothing past the plane's horizon. */
  const onHandle = ({ at, axis: line, across }: { at: Vec3; axis?: Vec3; across?: [Vec3, Vec3] }, x: number, y: number): number[] | undefined => {
    const { origin, direction } = view.current!.ray(x, y)
    if (across) return alongPlane(at, across, origin, direction)
    if (!line) return [0]
    // The nearest point of the line to the pointer's ray.
    const from = at.map((v, i) => v - origin[i])
    const facing = dot(line, direction)
    return [(facing * dot(direction, from) - dot(line, from)) / Math.max(1e-9, 1 - facing * facing)]
  }
  const moveHandle = (e: ReactPointerEvent<HTMLButtonElement>, commit: boolean) => {
    const active = handleDrag.current
    if (!active || active.pointer !== e.pointerId) return
    const delta = new Vector2(e.clientX, e.clientY).sub(active.start)
    // The latest handle: a drag that places something moves its own dot.
    const handle = current.current.handles?.find((h) => h.key === active.key)
    if (active.tick) {
      if (delta.length() >= 3) active.tick = false
      else if (!commit) return
      else {
        endHandle()
        handle?.onTick?.()
        return
      }
    }
    const now = onHandle(active, e.clientX, e.clientY)
    if (now) active.moved = now.map((v, i) => v - active.from[i])
    const across = active.across && active.moved.map((v) => snapped(v, snapStep(e)))
    const value = across ? snapped(Math.hypot(across[0], across[1]), 0.01)
      : snapped(active.axis ? active.moved[0] : delta.length() * active.mmPerPx, snapStep(e))
    // How many pixels a millimetre along each direction is, where the pointer has got to.
    const perMm = active.across?.map((way) => {
      const here = active.at.map((v, i) => v + active.across![0][i] * active.moved[0] + active.across![1][i] * active.moved[1]) as Vec3
      return view.current!.screen(here.map((v, i) => v + way[i]) as Vec3).sub(view.current!.screen(here)).length()
    })
    const label = handleReading.current
    const box = frameRef.current?.getBoundingClientRect()
    if (label && box && handle) {
      label.hidden = commit
      label.textContent = handle.reading(value)
      label.style.left = `${e.clientX - box.left + 16}px`
      label.style.top = `${e.clientY - box.top + 16}px`
    }
    if (commit) endHandle()
    if (across) handle?.onAcross?.(across[0], across[1], commit, perMm!.map((px) => e.shiftKey ? 0 : SNAP_PIXELS / px) as [number, number], active.from as [number, number])
    else handle?.onDrag?.(value, commit)
  }

  return (
    <div ref={frameRef} className="relative min-h-0 flex-1 overflow-hidden">
      <div ref={host} className="absolute inset-0" />
      {props.welcome && <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center p-4">
        <div className="pointer-events-auto max-h-full overflow-y-auto">{props.welcome}</div></div>}
      {props.hint && <p data-testid="empty-hint" className="pointer-events-none absolute inset-x-4 bottom-4 text-center text-sm text-text-2">{props.hint}</p>}
      {props.handles?.flatMap((h) => h.at.map((_, index) => (
        // Hidden until the view places it on its next frame: until then it would sit in the view's corner.
        <button key={`${h.key}:${index}`} type="button" data-model-handle={h.key} data-index={index} hidden
          aria-label={index ? undefined : h.label} aria-hidden={index ? true : undefined} tabIndex={index ? -1 : undefined} title={h.label}
          data-tone={h.tone} data-ticked={h.ticked ? 'true' : undefined} data-chosen={h.chosen ? 'true' : undefined} className={`absolute z-10 grid size-6 data-[chosen=true]:size-7 data-[chosen=true]:ring-2 data-[chosen=true]:ring-accent data-[ticked=true]:outline data-[ticked=true]:outline-[3px] data-[ticked=true]:outline-offset-2 data-[ticked=true]:outline-accent -translate-x-1/2 -translate-y-1/2 touch-none place-items-center rounded-full border-2 border-white ${h.tone ? tones[h.tone] : 'bg-accent'} shadow-md [cursor:grab] active:[cursor:grabbing] [&[hidden]]:hidden`}
          // A handle takes no focus: Enter after a drag still applies the tool.
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={(e) => startHandle(e, e.currentTarget, h.key, index)}
          onPointerMove={(e) => moveHandle(e, false)}
          onPointerUp={(e) => moveHandle(e, true)}
          onLostPointerCapture={() => {
            if (handleDrag.current?.key !== h.key) return
            endHandle()
            h.onCancel()
          }}>{h.icon && !index && (() => { const Icon = icons[h.icon]; return <Icon className="size-3.5 text-accent-fg" /> })()}</button>
      )))}
      {props.dimensions?.map(({ key, field }) => <div key={key} data-dimension={key} style={{ visibility: 'hidden' }}
        className="absolute z-[5] -translate-x-1/2 -translate-y-1/2">{field}</div>)}
      <span ref={handleReading} hidden role="status" aria-label="Handle reading"
        className="pointer-events-none absolute z-20 whitespace-nowrap rounded-md bg-tip/90 px-2 py-1 text-[11.5px] font-medium tabular-nums text-tip-fg shadow-lg" />
      <button
        hidden ref={handle} type="button" aria-label="Drag face along its normal" title="Drag face along its normal"
        className="absolute z-10 grid size-7 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center rounded-full bg-accent text-accent-fg shadow-md [cursor:grab] active:[cursor:grabbing] [&[hidden]]:hidden"
        onPointerDown={(e) => {
          if (e.button !== 0 || !props.canPull || axis.current.lengthSq() < 0.01) return
          const button = e.currentTarget
          const pointer = e.pointerId
          // Escape drops the drag here and now; the capture it lets go of then finds no drag to cancel.
          const escape = (key: KeyboardEvent) => {
            if (key.key !== 'Escape') return
            key.preventDefault()
            key.stopImmediatePropagation()
            end()
            current.current.onDragCancel()
            if (button.hasPointerCapture(pointer)) button.releasePointerCapture(pointer)
          }
          window.addEventListener('keydown', escape, true)
          drag.current = { pointer, start: new Vector2(e.clientX, e.clientY), projection: axis.current.clone(), escape }
          button.setPointerCapture(pointer)
          bar.current?.classList.add('invisible')
          sweep.current?.start()
        }}
        onPointerMove={(e) => move(e, false)}
        onPointerUp={(e) => move(e, true)}
        onLostPointerCapture={() => {
          if (!drag.current) return
          end()
          props.onDragCancel()
        }}
      >
        <ArrowUpDown className="size-4" />
        <span ref={reading} hidden aria-hidden className="pointer-events-none absolute left-9 whitespace-nowrap rounded-md bg-tip/90 px-2 py-1 text-[11.5px] font-medium tabular-nums text-tip-fg shadow-lg" />
      </button>
      {props.corner && <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 *:pointer-events-auto">{props.corner}</div>}
      {/* Never wider than the view: in a narrow window the bar wraps instead of running under the inspector. */}
      {props.overlay && <div ref={bar} className="absolute z-20 max-w-[calc(100%-16px)]" style={{ left: 8, top: 8 }}>{props.overlay}</div>}
    </div>
  )
}
