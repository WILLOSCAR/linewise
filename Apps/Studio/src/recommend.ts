import { dist, selected } from './model.ts'
import type { Wall, XY } from './model.ts'
import { planFor, solvePlan, poseAt } from './motion.ts'

export function measureWall(height: number, points: XY[], known: number) {
  if (points.length !== 2 || !(known > 0)) return
  const length = dist(points[0], points[1])
  if (length < height * 0.03) return
  const scale = Math.round((height * known) / length)
  if (Number.isFinite(scale) && scale >= 200 && scale <= 800) return scale
}

// Start with one legible proposal. If its geometry is discontinuous, inspect
// a few other substantial lines before opening it. This never changes scale,
// edits the detected holds, discards a line, or certifies a plan as feasible.
export function recommendOpening(wall: Wall): Wall {
  const first = wall.lines[0]
  if (!first || first.ids.length < 2) return wall
  const choices = wall.lines.slice(0, 7)
  let best = Infinity,
    opening = first
  for (const [rank, line] of choices.entries()) {
    if (rank && line.ids.length < Math.min(5, first.ids.length)) continue
    const points = selected(wall, line)
    const span =
      (Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y))) / wall.height
    if (rank && span < 0.35) continue
    const plan = planFor(wall, line, 'steady')
    const clip = solvePlan(wall, line, plan)
    let breaks = 0,
      distance = 0
    for (let i = 0; i < clip.frames.length; i++) {
      const pose = poseAt(clip, i)
      if (pose.strained.length) breaks++
      for (const k of pose.strained) distance += dist(pose.tips[k], pose.ends[k]) / clip.body.height
    }
    const score =
      (breaks + distance * 1.8) / clip.frames.length +
      rank * 0.036 +
      Math.max(0, 0.65 - span) * 0.36 +
      Math.max(0, 6 - line.ids.length) * 0.05
    if (score < best) {
      best = score
      opening = { ...line, plan }
    }
    if (breaks === 0) break
  }
  return {
    ...wall,
    current: opening.id,
    lines: [opening, ...wall.lines.filter((l) => l.id !== opening.id)],
  }
}
