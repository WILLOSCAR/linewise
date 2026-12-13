import { Vec3 } from 'ogl'
import { clamp, selected } from './model.ts'
import type { XY, Wall, Line } from './model.ts'
import { orbitRenderer } from './orbitRenderer.ts'
import { cameraPoint, lift, orbitFrame, spatialPoint, gripZ } from './space.ts'
import type { View3, Rig } from './space.ts'
import type { Clip } from './motion.ts'
import { accent, tone } from './draw.ts'
import { reducedMotion } from './effects.ts'

export type Lens = { yaw: number; pitch: number; zoom: number; paper: boolean; sweep: boolean }
export const initialLens = (): Lens => ({ yaw: 32, pitch: 9, zoom: 1, paper: false, sweep: false })
export const yawAt = (lens: Lens, position: number, clip: Clip) => {
  const phase = position / (clip.moves.length || 1)
  return lens.sweep ? 48 * Math.sin(phase * Math.PI * 2 - 0.36) : lens.yaw
}
type Context = CanvasRenderingContext2D
function trace(c: Context, pts: XY[], color: string, size: number, dash: number[] = []) {
  c.beginPath()
  for (const p of pts) c.lineTo(p.x, p.y)
  c.setLineDash(dash)
  c.lineWidth = size
  c.strokeStyle = color
  c.stroke()
  c.setLineDash([])
}
function circle(c: Context, p: XY, r: number, color: string) {
  c.beginPath()
  c.arc(p.x, p.y, r, 0, Math.PI * 2)
  c.fillStyle = color
  c.fill()
}

// When WebGL is unavailable the projection, time and body still work.
// Only materials and contact shading switch to a simpler wire rendering.
function wire(
  c: Context,
  v: View3,
  p: Rig,
  image: HTMLImageElement,
  wall: Wall,
  line: Line,
  clip: Clip,
  active: number,
  paper: boolean,
) {
  const at = (world: Vec3) => cameraPoint(v, world)
  const wallPoint = (p: XY) => at(spatialPoint(wall, clip, p, 0))
  c.fillStyle = '#101719'
  c.fillRect(0, 0, v.w, v.h)
  const o = wallPoint({ x: 0, y: 0 })
  c.save()
  c.transform(
    (v.right.x * v.scale) / clip.body.height,
    (v.up.x * -v.scale) / clip.body.height,
    0,
    (v.up.y * v.scale) / clip.body.height,
    o.x,
    o.y,
  )
  if (!paper) {
    c.globalAlpha = 0.39
    c.drawImage(image, 0, 0, wall.width, wall.height)
    c.globalAlpha = 1
  }
  const gap = clip.body.height / 6
  for (let i = 0; i < wall.width; i += gap)
    trace(
      c,
      [
        { x: i, y: 0 },
        { x: i, y: wall.height },
      ],
      '#bceef215',
      1.4,
    )
  for (let i = 0; i < wall.height; i += gap)
    trace(
      c,
      [
        { x: 0, y: i },
        { x: wall.width, y: i },
      ],
      '#bceef215',
      1.4,
    )
  for (const point of selected(wall, line)) {
    c.beginPath()
    if (point.poly.length) for (const q of point.poly) c.lineTo(q.x, q.y)
    else c.arc(point.x, point.y, point.radius, 0, Math.PI * 2)
    c.fillStyle = tone(line)
    c.fill()
  }
  c.restore()
  const chains = [
    [p.limbs[0].a, p.limbs[1].a],
    [p.limbs[2].a, p.limbs[3].a],
    [p.head, p.neck, p.hip],
    ...p.limbs.map((l) => [l.a, l.b, l.c]),
  ].sort((a, b) => v.eye.dot(a[0]) - v.eye.dot(b[0]))
  for (const chain of chains) {
    const coords = chain.map(at),
      e = chain.at(-1)
    const color = e === p.limbs[active]?.c ? accent : '#f2f4f5'
    trace(c, coords, '#131415', v.scale * 0.04)
    trace(c, coords, color, v.scale * 0.024)
    for (const joint of coords) circle(c, joint, v.scale * 0.017, color)
  }
  circle(c, at(p.head), v.scale * 0.057, '#f7faf4')
  circle(c, at(p.hip), v.scale * 0.025, accent)
}
function overlays(
  c: Context,
  view: View3,
  p: Rig,
  wall: Wall,
  line: Line,
  clip: Clip,
  position: number,
  paths: Map<number, Rig[]>,
) {
  const step = Math.ceil(position),
    m = clip.moves[step - 1],
    at = (pt: Vec3) => cameraPoint(view, pt)
  for (const [i, limb] of p.limbs.entries()) {
    if (limb.unreachable) trace(c, [at(limb.c), at(p.target[i])], '#ff8b53', 2.5, [4, 4])
  }
  if (!m || clip.frames[step - 1].contacts[m.limb] === m.to) return
  const u = position - step + 1,
    phase = clamp((u - 0.16) / 0.72)
  if (!paths.has(step))
    paths.set(
      step,
      Array.from({ length: 23 }, (_, j) => lift(wall, clip, step - 1 + j / 22)),
    )
  const trail = paths.get(step)!
  const arc = trail.map((r) => at(r.limbs[m.limb].c))
  const active = arc.slice(0, Math.max(1, Math.round(22 * u) + 1))
  trace(c, arc, '#0b100fb0', 3.2, [1, 5])
  trace(c, arc, '#f3f6f1d6', 1.5, [1, 5])
  if (phase > 0 && phase < 1) {
    trace(c, active, '#0a10159c', 4)
    trace(c, active, accent, 1.8)
  }
  const goal = wall.holds.find((h) => h.id === m.to)
  if (!goal || !line.ids.includes(goal.id)) return
  const center = spatialPoint(wall, clip, goal, gripZ)
  const ring = Math.max((goal.radius / clip.body.height) * 1.43, 18 / view.scale)
  const time = reducedMotion() ? 0 : Math.sin(phase * Math.PI)
  const radius = ring + 0.009 * time
  const dots = Array.from({ length: 53 }, (_, i) => {
    const angle = (2 * Math.PI * i) / 52
    return at(
      new Vec3(center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius, center.z),
    )
  })
  trace(c, dots, '#0b1014d6', 4.2)
  trace(c, dots, '#f5ffdcee', 1.6)
  trace(c, dots.slice(0, Math.round(phase * 52) + 1), accent, 2.5)
  const tip = at(p.limbs[m.limb].c)
  if (time > 0) {
    circle(c, tip, 7 + time * 2, '#c5fb5e3a')
    circle(c, tip, 2.4, '#fbfff1')
  }
}

