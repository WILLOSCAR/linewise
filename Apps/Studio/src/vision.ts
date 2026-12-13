import { contains } from './retouch.ts'
import { dist, uid, clamp } from './model.ts'
import type { Color, Hold, Line, XY } from './model.ts'

export interface MaskInput {
  width: number
  height: number
  rgba: Uint8ClampedArray
  mask: Float32Array
}
export function classify(h: number, s: number, v: number): Color {
  if (s < 0.22 || s * v < 0.058) return v < 0.32 ? '黑' : v > 0.6 ? '白' : '灰'
  if (h < 12 || h >= 348) return '红'
  if (h < 39) return '橙'
  if (h < 73) return '黄'
  if (h < 165) return '绿'
  if (h < 192) return '青'
  if (h < 249) return '蓝'
  if (h < 288) return '紫'
  return '粉'
}

// Walls can be blue at a skylight and amber at floor level. Estimate the
// relative color cast using a sparse grid of nearby background pixels.
// Never use a colored panel or the holds themselves as a white card.
function wallTint(input: MaskInput, center?: XY) {
  const { width: w, height: h, mask, rgba } = input
  const reach = Math.max(9, Math.ceil(center ? Math.min(w, h) * 0.12 : Math.max(w, h) * 0.5))
  const step = Math.max(1, Math.floor(reach / (center ? 11 : 29)))
  const x = Math.round(center?.x ?? w / 2),
    y = Math.round(center?.y ?? h / 2)
  let red = 0,
    green = 0,
    blue = 0,
    samples = 0,
    background = 0
  for (let v = Math.max(0, y - reach); v <= Math.min(h - 1, y + reach); v += step) {
    for (let u = Math.max(0, x - reach); u <= Math.min(w - 1, x + reach); u += step) {
      const i = v * w + u
      if (mask[i] > 0.1 || mask[i + 2 * w * h] > 0.3) continue
      background++
      const r = rgba[4 * i],
        g = rgba[4 * i + 1],
        b = rgba[4 * i + 2],
        m = Math.max(r, g, b)
      if (m < 30 || m > 248 || m - Math.min(r, g, b) > m * 0.42) continue
      red += r
      green += g
      blue += b
      samples++
    }
  }
  if (samples < 12 || samples < background * 0.24) return
  const mean = (red + green + blue) / 3
  return [red / mean, green / mean, blue / mean]
}

function relativeGain(input: MaskInput, center: XY, wall?: number[]) {
  if (!wall) return
  const local = wallTint(input, center)
  if (!local) return
  const delta = wall.map((v, i) => Math.log(v / local[i]))
  const change = Math.max(...delta.map(Math.abs))
  if (change <= 0.03) return
  const strength = 0.8 * clamp((change - 0.03) / 0.1)
  return delta.map((d) => clamp(Math.exp(d * strength), 0.8, 1.25))
}

function hsv(p: Uint8ClampedArray, i: number, gain?: number[]) {
  const r = p[4 * i] * (gain?.[0] ?? 1),
    g = p[4 * i + 1] * (gain?.[1] ?? 1),
    b = p[4 * i + 2] * (gain?.[2] ?? 1),
    m = Math.max(r, g, b),
    d = m - Math.min(r, g, b)
  const h = d === 0 ? 0 : 60 * (m === r ? (g - b) / d : m === g ? 2 + (b - r) / d : 4 + (r - g) / d)
  return [(h + 360) % 360, m ? d / m : 0, Math.min(m / 255, 1)]
}

