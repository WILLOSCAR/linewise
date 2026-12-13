import { clamp, dist, lerp, selected, colors } from './model.ts'
import type { XY, Hold, Line, Wall } from './model.ts'
import { poseAt, pathPoint } from './motion.ts'
import { athlete, ice, lime } from './athlete.ts'
import { labelSlot, traceOrder, retainedContact } from './read.ts'
import type { Obstacle } from './read.ts'
import type { Comparison, Display } from './compare.ts'
import { Sightlines, compose, protectJoints, type Controls } from './sightlines.ts'
import type { Clip, Pose } from './motion.ts'

export type View = { scale: number; x: number; y: number }
export type Layers = {
  person: boolean
  path: boolean
  center: boolean
  ghost: boolean
  next?: boolean
  numbers?: boolean
  follow?: boolean
  spotlight?: boolean
  wire?: boolean
  others?: boolean
  isolate: boolean
}
export const projected = (p: XY, v: View) => ({ x: p.x * v.scale + v.x, y: p.y * v.scale + v.y })
export const unproject = (p: XY, v: View) => ({ x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale })
export const accent = lime
export const tone = (line: Line) => (line.color === '黑' ? '#d9d9e1' : colors[line.color])
const tau = 2 * Math.PI
const ink = '#111415'
type Ctx = CanvasRenderingContext2D

export function frameView(
  wall: Wall,
  line: Line,
  width: number,
  height: number,
  whole = false,
  clip?: Clip,
  pair?: Comparison,
  controls?: Controls,
): View {
  const points = selected(wall, line)
  const fit = Math.min(width / wall.width, height / wall.height)
  if (whole || points.length < 2)
    return { scale: fit, x: (width - wall.width * fit) / 2, y: (height - wall.height * fit) / 2 }
  let left = wall.width,
    right = 0,
    top = wall.height,
    bottom = 0
  for (const p of points) {
    left = Math.min(left, p.x - p.radius)
    right = Math.max(right, p.x + p.radius)
    top = Math.min(top, p.y - p.radius)
    bottom = Math.max(bottom, p.y + p.radius)
    // Bounding boxes include irregular shapes, even when the centroid
    // is far from the edge of a crescent-shaped hold.
    for (const q of p.poly ?? []) {
      left = Math.min(left, q.x)
      right = Math.max(right, q.x)
      top = Math.min(top, q.y)
      bottom = Math.max(bottom, q.y)
    }
  }
  const cover = Math.max(width / wall.width, height / wall.height)
  const scale = Math.max(
    0.0001,
    Math.min(
      cover,
      Math.max(1, width - 24) / Math.max(1, right - left),
      Math.max(1, height - 24) / Math.max(1, bottom - top),
    ),
  )
  function align(size: number, length: number, start: number, end: number) {
    const aim = (size - (start + end) * scale) / 2
    const gap = size - length * scale
    const centered = gap >= 0 ? gap / 2 : clamp(aim, gap, 0)
    return clamp(centered, 10 - start * scale, size - 10 - end * scale)
  }
  const normal = {
    scale,
    x: align(width, wall.width, left, right),
    y: align(height, wall.height, top, bottom),
  }
  if (!clip || width <= 24 || height <= 24) return normal
  const body = cameraPath(clip, pair)
  left = Math.min(left, body.left)
  right = Math.max(right, body.right)
  top = Math.min(top, body.top)
  bottom = Math.max(bottom, body.bottom)
  const safe = Math.min(scale, (width - 16) / (right - left), (height - 16) / (bottom - top))
  function adjust(size: number, origin: number, start: number, end: number) {
    const target = size / 2 - ((size / 2 - origin) * safe) / scale
    return clamp(target, 8 - start * safe, size - 8 - end * safe)
  }
  const balanced = {
    scale: safe,
    x: adjust(width, normal.x, left, right),
    y: adjust(height, normal.y, top, bottom),
  }
  if (!controls) return balanced
  const area = new Sightlines(height)
  area.contain(
    balanced.x + left * safe,
    balanced.x + right * safe,
    balanced.y + top * safe,
    balanced.y + bottom * safe,
  )
  for (const sample of body.timeline) {
    for (const points of sample.joints) protectJoints(area, balanced, points, clip.body.height)
  }
  for (const point of points)
    area.protect(
      balanced.x + point.x * safe,
      balanced.y + point.y * safe,
      Math.max(3, point.radius * safe * 0.51),
    )
  return compose(balanced, area.solve(width, height, controls, !!pair))
}

