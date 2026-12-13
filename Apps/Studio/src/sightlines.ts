import { clamp } from './model.ts'
import type { XY } from './model.ts'
import type { View } from './draw.ts'

export type Controls = 'phone' | 'tablet' | 'desktop'

// A union of the parts of the moving athlete that need to stay clear of the
// four control groups. At each row keep only the outside edges. Prefix and
// suffix extrema then turn each possible vertical pan into four cheap tests.
export class Sightlines {
  private x0 = Infinity
  private x1 = -Infinity
  private y0 = Infinity
  private y1 = -Infinity
  private left: Float64Array
  private right: Float64Array
  private h: number
  constructor(height: number) {
    this.h = Math.ceil(height)
    this.left = new Float64Array(this.h + 1).fill(Infinity)
    this.right = new Float64Array(this.h + 1).fill(-Infinity)
  }
  protect(x: number, y: number, r: number) {
    const l = x - r,
      right = x + r,
      top = y - r,
      bottom = y + r
    this.contain(l, right, top, bottom)
    // Ends of a vertical interval are sufficient for a corner obstruction.
    for (const row of [clamp(Math.floor(top), 0, this.h), clamp(Math.ceil(bottom), 0, this.h)]) {
      this.left[row] = Math.min(this.left[row], l)
      this.right[row] = Math.max(this.right[row], right)
    }
  }
  contain(x0: number, x1: number, y0: number, y1: number) {
    this.x0 = Math.min(this.x0, x0)
    this.x1 = Math.max(this.x1, x1)
    this.y0 = Math.min(this.y0, y0)
    this.y1 = Math.max(this.y1, y1)
  }
  solve(w: number, h: number, kind: Controls, comparison: boolean) {
    const identity = { x: 0, y: 0, scale: 1 }
    if (w < 240 || h < 142 || !isFinite(this.x0)) return identity
    const desktop = kind === 'desktop',
      mouse = kind !== 'phone'
    const tl = desktop ? 194 : 124,
      tr = desktop ? 150 : 128,
      top = desktop ? 67 : 56
    const bl = comparison ? (desktop ? 72 : 62) : desktop ? 162 : 97
    const bottomLeft = comparison ? (desktop ? 151 : 135) : desktop ? 68 : 57
    const br = desktop ? 68 : 59,
      bottomRight = mouse ? (desktop ? 192 : 172) : 99
    const n = this.h,
      tlX = this.left.slice(),
      trX = this.right.slice()
    const blX = this.left,
      brX = this.right
    for (let i = 1; i <= n; i++) {
      tlX[i] = Math.min(tlX[i], tlX[i - 1])
      trX[i] = Math.max(trX[i], trX[i - 1])
      blX[n - i] = Math.min(blX[n - i], blX[n - i + 1])
      brX[n - i] = Math.max(brX[n - i], brX[n - i + 1])
    }
    const raw = (before: number) => clamp(Math.ceil(before), 0, n)
    let best = Infinity,
      result = identity
    // First pan into the open space. Shrinking the picture is more costly.
    // Bound the reduction even when several controls meet on a tiny device.
    for (let i = 0; i <= 28; i++) {
      const scale = 1 - i * 0.02,
        ox = ((1 - scale) * w) / 2,
        oy = ((1 - scale) * h) / 2
      const resize = (1 - scale) * Math.min(w, h) * 1.65
      if (resize >= best) break
      const x0 = 6 - scale * this.x0,
        x1 = w - 6 - scale * this.x1
      const y0 = 6 - scale * this.y0,
        y1 = h - 6 - scale * this.y1
      const test = (y: number) => {
        if (resize + Math.abs(y - oy) >= best) return
        const row = raw((top - y) / scale)
        const low = Math.max(
          x0,
          tl - tlX[row] * scale,
          bl - blX[clamp(Math.floor((h - bottomLeft - y) / scale), 0, n)] * scale,
        )
        const high = Math.min(
          x1,
          w - tr - trX[row] * scale,
          w - br - brX[clamp(Math.floor((h - bottomRight - y) / scale), 0, n)] * scale,
        )
        if (low > high) return
        const x = clamp(ox, low, high)
        const cost = resize + Math.hypot(x - ox, y - oy)
        if (cost < best) {
          best = cost
          result = { x, y, scale }
        }
      }
      if (y0 <= y1) {
        test(clamp(oy, y0, y1))
        if (best === 0) break
        test(y1)
        for (let y = y0; y < y1; y += 2) test(y)
      }
    }
    return result
  }
}
export function compose(view: View, adjust: View): View {
  return {
    x: view.x * adjust.scale + adjust.x,
    y: view.y * adjust.scale + adjust.y,
    scale: view.scale * adjust.scale,
  }
}
export function protectJoints(area: Sightlines, view: View, points: XY[], h: number) {
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    const radius = h * view.scale * (i < 2 ? 0.059 : i < 6 ? 0.033 : 0.028)
    area.protect(p.x * view.scale + view.x, p.y * view.scale + view.y, Math.max(radius, 2.5))
  }
}
