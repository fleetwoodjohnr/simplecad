import { describe, expect, it } from 'vitest'
import { bodiesInRect, edgeGeometry, facePrism, pickByRuns, surfaceGeometry } from '@/renderer/viewport/geometry'
import { LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import type { MeshData } from '@/shared/engine-protocol'

// Two faces of one triangle each, and two edges: one straight (2 points), one bent (3 points).
const mesh: MeshData = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: new Uint32Array([0, 1, 2, 3, 4, 5]),
  faceTriStart: new Uint32Array([0, 1, 2]),
  edgePoints: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1, 0.5, 0, 1, 1, 0, 1]),
  edgeStart: new Uint32Array([0, 2, 5])
}

describe('engine mesh to three.js', () => {
  it('gives each face its own draw group over its own triangles', () => {
    const g = surfaceGeometry(mesh)
    expect(g.groups).toEqual([
      { start: 0, count: 3, materialIndex: 0 },
      { start: 3, count: 3, materialIndex: 0 }
    ])
    expect(g.getAttribute('position').count).toBe(6)
  })

  it('turns each polyline into consecutive segments and never joins two edges', () => {
    const g = edgeGeometry(mesh)
    // 1 segment for the straight edge, 2 for the bent one: 3 segments, 6 points.
    expect(Array.from(g.getAttribute('position').array)).toEqual([
      0, 0, 0, 1, 0, 0, 0, 0, 1, 0.5, 0, 1, 0.5, 0, 1, 1, 0, 1
    ])
  })
})

/** A face on z = 0 from a grid of points (duplicated per triangle, as the engine sends them) and triangles over it. */
function planarFace(points: [number, number][], triangles: [number, number, number][]): MeshData {
  const positions = new Float32Array(triangles.flatMap((t) => t.flatMap((i) => [...points[i], 0])))
  return {
    positions, normals: new Float32Array(positions.length), indices: Uint32Array.from(positions.subarray(0, positions.length / 3), (_, i) => i),
    faceTriStart: new Uint32Array([0, triangles.length]), edgePoints: new Float32Array(), edgeStart: new Uint32Array([0])
  }
}

describe('push/pull prism', () => {
  it('walls a square face along its four sides only, not along the welded diagonal', () => {
    const prism = facePrism(planarFace([[0, 0], [1, 0], [1, 1], [0, 1]], [[0, 1, 2], [0, 2, 3]]), 0, [0, 0, 1])
    expect(prism.boundaryEdges).toBe(4)
    prism.update(2)
    const z = Array.from(prism.geometry.getAttribute('position').array).filter((_, i) => i % 3 === 2)
    // The cap's six corners all moved; each wall has three corners up and three down.
    expect(z.slice(0, 6)).toEqual([2, 2, 2, 2, 2, 2])
    expect(z.slice(6).filter((value) => value === 2).length).toBe(12)
  })

  it('walls both loops of a face with a hole', () => {
    // An outer square 0..3 and an inner square 1..2, as eight triangles.
    const points: [number, number][] = [[0, 0], [3, 0], [3, 3], [0, 3], [1, 1], [2, 1], [2, 2], [1, 2]]
    const ring: [number, number, number][] = [
      [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]
    ]
    expect(facePrism(planarFace(points, ring), 0, [0, 0, 1]).boundaryEdges).toBe(8)
  })
})

describe('box select', () => {
  // Identity projection: x and y in -1..1 map straight onto a 100 × 100 view (y down).
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  // Body 0: a small triangle near the top left; body 1: a large triangle across the middle.
  const shape = {
    ...mesh,
    positions: new Float32Array([-0.9, 0.9, 0, -0.7, 0.9, 0, -0.9, 0.7, 0, -0.8, -0.8, 0, 0.8, -0.8, 0, 0, 0.8, 0]),
    ranges: [{ body: 0, indices: [0, 3] as [number, number] }, { body: 1, indices: [3, 6] as [number, number] }]
  }
  it('left to right takes only what it surrounds', () => {
    expect(bodiesInRect(shape, identity, 100, 100, { left: 0, top: 0, right: 20, bottom: 20 }, false)).toEqual([0])
    expect(bodiesInRect(shape, identity, 100, 100, { left: 0, top: 0, right: 60, bottom: 60 }, false)).toEqual([0])
  })
  it('right to left takes what it touches, even inside a face with no corner in the box', () => {
    expect(bodiesInRect(shape, identity, 100, 100, { left: 45, top: 50, right: 55, bottom: 60 }, true)).toEqual([1])
    expect(bodiesInRect(shape, identity, 100, 100, { left: 0, top: 0, right: 60, bottom: 60 }, true)).toEqual([0, 1])
    expect(bodiesInRect(shape, identity, 100, 100, { left: 80, top: 0, right: 99, bottom: 20 }, true)).toEqual([])
  })
})

describe('a ray through the model', () => {
  /** 20 × 20 small squares facing different ways, two triangles each, with an edge of three points along each. */
  const many = (() => {
    const [positions, edgePoints]: number[][] = [[], []]
    for (let i = 0; i < 400; i++) {
      const [x, y, z] = [i % 20, Math.floor(i / 20), Math.sin(i) * 3]
      const tilt = i % 3 ? 0 : 0.7
      const corner = (a: number, b: number) => [x + a, y + b * (1 - tilt), z + b * tilt]
      positions.push(...corner(0, 0), ...corner(0.9, 0), ...corner(0.9, 0.9), ...corner(0, 0), ...corner(0.9, 0.9), ...corner(0, 0.9))
      edgePoints.push(...corner(0, 0), ...corner(0.5, 0), ...corner(0.9, 0))
    }
    const mesh: MeshData = {
      positions: new Float32Array(positions), normals: new Float32Array(positions.length), indices: Uint32Array.from({ length: 2400 }, (_, i) => i),
      faceTriStart: Uint32Array.from({ length: 401 }, (_, i) => i * 2), edgePoints: new Float32Array(edgePoints), edgeStart: Uint32Array.from({ length: 401 }, (_, i) => i * 3)
    }
    return mesh
  })()

  it('hits the same faces and edges when only the ones it could hit are tested', () => {
    const bodies = [new Mesh(surfaceGeometry(many), new MeshBasicMaterial()), pickByRuns(new Mesh(surfaceGeometry(many), new MeshBasicMaterial()), () => many.faceTriStart)]
    const edges = [new LineSegments(edgeGeometry(many), new LineBasicMaterial()), pickByRuns(new LineSegments(edgeGeometry(many), new LineBasicMaterial()), () => many.edgeStart)]
    const ray = new Raycaster()
    ray.params.Line.threshold = 0.1
    let found = 0
    for (let i = 0; i < 500; i++) {
      const at = new Vector3(Math.abs(Math.sin(i * 1.7)) * 20, Math.abs(Math.cos(i * 2.3)) * 20, 20)
      // Straight down for some: a ray along two axes' slabs.
      const to = i % 5 ? new Vector3(Math.sin(i), Math.cos(i), -3).normalize() : new Vector3(0, 0, -1)
      ray.set(at, to)
      for (const pair of [bodies, edges]) {
        const [plain, quick] = pair.map((object) => ray.intersectObject(object).map((hit) => [hit.faceIndex ?? hit.index, hit.distance]))
        expect(quick).toEqual(plain)
        found += plain.length
      }
      expect(bodies[1].geometry.drawRange).toEqual({ start: 0, count: Infinity })
    }
    expect(found).toBeGreaterThan(200)
  })
})