// The first foothold can be far below the start, and a raised knee can
// leave the route horizontally. Work in wall space once per immutable clip.
// Keep the normal route framing whenever all the limbs already fit in it.
type Envelope = { left: number; right: number; top: number; bottom: number }
type Path = Envelope & {
  timeline: { t: number; joints: XY[][] }[]
  correction?: { base: View; controls: Controls; width: number; height: number; v: View }
  points: XY[]
  spanX: number
  spanY: number
}
const cameraPaths = new WeakMap<Clip | Comparison, Path>()
function cameraTarget(points: XY[], time: number) {
  const t = clamp(time, 0, points.length - 1),
    i = Math.floor(t),
    u = t - i
  return lerp(points[i], points[i + 1] ?? points[i], u * u * (3 - 2 * u))
}
function cameraPath(clip: Clip, pair?: Comparison) {
  const key = pair ?? clip
  const cached = cameraPaths.get(key)
  if (cached) return cached
  const h = clip.body.height
  const limits = (t: number) => {
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity
    const extend = (point: XY, radius: number) => {
      left = Math.min(left, point.x - radius)
      right = Math.max(right, point.x + radius)
      top = Math.min(top, point.y - radius)
      bottom = Math.max(bottom, point.y + radius)
    }
    const joints: XY[][] = []
    const include = (pose: Pose) => {
      joints.push([pose.head, pose.pelvis, ...pose.ends, ...pose.bend, ...pose.roots])
      extend(pose.head, h * 0.065)
      extend(pose.pelvis, h * 0.065)
      for (let k = 0; k < 4; k++) {
        extend(pose.roots[k], h * 0.041)
        extend(pose.bend[k], h * 0.04)
        extend(pose.ends[k], h * (k < 2 ? 0.028 : 0.055))
      }
    }
    include(poseAt(clip, t))
    if (pair) include(poseAt(pair.clip, pair.sync(t)))
    return { left, right, top, bottom, joints }
  }
  const frames = clip.frames.map((_, i) => limits(i))
  const points = frames.map((b) => ({
    x: (b.left + b.right) / 2,
    y: (b.top + b.bottom) / 2 - h * 0.025,
  }))
  const path: Path = {
    timeline: [],
    left: Infinity,
    right: -Infinity,
    top: Infinity,
    bottom: -Infinity,
    points,
    spanX: h * 1.25,
    spanY: h * 1.44,
  }
  // Measure the motion relative to the easing curve of the camera too.
  // This keeps the scale constant on playback and makes scrubbing reversible.
  const divisions = 10
  for (let j = 0; j <= clip.moves.length * divisions; j++) {
    const t = j / divisions,
      b = frames[t] ?? limits(t)
    path.timeline.push({ t, joints: b.joints })
    const focus = cameraTarget(points, t)
    path.left = Math.min(path.left, b.left)
    path.right = Math.max(path.right, b.right)
    path.top = Math.min(path.top, b.top)
    path.bottom = Math.max(path.bottom, b.bottom)
    path.spanX = Math.max(path.spanX, 2 * Math.max(focus.x - b.left, b.right - focus.x) + h * 0.2)
    path.spanY = Math.max(path.spanY, 2 * Math.max(focus.y - b.top, b.bottom - focus.y) + h * 0.24)
  }
  cameraPaths.set(key, path)
  return path
}
// Keep START and TOP outside the swept body, even when a knee folds
// across the waist. Sample in wall space and reuse a coarse union of discs
// throughout the move, so labels stay put and playback only projects it.
const occupied = new WeakMap<Path, Obstacle[]>()
function silhouette(clip: Clip, pair?: Comparison) {
  const path = cameraPath(clip, pair)
  const cached = occupied.get(path)
  if (cached) return cached
  const h = clip.body.height,
    cell = h * 0.062
  const cells = new Map<string, Obstacle>()
  function keep(p: XY, r: number) {
    const key = Math.round(p.x / cell) + ',' + Math.round(p.y / cell)
    const found = cells.get(key)
    if (!found || found.r < r) cells.set(key, { x: p.x, y: p.y, r })
  }
  for (const { t, joints } of path.timeline) {
    if (!Number.isInteger(t * 2)) continue
    for (const points of joints) {
      const [head, hip] = points
      keep(head, h * 0.067)
      keep(hip, h * 0.078)
      keep(lerp(head, hip, 0.52), h * 0.108)
      for (let k = 0; k < 4; k++) {
        const tip = points[2 + k],
          bend = points[6 + k],
          root = points[10 + k]
        keep(tip, h * 0.038)
        keep(bend, h * 0.049)
        keep(root, h * 0.055)
        keep(lerp(root, bend, 0.5), h * 0.055)
        keep(lerp(bend, tip, 0.5), h * 0.05)
      }
    }
  }
  const shape = [...cells.values()]
  occupied.set(path, shape)
  return shape
}
export function followView(
  wall: Wall,
  clip: Clip,
  time: number,
  width: number,
  height: number,
  base: View,
  pair?: Comparison,
  controls?: Controls,
): View {
  const path = cameraPath(clip, pair)
  const scale = Math.max(base.scale, Math.min(width / path.spanX, height / path.spanY, base.scale * 3))
  const at = (time: number) => {
    const target = cameraTarget(path.points, time)
    const align = (size: number, image: number, focus: number, start: number, end: number) => {
      const min = Math.min(0, start * scale - 4)
      const max = Math.max(image * scale, end * scale + 4)
      return max - min < size
        ? clamp((size - image * scale) / 2, -min, size - max)
        : clamp(size / 2 - focus * scale, size - max, -min)
    }
    return {
      x: align(width, wall.width, target.x, path.left, path.right),
      y: align(height, wall.height, target.y, path.top, path.bottom),
      scale,
    }
  }
  if (!controls) return at(time)
  const prev = path.correction
  if (
    !prev ||
    prev.base !== base ||
    prev.width !== width ||
    prev.height !== height ||
    prev.controls !== controls
  ) {
    const area = new Sightlines(height)
    for (const sample of path.timeline) {
      const v = at(sample.t)
      for (const points of sample.joints) protectJoints(area, v, points, clip.body.height)
    }
    path.correction = { base, controls, width, height, v: area.solve(width, height, controls, !!pair) }
  }
  return compose(at(time), path.correction!.v)
}

