import { Geometry, Vec3 } from 'ogl'
import type { OGLRenderingContext } from 'ogl'
import { between, gripZ, spatialPoint } from './space.ts'
import type { Wall, Line } from './model.ts'
import { selected } from './model.ts'
import type { Clip } from './motion.ts'

// A bevel makes a contact legible at a grazing angle. Its depth has no
// connection to the grip's actual shape beyond the detected silhouette.
export function relief(gl: OGLRenderingContext, wall: Wall, line: Line, clip: Clip) {
  const vertices: number[] = [],
    normals: number[] = []
  function triangle(a: Vec3, b: Vec3, c: Vec3) {
    const n = new Vec3().cross(b.clone().sub(a), c.clone().sub(a)).normalize()
    if (n.z < 0) n.negate()
    vertices.push(...a, ...b, ...c)
    normals.push(...n, ...n, ...n)
  }
  for (const hold of selected(wall, line)) {
    const points =
      hold.poly.length >= 3
        ? hold.poly
        : Array.from({ length: 22 }, (_, i) => ({
            x: hold.x + hold.radius * Math.cos((i * Math.PI) / 11),
            y: hold.y + hold.radius * Math.sin((i * Math.PI) / 11),
          }))
    const center = spatialPoint(wall, clip, hold, gripZ - 0.002)
    const base = points.map((p) => spatialPoint(wall, clip, p, 0.002))
    const rim = base.map((p) => {
      const q = between(p, center, 0.195)
      q.z = gripZ - 0.008
      return q
    })
    for (let i = 0; i < base.length; i++) {
      const j = (i + 1) % base.length
      triangle(base[i], base[j], rim[i])
      triangle(rim[i], base[j], rim[j])
      triangle(rim[i], rim[j], center)
    }
  }
  return new Geometry(gl, {
    position: { size: 3, data: new Float32Array(vertices) },
    normal: { size: 3, data: new Float32Array(normals) },
  })
}

// Rounded cross-sections share a single indexed geometry per segment type.
// Distances along the profile are fractions of the solved bone, radii in
// world units. Smooth normals keep the limb continuous through the turn.
type Ring = [y: number, radius: number, depth?: number]
export function profile(gl: OGLRenderingContext, rings: Ring[]) {
  const points: number[] = [],
    normals: number[] = [],
    index: number[] = []
  const slices = 20
  rings.forEach(([y, rx, rz = rx], i) => {
    const last = rings[Math.max(0, i - 1)],
      next = rings[Math.min(rings.length - 1, i + 1)]
    const dy = next[0] - last[0],
      dx = next[1] - last[1],
      dz = (next[2] ?? next[1]) - (last[2] ?? last[1])
    for (let j = 0; j < slices; j++) {
      const a = (j * 2 * Math.PI) / slices,
        x = Math.cos(a),
        z = Math.sin(a)
      points.push(rx * x, y, rz * z)
      const normal = new Vec3(dy * rz * x, -dx * rz * x * x - dz * rx * z * z, dy * rx * z).normalize()
      normals.push(...normal)
      if (i) {
        const p = i * slices + j,
          q = i * slices + ((j + 1) % slices)
        index.push(p - slices, p, q, q, q - slices, p - slices)
      }
    }
  })
  return new Geometry(gl, {
    position: { size: 3, data: new Float32Array(points) },
    normal: { size: 3, data: new Float32Array(normals) },
    index: { data: new Uint16Array(index) },
  })
}
export function forms(gl: OGLRenderingContext) {
  return {
    jersey: profile(gl, [
      [-0.06, 0.025, 0.018],
      [0, 0.077, 0.049],
      [0.14, 0.078, 0.05],
      [0.28, 0.075, 0.048],
      [0.4, 0.082, 0.049],
      [0.57, 0.096, 0.058],
      [0.75, 0.114, 0.064],
      [0.9, 0.117, 0.057],
      [0.967, 0.102, 0.047],
      [1.012, 0.054, 0.04],
      [1.025, 0.032, 0.031],
      [1.06, 0.001],
    ]),
    upper: profile(gl, [
      [-0.12, 0.001],
      [-0.085, 0.03],
      [0.025, 0.041],
      [0.22, 0.036],
      [0.42, 0.031],
      [0.61, 0.032],
      [0.91, 0.023],
      [0.97, 0.022],
      [1.02, 0.001],
    ]),
    forearm: profile(gl, [
      [-0.05, 0.001],
      [0.03, 0.022],
      [0.19, 0.027],
      [0.34, 0.026],
      [0.75, 0.018],
      [0.942, 0.016],
      [1, 0.013],
      [1.02, 0.001],
    ]),
    thigh: profile(gl, [
      [-0.095, 0.001],
      [-0.04, 0.04],
      [0.07, 0.05],
      [0.27, 0.052],
      [0.63, 0.044],
      [0.8, 0.035],
      [0.945, 0.03],
      [1, 0.001],
    ]),
    calf: profile(gl, [
      [-0.058, 0.001],
      [0.04, 0.028],
      [0.23, 0.035],
      [0.38, 0.033],
      [0.58, 0.027],
      [0.8, 0.021],
      [0.98, 0.019],
      [1.03, 0.001],
    ]),
  }
}
