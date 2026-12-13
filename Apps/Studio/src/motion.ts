import { contains } from './retouch.ts'
import { contactPair, contactShift } from './grips.ts'
import { byID, clamp, dist, lerp, limbs, mix, selected } from './model.ts'
import type { Contacts, Hold, Limb, Line, Move, Plan, Wall, XY } from './model.ts'

type Body = { height: number; arm: number; leg: number; torso: number; shoulder: number; hip: number }
type Core = { pelvis: XY; angle: number; twist: number }
type Frame = Core & { tips: XY[]; contacts: Contacts; cost: number }
export type Pose = Core & {
  tips: XY[]
  ends: XY[]
  roots: XY[]
  bend: XY[]
  head: XY
  neck: XY
  strained: number[]
}
export type Clip = {
  frames: Frame[]
  moves: Move[]
  body: Body
  shifts: (XY | undefined)[]
  arcScale: number[]
}
const extensionLimit = 1.045
const side = (i: number) => (i % 2 ? 1 : -1)
const sum = (a: XY, b: XY): XY => ({ x: a.x + b.x, y: a.y + b.y })
const sub = (a: XY, b: XY): XY => ({ x: a.x - b.x, y: a.y - b.y })

const ease = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t))

// A forearm can cross the projected head while both endpoints clear it.
// Measure the closest point of each projected bone, including both ends.
function clearance(p: XY, a: XY, b: XY) {
  const x = b.x - a.x,
    y = b.y - a.y
  const t = clamp(((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1))
  return Math.hypot(p.x - a.x - t * x, p.y - a.y - t * y)
}
export function armClearance(p: Pose, k: number) {
  return Math.min(clearance(p.head, p.bend[k], p.ends[k]), clearance(p.head, p.bend[k], p.roots[k]))
}
function geometry(wall: Wall) {
  const { height, span, wall: scale } = wall.profile
  const h = (wall.height * height) / scale
  return {
    height: h,
    leg: 0.52 * h,
    arm: Math.max(0.29, (span / height - 0.21) / 2) * h,
    torso: 0.29 * h,
    shoulder: 0.105 * h,
    hip: 0.075 * h,
  }
}

// The root of each bone chain is an offset from the pelvis. Rotation in the
// image plane and foreshortening across the shoulders are separate degrees
// of freedom. Projection does not estimate the actual depth of the wall.
function offsets(body: Body, angle: number, twist: number): XY[] {
  const x = Math.sin(angle) * body.torso,
    y = -Math.cos(angle) * body.torso
  // In image coordinates positive y is down. Elevate the reaching-side
  // shoulder and counter the trunk lean at the hips. Rotating each axis
  // before foreshortening keeps the projected width within the body span.
  const tilt = angle - 0.27 * twist
  const dx = body.shoulder * Math.cos(tilt) * (1 - 0.24 * Math.abs(twist))
  const dy = body.shoulder * Math.sin(tilt)
  const hipAngle = -0.56 * angle - 0.15 * twist
  const hip = body.hip * Math.cos(hipAngle) * (1 - 0.25 * Math.abs(twist))
  const rise = body.hip * Math.sin(hipAngle)
  return [
    { x: x - dx, y: y - dy },
    { x: x + dx, y: y + dy },
    { x: -hip, y: -rise },
    { x: hip, y: rise },
  ]
}
const contactKey = (id: number, k: number) => id * 2 + Number(k >= 2)
function contactMap(wall: Wall, line: Line, body: Body) {
  const index = byID(wall)
  const start = index.get(line.start)!
  const lanes = new Map<number, [XY, XY]>()
  return (id: number, k: number): XY => {
    const target = index.get(id)
    if (!target)
      return {
        x: clamp(start.x + side(k) * body.height * 0.16, 0, wall.width),
        y: Math.min(wall.height * 0.98, start.y + body.height * 0.52),
      }
    const key = contactKey(id, k)
    let pair = lanes.get(key)
    if (!pair) {
      pair = contactPair(target, body.height, k >= 2)
      lanes.set(key, pair)
    }
    return pair[k % 2]
  }
}

// A tip fixed to the wall defines a disc of possible pelvis locations for
// a given torso. Project the preferred center into the four discs, then
// retain any residual as a visible reach finding on impossible edits.
function constrain(body: Body, tips: XY[], off: XY[], aim: XY, iterations: number) {
  let { x, y } = aim
  for (let j = 0; j < iterations; j++) {
    let sx = 0,
      sy = 0
    for (let k = 0; k < 4; k++) {
      const dx = tips[k].x - off[k].x - x,
        dy = tips[k].y - off[k].y - y
      const d = Math.sqrt(dx * dx + dy * dy)
      const over = 1 - ((k < 2 ? body.arm : body.leg) * 0.982) / (d || 1)
      if (over > 0) {
        sx += dx * over
        sy += dy * over
      }
    }
    x += sx * 0.54
    y += sy * 0.54
    if (Math.abs(sx) + Math.abs(sy) < 0.0003 * body.height) break
  }
  return { x, y }
}

function stance(body: Body, tips: XY[], contacts: Contacts, fast = false): Frame {
  const [lh, rh, lf, rf] = tips,
    hands = lerp(lh, rh, 0.5),
    feet = lerp(lf, rf, 0.5),
    h = body.height
  const lean = clamp(((hands.x - feet.x) / h) * 1.13, -0.45, 0.45)
  const twist = clamp(((lh.y - rh.y + 0.55 * (rf.y - lf.y)) / h) * 2.1, -1, 1)
  const aim = {
    x: mix(feet.x, hands.x, 0.52) - lean * h * 0.055 + twist * h * 0.04,
    y: mix(feet.y - h * 0.32, hands.y + h * 0.49, 0.46),
  }
  let best: Frame | undefined
  // Test a small lateral shift as well as the lean. This lets the body
  // clear a low hand instead of putting the head through the wrist.
  const angles = fast
    ? [lean, 0]
    : [lean, lean * 0.55, 0, lean - 0.15, lean + 0.15, -0.36, 0.36, -0.48, 0.48]
  const shifts = fast ? [0] : [0, -0.07, 0.07]
  const heights = fast ? [0] : [0, -0.065, 0.065]

  for (const raw of angles)
    for (const shift of shifts)
      for (const lift of heights) {
        const angle = clamp(raw, -0.48, 0.48),
          off = offsets(body, angle, twist)
        const pelvis = constrain(
          body,
          tips,
          off,
          { x: aim.x + shift * h, y: aim.y + lift * h },
          fast ? 5 : 14,
        )
        let cost = (dist(pelvis, aim) / h) ** 2 * 7 + (angle - lean) ** 2 * 0.83 + 0.15 * angle ** 2
        {
          const neck = sum(pelvis, lerp(off[0], off[1], 0.5))
          const head = {
            x: neck.x + h * (0.05 * Math.sin(angle) + twist * 0.016),
            y: neck.y - h * 0.098,
          }
          for (const p of [lh, rh]) cost += Math.max(0, 0.139 - dist(head, p) / h) ** 2 * 44
        }
        for (let k = 0; k < 4; k++) {
          const root = sum(pelvis, off[k]),
            d = dist(tips[k], root) / (k < 2 ? body.arm : body.leg)
          if (!fast && d > extensionLimit) cost += 0.45
          cost += Math.max(0, d - 1) ** 2 * (fast ? 150 : 330) + (d - (k < 2 ? 0.77 : 0.72)) ** 2 * 0.5
          const opposite = ((tips[k].y - root.y) / h) * (k < 2 ? 1 : -1)
          cost += Math.max(0, opposite - 0.02) ** 2 * 8
        }
        const spread = (rf.x - lf.x) / h
        cost += Math.max(0, 0.18 - spread) ** 2 * 5.6 + Math.max(0, (lh.x - rh.x) / h) * 1.35
        cost += Math.max(0, 0.115 - (Math.min(lf.y, rf.y) - pelvis.y) / h) ** 2 * 10
        cost += Math.max(0, Math.abs(lf.y - rf.y) / h - 0.39) ** 2 * 6
        if (!fast && (!best || cost < best.cost)) {
          const full = articulate(body, { angle, twist, pelvis }, tips)
          for (const k of [0, 1]) cost += Math.max(0, 0.095 - armClearance(full, k) / h) ** 2 * 68
        }
        if (!best || cost < best.cost) best = { cost, pelvis, angle, twist, tips, contacts }
      }
  return best!
}

function replace(c: Contacts, k: number, id: number) {
  const next: Contacts = [...c]
  next[k] = id
  return next
}

type Node = { pose: Frame; moves: Move[]; cost: number; initial: Contacts }
export function planFor(wall: Wall, line: Line, style: Plan['style'], lead?: 0 | 1): Plan {
  const body = geometry(wall),
    h = body.height,
    points = selected(wall, line),
    index = byID(wall)
  const target = contactMap(wall, line, body)
  // An optional foot match needs clearance across both toe contacts. A
  // large area alone can belong to a long, narrow sloper. This is a 2D
  // clearance test, not evidence of the depth or angle of a foothold.
  const platforms = new Set(
    points
      .filter((p) => {
        if (p.radius < h * 0.052) return false
        if (!p.poly?.length) return true
        const y = p.y - h * 0.01
        return [-1, -0.5, 0, 0.5, 1].every((t) => contains(p, { x: p.x + t * h * 0.042, y }))
      })
      .map((p) => p.id),
  )
  const cache = new Map<string, Frame>()
  function fit(c: Contacts) {
    const key = c.join('/')
    if (!cache.has(key)) cache.set(key, stance(body, c.map(target), c, true))
    return cache.get(key)!
  }
  const start = index.get(line.start)!,
    top = index.get(line.top)!
  const second = index.get(line.match ?? line.start) ?? start
  const hands = [start, second].sort((a, b) => a.x - b.x)
  const below = points.filter((p) => p.y > Math.max(start.y, second.y) + 0.09 * h && p.id !== line.top)
  const starts: Node[] = []
  // A clipped foothold lacks a reliable center. Keep it selectable, but
  // prefer two complete supports when both are visible in the photograph.
  const complete = below.filter((p) => p.y + 1.4 * p.radius < wall.height)
  const choices = (complete.length >= 2 ? complete : below)
    .sort((a, b) => dist(start, a) - dist(start, b))
    .slice(0, 9)
    .map((p) => p.id)
  for (const l of [...choices, -1])
    for (const r of [...choices, -2]) {
      if (l === r) continue
      const initial: Contacts = [hands[0].id, hands[1].id, l, r],
        pose = fit(initial)
      const spread = (pose.tips[3].x - pose.tips[2].x) / h
      starts.push({
        initial,
        pose,
        moves: [],
        cost: pose.cost + Math.abs(spread - 0.3) * 0.7 + Number(l < 0) * 0.36 + Number(r < 0) * 0.36,
      })
    }
  let beam = starts.sort((a, b) => a.cost - b.cost).slice(0, 6)
  // Use progression along the start-to-finish vector so lateral traverses
  // work as well. Small low points remain in the foot candidate pool.
  const length = dist(start, top) || 1,
    dir = sub(top, start)
  const progress = (p: XY) => ((p.x - start.x) * dir.x + (p.y - start.y) * dir.y) / length
  const options = points
    .filter((p) => p.id !== second.id && progress(p) > 0.055 * h && progress(p) < length - 0.04 * h)
    .sort((a, b) => progress(a) - progress(b))
  const goals: Hold[] = []
  let last = start
  for (const p of options) {
    const advance = progress(p) - progress(last)
    const sideways = Math.abs((p.x - start.x) * dir.y - (p.y - start.y) * dir.x) / length
    if (sideways > h * 0.92 || advance < (style === 'reach' ? 0.28 : 0.135) * h) continue
    if (p.radius < body.height * 0.026 && advance < 0.37 * h) continue
    // Prefer the larger grip if two holds would occupy the same step.
    if (
      options.some(
        (q) =>
          progress(q) > progress(p) &&
          progress(q) - progress(p) < 0.135 * h &&
          q.radius > p.radius * 1.12 &&
          dist(q, p) < h * 0.49,
      )
    )
      continue
    if (dist(p, top) < (style === 'reach' ? 0.26 : 0.11) * h) continue
    goals.push(p)
    last = p
  }
  goals.push(top, top)
  function change(n: Node, k: Limb, to: number, penalty = 0): Node {
    const pose = fit(replace(n.pose.contacts, k, to))
    const d = dist(n.pose.tips[k], pose.tips[k]) / h
    const duration = clamp((k < 2 ? 0.98 : 0.84) + d * 0.85, 1, 1.85)
    return {
      initial: n.initial,
      pose,
      moves: [...n.moves, { limb: k, to, duration }],
      cost:
        n.cost + pose.cost * 0.8 + penalty + 0.12 * d + Math.max(0, d - (k < 2 ? 0.68 : 0.51)) ** 2 * 4,
    }
  }
  const best = (nodes: Node[], limit: number) => {
    const seen = new Set<string>(),
      result: Node[] = []
    for (const n of nodes.sort((a, b) => a.cost - b.cost)) {
      const key = n.pose.contacts.join()
      if (seen.has(key)) continue
      seen.add(key)
      result.push(n)
      if (result.length >= limit) break
    }
    return result
  }
  function stepFeet(n: Node, goal: Hold) {
    const list: Node[] = []
    const [lh, rh, lf, rf] = n.pose.tips
    const feet = [lf, rf],
      anchor = lerp(lerp(lh, rh, 0.5), goal, 0.45)
    const pool = points
      .filter(
        (p) =>
          p.y > Math.min(lh.y, rh.y) + h * 0.09 &&
          p.y < anchor.y + h * 1.23 &&
          Math.abs(p.x - anchor.x) < 0.82 * h &&
          (!n.pose.contacts.includes(p.id) ||
            (platforms.has(p.id) && !n.pose.contacts.slice(0, 2).includes(p.id))) &&
          p.id !== goal.id &&
          p.id !== line.top,
      )
      .sort((a, b) => dist(a, anchor) - dist(b, anchor))
      .slice(0, 9)
    for (const k of [2, 3] as const)
      for (const p of pool) {
        if (p.y > feet[k - 2].y + h * 0.1 || dist(feet[k - 2], p) < 0.06 * h) continue
        const same = n.moves.at(-1)?.limb === k
        list.push(
          change(n, k, p.id, 0.13 + Number(same) * 0.4 + Number(n.pose.contacts.includes(p.id)) * 0.46),
        )
      }
    return best(list, 7)
  }
  for (const [turn, goal] of goals.entries()) {
    // Only the first hand goal is constrained. The final hold appears
    // twice, even on a two-hold route, so the other hand can still match.
    const opening = turn === 0 ? lead : undefined
    const pool: Node[] = []
    // A climber can match on a large enough intermediate grip to free the
    // previous handhold for a foothold. Charge an extra move so a direct
    // reach with three stable supports still wins, and avoid backing down.
    const matches: Node[] = []
    for (const n of beam) {
      const hands = n.pose.contacts
      if (opening != null || hands[0] === hands[1] || hands.includes(top.id)) continue
      for (const k of [0, 1] as const) {
        const next = index.get(hands[1 - k])!
        if (next.radius < h * 0.028 || progress(next) < progress(n.pose.tips[k]) + 0.07 * h) continue
        matches.push(change(n, k, next.id, 0.38))
      }
    }
    for (const n of [...beam, ...best(matches, 6)]) {
      const feet = stepFeet(n, goal)
      const variants = [n, ...feet, ...feet.flatMap((f) => stepFeet(f, goal).slice(0, 2))]
      for (const candidate of variants)
        for (const k of [0, 1] as const) {
          if (opening != null && opening !== k) continue
          const c = candidate.pose.contacts
          if (c[k] === goal.id || (c[k] === top.id && goal.id !== top.id)) continue
          const cross = ((candidate.pose.tips[1 - k].x - goal.x) * side(k)) / h
          const repeat = n.moves.findLast((m) => m.limb < 2)?.limb === k
          pool.push(change(candidate, k, goal.id, Math.max(0, cross) * 1.65 + Number(repeat) * 0.17))
        }
    }
    if (pool.length) beam = best(pool, 8)
  }
  // The beam uses a cheap stance estimate. Recheck the finalists with
  // articulated joints and intermediate poses before committing to a path.
  const exact = new Map<string, Frame>()
  let pick = beam[0],
    minimum = Infinity
  for (const candidate of beam) {
    if (candidate.cost >= minimum) break
    const clip = contactFrames(
      wall,
      line,
      { initial: candidate.initial, moves: candidate.moves, style },
      exact,
    )
    let cost = candidate.cost
    for (let i = 0; i < clip.frames.length && cost < minimum; i++) {
      let overlap = 0,
        strain = 0
      for (const phase of i === clip.moves.length ? [0] : [0, 0.25, 0.5, 0.75]) {
        const pose = poseAt(clip, i + phase)
        for (const k of [0, 1]) {
          overlap = Math.max(
            overlap,
            1 - dist(pose.ends[k], pose.head) / h / 0.085,
            0.7 * (1 - dist(pose.bend[k], pose.head) / h / 0.08),
          )
        }
        for (const k of pose.strained) strain = Math.max(strain, dist(pose.tips[k], pose.ends[k]) / h)
      }
      cost += overlap * 0.6 + (strain > 0 ? 1.5 + strain * 8 : 0)
    }
    if (cost < minimum) {
      pick = candidate
      minimum = cost
    }
  }
  return { initial: pick.initial, moves: pick.moves, style, ...(lead == null ? {} : { lead }) }
}

export function editMove(plan: Plan, idx: number, m: Move): Plan {
  const moves = plan.moves.slice()
  moves[idx] = { ...m, manual: true }
  return { ...plan, moves, custom: true }
}

function stanceWithAim(body: Body, tips: XY[], contacts: Contacts, aim?: XY) {
  const f = stance(body, tips, contacts)
  if (aim) f.pelvis = constrain(body, tips, offsets(body, f.angle, f.twist), aim, 24)
  return f
}

function contactFrames(wall: Wall, line: Line, plan: Plan, cache?: Map<string, Frame>): Clip {
  const body = geometry(wall),
    target = contactMap(wall, line, body)
  const frame = (c: Contacts, aim?: XY) => {
    const key = cache && !aim ? c.join() : undefined
    const cached = key && cache?.get(key)
    if (cached) return cached
    const f = stanceWithAim(body, c.map(target), c, aim)
    if (key) cache?.set(key, f)
    return f
  }
  const frames = [frame(plan.initial, plan.initialAim)]
  for (const move of plan.moves) {
    const contacts = replace(frames.at(-1)!.contacts, move.limb, move.to)
    frames.push(frame(contacts, move.aim))
  }
  return { frames, moves: plan.moves, body, shifts: [], arcScale: [] }
}

// Resolve small shortfalls *on the original contour*. A candidate changes
// one contact for the entire sequence, never a single planted frame. Keep
// the edit only if it solves a reach without introducing a different one.
function settleContacts(clip: Clip, wall: Wall, plan: Plan) {
  const { body, frames } = clip
  const pressure = new Map<number, { delta: XY; mass: number; tips: XY[] }>()
  const actual = frames.map((f) => articulate(body, f, f.tips))
  for (const [i, p] of actual.entries()) {
    if (!p.strained.length) continue
    for (const [k, tip] of p.tips.entries()) {
      const id = frames[i].contacts[k]
      if (id <= 0) continue
      const root = p.roots[k],
        distance = dist(tip, root)
      const excess = distance - (k < 2 ? body.arm : body.leg) * 0.983
      if (excess <= 0 || excess > body.height * 0.14) continue
      const key = contactKey(id, k)
      const item = pressure.get(key) ?? { delta: { x: 0, y: 0 }, mass: 0, tips: [] }
      const weight = excess ** 2 / distance
      item.delta.x += (root.x - tip.x) * weight
      item.delta.y += (root.y - tip.y) * weight
      item.mass += excess
      pressure.set(key, item)
    }
  }
  if (!pressure.size) return
  for (const f of frames)
    for (const [k, id] of f.contacts.entries()) pressure.get(contactKey(id, k))?.tips.push(f.tips[k])
  const byHold = byID(wall),
    changes = new Map<number, XY>()
  for (const [key, { delta, mass, tips }] of pressure) {
    const grip = byHold.get(Math.floor(key / 2))
    if (!grip) continue
    const offset = contactShift(grip, tips, { x: delta.x / mass, y: delta.y / mass }, body.height)
    if (offset) changes.set(key, offset)
  }
  if (!changes.size) return
  const poses = frames.slice()
  let solved = 0
  for (const [i, f] of frames.entries()) {
    const tips = f.tips.map((p, k) => {
      const move = changes.get(contactKey(f.contacts[k], k))
      return move ? sum(p, move) : p
    })
    if (tips.every((p, k) => p === f.tips[k])) continue
    const next = stanceWithAim(body, tips, f.contacts, i ? plan.moves[i - 1].aim : plan.initialAim)
    const updated = articulate(body, next, tips),
      previous = actual[i]
    for (const k of updated.strained) {
      if (
        !previous.strained.includes(k) ||
        dist(tips[k], updated.ends[k]) > dist(f.tips[k], previous.ends[k]) + body.height * 0.001
      )
        return
    }
    solved += previous.strained.length - updated.strained.length
    poses[i] = next
  }
  if (solved > 0) clip.frames = poses
}

export function solvePlan(wall: Wall, line: Line, plan: Plan): Clip {
  const clip = contactFrames(wall, line, plan)
  settleContacts(clip, wall, plan)
  fitTransitions(clip)
  return clip
}

export function pathPoint(a: XY, b: XY, limb: Limb, h: number, u: number, strength = 1): XY {
  const t = ease((u - 0.16) / 0.72),
    arc = strength * Math.sin(Math.PI * t) * Math.min(dist(a, b) * 0.24, h * 0.093)
  const tip = lerp(a, b, t)
  tip.x += arc * side(limb) * (limb < 2 ? 0.57 : 0.85)
  tip.y -= arc * (limb < 2 ? 0.74 : 1)
  return tip
}

// The distance-to-bend curve otherwise has a corner at full extension.
// Join the identity to a stationary, straight arm with cubic Hermite
// interpolation. This affects only the bend. Never ease the contact.
function extension(ratio: number) {
  const start = 0.86
  if (ratio < start) return ratio
  const width = extensionLimit - start
  const t = clamp((extensionLimit - ratio) / width)
  return 1 - ((1 - start) * (3 - 2 * t) - width * (1 - t)) * t * t
}

function articulate(body: Body, core: Core, tips: XY[]): Pose {
  const { pelvis, angle, twist } = core
  const roots = offsets(body, angle, twist).map((p) => sum(p, pelvis))
  const neck = lerp(roots[0], roots[1], 0.5),
    strained: number[] = []
  const ends = tips.map((p, k) => {
    const length = k < 2 ? body.arm : body.leg
    const d = dist(roots[k], p)
    if (d > length * extensionLimit) strained.push(k)
    // Keep the desired contact as data even when the pose cannot reach it.
    return d > length * extensionLimit ? lerp(roots[k], p, (length * extensionLimit) / d) : p
  })
  const bend = ends.map((p, k) => {
    const root = roots[k],
      length = k < 2 ? body.arm : body.leg
    const dx = p.x - root.x,
      dy = p.y - root.y,
      d = Math.hypot(dx, dy)
    // The unused bend is projected out of plane, especially for very
    // folded knees. Smooth the singularity as a tip crosses its root.
    const mid = lerp(root, p, 0.5),
      ratio = d / length
    const remaining = 1 - extension(ratio) ** 2
    const mag = ((0.5 * length * remaining) / Math.sqrt(remaining + 0.034)) * (0.62 + 0.3 * ratio)
    const turn = side(k) * (k < 2 ? 1 : -1)
    const den = Math.sqrt(d * d + (0.145 * length) ** 2)
    const bias = 1 - d / den
    // When a wrist passes through the shoulder in projection, its
    // direction is undefined. Prefer an outward pole locally, and blend
    // the measured direction back in only after the fold opens up.
    const fold = ease(((k < 2 ? dy : -dy) / length) * 2 + 0.22)
    const turnWeight = ease(ratio / (k < 2 ? 0.5 : 0.7))
    const outside = ((-dy * turn) / den) * (1 - fold) + (bias + 0.34 * fold) * side(k)
    const vertical = k < 2 ? Math.max(-0.1, (dx * turn) / den) : (dx * turn) / den
    const rise = vertical * (1 - fold) + (bias + fold) * (k < 2 ? 0.55 : -0.58)
    mid.x += mix(0.7 * side(k), outside, turnWeight) * mag
    mid.y += mix(k < 2 ? 0.4 : -0.4, rise, turnWeight) * mag
    return mid
  })
  const head = {
    x: neck.x + body.height * (0.05 * Math.sin(angle) + twist * 0.016),
    y: neck.y - body.height * 0.098,
  }
  return { ...core, tips, ends, roots, bend, head, neck, strained }
}

export function poseAt(clip: Clip, time: number): Pose {
  const { frames, moves, body } = clip,
    t = clamp(time, 0, moves.length),
    i = Math.floor(t),
    u = t - i
  const a = frames[i],
    b = frames[i + 1]
  if (!b || !u) return articulate(body, a, a.tips)
  const k = moves[i].limb,
    h = body.height
  if (a.contacts[k] === b.contacts[k]) {
    // A pause is stationary. An explicit hip edit on that pose can still
    // transfer weight smoothly without releasing any contact.
    return articulate(body, { ...a, pelvis: lerp(a.pelvis, b.pelvis, ease(u)) }, a.tips)
  }
  const tips = a.tips.slice()
  // Keep hand, hip and shoulder timing in phase on limited reaches.
  // The chosen scale stays constant throughout the move to avoid a pop.
  const strength = clip.arcScale[i] ?? 1
  tips[k] = pathPoint(a.tips[k], b.tips[k], k, h, u, strength)
  // First load the planted side. A long move has a deeper dip, then
  // accelerates into extension and settles while the new limb stays put.
  const reach = clamp((dist(a.tips[k], b.tips[k]) / h - 0.32) * 2.5)
  const s = mix(ease((u - 0.16) / 0.72), ease((u - 0.08) / 0.9), strength),
    load = strength * Math.sin(Math.PI * u) ** 2
  const shift = strength * ease(u / 0.26) * ease((1 - u) / 0.66)
  const angle = mix(a.angle, b.angle, s) + side(k) * load * (k < 2 ? 0.09 : -0.06)
  const twist = mix(a.twist, b.twist, s) + side(k) * load * 0.25
  const aim = lerp(a.pelvis, b.pelvis, s)
  const support = k < 2 ? lerp(a.tips[1 - k], a.tips[k + 2], 0.45) : a.tips[k === 2 ? 3 : 2]
  aim.x += clamp(support.x - a.pelvis.x, -0.36 * h, 0.36 * h) * (k < 2 ? 0.18 : 0.28) * shift
  aim.y +=
    h *
    (strength * (0.021 + 0.023 * reach) * Math.sin(2 * Math.PI * u) * Math.sin(Math.PI * u) -
      0.013 * load)

  const dodge = clip.shifts[i]
  if (dodge) {
    aim.x += dodge.x * h * load
    aim.y += dodge.y * h * load
  }
  const fixed = constrain(body, tips, offsets(body, angle, twist), aim, 10)
  // With no free swing, preserve the direct interpolation. Re-projecting
  // a fully planted pose midway through a hold can pull a toe off its grip.
  const pelvis = lerp(aim, fixed, strength * ease(u * 10) * ease((1 - u) * 10))
  return articulate(body, { angle, twist, pelvis }, tips)
}

export type Handle = Limb | 'hips'
export function dragPose(clip: Clip, step: number, handle: Handle, position: XY) {
  const { body } = clip,
    base = clip.frames[step],
    tips = base.tips.slice()
  if (handle !== 'hips') tips[handle] = position
  const aim = handle === 'hips' ? position : base.pelvis
  const pelvis = constrain(body, tips, offsets(body, base.angle, base.twist), aim, 24)
  return articulate(body, { angle: base.angle, twist: base.twist, pelvis }, tips)
}

// A visible retained contact, not an estimate of which limb bears force.
// Prefer the other hand/foot, with a same-side hand for a missing foothold.
export function plantedLimb(clip: Clip, step: number): Limb | undefined {
  const m = clip.moves[step - 1]
  if (!m) return
  const before = clip.frames[step - 1].contacts
  if (before[m.limb] === m.to) return
  for (const i of [m.limb ^ 1, m.limb ^ 2, m.limb ^ 3]) {
    if (before[i] > 0 && before[i] === clip.frames[step].contacts[i]) return i as Limb
  }
}
export function describe(clip: Clip, step: number, line: Pick<Line, 'ids'>) {
  const contact = (id: number) => (id > 0 ? '#' + (line.ids.indexOf(id) + 1) : '地面示意')
  if (!step) {
    const [lh, rh, lf, rf] = clip.frames[0].contacts
    const hands = lh === rh ? '双手 ' + contact(lh) : '左手 ' + contact(lh) + '、右手 ' + contact(rh)
    const feet =
      lf < 0 && rf < 0
        ? '脚点未标，请核对'
        : lf < 0
          ? '右脚 ' + contact(rf) + '，左脚未标'
          : rf < 0
            ? '左脚 ' + contact(lf) + '，右脚未标'
            : '左脚 ' + contact(lf) + '、右脚 ' + contact(rf)
    return { title: '起步', hint: hands + '，' + feet + '。' }
  }
  const m = clip.moves[step - 1],
    k = m.limb
  const a = clip.frames[step - 1],
    b = clip.frames[step],
    d = sub(b.tips[k], a.tips[k]),
    h = clip.body.height
  const horizontal = Math.abs(d.x) > 0.1 * h ? (d.x < 0 ? '左' : '右') : ''
  const vertical = Math.abs(d.y) > 0.09 * h ? (d.y < 0 ? '上' : '下') : ''
  const slide = sub(b.pelvis, a.pelvis)
  const drift =
    (Math.abs(slide.x) > 0.042 * h ? (slide.x > 0 ? '右' : '左') : '') +
    (Math.abs(slide.y) > 0.046 * h ? (slide.y > 0 ? '下' : '上') : '')
  const hips = drift ? '髋部向' + drift + '移' : '髋部位置基本不变'
  if (a.contacts[k] === b.contacts[k])
    return { title: drift ? '移髋' : '保持姿势', hint: '四个接触位置不变，' + hips + '。' }
  const match = k < 2 && b.contacts[0] === b.contacts[1],
    finish = match && step === clip.moves.length
  const sameFoot = k >= 2 && b.contacts[2] === b.contacts[3] && m.to >= 0
  const cross = k < 2 && b.tips[0].x - b.tips[1].x > 0.06 * h
  const direction = horizontal + vertical
  const move = sameFoot
    ? '并脚'
    : match
      ? finish
        ? '并手收顶'
        : '并手'
      : cross
        ? '交叉抓握'
        : k < 2
          ? direction
            ? '向' + direction + '抓点'
            : '换点'
          : direction
            ? '向' + direction + '踩点'
            : '换脚'
  const other = plantedLimb(clip, step)
  const fixed = other == null ? '' : limbs[other] + '留在 ' + contact(b.contacts[other]) + '，'
  const hint = sameFoot
    ? '双脚同在 ' + contact(m.to) + '，请确认落脚面够宽。'
    : match
      ? fixed + limbs[k] + '在这里并手。'
      : cross
        ? fixed + limbs[k] + '交叉到 ' + contact(m.to) + '。'
        : fixed + hips + '。'
  return { title: limbs[k] + ' · ' + move, hint }
}

// For the built-in photos choose a legible paused hand move from the
// inferred plan. Never select by sample ID or use annotated coordinates.
export function previewStep(clip: Clip) {
  let best = -Infinity,
    index = 0
  const h = clip.body.height
  for (let i = 1; i < clip.moves.length; i++) {
    const m = clip.moves[i - 1],
      p = poseAt(clip, i)
    const clearance =
      Math.min(
        ...p.ends
          .slice(0, 2)
          .concat(p.bend.slice(0, 2))
          .map((q) => dist(q, p.head)),
      ) / h
    const spread = (p.ends[3].x - p.ends[2].x) / h
    const reach = dist(p.ends[m.limb], p.roots[m.limb]) / h
    const score =
      (m.limb < 2 ? 1 : 0) -
      p.strained.length * 1.2 +
      Math.min(clearance, 0.2) * 3 +
      reach * 0.8 -
      Math.abs(spread - 0.42) * 0.65 -
      Math.abs(0.43 - i / clip.moves.length) * 1.4
    if (score > best) {
      best = score
      index = i
    }
  }
  return index
}

// Precompute a small, smooth torso adjustment for each transition, not a
// frame-by-frame dodge. Skip unsupported moves and reject any offset that
// would break a sampled contact. The stored target poses stay untouched.
function fitTransitions(clip: Clip) {
  const h = clip.body.height
  for (let i = 0; i < clip.moves.length; i++) {
    if (clip.frames[i].contacts[clip.moves[i].limb] === clip.moves[i].to) continue
    if (poseAt(clip, i).strained.length || poseAt(clip, i + 1).strained.length) continue
    const test = (offset?: XY) => {
      clip.shifts[i] = offset
      let penalty = 0
      for (let j = 1; j < 40; j++) {
        const p = poseAt(clip, i + j / 40)
        if (p.strained.length) return Infinity
        for (let k = 0; k < 2; k++) {
          penalty += Math.max(0, 0.09 - dist(p.head, p.ends[k]) / h) ** 2 * 18
          penalty += Math.max(0, 0.075 - armClearance(p, k) / h) ** 2 * 0.8
        }
      }
      return penalty + (offset ? (offset.x ** 2 + offset.y ** 2) * 0.03 : 0)
    }
    let best = test(),
      move: XY | undefined
    // Never hide an unreachable contact by moving a target or lengthening
    // a bone. Reduce only the free swing between two valid stances.
    if (best === Infinity) {
      for (const strength of [0.75, 0.5, 0.25, 0]) {
        clip.arcScale[i] = strength
        best = test()
        if (best !== Infinity) break
      }
      if (best === Infinity) clip.arcScale[i] = 1
    }
    if (best === Infinity || best < 0.00008) continue
    for (const x of [-0.1, -0.05, 0, 0.05, 0.1])
      for (const y of [-0.065, 0, 0.065]) {
        if (!x && !y) continue
        const p = test({ x, y })
        if (p < best) {
          best = p
          move = { x, y }
        }
      }
    clip.shifts[i] = move
  }
}