// Vote inside the predicted grip. A hue histogram is circular; the brightest
// speck on a chalked surface is a poor estimate of the plastic underneath.
function palette(rgba: Uint8ClampedArray, pixels: number[], mask: Float32Array, gain?: number[]) {
  const bins = new Float32Array(36)
  let sat = 0,
    val = 0,
    norm = 0
  for (const p of pixels) {
    const [h, s, v] = hsv(rgba, p, gain),
      w = mask[p] ** 2
    const k = Math.round(h / 10) % 36,
      vote = w * s * s * Math.sqrt(v)
    bins[k] += vote
    bins[(k + 35) % 36] += vote * 0.6
    bins[(k + 1) % 36] += vote * 0.6
    sat += s * w
    val += v * w
    norm += w
  }
  let hue = bins.indexOf(Math.max(...bins)) * 10
  let total = 0,
    sum = 0
  for (const p of pixels) {
    const [h, s, v] = hsv(rgba, p, gain),
      delta = ((h - hue + 540) % 360) - 180
    if (Math.abs(delta) < 22) {
      const weight = mask[p] * s * s * Math.sqrt(v)
      sum += delta * weight
      total += weight
    }
  }
  hue = (hue + sum / (total || 1) + 360) % 360
  const chroma = sat / norm,
    light = val / norm
  // Warm gym lights tint chalk and cream holds. Reject this weak warm cast.
  const neutral = hue > 24 && hue < 65 && chroma < 0.39
  const color = classify(hue, neutral ? 0 : Math.max(chroma, Math.sqrt(total / norm) * 0.89), light)
  return { color, hue: Math.round(hue), chroma, light }
}

// Trace directed boundary edges, keeping the longest external loop. This
// retains concavity and real silhouettes instead of fitting a circle/box.
function contour(pixels: number[], labels: Int32Array, w: number, id: number): XY[] {
  // A diagonal pinch can have two outgoing sides at one vertex. Key
  // by directed side and keep the filled pixels to the right.
  const edges = new Set<number>(),
    stride = w + 1
  const step = [1, stride, -1, -stride]
  for (const i of pixels) {
    const x = i % w,
      a = i + Math.floor(i / w),
      b = a + 1,
      c = b + stride,
      d = c - 1
    if (labels[i - w] !== id) edges.add(4 * a)
    if (x === w - 1 || labels[i + 1] !== id) edges.add(4 * b + 1)
    if (labels[i + w] !== id) edges.add(4 * c + 2)
    if (!x || labels[i - 1] !== id) edges.add(4 * d + 3)
  }
  let longest: XY[] = [],
    area = 0
  for (const start of edges) {
    let edge = start,
      filled = 0
    const loop = []
    while (edges.delete(edge)) {
      const k = edge >> 2,
        dir = edge & 3
      const x = k % stride,
        y = Math.floor(k / stride)
      loop.push({ x, y })
      if (dir === 1) filled += x
      if (dir === 3) filled -= x
      const next = 4 * (k + step[dir]),
        right = next + ((dir + 1) & 3)
      if (right === start || edges.has(right)) edge = right
      else if (next + dir === start || edges.has(next + dir)) edge = next + dir
      else edge = next + ((dir + 3) & 3)
    }
    // Interior loops wind in the opposite direction.
    if (filled > area) {
      longest = loop
      area = filled
    }
  }
  const n = longest.length,
    poly: XY[] = []
  const spacing = Math.max(2, Math.round(n / 70))
  for (let i = 0; i < n; i += spacing) {
    let x = 0,
      y = 0
    for (let t = -spacing; t <= spacing; t++) {
      const p = longest[(i + t + n) % n]
      x += p.x
      y += p.y
    }
    poly.push({ x: x / (2 * spacing + 1), y: y / (2 * spacing + 1) })
  }
  return poly
}

