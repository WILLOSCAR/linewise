import { clamp, dist, lerp } from './model.ts'
import type { Line, Limb, Move, Plan, Wall, XY } from './model.ts'
import { plantedLimb, type Clip } from './motion.ts'

export function arrivals(plan: Plan, id: number) {
  const result: { step: number; limb: Limb }[] = []
  const last = plan.initial.slice()
  last.forEach((hold, k) => {
    if (hold === id) result.push({ step: 0, limb: k as Limb })
  })
  plan.moves.forEach((m, i) => {
    if (m.to === id && last[m.limb] !== id) result.push({ step: i + 1, limb: m.limb })
    last[m.limb] = m.to
  })
  return result
}

export function traceOrder(line: Line) {
  const plan = line.plan
  if (!plan) return []
  const hand = plan.initial.slice(0, 2)
  const stops: number[] = []
  function add(id: number) {
    if (id >= 0 && id !== stops.at(-1)) stops.push(id)
  }
  hand.forEach(add)
  for (const move of plan.moves) {
    if (move.limb > 1 || move.to === hand[move.limb]) continue
    hand[move.limb] = move.to
    add(move.to)
  }
  return stops
}

export function alternateLines(wall: Wall, line: Line) {
  const ids = new Set(line.ids)
  return wall.lines.filter(
    (l) =>
      l.id !== line.id &&
      l.plan &&
      line.start === l.start &&
      line.top === l.top &&
      l.match === line.match &&
      l.ids.length === ids.size &&
      l.ids.every((id) => ids.has(id)),
  )
}

// Match shared arrivals in order, then interpolate within unmatched intervals.
// Both starts and both final poses are always anchored. Repeated contacts at
// a deliberate hold are not arrivals. The original timelines remain unmodified.
export function alignPlans(a: Plan, b: Plan) {
  const n = a.moves.length,
    m = b.moves.length
  if (!n || !m) return () => 0
  function events(plan: Plan) {
    const last = plan.initial.slice()
    return plan.moves.map((move) => {
      const old = last[move.limb]
      last[move.limb] = move.to
      return old === move.to || move.to < 0 ? null : move
    })
  }
  const left = events(a),
    right = events(b)
  const match = new Uint8Array(n * m)
  const score = new Float64Array(n * m)
  for (let i = 1; i < n; i++) {
    for (let j = 1; j < m; j++) {
      const p = i * m + j
      const x = left[i - 1],
        y = right[j - 1]
      const same = x && y && x.to === y.to && x.limb < 2 === y.limb < 2
      const value = same ? score[p - m - 1] + (x.limb === y.limb ? 3 : 2) - Math.abs(i / n - j / m) : -1
      if (value >= Math.max(score[p - m], score[p - 1])) {
        match[p] = 1
        score[p] = value
      } else if (score[p - m] > score[p - 1] || (score[p - m] === score[p - 1] && i / n > j / m)) {
        match[p] = 2
        score[p] = score[p - m]
      } else score[p] = score[p - 1]
    }
  }
  const anchors = [{ x: n, y: m }]
  let i = n - 1,
    j = m - 1
  while (i && j) {
    const choice = match[i * m + j]
    if (choice === 1) anchors.push({ x: i--, y: j-- })
    else if (choice === 2) i--
    else j--
  }
  anchors.push({ x: 0, y: 0 })
  anchors.reverse()
  const positions = new Float64Array(n + 1)
  for (let k = 1; k < anchors.length; k++) {
    const from = anchors[k - 1],
      to = anchors[k]
    for (let step = from.x; step <= to.x; step++) {
      positions[step] = lerp(from, to, (step - from.x) / (to.x - from.x)).y
    }
  }
  return (time: number) => {
    const t = clamp(time, 0, n),
      i = Math.floor(t)
    return i === n ? m : positions[i] + (positions[i + 1] - positions[i]) * (t - i)
  }
}

// The three labels have equal touch widths. Map each segment to the
// actual contact timing used by pathPoint. A zero would select the
// previous move and remove the scrubber from under the finger.
export function phaseFraction(x: number) {
  x = clamp(x) * 3
  return x < 1 ? Math.max(0.001, x * 0.16) : x < 2 ? 0.16 + (x - 1) * 0.72 : 0.88 + (x - 2) * 0.12
}
export function phaseTravel(u: number) {
  u = clamp(u)
  return (u < 0.16 ? u / 0.16 : u < 0.88 ? 1 + (u - 0.16) / 0.72 : 2 + (u - 0.88) / 0.12) / 3
}
export function phaseAt(clip: Clip, position: number) {
  const t = clamp(position, 0, clip.moves.length)
  const step = Math.ceil(t),
    u = t - step + 1
  if (!step) return { text: '起步', u: 0, index: -1 }
  const m = clip.moves[step - 1],
    a = clip.frames[step - 1],
    b = clip.frames[step]
  if (a.contacts[m.limb] === m.to) {
    const shift = dist(a.pelvis, b.pelvis) > clip.body.height * 0.002
    return { text: shift ? '移髋' : '保持', u, index: shift ? 0 : 2 }
  }
  const index = u < 0.16 ? 0 : u < 0.88 ? 1 : 2
  return { text: ['移重心', m.limb < 2 ? '换手' : '换脚', '落稳'][index], u, index }
}