// The light leads the moving contact but returns to the torso as it lands.
// Endpoints stay identical on the two sides of a limb change, including scrub.
export function focusAt(clip: Clip, time: number) {
  const pose = poseAt(clip, time),
    i = Math.floor(time),
    k = clip.moves[i]?.limb
  const center = lerp(pose.pelvis, pose.neck, 0.4)
  if (k == null || clip.frames[i].contacts[k] === clip.moves[i].to) return center
  const lead = lerp(pose.ends[k], clip.frames[i + 1].tips[k], 0.23)
  return lerp(center, lead, 0.38 * Math.sin(Math.PI * (time - i)) ** 2)
}

function linePath(c: Ctx, p: XY[]) {
  c.beginPath()
  for (const pt of p) c.lineTo(pt.x, pt.y)
}
function stroke(c: Ctx, style: string, w: number) {
  c.strokeStyle = style
  c.lineWidth = w
  c.stroke()
}
function dot(c: Ctx, p: XY, r: number, fill: string, border?: string, size = 1) {
  c.beginPath()
  c.arc(p.x, p.y, r, 0, tau)
  c.fillStyle = fill
  c.fill()
  if (border) stroke(c, border, size)
}
function outline(c: Ctx, p: Hold, v: View, append = false) {
  if (!append) c.beginPath()
  if (!p.poly.length) {
    c.moveTo((p.x + p.radius) * v.scale + v.x, p.y * v.scale + v.y)
    c.arc(p.x * v.scale + v.x, p.y * v.scale + v.y, p.radius * v.scale, 0, tau)
  } else {
    const pts = p.poly.map((q) => projected(q, v))
    const first = lerp(pts[0], pts.at(-1)!, 0.5)
    c.moveTo(first.x, first.y)
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i],
        b = lerp(a, pts[(i + 1) % pts.length], 0.5)
      c.quadraticCurveTo(a.x, a.y, b.x, b.y)
    }
    c.closePath()
  }
}

function label(
  c: Ctx,
  h: Hold,
  word: string,
  v: View,
  color: string,
  w: number,
  height: number,
  avoid: Obstacle[],
  anchor?: View,
) {
  const center = projected(h, v)
  if (!anchor && (center.x < 0 || center.x > w || center.y < 0 || center.y > height)) return
  // Follow shots translate the wall at constant scale. Choose the label
  // once in its key pose's coordinates. Re-evaluating the best side at
  // every pixel of pan caused tags to jump across the wall.
  const dx = anchor ? v.x - anchor.x : 0,
    dy = anchor ? v.y - anchor.y : 0
  const at = anchor ? projected(h, anchor) : center
  const endpoint = word === 'START' || word === 'TOP'
  const right = word === 'TOP' ? at.x < w * 0.72 : at.x < w * 0.28
  // In the compact note and small-phone views, use the same S/T legend as
  // the interactive wall map, leaving room for the current hand or foot.
  if (endpoint && (height < 285 || w < 330)) word = word[0]
  const bw = word.length === 1 ? 18 : word === 'START' ? 54 : word === 'TOP' ? 38 : 35,
    bh = word.length === 1 ? 18 : word.startsWith('#') ? 20 : 21
  const margin =
    word.length === 1 ? Math.max(13, h.radius * v.scale + 8) : Math.max(26, h.radius * v.scale + 14)
  const shifted = anchor ? avoid.map((o) => (o.tool ? o : { ...o, x: o.x - dx, y: o.y - dy })) : avoid
  const box = labelSlot(at, bw, bh, { width: w, height }, shifted, right ? 1 : -1, margin)
  const x = box.x + dx,
    y = box.y + dy
  const target = { x: clamp(center.x, x + 4, x + bw - 4), y: y + bh / 2 }
  const gap = dist(target, center)
  if (gap < 10) return
  const slot = { x: x + bw / 2, y: y + bh / 2, r: bw / 2 + 2 }
  avoid.push(slot)
  c.save()
  if (anchor) {
    let margin = Math.min(
      x,
      y,
      w - x - bw,
      height - y - bh,
      center.x,
      center.y,
      w - center.x,
      height - center.y,
    )
    for (const q of avoid) {
      if (!q.tool) continue
      const d = Math.hypot(Math.max(0, x - q.x, q.x - x - bw), Math.max(0, y - q.y, q.y - y - bh))
      margin = Math.min(margin, d - q.r + 10)
    }
    if (margin <= 0) {
      c.restore()
      return slot
    }
    c.globalAlpha *= clamp(margin / 9)
  }
  const origin = lerp(center, target, clamp((h.radius * v.scale + 4) / gap, 0.2, 0.84))
  linePath(c, [origin, target])
  stroke(c, ink + 'a8', 3)
  stroke(c, color, 1.35)
  dot(c, origin, 2.1, color, ink + '80')
  c.beginPath()
  c.roundRect(x, y, bw, bh, 6)
  c.fillStyle = word.startsWith('#') ? '#0e1316f2' : color
  c.fill()
  stroke(c, word.startsWith('#') ? color : '#0d141965', 1)
  c.fillStyle = word.startsWith('#') ? color : ink
  c.font = '800 11px Arial'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(word, x + bw / 2, y + bh / 2 + 0.7)
  c.restore()
  return slot
}

