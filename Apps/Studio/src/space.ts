import { Vec3 } from 'ogl'
import { clamp, mix } from './model.ts'
import type { XY, Wall } from './model.ts'
import { poseAt } from './motion.ts'
import type { Clip } from './motion.ts'

// Coordinates in units of the climber's height. The wall is a single plane.
// Z is an illustrative swivel choice, never a depth estimate from the image.
export const gripZ = 0.032
export const between = (a: Vec3, b: Vec3, u = 0.5) => a.clone().lerp(b, u)
export const offset = (a: Vec3, x: number, y: number, z: number) => new Vec3(a.x + x, a.y + y, a.z + z)
export const spatialPoint = (wall: Wall, clip: Clip, p: XY, z: number) => {
  const unit = clip.body.height
  return new Vec3((p.x - wall.width / 2) / unit, (wall.height / 2 - p.y) / unit, z)
}
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const contact = (id: number) => (id < 0 ? 0.155 : gripZ)
function anchors(wall: Wall, clip: Clip, time: number, planes?: number[]) {
  const t = clamp(time, 0, clip.moves.length)
  const now = poseAt(clip, t)
  const xyz = (p: XY, z: number) => spatialPoint(wall, clip, p, z)
  const i = Math.floor(t),
    m = clip.moves[i],
    before = clip.frames[i]
  const progress = smooth((t - i - 0.16) / 0.72)
  const length = clip.body.height
  const folded = (now.roots[2].y - now.ends[2].y + now.roots[3].y - now.ends[3].y) / length
  // Leave room on the wall side for a folded forearm at a match.
  const near = Math.min(
    ...now.ends.slice(0, 2).map((p) => Math.hypot(now.neck.x - p.x, now.neck.y - p.y) / length),
  )
  const room = smooth((0.53 - near) / 0.39)
  const hips = 0.155 + room * 0.035 + smooth(folded + 0.86) * 0.08
  const limbs = now.roots.map((root, k) => {
    const hand = k < 2,
      sign = k % 2 ? 1 : -1,
      id = before.contacts[k]
    const L = (hand ? clip.body.arm : clip.body.leg) / length
    const moving = m?.limb === k && id !== m.to
    let reach = contact(id)
    if (moving) reach = mix(reach, contact(m.to), progress) + 0.085 * Math.sin(Math.PI * progress)
    const c = xyz(now.ends[k], reach)
    const a = xyz(
      root,
      hand ? 0.123 + room * 0.096 - sign * 0.048 * now.twist : hips - sign * 0.03 * now.twist,
    )
    // An extended limb leaves less room between the torso and the plane.
    const budget = Math.max(0, L * L - (a.x - c.x) ** 2 - (a.y - c.y) ** 2)
    const space = budget / Math.sqrt(0.003 + budget)
    a.z = planes?.[k] ?? clamp(a.z, Math.max(0.067, c.z - space), Math.max(0.067, c.z + space))
    const center = between(a, c)
    const guide = xyz(now.bend[k], hand ? center.z + 0.089 : Math.max(0.052, center.z - 0.045))
    const slack = Math.max(0, L * L - c.squaredDistance(a))
    const radius = (0.5 * slack) / Math.sqrt(0.0016 + slack)
    return { a, c, moving, unreachable: now.strained.includes(k), L, center, guide, radius }
  })
  const hip = between(limbs[2].a, limbs[3].a)
  const neck = between(limbs[0].a, limbs[1].a)
  const head = xyz(now.head, Math.max(0.112, neck.z + 0.021))
  const target = now.tips.map((p, k) => xyz(p, limbs[k].c.z))
  return { limbs, hip, neck, head, target, twist: now.twist }
}
type Schematic = ReturnType<typeof anchors>
// A soft swept ellipsoid for the jersey and a sphere for the head. Penalize
// segments crossing them, while keeping measured contacts fixed.
function obstacle({ limbs, head, hip, neck }: Schematic) {
  const across = new Vec3().sub(limbs[1].a, limbs[0].a).normalize()
  const rise = new Vec3().sub(neck, hip)
  const height = rise.len()
  const back = new Vec3().cross(across, rise.normalize()).normalize()
  const side = new Vec3().cross(rise, back).normalize()
  return (q: Vec3, r: Vec3, t: number) => {
    const x = q.x + t * (r.x - q.x),
      y = q.y + t * (r.y - q.y),
      z = q.z + t * (r.z - q.z)
    const dx = x - hip.x,
      dy = y - hip.y,
      dz = z - hip.z
    const h = dx * rise.x + dy * rise.y + dz * rise.z
    const near = Math.max(0, 0.096 - Math.hypot(x - head.x, y - head.y, z - head.z))
    if (h < -0.04 || h > height + 0.04) return near * near
    const w = dx * side.x + dy * side.y + dz * side.z
    const d = dx * back.x + dy * back.y + dz * back.z
    const rx = 0.1 + 0.035 * smooth(h / height)
    const end = Math.max(0, -h, h - height)
    const overlap = Math.max(0, rx - Math.hypot(w, d * 1.54, end * 2.7))
    return overlap * overlap + near * near
  }
}
type Sample = { point: Vec3; cost: number; parent?: Sample }
const resolution = 16
type Track = { paths: number[][][]; planes: number[][] }
const tracks = new WeakMap<Clip, Track>()
// Tight reaches sharply reduce the available depth. Look both ways in
// time and move the torso in first, instead of snapping it as the arm locks.
function depth(s: Schematic[], k: number) {
  const z = s.map((frame) => frame.limbs[k].a.z)
  for (let i = 1; i < z.length; i++) z[i] = Math.min(z[i], z[i - 1] + 0.04)
  for (let i = z.length - 2; i >= 0; i--) z[i] = Math.min(z[i], z[i + 1] + 0.04)
  return z.map((v, j) => v * 0.5 + 0.25 * ((z[j - 1] ?? v) + (z[j + 1] ?? v)))
}
const directions = Array.from({ length: 24 }, (_, i) => [
  Math.cos((i * Math.PI) / 12),
  Math.sin((i * Math.PI) / 12),
])
// A local projection of a single bend preference can flip sides when a hand
// crosses its shoulder. Solve for the lowest travel along all feasible bend
// circles once per clip. Seeking and playing in reverse use the same path.
function swivelPath(sequence: (Schematic & { obstacle: ReturnType<typeof obstacle> })[], k: number) {
  const hand = k < 2,
    side = k % 2 ? 1 : -1
  let previous: Sample[] = []
  for (const frame of sequence) {
    const { a, c, center, guide, radius } = frame.limbs[k]
    const d = c.clone().sub(a).normalize()
    if (d.len() < 0.01) d.set(0, 1, 0)
    const u = new Vec3()
      .cross(d, Math.abs(d.z) > 0.84 ? new Vec3(0, 1, 0) : new Vec3(0, 0, 1))
      .normalize()
    const v = new Vec3().cross(d, u)
    const row: Sample[] = []
    for (const [cos, sin] of directions) {
      const p = center
        .clone()
        .add(u.clone().scale(radius * cos))
        .add(v.clone().scale(radius * sin))
      if (p.z < 0.029) continue
      const outside = (p.x - a.x) * side
      const distance = p.distance(frame.head)
      const collision = hand
        ? frame.obstacle(a, p, 0.37) +
          frame.obstacle(a, p, 0.72) +
          frame.obstacle(a, p, 1) +
          frame.obstacle(p, c, 0.3) +
          frame.obstacle(p, c, 0.58) +
          frame.obstacle(p, c, 0.83)
        : frame.obstacle(a, p, 0.68) + frame.obstacle(a, p, 1) + frame.obstacle(p, c, 0.44)
      const natural =
        p.squaredDistance(guide) +
        collision * 25 +
        (hand ? 0.2 : 0.45) * Math.max(0, -outside) ** 2 +
        (hand ? 5 : 3) * Math.max(0, 0.115 - distance) ** 2
      let best = previous.length ? Infinity : 0,
        parent
      for (const node of previous) {
        const cost = node.cost + node.point.squaredDistance(p) * 38
        if (cost < best) {
          best = cost
          parent = node
        }
      }
      row.push({ point: p, cost: best + natural, parent })
      if (radius < 1e-5) break
    }
    previous = row
  }
  let tail: Sample | undefined = previous.reduce((a, b) => (a.cost < b.cost ? a : b))
  let path: Vec3[] = []
  while (tail) {
    path.push(tail.point)
    tail = tail.parent
  }
  path.reverse()
  // Smooth the discrete angular resolution before interpolating. Blending
  // bend locations is safe: planted hands and feet are never filtered.
  for (let n = 0; n < 4; n++) {
    path = path.map((v, i) => v.clone().lerp(between(path[i - 1] ?? v, path[i + 1] ?? v), 0.56))
  }
  return path
}
function cubic(t: number, values: number[]) {
  const a = Math.floor(t),
    s = t - a
  const p0 = values[a - 1] ?? values[a],
    p1 = values[a],
    p2 = values[a + 1] ?? p1,
    p3 = values[a + 2] ?? p2
  return p1 + 0.5 * s * (p2 - p0 + s * (2 * p0 - 5 * p1 + 4 * p2 - p3 + s * (3 * (p1 - p2) + p3 - p0)))
}
function channels(path: Vec3[]) {
  return [0, 1, 2].map((k) => path.map((v) => v[k]))
}
function bendAt(path: number[][], t: number) {
  return new Vec3(cubic(t, path[0]), cubic(t, path[1]), cubic(t, path[2]))
}
export function lift(wall: Wall, clip: Clip, time: number) {
  let track = tracks.get(clip)
  if (!track) {
    const sequence = Array.from({ length: clip.moves.length * resolution + 1 }, (_, j) =>
      anchors(wall, clip, j / resolution),
    )
    const planes = [0, 1, 2, 3].map((k) => depth(sequence, k))
    const next = sequence.map((_, j) => {
      const pose = anchors(
        wall,
        clip,
        j / resolution,
        planes.map((p) => p[j]),
      )
      return { ...pose, obstacle: obstacle(pose) }
    })
    track = { planes, paths: [0, 1, 2, 3].map((k) => channels(swivelPath(next, k))) }
    tracks.set(clip, track)
  }
  const t = clamp(time, 0, clip.moves.length)
  const frame = anchors(
    wall,
    clip,
    t,
    track.planes.map((p) => cubic(t * resolution, p)),
  )
  const limbs = frame.limbs.map(({ a, c, moving, unreachable, L }, k) => {
    const b = bendAt(track.paths[k], t * resolution)
    // Restore the two segment lengths without reintroducing a singular
    // orientation close to the wall or near extension.
    for (let j = 0; j < 4; j++) {
      const upper = b.clone().sub(a),
        lower = b.clone().sub(c)
      const tension = (delta: Vec3) => delta.scale(0.46 * ((L * 0.5) / Math.max(0.001, delta.len()) - 1))
      b.add(tension(upper)).add(tension(lower))
      b.z = Math.max(0.028, b.z)
    }
    return { a, b, c, moving, unreachable }
  })
  return { ...frame, limbs }
}

