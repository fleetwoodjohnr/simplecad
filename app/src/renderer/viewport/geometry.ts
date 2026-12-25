// Turns an engine mesh into three.js geometry: one indexed surface for the faces, and line segments for the edges.

import { Box3, BufferAttribute, BufferGeometry, LineSegments, Matrix4, Mesh, Ray, Sphere, Vector3, type Raycaster } from 'three'
import type { MeshData, Vec3 } from '@/shared/engine-protocol'

export function surfaceGeometry(mesh: MeshData): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(mesh.normals, 3))
  geometry.setIndex(new BufferAttribute(mesh.indices, 1))
  // One draw group per face, so a face can be given its own material (hover, selection) without rebuilding.
  for (let face = 0; face + 1 < mesh.faceTriStart.length; face++) {
    const start = mesh.faceTriStart[face] * 3
    geometry.addGroup(start, mesh.faceTriStart[face + 1] * 3 - start, 0)
  }
  geometry.computeBoundingSphere()
  return geometry
}

/** Every edge polyline as segment pairs, for `LineSegments`. */
export function edgeGeometry(mesh: MeshData, ranges = [[0, mesh.edgeStart.length - 1]]): BufferGeometry {
  let segments = 0
  for (const [start, end] of ranges) {
    for (let edge = start; edge < end; edge++) segments += Math.max(0, mesh.edgeStart[edge + 1] - mesh.edgeStart[edge] - 1)
  }
  const out = new Float32Array(segments * 6)
  let o = 0
  for (const [start, end] of ranges) {
    for (let edge = start; edge < end; edge++) {
      for (let p = mesh.edgeStart[edge]; p + 1 < mesh.edgeStart[edge + 1]; p++) {
        out.set(mesh.edgePoints.subarray(p * 3, p * 3 + 6), o)
        o += 6
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(out, 3))
  return geometry
}

/** Whether a ray meets the box at `b` in `boxes` (its lowest x, y and z, then its highest), given `room` more all round. */
function meetsBox(boxes: Float64Array, b: number, { origin: o, direction: d }: Ray, room: number) {
  let [near, far] = [0, Infinity]
  for (let axis = 0; axis < 3; axis++) {
    const at = axis === 0 ? o.x : axis === 1 ? o.y : o.z
    const along = axis === 0 ? d.x : axis === 1 ? d.y : d.z
    const low = boxes[b + axis] - room - at, high = boxes[b + axis + 3] + room - at
    if (along === 0) {
      if (low > 0 || high < 0) return false
      continue
    }
    const one = low / along, two = high / along
    near = Math.max(near, Math.min(one, two))
    far = Math.min(far, Math.max(one, two))
    if (near > far) return false
  }
  return true
}

/** Has a ray test only the faces (or edges) whose boxes it meets: three.js tests every triangle of the model, and on a
 * detailed one nearly all are in faces far from the pointer. `runs` gives where each face's triangles, or each edge's
 * points, start; the boxes are made on the first ray after the object's geometry changes. */
export function pickByRuns<T extends Mesh | LineSegments>(object: T, runs: () => ArrayLike<number> | undefined): T {
  const whole = object.raycast
  const lines = object instanceof LineSegments
  // Boxes round blocks of runs too: faces that follow each other are mostly of one part.
  const BLOCK = 64
  let starts = new Uint32Array(), boxes = new Float64Array(), blocks = new Float64Array(), of: BufferGeometry | undefined
  const measure = (geometry: BufferGeometry, from: ArrayLike<number>) => {
    const { array: points } = geometry.getAttribute('position')
    const index = geometry.index?.array
    const count = Math.max(0, from.length - 1)
    of = geometry
    starts = new Uint32Array(count + 1)
    // An edge of n points is n - 1 segments, two points each; a face's triangles are three each.
    for (let run = 0; run < count; run++) {
      const size = from[run + 1] - from[run]
      starts[run + 1] = starts[run] + (lines ? Math.max(0, size - 1) * 2 : size * 3)
    }
    boxes = new Float64Array(count * 6).fill(Infinity)
    blocks = new Float64Array(Math.ceil(count / BLOCK) * 6).fill(Infinity)
    for (const all of [boxes, blocks]) for (let b = 3; b < all.length; b += 6) all.fill(-Infinity, b, b + 3)
    for (let run = 0; run < count; run++) {
      const [b, block] = [run * 6, Math.floor(run / BLOCK) * 6]
      for (let at = starts[run]; at < starts[run + 1]; at++) {
        const p = (index ? index[at] : at) * 3
        for (let axis = 0; axis < 3; axis++) {
          const value = points[p + axis]
          if (value < boxes[b + axis]) boxes[b + axis] = value
          if (value > boxes[b + axis + 3]) boxes[b + axis + 3] = value
        }
      }
      for (let axis = 0; axis < 3; axis++) {
        blocks[block + axis] = Math.min(blocks[block + axis], boxes[b + axis])
        blocks[block + axis + 3] = Math.max(blocks[block + axis + 3], boxes[b + axis + 3])
      }
    }
  }
  const inverse = new Matrix4(), local = new Ray()
  object.raycast = (raycaster: Raycaster, hits) => {
    const geometry = object.geometry as BufferGeometry
    const from = runs()
    if (!from || !geometry.getAttribute('position')) return whole.call(object, raycaster, hits)
    if (of !== geometry) measure(geometry, from)
    local.copy(raycaster.ray).applyMatrix4(inverse.copy(object.matrixWorld).invert())
    // Flat faces have flat boxes: a hair of room keeps rounding from missing them.
    const room = lines ? raycaster.params.Line.threshold : 1e-6
    const { start, count } = geometry.drawRange
    for (let block = 0; block * 6 < blocks.length; block++) {
      if (!meetsBox(blocks, block * 6, local, room)) continue
      for (let run = block * BLOCK; run < Math.min(starts.length - 1, (block + 1) * BLOCK); run++) {
        if (!meetsBox(boxes, run * 6, local, room)) continue
        geometry.setDrawRange(starts[run], starts[run + 1] - starts[run])
        whole.call(object, raycaster, hits)
      }
    }
    geometry.setDrawRange(start, count)
  }
  return object
}

/** The triangle indices of these ranges of parts, one list. */
export function indicesOf(mesh: MeshData, ranges: { indices: [number, number] }[]) {
  const out = new Uint32Array(ranges.reduce((total, { indices: [start, end] }) => total + end - start, 0))
  ranges.reduce((at, { indices: [start, end] }) => { out.set(mesh.indices.subarray(start, end), at); return at + end - start }, 0)
  return out
}

/** Share the model's vertex buffers, supplying a separate index list per part. */
export function indexedGeometry(model: BufferGeometry, indices: Uint32Array) {
  const geometry = new BufferGeometry()
  const position = model.getAttribute('position')
  geometry.setAttribute('position', position)
  geometry.setAttribute('normal', model.getAttribute('normal'))
  geometry.setIndex(new BufferAttribute(indices, 1))
  const bounds = new Box3()
  const point = new Vector3()
  for (const index of indices) bounds.expandByPoint(point.fromBufferAttribute(position, index))
  geometry.boundingBox = bounds
  geometry.boundingSphere = bounds.getBoundingSphere(new Sphere())
  return geometry
}

/** Find the model face for a ray hit on the tessellation. */
export function faceAtTriangle(ranges: Uint32Array, triangle: number): number | undefined {
  if (!Number.isInteger(triangle) || triangle < 0 || triangle >= ranges[ranges.length - 1] || ranges.length < 2) return
  let low = 0
  let high = ranges.length - 1
  while (high - low > 1) {
    const mid = (low + high) >>> 1
    if (ranges[mid] <= triangle) low = mid
    else high = mid
  }
  return low
}

/** What a planar face sweeps as it is pushed or pulled: its triangles as the moving cap, and a wall along each
 * boundary edge (an edge of one triangle only, once corners shared by several triangles are welded by position). */
export function facePrism(mesh: MeshData, face: number, normal: Vec3) {
  const first = mesh.faceTriStart[face] * 3
  const last = mesh.faceTriStart[face + 1] * 3
  const welded = new Map<string, number>()
  const weld = (vertex: number) => {
    const p = mesh.positions.subarray(vertex * 3, vertex * 3 + 3)
    const key = `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`
    if (!welded.has(key)) welded.set(key, vertex)
    return welded.get(key)!
  }
  // Directed edges keep the triangle's winding, so the walls face outward.
  const edges = new Map<string, [number, number] | null>()
  for (let i = first; i < last; i += 3) {
    const corners = [weld(mesh.indices[i]), weld(mesh.indices[i + 1]), weld(mesh.indices[i + 2])]
    for (let k = 0; k < 3; k++) {
      const a = corners[k]
      const b = corners[(k + 1) % 3]
      const key = a < b ? `${a},${b}` : `${b},${a}`
      edges.set(key, edges.has(key) ? null : [a, b])
    }
  }
  const boundary = [...edges.values()].filter((edge): edge is [number, number] => edge !== null)
  const triangles = (last - first) / 3
  const base = new Float32Array((triangles * 3 + boundary.length * 6) * 3)
  const moves = new Uint8Array(base.length / 3)
  let v = 0
  const put = (vertex: number, moving: boolean) => {
    base.set(mesh.positions.subarray(vertex * 3, vertex * 3 + 3), v * 3)
    moves[v++] = Number(moving)
  }
  for (let i = first; i < last; i++) put(mesh.indices[i], true)
  for (const [a, b] of boundary) {
    put(a, false); put(b, false); put(b, true)
    put(a, false); put(b, true); put(a, true)
  }
  const geometry = new BufferGeometry()
  const position = new BufferAttribute(base.slice(), 3)
  geometry.setAttribute('position', position)
  /** Sweep the cap `distance` along the normal. */
  const update = (distance: number) => {
    const array = position.array as Float32Array
    for (let i = 0; i < moves.length; i++) {
      for (let axis = 0; axis < 3; axis++) array[i * 3 + axis] = base[i * 3 + axis] + (moves[i] ? normal[axis] * distance : 0)
    }
    position.needsUpdate = true
    geometry.computeBoundingSphere()
  }
  return { geometry, update, boundaryEdges: boundary.length }
}

/** Window rectangle, in pixels from the view's top left. */
export interface Rect { left: number; top: number; right: number; bottom: number }

/**
 * The bodies a selection box takes, as 0.2.0 did: `touching` (dragged right to left) takes any body with a triangle
 * in the box, otherwise only bodies wholly inside it. `viewProjection` is the camera's projection × view matrix
 * (column-major, as three.js keeps it) and `width`/`height` the view's size in pixels.
 */
export function bodiesInRect(mesh: MeshData & { ranges: { body: number; indices: [number, number] }[] },
  viewProjection: ArrayLike<number>, width: number, height: number, box: Rect, touching: boolean): number[] {
  const m = viewProjection
  const p = mesh.positions
  const screen = (vertex: number) => {
    const x = p[vertex * 3], y = p[vertex * 3 + 1], z = p[vertex * 3 + 2]
    const w = m[3] * x + m[7] * y + m[11] * z + m[15]
    if (w <= 1e-9) return undefined
    return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2 * width, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2 * height]
  }
  const inside = (q: number[]) => q[0] >= box.left && q[0] <= box.right && q[1] >= box.top && q[1] <= box.bottom
  // Liang–Barsky: does the segment a→b cross the box?
  const crosses = (a: number[], b: number[]) => {
    let t0 = 0, t1 = 1
    const dx = b[0] - a[0], dy = b[1] - a[1]
    for (const [pp, q] of [[-dx, a[0] - box.left], [dx, box.right - a[0]], [-dy, a[1] - box.top], [dy, box.bottom - a[1]]]) {
      if (pp === 0) { if (q < 0) return false; continue }
      const t = q / pp
      if (pp < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
      if (t0 > t1) return false
    }
    return true
  }
  const centre = [(box.left + box.right) / 2, (box.top + box.bottom) / 2]
  const covers = (a: number[], b: number[], c: number[]) => {
    const side = (u: number[], v: number[]) => (v[0] - u[0]) * (centre[1] - u[1]) - (v[1] - u[1]) * (centre[0] - u[0])
    const [s1, s2, s3] = [side(a, b), side(b, c), side(c, a)]
    return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)
  }
  const taken: number[] = []
  for (const { body, indices: [start, end] } of mesh.ranges) {
    if (start >= end) continue
    let take = !touching
    for (let i = start; i + 2 < end; i += 3) {
      const [a, b, c] = [screen(mesh.indices[i]), screen(mesh.indices[i + 1]), screen(mesh.indices[i + 2])]
      if (!touching) {
        if (!a || !b || !c || !inside(a) || !inside(b) || !inside(c)) { take = false; break }
        continue
      }
      if (!a || !b || !c) continue
      if (inside(a) || crosses(a, b) || crosses(b, c) || crosses(c, a) || covers(a, b, c)) { take = true; break }
    }
    if (take) taken.push(body)
  }
  return taken
}
