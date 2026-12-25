import { describe, expect, it } from 'vitest'
import type { TextNote } from '../../src/shared/engine-protocol'
import { halfBox, middleAt, movedTo, placeOf, sizedTo, turnedTo } from '../../src/renderer/app/textPlacing'
import { distances, lengthMm, originsOf, placeAt, sidesSeen } from '../../src/renderer/app/jointSpots'

const note: TextNote = { origin: [0, 0, 20], u: [1, 0, 0], v: [0, 1, 0], normal: [0, 0, 1], extent: [-20, -15, 20, 15], offset: [3, 0],
  rotation: 0, height: 8, pivot: [0, 0], points: [[-5, -4], [5, 4]], indices: [], over: false }

describe('placing text', () => {
  it('reads lengths in any unit, and leaves formulas to the engine', () => {
    expect(lengthMm('0.5 in')).toBeCloseTo(12.7)
    expect([lengthMm('-3'), lengthMm('1.5 cm'), lengthMm('.5mm')]).toEqual([-3, 15, 0.5])
    expect([lengthMm('width/2'), lengthMm(''), lengthMm('1 2')]).toEqual([undefined, undefined, undefined])
    const settings = { text: 'A', font_family: 'serif', mode: 'raised', text_height: '8 mm', depth: '1', offset_x: 'gap*2', offset_y: '0.5 in', rotation: '90°' } as const
    expect(placeOf(settings, note)).toEqual({ offset: [3, 12.7], rotation: 90, height: 8 })
  })
  it('keeps old text, which turns about its first letter, where it is put', () => {
    const old = { ...note, pivot: [5, 4] as [number, number] }
    const place = { offset: [0, 0] as [number, number], rotation: 90, height: 8 }
    expect(middleAt(place, old).map(Math.round)).toEqual([-9, 1])
    expect(middleAt(movedTo(place, old, [2, 3]), old).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([2, 3])
    expect(middleAt(place, note)).toEqual([0, 0])
  })
  it('turns and sizes by where the pointer went', () => {
    expect(turnedTo(0, [0, 5], [-5, 0.1], false)).toBe(90)
    expect(turnedTo(170, [0, 5], [-5, 3.5], false)).toBe(-135)
    expect(sizedTo(8, [3, 4], [6, 8])).toBe(16)
    expect(halfBox({ offset: [0, 0], rotation: 90, height: 16 }, note).map(Math.round)).toEqual([8, 10])
  })
})

describe('left and bottom, as the face is seen', () => {
  it('turns with the view, and a number typed lands where it says', () => {
    const above = sidesSeen([1, 0, 0], [0, 1, 0], { direction: [0, 0, -1], up: [0, 1, 0] })
    expect(above).toEqual([{ axis: 0, sign: 1 }, { axis: 1, sign: 1 }])
    // The camera rolled a quarter turn: the face's second direction now runs to the left.
    const rolled = sidesSeen([1, 0, 0], [0, 1, 0], { direction: [0, 0, -1], up: [1, 0, 0] })
    expect(rolled).toEqual([{ axis: 1, sign: -1 }, { axis: 0, sign: 1 }])
    const edges = originsOf(note, rolled, 'hole')[0]
    expect(distances([-20, 15], edges, rolled)).toEqual([0, 0])
    const placed = placeAt([0, 0], 0, 4, edges, rolled)
    expect(placed).toEqual([0, 11])
    expect(distances(placed, edges, rolled)).toEqual([4, 20])
  })
})