// A multi-source flood keeps two neighboring holds separate even where
// their foreground masks touch. The third channel represents volumes.
export function instances(input: MaskInput, volume = false, tap = false, fine = false) {
  const { width: w, height: h, rgba, mask } = input
  const reference = volume ? undefined : wallTint(input)
  const n = w * h,
    labels = new Int32Array(n),
    queue = new Int32Array(n)
  const groups: number[][] = [[]],
    minimum = Math.max(6, Math.round(n * 0.000018))
  let tail = 0
  const adjacent = [1, -1, w, -w]
  function grow(start: number, seed: boolean) {
    for (let j = start; j < tail; j++) {
      const p = queue[j]
      for (const d of adjacent) {
        const q = p + d
        if (q < 0 || q >= n || labels[q] || (d === 1 && q % w === 0) || (d === -1 && p % w === 0))
          continue
        if (seed ? mask[q + n] < 0.45 || mask[q] < 0.42 : mask[q] < 0.43) continue
        labels[q] = labels[p]
        queue[tail++] = q
      }
    }
  }
  for (let i = 0; i < n; i++) {
    if (labels[i] || mask[n + i] < 0.56 || mask[i] < 0.55) continue
    const start = tail
    labels[i] = groups.length
    queue[tail++] = i
    grow(start, true)
    if (tail - start < minimum) {
      while (tail > start) labels[queue[--tail]] = -1
    } else groups.push([])
  }
  grow(0, false)
  for (let j = 0; j < tail; j++) {
    const p = queue[j]
    groups[labels[p]].push(p)
  }
  const out: Hold[] = []
  for (let id = 1; id < groups.length; id++) {
    const pixels = groups[id],
      count = pixels.length
    if (
      count < (volume ? n * 0.0016 : Math.max(n * 0.000047, 14)) ||
      count > n * (volume ? 0.28 : 0.075)
    )
      continue
    let sumX = 0,
      sumY = 0,
      mass = 0,
      peak = 0,
      xMin = w,
      xMax = 0,
      yMin = h,
      yMax = 0
    for (const p of pixels) {
      const x = p % w,
        y = Math.floor(p / w),
        wt = mask[p]
      mass += wt
      sumX += x * wt
      sumY += y * wt
      peak = Math.max(peak, wt)
      xMin = Math.min(xMin, x)
      xMax = Math.max(xMax, x)
      yMin = Math.min(yMin, y)
      yMax = Math.max(yMax, y)
    }
    const score = 0.45 * peak + (0.55 * mass) / count
    // Larger, lower-contrast patches on walls can mimic geometric volumes.
    if (
      score < (volume ? 0.9 : tap ? 0.65 : fine ? 0.84 : 0.8) ||
      (xMax - xMin) * (yMax - yMin) > count * 5
    )
      continue
    const center = { x: sumX / mass, y: sumY / mass }
    // Project the centroid into the grippable region of a crescent or ring.
    let best = pixels[0],
      delta = Infinity
    for (const p of pixels) {
      const cost =
        ((p % w) - center.x) ** 2 +
        (Math.floor(p / w) - center.y) ** 2 +
        count * 0.025 * (1 - mask[p + n])
      if (cost < delta) {
        best = p
        delta = cost
      }
    }
    const poly = contour(pixels, labels, w, id)
    if (poly.length < 5) continue
    // Averaging contour vertices can shave off the innermost pixel of
    // a crescent. Project into both the source mask and the rendered path.
    const anchor = { x: (best % w) + 0.5, y: Math.floor(best / w) + 0.5 }
    const shape = { ...anchor, poly, radius: 0 }
    if (!contains(shape, anchor)) {
      let nearest = Infinity
      for (const p of pixels) {
        const x = (p % w) + 0.5,
          y = Math.floor(p / w) + 0.5
        const d = (x - anchor.x) ** 2 + (y - anchor.y) ** 2
        if (d >= nearest || !contains(shape, { x, y })) continue
        best = p
        nearest = d
      }
      if (!Number.isFinite(nearest)) continue
    }
    out.push({
      id: out.length + 1,
      x: (best % w) + 0.5,
      y: Math.floor(best / w) + 0.5,
      radius: Math.sqrt(count / Math.PI),
      poly,
      score,
      ...palette(rgba, pixels, mask, relativeGain(input, center, reference)),
      tagLike: count / ((xMax - xMin + 1) * (yMax - yMin + 1)) > 0.84,
      source: volume ? 'volume' : 'model',
    })
  }
  if (!volume && !tap) detectTape(out, mask, rgba, w, h)
  return out
}

