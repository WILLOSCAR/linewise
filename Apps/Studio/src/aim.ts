import { dist } from './model.ts'
import type { Hold, Plan, Wall, XY, Line } from './model.ts'
import { arrivals } from './read.ts'
import { contains } from './retouch.ts'
import type { View } from './draw.ts'

// Coordinates here refer to the image as shown, after orientation and crop.
// A tap can outlive the raw JPEG, the scan preview and its model resolution.
export type Intent = XY & { width: number }
export type Hit = { line: Line; hold: Hold }

export function fitPhoto(imageWidth: number, imageHeight: number, width: number, height: number): View {
  const scale = Math.min(width / imageWidth, height / imageHeight)
  return { scale, x: (width - imageWidth * scale) / 2, y: (height - imageHeight * scale) / 2 }
}

export function intentAt(point: XY, view: View, width: number, height: number): Intent | undefined {
  if (!(width > 0 && height > 0 && view.scale > 0)) return
  const x = (point.x - view.x) / (width * view.scale)
  const y = (point.y - view.y) / (height * view.scale)
  if (x >= 0 && x <= 1 && y >= 0 && y <= 1) return { x, y, width: width * view.scale }
}

export function routeOf(wall: Wall, hold: Hold): Line | undefined {
  const canPlay = (l: Line) =>
    l.start !== l.top &&
    l.ids.includes(hold.id) &&
    (l.plan ? l.plan.moves.length > 0 : l.ids.length >= 2)
  const own = wall.lines.find((l) => l.id === wall.current)
  if (own && canPlay(own)) return own
  return wall.lines.find(canPlay)
}
export function aimedHold(wall: Wall, intent?: Intent): Hold | undefined {
  if (
    !intent ||
    !Number.isFinite(intent.x + intent.y + intent.width) ||
    !(intent.width > 0) ||
    intent.x < 0 ||
    intent.x > 1 ||
    intent.y < 0 ||
    intent.y > 1
  )
    return
  const point = { x: wall.width * intent.x, y: wall.height * intent.y }
  const scale = intent.width / wall.width
  let best: Hold | undefined,
    score = Infinity
  for (const h of wall.holds) {
    const gap = dist(point, h) * scale
    const exact = contains(h, point)
    if (!exact && gap > 14) continue
    // Volumes sit behind genuine holds. A close but unassigned hold must
    // still win its own footprint; never jump to an unrelated colour.
    const penalty = (exact ? 0 : 100) + (h.source === 'volume' ? 150 : 0) + Math.min(90, gap)
    if (penalty < score) {
      best = h
      score = penalty
    }
  }
  return best
}
export function wantedRoute(wall: Wall, intent?: Intent): Hit | undefined {
  const best = aimedHold(wall, intent)
  if (!best) return
  const line = routeOf(wall, best)
  return line ? { line, hold: best } : undefined
}

// For a match or a reused foothold, look closest to where the user paused.
// In an exact tie prefer the upcoming action to repeating the last one.
export function seekArrival(plan: Plan, id: number, at: number) {
  if (id < 0) return
  return arrivals(plan, id).sort(
    (a, b) => Math.abs(a.step - at) - Math.abs(b.step - at) || b.step - a.step,
  )[0]
}

// Ground/free codes are not photographed contacts. Keep them unlabelled
// even when the solver draws a plausible footprint on the padded floor.
export function entryGrips(initial: Plan['initial']) {
  const groups: { id: number | null; name: string }[] = []
  for (const [i, end] of [
    [0, '手'],
    [2, '脚'],
  ] as const) {
    const left = initial[i] > 0 ? initial[i] : null
    const right = initial[i + 1] > 0 ? initial[i + 1] : null
    if (left === right) groups.push({ id: left, name: '双' + end })
    else groups.push({ id: left, name: '左' + end }, { id: right, name: '右' + end })
  }
  return groups
}

// Re-planning can insert steps before the one being discussed. Follow the
// same physical target, preferring the same limb, over a raw step number.
export function resumeAfterCorrection(
  before: Plan | undefined,
  after: Plan | undefined,
  position: number,
) {
  if (!after || !before || position <= 0) return 0
  const step = Math.ceil(position)
  const move = before.moves[step - 1]
  if (move && move.to > 0) {
    const hits = arrivals(after, move.to)
    const target = hits.sort(
      (a, b) =>
        Number(b.limb === move.limb) - Number(a.limb === move.limb) ||
        Math.abs(a.step - step) - Math.abs(b.step - step),
    )[0]
    if (target) return target.step
  }
  return Math.min(after.moves.length, step)
}