// Compose the exact same camera and pose for the live study, PNG and movie.
export function makeOrbit(wall: Wall, line: Line, clip: Clip, image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  let scene: ReturnType<typeof orbitRenderer>
  const paths = new Map<number, Rig[]>()
  const drop = () => {
    const old = scene
    scene = undefined
    old?.dispose()
  }
  try {
    scene = orbitRenderer(canvas, image, wall, line, clip)
  } catch {
    drop()
  }
  canvas.addEventListener('webglcontextlost', drop, { once: true })
  return {
    get simple() {
      return !scene
    },
    dispose: () => {
      canvas.removeEventListener('webglcontextlost', drop)
      drop()
      paths.clear()
    },
    paint(c: Context, w: number, h: number, position: number, lens: Lens) {
      const p = lift(wall, clip, position)
      const view = orbitFrame(clip, p, w, h, yawAt(lens, position, clip), lens.pitch, lens.zoom)
      const step = Math.ceil(position),
        active = clip.moves[step - 1]?.limb ?? -1
      c.save()
      c.lineJoin = 'round'
      c.lineCap = 'round'
      if (scene) {
        try {
          scene.draw(view, p, active, lens.paper)
          c.drawImage(canvas, 0, 0, w, h)
        } catch {
          drop()
        }
      }
      if (!scene) wire(c, view, p, image, wall, line, clip, active, lens.paper)
      overlays(c, view, p, wall, line, clip, position, paths)
      c.restore()
      return p.limbs.some((l) => l.unreachable)
    },
  }
}
export type Orbit = ReturnType<typeof makeOrbit>