export type Rig = ReturnType<typeof lift>
export type View3 = {
  eye: Vec3
  center: Vec3
  right: Vec3
  up: Vec3
  scale: number
  w: number
  h: number
}
const rad = Math.PI / 180

// Orthographic projection keeps a planted contact on its hold at any yaw.
// Derive the camera from the current solution so seeking is reversible.
export function orbitFrame(
  clip: Clip,
  rig: Rig,
  w: number,
  h: number,
  yaw: number,
  pitch: number,
  zoom: number,
): View3 {
  const y = yaw * rad,
    p = pitch * rad
  const right = new Vec3(Math.cos(y), 0, -Math.sin(y))
  const eye = new Vec3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p))
  const up = new Vec3().cross(eye, right).normalize()
  const points = [rig.head, rig.hip, ...rig.limbs.flatMap((l) => [l.a, l.b, l.c])]
  const axis = (dir: Vec3) => {
    const values = points.map((a) => dir.dot(a))
    return Math.max(...values) + Math.min(...values)
  }
  // Keep a constant lens through every hand-off. Use a small share of the
  // body centre as an anchor when a hand travels across the full span.
  const center = between(rig.hip, rig.neck, 0.28)
  for (const dir of [right, up])
    center.add(dir.clone().scale((axis(dir) * 0.5 - dir.dot(center)) * 0.78))
  const scale =
    Math.min(h / 1.54, w / (Math.max(1.05, (2 * clip.body.arm) / clip.body.height + 0.21) + 0.2)) * zoom
  return { eye, center, right, up, scale, w, h }
}
export function cameraPoint(view: View3, p: Vec3) {
  const r = new Vec3().sub(p, view.center)
  return { x: view.w / 2 + view.scale * r.dot(view.right), y: view.h / 2 - view.scale * r.dot(view.up) }
}