// This is an inspection gesture. During uninterrupted playback the main
// target stays stable instead of switching crops for a fraction of a second.
export function retainedContact(clip: Clip, position: number, playing = false) {
  if (playing || phaseAt(clip, position).index !== 0) return
  const step = Math.ceil(position)
  const limb = plantedLimb(clip, step)
  if (limb === undefined) return
  return { id: clip.frames[step - 1].contacts[limb], limb }
}

export type Interval = { from: number; to: number }
export function drill(step: number, count: number, length: number): Interval {
  const from = clamp(Math.floor(step) - 1, 0, Math.max(0, length - 1))
  return { from, to: Math.min(length, from + clamp(Math.floor(count), 1, 3)) }
}

// Positions are fractional steps, durations are seconds. A single display
// tick may cross multiple short moves. Carry the remaining time across them.
export function advance(
  moves: Pick<Move, 'duration'>[],
  time: number,
  seconds: number,
  loop?: Interval | null,
) {
  const from = loop?.from ?? 0
  const to = loop?.to ?? moves.length
  if (from >= to) return to
  let at = clamp(time, from, to)
  if (loop && at >= to) at = from
  while (seconds > 0 && at < to) {
    const i = Math.floor(at),
      duration = moves[i].duration
    const left = (i + 1 - at) * duration
    if (seconds < left) return at + seconds / duration
    seconds -= left
    at = i + 1
    if (at >= to && loop) {
      at = from
      const period = moves.slice(from, to).reduce((sum, m) => sum + m.duration, 0)
      seconds %= period
    }
  }
  return at
}

export type Obstacle = XY & { r: number; grip?: boolean; tool?: boolean }
export function labelSlot(
  p: XY,
  width: number,
  height: number,
  bounds: { width: number; height: number },
  obstacles: Obstacle[],
  side: number,
  margin = 30,
) {
  let best = { x: 0, y: 0 },
    cost = Infinity
  // A compact S/T marker must stay attached to its own grip. A long
  // leader across a small screen can make it look like the next target.
  const compact = width <= 21
  const offsets = compact ? [0, -15, 15, -29, 29] : [0, -26, 26, -50, 50, -86, 86]
  for (const gap of compact ? [0, 8, 16] : [0, 22, 60, 90]) {
    for (const direction of [side, -side]) {
      for (const dy of offsets) {
        const x = clamp(
          p.x + direction * (margin + gap) - (direction < 0 ? width : 0),
          6,
          bounds.width - width - 6,
        )
        const y = clamp(p.y - height / 2 + dy, 6, bounds.height - height - 6)
        let value = gap + Math.abs(dy) * 0.65 + (direction === side ? 0 : 12)
        if (value >= cost) continue
        const vx = clamp(p.x, x + 4, x + width - 4) - p.x,
          vy = y + height / 2 - p.y
        const length2 = Math.max(1, vx * vx + vy * vy)
        for (const q of obstacles) {
          if (q.grip) {
            // An endpoint leader crossing the next grip can make the
            // neighbour look like the start. Prefer a clear line of sight.
            const tx = q.x - p.x,
              ty = q.y - p.y,
              t = (tx * vx + ty * vy) / length2
            if (
              tx * tx + ty * ty > 1 &&
              t > 0 &&
              t < 1 &&
              (tx - t * vx) ** 2 + (ty - t * vy) ** 2 < Math.max(4, q.r - 5) ** 2
            )
              value += 105
            if (value >= cost) break
          }
          const dx = Math.max(x - q.x, 0, q.x - x - width)
          if (dx >= q.r) continue
          const dy = Math.max(y - q.y, 0, q.y - y - height)
          const d2 = dx * dx + dy * dy
          if (d2 < q.r * q.r) {
            value += 250 + 13 * (q.r - Math.sqrt(d2)) ** 2
            if (value >= cost) break
          }
        }
        if (value < cost) {
          cost = value
          best = { x, y }
        }
      }
    }
  }
  return best
}