// Draw the already-traversed path solid, and the proposed continuation
// dotted. Every segment terminates at a real hold. Never smooth through a turn.
function routeStroke(
  c: Ctx,
  points: XY[],
  color: string,
  progress: number,
  visited: number,
  secondary = false,
) {
  const n = points.length - 1
  if (n <= 0) return
  c.save()
  for (let i = 0; i < n; i++) {
    const t = clamp(progress * n - i)
    if (t <= 0) break
    const a = points[i],
      b = points[i + 1]
    const dy = (b.y - a.y) * 0.3
    const c1 = { x: a.x, y: a.y + dy },
      c2 = { x: b.x, y: b.y - dy }
    const p = lerp(a, c1, t),
      q = lerp(c1, c2, t),
      r = lerp(c2, b, t)
    const u = lerp(p, q, t),
      end = lerp(u, lerp(q, r, t), t)
    c.beginPath()
    c.moveTo(a.x, a.y)
    c.bezierCurveTo(p.x, p.y, u.x, u.y, end.x, end.y)
    c.setLineDash(secondary ? [2, 5] : i < visited || progress < 1 ? [] : [4, 6])
    stroke(c, '#0811178a', secondary ? 3 : 4.2)
    stroke(c, color + (i < visited || progress < 1 ? 'ee' : 'bf'), secondary ? 1.7 : 1.95)
    if (t < 1) {
      c.shadowBlur = 15
      c.shadowColor = color
      dot(c, end, 4.6, '#fbffec', color, 2)
    }
  }
  c.restore()
}

function drawTarget(c: Ctx, p: XY, r: number, t: number, color: string, secondary = false) {
  c.save()
  dot(c, p, r, color + '17', color + '9a', 1.1)
  c.setLineDash([1, 4.8])
  dot(c, p, r + 4, 'transparent', secondary ? ice : '#ffffffab', 1)
  c.setLineDash([])
  c.beginPath()
  c.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + tau * Math.max(0.045, t))
  stroke(c, '#0a10155c', 4.8)
  stroke(c, color, 2.5)
  if (t > 0 && t < 1)
    dot(c, { x: p.x + Math.sin(t * tau) * r, y: p.y - Math.cos(t * tau) * r }, 2.8, 'white', color)
  c.restore()
}
// Reuse planted history when the playhead moves by one display tick. Sample
// in wall space so zoom, reverse scrubbing and export agree on the trajectory.
const tracks = new WeakMap<Clip, Map<number, XY>>()
function trail(c: Ctx, clip: Clip, t: number, v: View, color: string) {
  let history = tracks.get(clip)
  if (!history) {
    history = new Map()
    tracks.set(clip, history)
  }
  const points: XY[] = []
  for (let k = Math.max(0, Math.ceil(t * 16 - 32)); k < t * 16; k++) {
    let p = history.get(k)
    if (!p) {
      p = poseAt(clip, k / 16).pelvis
      history.set(k, p)
    }
    points.push(projected(p, v))
  }
  points.push(projected(poseAt(clip, t).pelvis, v))
  const first = points[0],
    last = points.at(-1)!
  if (dist(first, last) > 0.5) {
    const grad = c.createLinearGradient(first.x, first.y, last.x, last.y)
    grad.addColorStop(0, color + '15')
    grad.addColorStop(1, color)
    linePath(c, points)
    stroke(c, '#08121564', 4.5)
    c.lineWidth = 2.3
    c.strokeStyle = grad
    c.stroke()
  }
  dot(c, last, 9, color + '55', color, 1.5)
  dot(c, last, 4.2, color, ink, 1.65)
}

