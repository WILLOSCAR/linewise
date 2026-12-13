import { clamp, dist } from './model.ts'
import type { XY, Hold, Wall } from './model.ts'

// Finger targets in a crowded wall should respect the actual silhouette.
// Test the filled shape before giving a nearby centre its touch tolerance.
export function contains(h: Pick<Hold, 'x' | 'y' | 'poly' | 'radius'>, p: XY) {
  if (!h.poly?.length) return dist(h, p) <= h.radius
  let inside = false
  for (let i = 0, j = h.poly.length - 1; i < h.poly.length; j = i++) {
    const a = h.poly[i],
      b = h.poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside
  }
  return inside
}
export function underFinger(primary: Hold[], others: Hold[], p: XY, scale: number) {
  let hit: Hold | undefined,
    score = Infinity
  const seen = new Set<number>()
  for (const group of [primary, others])
    for (const h of group) {
      if (seen.has(h.id)) continue
      seen.add(h.id)
      const d = dist(p, h) * scale
      const exact = contains(h, p)
      if (!exact && d > (group === primary ? 15 : 11)) continue
      const cost =
        (exact ? 0 : 100) +
        (h.source === 'volume' ? 40 : 0) +
        (group !== primary ? 2 : 0) +
        Math.min(30, d)
      if (cost < score) {
        score = cost
        hit = h
      }
    }
  return hit
}

export function tapWindow(width: number, height: number, p: XY, ratio = 0.214) {
  const edge = Math.min(
    Math.min(width, height),
    Math.max(48, Math.round(ratio * Math.max(width, height))),
  )
  return {
    x: clamp(Math.round(p.x - edge / 2), 0, width - edge),
    y: clamp(Math.round(p.y - edge / 2), 0, height - edge),
    width: edge,
    height: edge,
  }
}

export function tapWindows(width: number, height: number, p: XY) {
  const first = tapWindow(width, height, p),
    tight = tapWindow(width, height, p, 0.12)
  return tight.width < first.width ? [first, tight] : [first]
}

export function candidateAtTap(
  point: XY,
  area: ReturnType<typeof tapWindow>,
  edge: number,
  holds: Hold[],
): Hold | undefined {
  const k = area.width / edge
  const local = { x: (point.x - area.x) / k, y: (point.y - area.y) / k }
  const best = holds
    .filter(
      (h) =>
        h.source === 'model' &&
        h.poly.length >= 3 &&
        contains(h, local) &&
        !h.poly.some((p) => Math.min(p.x, p.y, edge - p.x, edge - p.y) < 1),
    )
    .sort((a, b) => b.score - a.score)[0]
  if (!best) return
  const map = (p: XY) => ({ x: p.x * k + area.x, y: p.y * k + area.y })
  return {
    ...best,
    x: point.x,
    y: point.y,
    radius: best.radius * k,
    source: 'region',
    poly: best.poly.map(map),
  }
}

// Keep the user's contact point and line membership. Object identity matters:
// an undo followed by another tap can reuse a numeric id at the same location.
export function refineTap(w: Wall, lineId: string, mark: Hold, mask: Hold): Wall {
  if (
    w.current !== lineId ||
    !w.holds.includes(mark) ||
    !w.lines.find((l) => l.id === lineId)?.ids.includes(mark.id)
  )
    return w
  const precise: Hold = { ...mask, id: mark.id, x: mark.x, y: mark.y, source: 'region' }
  return { ...w, holds: w.holds.map((h) => (h === mark ? precise : h)) }
}
