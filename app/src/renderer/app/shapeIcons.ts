// The Shape gallery's icons: each shape drawn as a small isometric line icon from its own geometry, so the set is one
// family, crisp at any size, and coloured by its tile (`currentColor`, blue on the chosen one). No rendered pictures.
type V = [number, number, number]
type P = [number, number]
/** A flat face, its outline counter-clockwise seen from outside; a top face may have holes. */
interface Face { pts: V[]; holes?: V[][] }
/** What is drawn: a fill (a shade from 0, lit, to 1, dark) or a line. */
export interface IconPath { d: string; shade?: number }
export interface Icon { viewBox: string; paths: IconPath[] }

const TAU = Math.PI * 2
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: V): V => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n] }
const normal = (pts: V[]): V => {
  const n: V = [0, 0, 0]
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]
    n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1])
  })
  return unit(n)
}
const area = (loop: P[]) => loop.reduce((sum, a, i) => { const b = loop[(i + 1) % loop.length]; return sum + a[0] * b[1] - b[0] * a[1] }, 0) / 2
const turn = (loop: P[], angle: number): P[] => loop.map(([x, y]) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)])
const shift = (loop: P[], dx: number, dy: number): P[] => loop.map(([x, y]) => [x + dx, y + dy])
const circle = (r: number, n = 40, rx = r): P[] => Array.from({ length: n }, (_, i): P => [rx * Math.cos(TAU * i / n), r * Math.sin(TAU * i / n)])
const regular = (n: number, r: number): P[] => Array.from({ length: n }, (_, i): P => [r * Math.cos(TAU * i / n + Math.PI / 2), r * Math.sin(TAU * i / n + Math.PI / 2)])
const rect = (w: number, d: number, x = 0, y = 0): P[] => [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]]

/** A profile stood up `h` from `z`: its walls and its top (the bottom is never seen from above). Holes go through. */
function prism(outline: P[], h: number, holes: P[][] = [], z = 0): Face[] {
  const ccw = (loop: P[], outer: boolean) => (area(loop) > 0) === outer ? loop : [...loop].reverse()
  const loops = [ccw(outline, true), ...holes.map((hole) => ccw(hole, false))]
  const walls = loops.flatMap((loop) => loop.map((a, i): Face => {
    const b = loop[(i + 1) % loop.length]
    return { pts: [[a[0], a[1], z], [b[0], b[1], z], [b[0], b[1], z + h], [a[0], a[1], z + h]] }
  }))
  const top = (loop: P[]) => loop.map(([x, y]): V => [x, y, z + h])
  return [...walls, { pts: top(loops[0]), holes: loops.slice(1).map(top) }]
}

/** A profile of (radius, height) points turned about the Z axis, counter-clockwise in the (r, z) plane. */
function revolve(profile: P[], n = 32, closed = false): Face[] {
  // The last step comes back to the first point itself, so the seam is no edge.
  const at = ([r, z]: P, i: number): V => [r * Math.cos(TAU * (i % n) / n), r * Math.sin(TAU * (i % n) / n), z]
  const faces: Face[] = []
  for (let j = 0; j < profile.length - (closed ? 0 : 1); j++) {
    const [a, b] = [profile[j], profile[(j + 1) % profile.length]]
    for (let i = 0; i < n; i++) {
      const pts = [at(a, i), at(a, i + 1), at(b, i + 1), at(b, i)]
      faces.push({ pts: pts.filter((p, k) => k === 0 || Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1], p[2] - pts[k - 1][2]) > 1e-9) })
    }
  }
  return faces
}

/** Turned a quarter about X: a profile drawn in (x, z) stands along Y. */
const standUp = (faces: Face[]): Face[] => faces.map(({ pts }) => ({ pts: pts.map(([x, y, z]): V => [x, -z, y]) }))