const lengths = new WeakMap<Hold, number>()
function contour(h: Hold) {
  let length = lengths.get(h)
  if (!length) {
    length = h.poly.length
      ? h.poly.reduce((value, p, i) => value + dist(p, h.poly[(i + 1) % h.poly.length]), 0)
      : tau * h.radius
    lengths.set(h, length)
  }
  return length
}

export type Scene = {
  wall: Wall
  line: Line
  image: HTMLImageElement
  clip?: Clip
  position: number
  layers: Layers
  preview?: Pose
  suggestions?: Hold[]
  original: boolean
  editing: boolean
  focus?: number
  adjusting?: number
  crop?: XY[]
  pulse: number
  reveal?: number
  overview?: boolean
  comparison?: Comparison
  display?: Display
  exporting?: boolean
  showRetained?: boolean
  follow?: { base: View; controls?: Controls }
}
export function draw(c: Ctx, width: number, height: number, v: View, s: Scene) {
  const { wall, line, image, clip, position, layers, editing, original } = s
  const color = tone(line),
    holds = selected(wall, line)
  c.clearRect(0, 0, width, height)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  const w = wall.width * v.scale,
    h = wall.height * v.scale
  c.drawImage(image, v.x, v.y, w, h)
  if (original || s.crop) return
  c.save()
  c.save()
  c.beginPath()
  c.rect(v.x, v.y, w, h)
  c.clip()
  const isolate = layers.isolate && !editing && !s.crop
  c.fillStyle = isolate ? '#070c10df' : editing ? '#0a0c1426' : s.overview ? '#080f142d' : '#060f1748'
  c.fillRect(0, 0, width, height)
  const shade = c.createLinearGradient(0, 0, 0, height)
  shade.addColorStop(0, '#07121781')
  shade.addColorStop(0.17, '#0000')
  shade.addColorStop(0.76, '#0000')
  shade.addColorStop(1, '#06090d87')
  c.fillStyle = shade
  c.fillRect(0, 0, width, height)

  if (
    clip &&
    !s.overview &&
    layers.spotlight &&
    !editing &&
    !s.preview &&
    !isolate &&
    s.adjusting == null
  ) {
    const pair = s.comparison
    let origin = focusAt(clip, position)
    if (pair && s.display !== 'a') {
      const alt = focusAt(pair.clip, pair.sync(position))
      origin = s.display === 'b' ? alt : lerp(origin, alt, 0.5)
    }
    const p = projected(origin, v)
    const radius = clamp(clip.body.height * v.scale * 0.89, 84, Math.max(width, height))
    const spot = c.createRadialGradient(p.x, p.y, radius * 0.17, p.x, p.y, radius)
    spot.addColorStop(0, '#f5ffdc08')
    spot.addColorStop(0.38, '#060b1014')
    spot.addColorStop(1, '#04091263')
    c.fillStyle = spot
    c.fillRect(0, 0, width, height)
  }
  // Clip the photo treatment only. A contact ring at the bottom of a
  // phone photo still needs its outer edge and complete label.
  c.restore()
  if (editing) {
    const suggestions = new Set(s.suggestions?.map((p) => p.id))
    for (const other of wall.holds) {
      if (line.ids.includes(other.id) || other.source === 'user') continue
      outline(c, other, v)
      if (suggestions.has(other.id)) {
        stroke(c, '#0b0e14ad', 4)
        c.setLineDash([5, 3])
        stroke(c, accent, 2)
        c.setLineDash([])
        c.fillStyle = accent + '38'
        c.fill()
      } else {
        stroke(c, '#0e111680', 2.4)
        stroke(c, '#f0f5ff77', 1.2)
      }
    }
  }
  const start = holds.find((p) => p.id === line.start),
    top = holds.find((p) => p.id === line.top)
  const focus = holds.find((p) => p.id === s.focus)
  const byId = new Map(holds.map((p) => [p.id, p]))
  const screen = (p: XY) => projected(p, v)
  const reveal = s.reveal ?? 1
  const compact = width < 620
  const alt = s.comparison
  const showB = alt && s.display !== 'a'
  const showA = !showB || s.display !== 'b'
  const altTime = alt?.sync(position) ?? 0
  const role = (p: Hold) => p === start || p === top || p.id === line.match
  const projection = (p: XY) =>
    start && top ? (p.x - start.x) * (top.x - start.x) + (p.y - start.y) * (top.y - start.y) : 0
  const ordered = holds.slice().sort((a, b) => projection(a) - projection(b))
  const others = layers.others && !editing && !layers.isolate
  if (others) {
    c.save()
    const otherIndex = new Map(wall.holds.map((h) => [h.id, h]))
    if (s.overview) c.globalAlpha *= 0.59
    for (const l of wall.lines) {
      if (l === line) continue
      const accent = tone(l)
      for (const id of l.ids) {
        if (byId.has(id)) continue
        const h = otherIndex.get(id)
        if (!h) continue
        outline(c, h, v)
        stroke(c, '#091013d0', 3.8)
        stroke(c, accent + 'dc', s.overview ? 1.4 : 1.8)
        c.fillStyle = accent + '2a'
        c.fill()
      }
    }
    c.restore()
  }
  if (layers.path && start && top) {
    function route(plan: Line['plan'], time: number, tint: string, b = false) {
      const track = plan && !editing ? traceOrder({ ...line, plan }) : []
      let visited = 0
      const pts = track.length
        ? track.map((id) => byId.get(id)!).filter(Boolean)
        : [
            start!,
            ...ordered.filter((h) => !role(h) && projection(h) > 0 && projection(h) < projection(top!)),
            top!,
          ]
      if (plan && track.length) {
        const passed = traceOrder({
          ...line,
          plan: { ...plan, moves: plan.moves.slice(0, Math.floor(time)) },
        })
        visited = passed.length - 1
      }
      routeStroke(c, pts.map(screen), tint, clamp((reveal - 0.06) / 0.88), visited, b)
    }
    if (showB) route(alt.plan, altTime, ice, true)
    if (showA) route(line.plan, position, color)
  }
  c.save()
  c.beginPath()
  for (const hold of holds) outline(c, hold, v, true)
  c.clip()
  c.globalAlpha *= clamp(reveal * 2.5)
  c.drawImage(image, v.x, v.y, w, h)
  c.restore()
  const obstacles: Obstacle[] = holds.map((p) => ({
    ...screen(p),
    r: p.radius * v.scale + 8,
    grip: true,
  }))
  if (!s.exporting) {
    const edge = compact ? 32 : 39
    const small = height < 285 || width < 330
    for (const i of [0, 1, 2, 3]) {
      if (!small || i < 3) {
        const r = small ? 23 : 29
        obstacles.push({ x: edge + i * 32, y: edge, r }, { x: width - edge - i * 32, y: edge, r })
      }
      obstacles.push({ x: width - edge, y: height - edge - i * 30, r: 28 })
      if (s.comparison) obstacles.push({ x: edge, y: height - edge - i * 32, r: 27 })
      else if (!small || i < 2) obstacles.push({ x: edge + i * 32, y: height - edge, r: 25 })
    }
  }
  for (let j = holds.length; j < obstacles.length; j++) obstacles[j].tool = true
  const anchor = (time: number) =>
    s.follow && clip
      ? followView(wall, clip, time, width, height, s.follow.base, s.comparison, s.follow.controls)
      : undefined
  const fixed = obstacles.slice()
  let targetTag: Obstacle | undefined
  for (const [i, hold] of ordered.entries()) {
    const enter = clamp((reveal - (0.65 * i) / ordered.length) * 3.45)
    if (enter <= 0) continue
    c.save()
    c.globalAlpha *= clamp(enter * 3)
    outline(c, hold, v)
    if (enter < 1) {
      const len = Math.max(1, contour(hold) * v.scale)
      c.setLineDash([enter * len, len * 2])
    }
    stroke(c, '#1014169d', 4.3)
    c.shadowColor = color + 'b0'
    c.shadowBlur = enter < 1 ? 18 : 8
    stroke(c, color, compact ? 1.9 : 2.25)
    c.shadowBlur = 0
    c.setLineDash([])
    c.fillStyle = color + (enter < 1 ? '65' : '21')
    c.fill()
    if (editing || layers.numbers || s.adjusting != null) {
      const a = screen(hold)
      dot(c, a, 9.4, hold === focus ? '#fff' : color, ink, 1)
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillStyle = ink
      c.font = 'bold 10.5px Arial'
      c.fillText(String(line.ids.indexOf(hold.id) + 1), a.x, a.y + 0.55)
    }
    c.restore()
  }
  if (reveal > 0.35) {
    c.save()
    c.globalAlpha *= clamp((reveal - 0.35) / 0.5)
    // The endpoint tags remain fixed during playback. Positioning them
    // against moving wrists each frame would make them jump across the wall.
    const endpoints = fixed.slice()
    if (clip && !editing && (layers.person || s.adjusting != null)) {
      for (const p of silhouette(clip, s.comparison)) {
        endpoints.push({
          x: p.x * v.scale + v.x,
          y: p.y * v.scale + v.y,
          r: clamp(p.r * v.scale, 4, 92),
        })
      }
    }
    // Reserve these positions before placing any move-specific number.
    const startSlot = start && label(c, start, 'START', v, color, width, height, endpoints, anchor(0))
    if (startSlot) fixed.push(startSlot)
    if (line.match != null) {
      const second = byId.get(line.match)
      if (second) {
        c.setLineDash([4, 3])
        dot(c, screen(second), Math.max(19, second.radius * v.scale + 6), 'transparent', color, 2)
        c.setLineDash([])
      }
    }
    const topSlot =
      top &&
      top !== start &&
      label(c, top, 'TOP', v, color, width, height, endpoints, anchor(clip?.moves.length ?? 0))
    if (topSlot) fixed.push(topSlot)
    c.restore()
  }
  if (clip && !editing && !s.crop && reveal > 0.38) {
    c.save()
    c.globalAlpha *= clamp((reveal - 0.38) / 0.52)
    const showPerson = layers.person || s.adjusting != null
    function figure(current: Clip, time: number, b: boolean) {
      const step = Math.ceil(time)
      const prev = Math.max(0, step - 1)
      const m = step ? current.moves[prev] : undefined,
        from = current.frames[prev],
        to = current.frames[prev + 1]
      const pose = (!b ? s.preview : undefined) ?? poseAt(current, time)
      const k = m?.limb ?? 0,
        hold = m ? byId.get(m.to) : undefined
      const shade = b ? ice : color
      const overlay = b && showA
      const moving = m && to && from.contacts[k] !== m.to
      if (moving) {
        const amount = clamp((time - prev - 0.16) / 0.72)
        if (layers.path) {
          const pts = Array.from({ length: 29 }, (_, i) =>
            screen(
              pathPoint(
                from.tips[k],
                to.tips[k],
                k,
                current.body.height,
                0.16 + (0.72 * i) / 28,
                current.arcScale[prev],
              ),
            ),
          )
          linePath(c, pts)
          stroke(c, '#0c12188a', 4)
          c.setLineDash([2, 4])
          stroke(c, b ? ice : '#ffffffe6', 1.65)
          c.setLineDash([])
          if (amount > 0) {
            linePath(c, pts.slice(0, Math.ceil(amount * 28) + 1))
            stroke(c, b ? ice : '#fffef3', 1.5)
          }
          if (time > prev && time < prev + 1) dot(c, pts[0], 3.5, ink, shade, 1.4)
        }
        if (hold && !s.preview) {
          const center = screen(hold)
          const radius = Math.max(compact ? 16 : 20, hold.radius * v.scale * 1.3 + 5) + s.pulse * 2
          drawTarget(c, center, radius + (overlay ? 3 : 0), time - prev, shade, b)
        }
      }
      if (showPerson) {
        if (!b && !showB) {
          if (layers.next && position < current.moves.length)
            athlete(c, poseAt(current, Math.floor(position) + 1), current, v, -1, color, 'ghost')
          if (layers.ghost && position > 0)
            athlete(c, poseAt(current, prev), current, v, -1, color, 'ghost')
        }
        athlete(
          c,
          pose,
          current,
          v,
          s.adjusting ?? (moving ? k : -1),
          shade,
          b ? (overlay ? 'compare' : 'solo') : layers.wire ? 'wire' : 'main',
          s.adjusting != null,
        )
        if (!b && s.adjusting != null) {
          for (const [i, tip] of pose.tips.entries()) {
            dot(
              c,
              screen(tip),
              i === s.adjusting ? 15 : 11,
              '#0e101529',
              i === s.adjusting ? accent : '#ffffffcf',
              1.8,
            )
          }
        }
        if (layers.center || s.adjusting != null) trail(c, current, time, v, b ? ice : accent)
      }
      if (
        moving &&
        hold &&
        !s.preview &&
        !role(hold) &&
        !layers.numbers &&
        s.adjusting == null &&
        !overlay &&
        !s.focus &&
        reveal > 0.88 &&
        (!showB || !showA)
      ) {
        // Keep the target tag on one side throughout a reach, determined
        // by the two planted poses rather than the instantaneous wrist.
        const stable = fixed.slice()
        let first = prev,
          last = step
        // A hand match may visit the same grip in two consecutive moves.
        while (first > 0 && current.moves[first - 1].to === hold.id) first--
        while (last < current.moves.length && current.moves[last].to === hold.id) last++
        for (let j = first; j <= last; j++) {
          const f = poseAt(current, j)
          for (const q of [f.head, f.neck, f.pelvis, ...f.bend, ...f.ends]) {
            stable.push({ ...screen(q), r: clamp(current.body.height * v.scale * 0.068, 11, 44) })
          }
        }
        targetTag = label(
          c,
          hold,
          '#' + (line.ids.indexOf(hold.id) + 1),
          v,
          shade,
          width,
          height,
          stable,
          anchor(b ? Math.floor(position) + 0.5 : (first + last) * 0.5),
        )
      }
    }
    if (showB) figure(alt.clip, altTime, true)
    if (showA) figure(clip, position, false)
    if (showA && showB) {
      // These rings identify the retained contact that differs even when
      // both climbers are currently moving the very same foot.
      const a = poseAt(clip, position),
        b = poseAt(alt.clip, altTime)
      let delta = 0,
        limb = -1
      for (let i = 0; i < 4; i++) {
        const d = dist(a.tips[i], b.tips[i])
        if (d > delta) {
          limb = i
          delta = d
        }
      }
      if (limb >= 0 && delta * v.scale > 26) {
        const drawPair = (tip: XY, key: string, cue: string) => {
          const p = screen(tip)
          const r = clamp(clip.body.height * v.scale * 0.057, 12, 21)
          dot(c, p, r, 'transparent', ink + 'b3', 4)
          dot(c, p, r, 'transparent', cue, 2)
          const tag = {
            x: clamp(p.x + (key === 'A' ? -1 : 1) * r * 0.88, 10, width - 10),
            y: clamp(p.y - r * 0.78, 10, height - 10),
          }
          if (p.x < -3 || p.y < -3 || p.x > width + 3 || p.y > height + 3) return
          dot(c, tag, 8.5, cue, ink, 1.2)
          c.fillStyle = ink
          c.textAlign = 'center'
          c.textBaseline = 'middle'
          c.font = 'bold 11px Arial'
          c.fillText(key, tag.x, tag.y + 0.3)
        }
        drawPair(a.tips[limb], 'A', accent)
        drawPair(b.tips[limb], 'B', ice)
      }
    }
    c.restore()
  }
  if (
    s.showRetained &&
    clip &&
    layers.person &&
    !s.comparison &&
    !focus &&
    s.adjusting == null &&
    reveal > 0.88
  ) {
    const point = retainedContact(clip, position)
    if (point) {
      const grip = byId.get(point.id)
      const pose = poseAt(clip, position)
      if (grip && !pose.strained.includes(point.limb)) {
        const tip = screen(pose.ends[point.limb])
        dot(c, tip, 14, '#6ceaff19', ink, 4)
        dot(c, tip, 14, 'transparent', ice, 2.35)
        if (!role(grip) && !layers.numbers && grip.id !== clip.moves[Math.ceil(position) - 1].to) {
          const stable = fixed.slice()
          if (targetTag) stable.push(targetTag)
          for (const p of [pose.head, ...pose.ends, pose.pelvis, ...pose.bend])
            stable.push({ ...screen(p), r: 16 })
          label(c, grip, '#' + (line.ids.indexOf(grip.id) + 1), v, ice, width, height, stable)
        }
      }
    }
  }
  if (focus) dot(c, screen(focus), Math.max(16, focus.radius * v.scale + 6), '#ffffff12', '#fff', 2)
  c.restore()
}
export function nearest(list: Hold[], point: XY, v: View) {
  let chosen: Hold | undefined,
    best = Infinity
  for (const p of list) {
    const d = dist(point, p) * v.scale
    if (d < Math.max(15, p.radius * v.scale * 1.34) && d < best) {
      best = d
      chosen = p
    }
  }
  return chosen
}

