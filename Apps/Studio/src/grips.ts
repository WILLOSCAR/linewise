import { clamp, dist, lerp } from './model.ts'
import type { Hold, XY } from './model.ts'
import { contains } from './retouch.ts'

// Fit both sides of a match to one cross-section of the actual silhouette.
// The detector projects its centroid into the original pixel mask. A
// simplified polygon can still cut across the centre of a thin crescent.
export function contactPair(hold: Hold, height: number, foot: boolean): [XY, XY] {
  const offset = Math.min(height * 0.029, hold.radius * 0.31)
  const x = hold.x,
    base = hold.y - offset * (foot ? 0.55 : 0.2)
  const pair = (x: number, y: number, r: number): [XY, XY] => [
    { x: x - r, y },
    { x: x + r, y },
  ]
  let best = pair(x, base, offset)
  const vertices = hold.poly
  if (!vertices || vertices.length < 3) return best
  let score = Infinity
  const ys = [base, hold.y, ...[-0.6, 0.6, -1, 1].map((m) => hold.y + m * offset)]
  // Older archives may have a contact centre outside the simplified
  // polygon. A row through its vertical extent is a last resort.
  let low = Infinity,
    high = -Infinity
  for (const p of vertices) {
    low = Math.min(low, p.y)
    high = Math.max(high, p.y)
  }
  ys.push((low + high) / 2)
  for (const y of ys) {
    const edges: number[] = []
    for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
      const a = vertices[i],
        b = vertices[j]
      if (a.y > y !== b.y > y) edges.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y))
    }
    edges.sort((a, b) => a - b)
    for (let j = 0; j + 1 < edges.length; j += 2) {
      const l = edges[j],
        r = edges[j + 1]
      if (r - l < 1e-5) continue
      const margin = Math.min(offset * 0.16, (r - l) * 0.09)
      const half = Math.min(offset, (r - l) * 0.5 - margin)
      const centre = clamp(x, l + margin + half, r - margin - half)
      const cost = (y - base) ** 2 + (centre - x) ** 2 + (offset - half) ** 2
      if (cost >= score) continue
      best = pair(centre, y, half)
      if (cost < 1e-8) return best
      score = cost
    }
  }
  return best
}

// A hand or a shoe can use another part of a large hold. The same offset
// is shared by both sides, including earlier and later planted frames.
// A hand-drawn dot gives no information about the shape behind it.
export function contactShift(hold: Hold, tips: XY[], delta: XY, height: number): XY | undefined {
  if (!hold.poly?.length || hold.source === 'user') return
  const size = Math.hypot(delta.x, delta.y)
  if (size < height * 0.002) return
  const maximum = Math.min(hold.radius * 0.66, height * 0.075, size)
  const steps = Math.max(2, Math.ceil(maximum / Math.max(0.5, height * 0.004)))
  const direction = { x: delta.x / size, y: delta.y / size }
  const unique = [...new Set(tips)]
  if (unique.length > 1 && dist(unique[0], unique[1]) > 1e-5)
    unique.push(lerp(unique[0], unique[1], 0.5))
  let result: XY | undefined
  for (let i = 1; i <= steps; i++) {
    const amount = (i / steps) * maximum
    const shift = { x: direction.x * amount, y: direction.y * amount }
    if (unique.some((p) => !contains(hold, { x: p.x + shift.x, y: p.y + shift.y }))) break
    result = shift
  }
  return result
}
