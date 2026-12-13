import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { lift, orbitFrame, spatialPoint, cameraPoint, gripZ } from '../src/space.ts'
import { solvePlan, poseAt } from '../src/motion.ts'
const [folder, images] = process.argv.slice(2)
if (!folder) throw Error('Usage: node vision/audit-space.mjs <json folder> [original images]')
const files = new Map()
if (images) for (const name of readdirSync(images)) files.set(name.replace(/\.[^.]+$/, '.json'), name)
const seen = new Set()
const result = {
  photos: 0,
  skipped: 0,
  samples: 0,
  planted: 0,
  drift: 0,
  hidden: 0,
  gaps: 0,
  armNearAxis: 0,
}
// Dimensionless finite differences at equal fractions of a move. Neither
// this nor a CSS pixel threshold is a measurement of real acceleration.
const planar = { segments: 0, fast: 0, sharp: 0, maxStep: 0, maxSecond: 0 }
const worst = { root: [0], jump: [0], error: [0], change: [0] }
const counts = { root: 0, jump: 0, error: 0, change: 0 }
// Independent clearance diagnostic, not a collision guarantee. Count one
// observation per arm and frame, rather than individual segment samples.
function nearAxis(p, a, b, c) {
  const axis = p.neck.clone().sub(p.hip)
  for (const [start, finish] of [
    [a, b],
    [b, c],
  ]) {
    for (let i = 0; i <= 8; i++) {
      const point = start.clone().lerp(finish, i / 8)
      const t = Math.max(0, Math.min(1, point.clone().sub(p.hip).dot(axis) / axis.dot(axis)))
      if (point.distance(p.hip.clone().lerp(p.neck, t)) < 0.055) return true
    }
  }
  return false
}
for (const file of readdirSync(folder)
  .filter((f) => f.endsWith('.json'))
  .sort()) {
  if (images) {
    const key = createHash('sha256')
      .update(readFileSync(join(images, files.get(file))))
      .digest('hex')
    if (seen.has(key)) continue
    seen.add(key)
  }
  const w = JSON.parse(readFileSync(join(folder, file)))
  const l = w.lines.find((c) => c.id === w.current) ?? w.lines[0]
  if (!l.plan) {
    result.skipped++
    continue
  }
  result.photos++
  const clip = solvePlan(w, l, l.plan)
  let prev, prevLengths, previous2D, older2D
  const samples = 48
  for (let j = 0; j <= clip.moves.length * samples; j++) {
    const t = j / samples,
      i = Math.floor(t),
      p = lift(w, clip, t),
      raw = poseAt(clip, t)
    const lengths = []
    result.samples++
    for (const [k, { a, b, c, unreachable }] of p.limbs.entries()) {
      if (previous2D) {
        const h = clip.body.height
        const current = raw.bend[k]
        const last = previous2D.bend[k]
        const step = Math.hypot(current.x - last.x, current.y - last.y) / h
        planar.segments++
        planar.maxStep = Math.max(planar.maxStep, step)
        if (step > 0.04) planar.fast++
        if (older2D) {
          const older = older2D.bend[k]
          const second =
            Math.hypot(current.x - 2 * last.x + older.x, current.y - 2 * last.y + older.y) / h
          planar.maxSecond = Math.max(planar.maxSecond, second)
          if (second > 0.015) planar.sharp++
        }
      }
      if (![...a, ...b, ...c].every(Number.isFinite) || b.z <= 0 || c.z < gripZ - 1e-7)
        throw Error('invalid depth')
      const planted = clip.frames[i].contacts[k] > 0 && (i === t || clip.moves[i].limb !== k)
      if (unreachable) {
        result.gaps++
      } else if (planted) {
        const contact = spatialPoint(w, clip, clip.frames[i].tips[k], gripZ)
        result.planted++
        if (c.distance(contact) > 1e-6) result.drift++
      }
      if (c.distance(spatialPoint(w, clip, raw.ends[k], c.z)) > 1e-6)
        throw Error('modified solved contact')
      const L = (k < 2 ? clip.body.arm : clip.body.leg) / clip.body.height
      lengths.push(a.distance(b) + b.distance(c))
      if (k < 2 && nearAxis(p, a, b, c)) result.armNearAxis++
      const measure = {
        root: prev ? prev.limbs[k].a.distance(a) : 0,
        jump: prev ? prev.limbs[k].b.distance(b) : 0,
        error: Math.abs(lengths[k] - L),
        change: prevLengths ? Math.abs(lengths[k] - prevLengths[k]) : 0,
      }
      for (const [metric, v] of Object.entries(measure)) {
        if (v > worst[metric][0]) worst[metric] = [v, file, t, k]
        if (v > (metric === 'root' || metric === 'jump' ? 0.04 : metric === 'error' ? 0.03 : 0.016))
          counts[metric]++
      }
    }
    for (const yaw of [-68, -31, 0, 31, 68]) {
      const view = orbitFrame(clip, p, 320, 335, yaw, 9, 1)
      for (const joint of [p.hip, p.head, ...p.limbs.flatMap((l) => [l.a, l.b, l.c])]) {
        const q = cameraPoint(view, joint)
        if (q.x < 5 || q.x > 315 || q.y < 5 || q.y > 330) result.hidden++
      }
    }
    older2D = previous2D
    previous2D = raw
    prev = p
    prevLengths = lengths
  }
}
console.log(JSON.stringify({ result, planar, counts, worst }, null, 2))