/** Draws the solids in order (each one in front of, or on, those before it), seen from the front right, `tilt` up. */
function draw(solids: Face[][], tilt = 30): Icon {
  const e = tilt * Math.PI / 180
  const right: V = [Math.SQRT1_2, Math.SQRT1_2, 0]
  const toward: V = [Math.SQRT1_2, -Math.SQRT1_2, 0]
  const eye: V = [toward[0] * Math.cos(e), toward[1] * Math.cos(e), Math.sin(e)]
  const light = unit([-0.5 * right[0] + 0.3 * toward[0], -0.5 * right[1] + 0.3 * toward[1], 0.8])
  const flat = (p: V): P => [dot(p, right), -(p[2] * Math.cos(e) - dot(p, toward) * Math.sin(e))]
  const all: P[] = []
  const xy = (p: V) => { const q = flat(p); all.push(q); return `${q[0].toFixed(2)} ${q[1].toFixed(2)}` }
  const ring = (loop: V[]) => `M${loop.map(xy).join('L')}Z`
  // Rounded, and -0 made 0, so a pole or a seam met from either side is one point.
  const key = (p: V) => p.map((n) => (Math.round(n * 1e4) / 1e4 + 0).toFixed(4)).join(',')
  const paths: IconPath[] = []
  for (const solid of solids) {
    const faces = solid.map((face) => ({ ...face, n: normal(face.pts) }))
    // Which faces meet along each edge, to draw lines only at outlines and sharp bends.
    const byEdge = new Map<string, typeof faces>()
    const edgesOf = (face: Face) => [face.pts, ...(face.holes ?? [])].flatMap((loop) => loop.map((a, i): [V, V] => [a, loop[(i + 1) % loop.length]]))
    const edgeKey = ([a, b]: [V, V]) => [key(a), key(b)].sort().join('|')
    for (const face of faces) for (const edge of edgesOf(face)) byEdge.set(edgeKey(edge), [...(byEdge.get(edgeKey(edge)) ?? []), face])
    const seen = faces.filter((face) => dot(face.n, eye) > 1e-6)
    const middle = (face: Face) => dot(face.pts.reduce((sum, p): V => [sum[0] + p[0], sum[1] + p[1], sum[2] + p[2]], [0, 0, 0]), eye) / face.pts.length
    // Far to near; a top face last, as nothing of its own solid stands in front of it from above.
    seen.sort((a, b) => (a.n[2] > 0.99 ? 1 : 0) - (b.n[2] > 0.99 ? 1 : 0) || middle(a) - middle(b))
    for (const face of seen) {
      paths.push({ d: [face.pts, ...(face.holes ?? [])].map(ring).join(''), shade: Math.round((1 - Math.max(0, dot(face.n, light))) * 16) / 16 })
      const lines = edgesOf(face).filter((edge) => {
        const other = byEdge.get(edgeKey(edge))!.find((each) => each !== face)
        return !other || dot(other.n, eye) <= 1e-6 || dot(other.n, face.n) < Math.cos(25 * Math.PI / 180)
      })
      if (lines.length) paths.push({ d: lines.map(([a, b]) => `M${xy(a)}L${xy(b)}`).join('') })
    }
  }
  const xs = all.map((p) => p[0])
  const ys = all.map((p) => p[1])
  const [x0, y0, w, h] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]
  const pad = Math.max(w, h) * 0.06
  return { viewBox: [x0 - pad, y0 - pad, w + 2 * pad, h + 2 * pad].map((n) => n.toFixed(2)).join(' '), paths }
}

// Flat shapes are seen from higher up, so their outline reads.
const FLAT = 52
const up = Math.PI / 4 // a profile's "up" turned to point away, up the icon
const heart: P[] = Array.from({ length: 48 }, (_, i): P => {
  const t = TAU * i / 48
  return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]
})
const crescent: P[] = (() => {
  // A disc of 15 with one of 12, 7 to the right, taken out.
  const [R, r, d] = [15, 12, 7]
  const x = (d * d + R * R - r * r) / (2 * d)
  const [a, b] = [Math.atan2(Math.sqrt(R * R - x * x), x), Math.atan2(Math.sqrt(R * R - x * x), x - d)]
  const outer = Array.from({ length: 25 }, (_, i): P => { const t = a + (TAU - 2 * a) * i / 24; return [R * Math.cos(t), R * Math.sin(t)] })
  const inner = Array.from({ length: 23 }, (_, i): P => { const t = -b - (TAU - 2 * b) * (i + 1) / 24; return [d + r * Math.cos(t), r * Math.sin(t)] })
  return [...outer, ...inner]
})()
const stadium = (length: number, width: number): P[] => {
  const r = width / 2
  const end = (cx: number, from: number) => Array.from({ length: 13 }, (_, i): P => [cx + r * Math.cos(from + Math.PI * i / 12), r * Math.sin(from + Math.PI * i / 12)])
  return [...end(length / 2 - r, -Math.PI / 2), ...end(r - length / 2, Math.PI / 2)]
}
const star: P[] = Array.from({ length: 10 }, (_, i): P => {
  const r = i % 2 ? 7 : 16
  return [r * Math.cos(Math.PI / 2 + Math.PI * i / 5), r * Math.sin(Math.PI / 2 + Math.PI * i / 5)]
})
const cross: P[] = [[-5, -15], [5, -15], [5, -5], [15, -5], [15, 5], [5, 5], [5, 15], [-5, 15], [-5, 5], [-15, 5], [-15, -5], [-5, -5]]
const bolt: P[] = [[3, 16], [-9, -1], [-1, -1], [-4, -16], [9, 3], [1, 3]]
const ridges = (count: number, width: number, depth: number, height: number, z: number, spacing: number) =>
  Array.from({ length: count }, (_, i) => prism(rect(width, depth, (i - (count - 1) / 2) * spacing), height, [], z))