// Find short, solid strips next to (never inside) a segmented grip. Use
// principal axes so diagonal tape is measured in its own coordinate frame.
// A single strip is metadata; a repeated color is needed to propose a line.
function detectTape(holds: Hold[], mask: Float32Array, rgba: Uint8ClampedArray, w: number, h: number) {
  const n = w * h,
    short = Math.min(w, h)
  if (!holds.length) return
  const tags = new Uint8Array(n)
  const keys: Color[] = ['黄', '橙', '红', '粉', '紫', '蓝', '绿', '青']
  for (let i = 0; i < n; i++) {
    if (mask[i] > 0.32) continue
    const [hue, s, v] = hsv(rgba, i)
    if (s > 0.57 && v > 0.48) tags[i] = 1 + keys.indexOf(classify(hue, s, v))
  }
  const queue = new Int32Array(n),
    cost = new Map<number, number>()
  for (let i = 0; i < n; i++) {
    const key = tags[i]
    if (!key) continue
    let size = 1,
      x = 0,
      y = 0
    queue[0] = i
    tags[i] = 0
    for (let j = 0; j < size; j++) {
      const p = queue[j]
      x += p % w
      y += Math.floor(p / w)
      for (const d of [1, -1, w, -w]) {
        const next = p + d
        if (tags[next] !== key || (d === 1 && next % w === 0) || (d === -1 && p % w === 0)) continue
        queue[size++] = next
        tags[next] = 0
      }
    }
    if (size < Math.max(12, n * 0.000022) || size > Math.max(50, n * 0.0018)) continue
    x /= size
    y /= size
    let dx2 = 0,
      dy2 = 0,
      cross = 0
    for (let j = 0; j < size; j++) {
      const dx = (queue[j] % w) - x,
        dy = Math.floor(queue[j] / w) - y
      dx2 += dx * dx
      dy2 += dy * dy
      cross += dx * dy
    }
    const angle = 0.5 * Math.atan2(2 * cross, dx2 - dy2)
    let l = 0,
      b = 0
    for (let j = 0; j < size; j++) {
      const dx = (queue[j] % w) - x,
        dy = Math.floor(queue[j] / w) - y
      l = Math.max(l, Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)))
      b = Math.max(b, Math.abs(dy * Math.cos(angle) - dx * Math.sin(angle)))
    }
    const length = 2 * l + 1,
      breadth = 2 * b + 1
    if (
      length / breadth < 1.65 ||
      length / breadth > 6 ||
      breadth < 2.2 ||
      size / (length * breadth) < 0.73
    )
      continue
    let nearest: Hold | undefined,
      gap = Infinity
    for (const hold of holds) {
      const separation = dist(hold, { x, y }) - hold.radius
      if (separation < gap) {
        nearest = hold
        gap = separation
      }
    }
    if (
      !nearest ||
      gap < 0 ||
      gap > Math.min(short * 0.052, length * 1.3) ||
      gap >= (cost.get(nearest.id) ?? Infinity)
    )
      continue
    nearest.marked = keys[key - 1]
    cost.set(nearest.id, gap)
  }
}

export function makeLine(holds: Hold[], color: Color, title: string): Line {
  const sorted = holds.slice().sort((a, b) => b.y - a.y || a.x - b.x)
  const top = sorted.at(-1)?.id ?? 0
  let first = sorted[0]
  if (sorted.length >= 4) {
    const span = first.y - sorted.at(-1)!.y
    const candidates = sorted.filter((p) => first.y - p.y < span * 0.33)
    first = candidates.reduce((a, b) => {
      const cost = (p: Hold) =>
        Math.log(p.radius + 1) * 0.62 - Math.abs((sorted[0].y - p.y) / span - 0.26) * 3.4
      return cost(b) > cost(a) ? b : a
    }, first)
  }
  const ids = sorted.map((p) => p.id),
    start = first?.id ?? 0
  return {
    id: uid(),
    color,
    title,
    ids,
    start,
    top,
    grade: '',
    beta: '',
    attempts: [],
    original: { ids: [...ids], start, top },
  }
}