// A compact cutaway uses the same IK solution as the main canvas. Keep
// exactly one target and the active arc, without tiny duplicate route tags.
export function drawDetail(
  c: Ctx,
  w: number,
  h: number,
  v: View,
  photo: HTMLImageElement,
  clip: Clip,
  time: number,
  hold: Hold,
  tint: string,
) {
  const step = Math.ceil(time),
    i = step - 1,
    k = clip.moves[i].limb
  const u = time - i,
    pose = poseAt(clip, time),
    start = clip.frames[i],
    end = clip.frames[step]
  const origin = projected(start.tips[k], v),
    target = projected(hold, v)
  c.save()
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.fillStyle = '#121618'
  c.fillRect(0, 0, w, h)
  c.drawImage(photo, -v.x / v.scale, -v.y / v.scale, w / v.scale, h / v.scale, 0, 0, w, h)
  const wash = c.createRadialGradient(target.x, target.y, 0, target.x, target.y, Math.max(w, h) * 0.83)
  wash.addColorStop(0, '#050b1020')
  wash.addColorStop(0.4, '#060d1599')
  wash.addColorStop(1, '#071018d9')
  c.fillStyle = wash
  c.fillRect(0, 0, w, h)
  outline(c, hold, v)
  stroke(c, ink, 3.8)
  stroke(c, tint, 2)
  const arc = Array.from({ length: 27 }, (_, j) =>
    projected(
      pathPoint(
        start.tips[k],
        end.tips[k],
        k,
        clip.body.height,
        0.16 + (0.72 * j) / 26,
        clip.arcScale[i],
      ),
      v,
    ),
  )
  linePath(c, arc)
  stroke(c, '#071219a8', 3)
  c.setLineDash([2, 4])
  stroke(c, '#ffffffbf', 1.55)
  c.setLineDash([])
  const n = 1 + Math.ceil(clamp((u - 0.16) / 0.72) * 26)
  if (n > 1) {
    linePath(c, arc.slice(0, n))
    stroke(c, '#ffffffea', 1.7)
  }
  dot(c, origin, 3.5, ink, '#fff', 1.4)
  drawTarget(c, target, clamp(hold.radius * v.scale + 3, 11, 24), u, tint)
  athlete(c, pose, clip, v, k, tint)
  const hip = projected(pose.pelvis, v)
  if (dist(hip, projected(start.pelvis, v)) > 2) {
    linePath(c, [projected(start.pelvis, v), hip])
    stroke(c, ink, 3)
    stroke(c, lime, 1.7)
  }
  dot(c, hip, 4.3, lime, ink, 1.55)
  c.restore()
}
