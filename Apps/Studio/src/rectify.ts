import { clamp, dist } from './model.ts'
import type { XY } from './model.ts'
import type { Raster } from './scales.ts'

// Inverse warp: map the unit square to four image vertices, clockwise from
// top left. Reject concave or intersecting selections before allocating pixels.
export function projection(corners: XY[]) {
  const [a, b, c, d] = corners
  if (corners.length !== 4) throw new Error('请依次选择四个角。')
  for (let i = 0; i < 4; i++) {
    const p = corners[i],
      q = corners[(i + 1) % 4],
      r = corners[(i + 2) % 4]
    if ((q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) <= 1e-5)
      throw new Error('请从左上角顺时针选取四角。')
  }
  const x = b.x - c.x,
    y = b.y - c.y,
    s = d.x - c.x,
    t = d.y - c.y
  const X = a.x - b.x + c.x - d.x,
    Y = a.y - b.y + c.y - d.y
  const det = x * t - y * s,
    g = (X * t - Y * s) / det,
    h = (x * Y - y * X) / det
  const bx = b.x - a.x + g * b.x,
    dx = d.x - a.x + h * d.x
  const by = b.y - a.y + g * b.y,
    dy = d.y - a.y + h * d.y
  return (u: number, v: number) => {
    const denominator = g * u + h * v + 1
    return { x: (a.x + bx * u + dx * v) / denominator, y: (a.y + by * u + dy * v) / denominator }
  }
}

export function remap(
  { rgba, width: w, height: h }: Raster,
  width: number,
  height: number,
  at: ReturnType<typeof projection>,
) {
  const output = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = at((x + 0.5) / width, (y + 0.5) / height)
      const sx = clamp(p.x - 0.5, 0, w - 1),
        sy = clamp(p.y - 0.5, 0, h - 1)
      const left = Math.floor(sx),
        top = Math.floor(sy)
      const u = sx - left,
        v = sy - top
      const i = 4 * (top * w + left),
        j = i + (left < w - 1 ? 4 : 0),
        k = top < h - 1 ? w * 4 : 0
      for (let c = 0; c < 4; c++) {
        const a = (1 - u) * rgba[i + c] + u * rgba[j + c],
          b = (1 - u) * rgba[i + k + c] + u * rgba[j + k + c]
        output[4 * (y * width + x) + c] = (1 - v) * a + v * b
      }
    }
  return output
}

// Lift shadows with one multiplier per pixel so hue is preserved.
export function expose(rgba: Uint8ClampedArray) {
  const gain = Array.from({ length: 256 }, (_, i) => Math.min(2.3, (Math.max(1, i) / 255) ** -0.33))
  for (let i = 0; i < rgba.length; i += 4) {
    const factor = gain[Math.max(rgba[i], rgba[i + 1], rgba[i + 2])]
    rgba[i] *= factor
    rgba[i + 1] *= factor
    rgba[i + 2] *= factor
  }
}

export function rectangle(corners: XY[]) {
  const [a, b, c, d] = corners
  const width = Math.round((dist(a, b) + dist(c, d)) * 0.5),
    height = Math.round((dist(a, d) + dist(b, c)) * 0.5)
  const scale = Math.min(1, 2048 / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

// Corners are always stored in the coordinate system of the photo. The
// opposite rectangular corner remains fixed over the whole pointer drag.
export function cropCorners(points: XY[], perspective: boolean) {
  if (perspective) return points
  if (points.length !== 2) return []
  const [a, b] = points
  return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]
}
export function dragCorner(points: XY[], perspective: boolean, index: number, next: XY) {
  if (perspective) return points.map((p, i) => (i === index ? next : p))
  return [cropCorners(points, false)[(index + 2) % 4], next]
}