// A nearest neighbor chain can accidentally fuse two adjacent routes.
// Require a low *average* dissimilarity across a proposed merge as well.
// Hue is circular and less informative under chalk, shadow or white light.
function groupByAppearance(points: Hold[], width: number, height: number): Hold[][] {
  const short = Math.min(width, height),
    n = points.length
  const lateral = clamp(44 / Math.max(n, 1), 0.24, 0.55)
  const groups = points.map((_, i) => [i])
  const edges: [number, number, number][] = []
  const strength = (p: Hold) => clamp(((p.chroma ?? 1) - 0.095) / 0.1, 0.17, 1)
  // Cool pigments cover a broader hue range. On a dense wall, keep a
  // tighter split to avoid joining adjacent green and cyan problems.
  const cool = (p: Hold) => (p.hue >= 100 && p.hue < 249 ? 1 : 0)
  const widthGain = clamp(lateral * 2)
  // A warm wall can tint white chalk and black rubber the same yellow.
  // Where both pigments are muted, give value more weight than saturation.
  const muted = (p: Hold) => (p.hue >= 16 && p.hue < 65 ? 0.43 : 0.3)
  function pigment(a: Hold, b: Hold) {
    const delta = Math.abs(a.hue - b.hue)
    const hue = Number.isFinite(delta) ? Math.min(delta, 360 - delta) : a.color === b.color ? 0 : 180
    const sa = a.chroma ?? 0.5,
      sb = b.chroma ?? 0.5
    const chalk = clamp((0.52 - Math.min(sa, sb)) / 0.15)
    const band = 14 * (1 + widthGain * chalk * (cool(a) + cool(b)) * 0.5)
    const color = Math.min(2.5, (hue / band) * Math.min(strength(a), strength(b)))
    const tolerance = 0.3 + 0.06 * chalk
    const saturation = (sa - sb) / tolerance
    const neutral = clamp((Math.min(muted(a), muted(b)) - (sa + sb) * 0.5) / 0.15)
    const light = (((a.light ?? 0.5) - (b.light ?? 0.5)) * (1 + neutral)) / 0.55
    return light * light + saturation * saturation + color * color
  }
  function difference(a: Hold, b: Hold, tint = pigment(a, b)) {
    const dx = (a.x - b.x) / short / lateral,
      dy = (a.y - b.y) / height / 1.3
    return dx * dx + dy * dy + tint
  }
  const gap = (a: Hold, b: Hold) => Math.hypot(((a.x - b.x) * 1.23) / short, (a.y - b.y) / height)
  for (let i = 0; i < n; i++)
    for (let j = 0; j < i; j++) {
      const a = points[i],
        b = points[j]
      if (gap(a, b) > 0.46) continue
      const cost = difference(a, b)
      if (cost < 1.6) edges.push([i, j, cost])
    }
  for (const [i, j] of edges.sort((a, b) => a[2] - b[2])) {
    const a = groups[i],
      b = groups[j]
    if (a === b) continue
    const limit = a.length * b.length * 1.45
    let total = 0
    scan: for (const ia of a)
      for (const ib of b) {
        total += difference(points[ia], points[ib])
        if (total > limit) break scan
      }
    if (total > limit) continue
    a.push(...b)
    for (const k of b) groups[k] = a
  }
  // Chalk, uneven light or an obscured grip can split the top and bottom
  // of one problem. Reconcile only vertically complementary fragments. A
  // group can extend once, so several weak matches cannot form a chain.
  const parts = [...new Set(groups)].map((ids) => {
    const grips = ids.map((i) => points[i])
    const mean = (key: 'x' | 'y') => grips.reduce((sum, h) => sum + h[key], 0) / grips.length
    return {
      ids,
      grips,
      x: mean('x'),
      y: mean('y'),
      top: Math.min(...grips.map((p) => p.y)),
      bottom: Math.max(...grips.map((p) => p.y)),
    }
  })
  const links: [number, number, number][] = []
  for (const [i, one] of parts.entries())
    for (let j = 0; j < i; j++) {
      const two = parts[j]
      const count = one.ids.length + two.ids.length
      if (count < 3 || count > 24 || Math.min(one.ids.length, two.ids.length) > 4) continue
      if (Math.abs(one.x - two.x) > short * 0.25 || Math.abs(one.y - two.y) < height * 0.05) continue
      if (Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top) > height * 0.1) continue
      let cost = 0,
        tint = 0,
        closest = Infinity,
        clash = false
      for (const a of one.grips)
        for (const b of two.grips) {
          if (a.marked && b.marked && a.marked !== b.marked) clash = true
          const hue = pigment(a, b)
          const delta = difference(a, b, hue)
          cost += delta
          tint += hue
          // Extra joins need a local hand-off. A distant matching colour
          // must not turn a plausible short line into a long impossible leap.
          if (dist(a, b) <= height * 0.25 && gap(a, b) <= 0.46) closest = Math.min(closest, delta)
        }
      const pairs = one.ids.length * two.ids.length
      if (clash || closest > 1.1 || cost / pairs > 2.45 || tint / pairs > 1.7) continue
      links.push([i, j, cost / pairs + closest * 0.5])
    }
  const used = new Set<number>()
  for (const [i, j] of links.sort((a, b) => a[2] - b[2])) {
    if (used.has(i) || used.has(j)) continue
    used.add(i)
    used.add(j)
    const union = parts[i].ids.concat(parts[j].ids)
    for (const id of union) groups[id] = union
  }
  return [...new Set(groups)].map((g) => g.map((i) => points[i]))
}

