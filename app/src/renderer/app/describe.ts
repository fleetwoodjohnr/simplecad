// How the model's faces and picks are named and read out, and the plane a sketch takes from a face.
import type { BodyInfo, FaceInfo, MeasurePick, Measurement, Vec3 } from '@/shared/engine-protocol'
import { displayLength, type DisplayUnit } from '@/shared/preferences'
import type { SketchPlane } from '@/shared/sketch'

export const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, useGrouping: false })
const labels = [['Left', 'Right'], ['Front', 'Back'], ['Bottom', 'Top']]
/** The side a face is on: Left, Right, Front, Back, Bottom, Top, Slanted, or Curved. */
export function sideName(face: FaceInfo) {
  const axis = face.normal.findIndex((n) => Math.abs(n) > 0.9999)
  return !face.planar ? 'Curved' : axis < 0 ? 'Slanted' : labels[axis][Number(face.normal[axis] > 0)]
}
export function sketchPlane(face: FaceInfo | undefined, point?: Vec3): SketchPlane | undefined {
  if (!face?.planar) return
  const normal = face.normal
  const candidate: Vec3 = Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const alignment = candidate.reduce((sum, component, i) => sum + component * normal[i], 0)
  const projected = candidate.map((component, i) => component - alignment * normal[i])
  const length = Math.hypot(...projected)
  return { origin: point ?? face.center, normal, x_axis: projected.map((component) => component / length) as Vec3 }
}

export function faceLabel(face: FaceInfo, bodies: BodyInfo[], unit: DisplayUnit) {
  const several = bodies.filter((b) => b.visible && !b.empty).length > 1
  return `${several ? `${bodies[face.body].name} · ` : ''}${sideName(face)} · ${format.format(displayLength(face.area, unit, 2))} ${unit}²`
}

export function pickKey(pick: MeasurePick) {
  return pick.kind === 'body' ? `body:${pick.body}` : pick.kind === 'face' ? `face:${pick.face}` :
    pick.kind === 'edge' ? `edge:${pick.edge}` : `vertex:${pick.body}:${pick.point.map((v) => v.toFixed(4))}`
}

/** Two measured points: how far apart, and along each axis, as 0.2.0's point-to-point Measure reported. */
export function pointReadings(points: Vec3[]): Measurement[] {
  if (points.length < 2) return []
  const [a, b] = points
  const d = [0, 1, 2].map((i) => Math.abs(b[i] - a[i]))
  return [{ label: 'Distance', values: [Math.hypot(...d)], unit: 'mm' },
    ...d.map((value, i) => ({ label: `Δ${'XYZ'[i]}`, values: [value], unit: 'mm' }))]
}
