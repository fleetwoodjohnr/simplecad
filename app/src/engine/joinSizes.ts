// Which sizes of a joint to try where two flat faces meet: the one that suits the faces first, then the smaller ones.
import { SCREW_SIZES, SLIDE_STYLES, type ClipJointEdit, type SlideSettings } from '../shared/engine-protocol'

type Inputs = ClipJointEdit['clipJoint']['inputs']
const RAILS = [['12', '4.5'], ['8', '3'], ['5', '2']]
const WAYS = ['+u', '-u', '+v', '-v'] as const

/** `inputs` at each size worth trying where the smaller face is `area` mm². */
export function joinSizes(inputs: Inputs, area: number): Inputs[] {
  // Large from about 65 mm square, medium from 20 mm square.
  const first = area >= 4000 ? 0 : area >= 400 ? 1 : 2
  if (inputs.style === 'screw') return [...SCREW_SIZES].reverse().slice(first).map((screw) => ({ ...inputs, screw }))
  if ((SLIDE_STYLES as readonly string[]).includes(inputs.style)) {
    const [size, ...smaller] = RAILS.slice(first)
    const rail = ([rail_width, rail_height]: string[], change: Partial<SlideSettings>) => ({ ...inputs, slide: { ...inputs.slide!, rail_width, rail_height, ...change } })
    // Two rails or one, the longer way; one that can't slide out that way may another; then smaller.
    return [rail(size, { rails: 2 }), rail(size, { rails: 1 }), ...WAYS.map((insertion) => rail(size, { rails: 1, insertion })), ...smaller.map((each) => rail(each, { rails: 1 }))]
  }
  return (['large', 'medium', 'small'] as const).slice(first).map((size) => ({ ...inputs, size }))
}
