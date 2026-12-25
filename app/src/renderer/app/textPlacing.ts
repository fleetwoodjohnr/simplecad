// Placing text by hand: where its middle, corners and letters are for the settings as they stand, worked out here so
// the letters follow the pointer, and the other way round (what to set for them to be there).
import type { TextNote, TextSettings, Vec3 } from '@/shared/engine-protocol'
import { lengthMm } from './jointSpots'

type Two = [number, number]
/** Where text is put: how far along the face, its turn (degrees) and its letters' height (mm). */
export interface TextPlace { offset: Two; rotation: number; height: number }

const turned = ([u, v]: Two, degrees: number): Two => {
  const [sin, cos] = [Math.sin(degrees * Math.PI / 180), Math.cos(degrees * Math.PI / 180)]
  return [u * cos - v * sin, u * sin + v * cos]
}

/** The settings as numbers. One typed as a formula is what the engine last made of it. */
export const placeOf = (settings: TextSettings, note: TextNote): TextPlace => {
  const angle = Number(settings.rotation.replace(/(°|deg)\s*$/, ''))
  return {
    offset: [lengthMm(settings.offset_x) ?? note.offset[0], lengthMm(settings.offset_y) ?? note.offset[1]],
    rotation: settings.rotation.trim() && Number.isFinite(angle) ? angle : note.rotation,
    height: Math.max(0.1, lengthMm(settings.text_height) ?? note.height)
  }
}

/** How far the letters' middle is from the offset: nothing, but for old text, which turns about its first letter. */
const swing = ({ rotation, height }: TextPlace, { pivot, height: made }: TextNote): Two => {
  const at: Two = [pivot[0] * height / made, pivot[1] * height / made]
  const to = turned(at, rotation)
  return [to[0] - at[0], to[1] - at[1]]
}
export const middleAt = (place: TextPlace, note: TextNote): Two => {
  const by = swing(place, note)
  return [place.offset[0] + by[0], place.offset[1] + by[1]]
}
/** The place that puts the letters' middle at `middle`. */
export const movedTo = (place: TextPlace, note: TextNote, middle: Two): TextPlace => {
  const by = swing(place, note)
  return { ...place, offset: [middle[0] - by[0], middle[1] - by[1]] }
}

/** Half the letters' width and height, along the text, at the height set. */
export function halfSize({ height }: TextPlace, note: TextNote): Two {
  const most = (axis: 0 | 1) => note.points.reduce((far, point) => Math.max(far, Math.abs(point[axis])), 0)
  return [most(0) * height / note.height, most(1) * height / note.height]
}
/** Half the letters' box along the face's own directions, once turned. */
export const halfBox = (place: TextPlace, note: TextNote): Two => {
  const [w, h] = halfSize(place, note)
  const [a, b] = [turned([w, 0], place.rotation), turned([0, h], place.rotation)]
  return [Math.abs(a[0]) + Math.abs(b[0]), Math.abs(a[1]) + Math.abs(b[1])]
}

export const onFace = ({ origin, u, v }: Pick<TextNote, 'origin' | 'u' | 'v'>, [a, b]: Two): Vec3 =>
  origin.map((c, i) => c + a * u[i] + b * v[i]) as Vec3
/** The text's own two directions in the model, `size` long. */
export const directions = ({ u, v }: TextNote, { rotation }: TextPlace, size = 1): [Vec3, Vec3] => ([[size, 0], [0, size]] as Two[]).map((way) => {
  const [a, b] = turned(way, rotation)
  return u.map((c, i) => a * c + b * v[i]) as Vec3
}) as [Vec3, Vec3]

/** Whether the shape shown was built for this place. */
export const sameText = (note: TextNote | undefined, place: TextPlace) => !!note &&
  [note.offset[0] - place.offset[0], note.offset[1] - place.offset[1], note.rotation - place.rotation, note.height - place.height]
    .every((off) => Math.abs(off) < 1e-6)

const tidy = (value: number) => String(Math.round(value * 1000) / 1000 || 0)
export const settingsAt = (settings: TextSettings, place: TextPlace): TextSettings => ({ ...settings,
  offset_x: `${tidy(place.offset[0])} mm`, offset_y: `${tidy(place.offset[1])} mm`, rotation: `${tidy(place.rotation)}°`,
  text_height: `${tidy(place.height)} mm` })

/** The angle and size a drag of the turn or size handle asks for: the pointer went from `from` to `to`, both from the
 * letters' middle. Free, any angle; else whole degrees, catching on each 15°. */
export function turnedTo(rotation: number, from: Two, to: Two, free: boolean): number {
  const asked = rotation + (Math.atan2(to[1], to[0]) - Math.atan2(from[1], from[0])) * 180 / Math.PI
  const wrapped = ((asked + 180) % 360 + 360) % 360 - 180
  if (free) return Math.round(wrapped * 10) / 10
  const near = Math.round(wrapped / 15) * 15
  return (Math.abs(wrapped - near) <= 3 ? near : Math.round(wrapped)) || 0
}
export const sizedTo = (height: number, from: Two, to: Two): number =>
  Math.max(0.5, Math.round(height * Math.hypot(...to) / Math.max(0.01, Math.hypot(...from)) * 10) / 10)