const rosette = (x: number, y: number, radius: number, z: number) => prism(shift(
  Array.from({ length: 36 }, (_, i): P => {
    const t = TAU * i / 36
    const r = radius * (0.8 + 0.2 * Math.cos(6 * t))
    return [r * Math.cos(t), r * Math.sin(t)]
  }), x, y), 1.5, [], z)
const column = (ornate: boolean) => draw([
  ...(ornate ? [prism(circle(11), 2)] : []), prism(rect(15, 15), 5, [], 2),
  prism(circle(7), 2, [], 7), prism(circle(5), 30, [], 9),
  ...[0, 1, 2, 3, 4].map((i) => prism(shift(circle(0.9, 8), 5 * Math.sin(i * 0.6 - 0.4), -5 * Math.cos(i * 0.6 - 0.4)), 30, [], 9)),
  prism(circle(7), 2, [], 39), prism(rect(16, 13), 4, [], 41),
  ...[-5, 5].map((x) => standUp(prism(shift(circle(3, 16), x, 42), 2, [shift(circle(1.2, 12), x, 42)], 6))),
  prism(rect(18, 15), 2, [], 45)
], 17)
const cornerArm: P[] = [[0, 0], [4, 6], [15, 6], [26, 1], [34, 0], [28, -3], [12, -2], [7, -7],
  [2, -12], [3, -28], [0, -34], [-1, -26], [-6, -15], [-6, -4]]

/** Every shape the gallery offers, by its kind. */
export const shapeIcons = {
  ornate_frame: draw([prism(rect(34, 44), 4, [rect(18, 28)]), prism(rect(22, 32), 1, [rect(18, 28)], 4),
    ...[-13, 13].flatMap((x) => [-18, 0, 18].map((y) => rosette(x, y, 4, 4)))], FLAT),
  scroll_corner: draw([prism(cornerArm, 3), prism(shift(circle(5), 2, -2), 2, [shift(circle(2), 2, -2)], 3)], 62),
  floral_corner: draw([prism(cornerArm, 3), rosette(1, -1, 8, 3), rosette(12, 2, 5, 3), rosette(-2, -12, 5, 3)], 62),
  ornate_molding: draw([prism(rect(54, 15), 4), prism(rect(54, 2, 0, -6), 2, [], 4),
    ...[-20, -10, 0, 10, 20].map((x) => rosette(x, 1, 5, 4))], 38),
  ionic_pillar: column(false),
  ornate_pillar: column(true),
  box: draw([prism(rect(40, 30), 22)]),
  cylinder: draw([prism(circle(13), 28)]),
  sphere: draw([revolve(Array.from({ length: 17 }, (_, i): P => [15 * Math.sin(Math.PI * i / 16), -15 * Math.cos(Math.PI * i / 16)]), 40)]),
  cone: draw([revolve([[15, 0], [0, 28]])]),
  torus: draw([revolve(circle(5.5, 20).map(([x, y]): P => [x + 14, y]), 48, true)], 38),
  tube: draw([prism(circle(14), 26, [circle(9)])]),
  wedge: draw([standUp(prism([[0, 0], [36, 0], [0, 22]], 30))]),
  oval: draw([prism(circle(12, 40, 20), 9)], 40),
  pill: draw([prism(stadium(40, 15), 9)], 40),
  triangle: draw([prism(turn(regular(3, 17), up), 7)], FLAT),
  pentagon: draw([prism(turn(regular(5, 16), up), 7)], FLAT),
  hexagon: draw([prism(turn(regular(6, 16), up), 7)], FLAT),
  octagon: draw([prism(turn(regular(8, 16), up), 7)], FLAT),
  polygon_prism: draw([prism(turn(regular(7, 16), up), 7)], FLAT),
  star: draw([prism(turn(star, up), 5)], FLAT),
  heart: draw([prism(turn(heart.map(([x, y]): P => [x * 0.95, y * 0.95]), up), 5)], FLAT),
  cross: draw([prism(turn(cross, up), 5)], FLAT),
  crescent: draw([prism(turn(crescent, up), 5)], FLAT),
  lightning: draw([prism(turn(bolt, up), 5)], FLAT),
  vent_plate: draw([prism(rect(40, 40), 3, [-12, -4, 4, 12].flatMap((x) => [-12, -4, 4, 12].map((y) => shift(circle(2.6, 12), x, y))))], 42),
  accessory_rail: draw([prism(rect(64, 10), 4), ...ridges(7, 5, 10, 3, 4, 9)], 34),
  switch_knob: draw([prism(rect(24, 18), 13), ...ridges(3, 3, 18, 2.5, 13, 7)]),
  switch_guard: draw([prism(rect(26, 22), 6, [rect(15, 11)]), prism(rect(11, 22, 18.5), 2.5, [shift(circle(2.6, 16), 19, 0)])], 40)
} satisfies Record<string, Icon>
export type ShapeKind = keyof typeof shapeIcons