export function groupLines(holds: Hold[], width: number, height: number): Line[] {
  const lines: Line[] = []
  // Bound pair work even on accidental uploads of a crowd, grid or texture.
  const grips = holds
    .filter((p) => p.source !== 'volume' && !(p.tagLike && p.y < height * 0.13))
    .sort((a, b) => b.score - a.score)
    .slice(0, 480)
  const marked = new Map<Color, Hold[]>()
  for (const p of grips)
    if (p.marked) {
      const group = marked.get(p.marked) ?? []
      group.push(p)
      marked.set(p.marked, group)
    }
  for (const [color, group] of marked) {
    if (group.length < 2) continue
    lines.push({ ...makeLine(group, color, color + '色标记'), fromTape: true })
  }
  for (const group of groupByAppearance(grips, width, height)) {
    if (group.length < 2) continue
    const votes = new Map<Color, number>()
    for (const p of group) votes.set(p.color, (votes.get(p.color) ?? 0) + 1 + (p.chroma ?? 0))
    const color = [...votes].sort((a, b) => b[1] - a[1])[0][0]
    lines.push(makeLine(group, color, color + '色线路'))
  }
  const lookup = new Map(holds.map((p) => [p.id, p]))
  function rank(l: Line) {
    const points = l.ids.map((id) => lookup.get(id)!)
    const rise = (points[0].y - points.at(-1)!.y) / height
    const widthFraction =
      (Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x))) / width
    return (
      rise * 5 +
      Math.min(12, points.length) * 0.27 +
      points.reduce((sum, p) => sum + (p.chroma ?? 0.5), 0) / points.length +
      points.reduce((a, p) => a + p.score, 0) / points.length -
      widthFraction * 2 -
      (['黑', '灰', '白'].includes(l.color) ? 2 : 0) -
      Math.max(0, points.length - 18) * 0.2
    )
  }
  const counts = new Map<Color, number>()
  for (const l of lines.sort((a, b) => rank(b) - rank(a))) {
    if (l.fromTape) continue
    const count = 1 + (counts.get(l.color) ?? 0)
    if (count > 1) l.title += ' ' + count
    counts.set(l.color, count)
  }
  return lines
}
