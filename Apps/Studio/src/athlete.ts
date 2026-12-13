import { clamp, lerp } from './model.ts'
import type { XY } from './model.ts'
import type { Clip, Pose } from './motion.ts'
import type { View } from './draw.ts'

const TAU = Math.PI * 2
const rim = '#091013',
  white = '#fffef7',
  slate = '#bbc8c9'
export const ice = '#6ceaff'
export const lime = '#c5fb5e'
type Ctx = CanvasRenderingContext2D

// All surfaces are built on the same projected IK joints and contact caps.
// Only the outline varies with zoom. No screen-space contact corrections.
export function athlete(
  c: Ctx,
  pose: Pose,
  clip: Clip,
  v: View,
  active: number,
  color: string,
  mode: 'main' | 'ghost' | 'compare' | 'solo' | 'wire' = 'main',
  handles = false,
) {
  const project = ({ x, y }: XY) => ({ x: x * v.scale + v.x, y: y * v.scale + v.y })
  const base = project(pose.pelvis),
    neck = project(pose.neck),
    head = project(pose.head)
  const h = clip.body.height * v.scale,
    s = clamp(h / 253, 0.51, 3.1)
  const roots = pose.roots.map(project),
    ends = pose.ends.map(project),
    elbows = pose.bend.map(project)
  const other = mode === 'compare' || mode === 'solo',
    solo = mode === 'solo'
  const pale = solo ? '#ddfcff' : white
  const accent = other ? ice : color
  const line = (pts: XY[], stroke: string, width: number) => {
    c.beginPath()
    for (const p of pts) c.lineTo(p.x, p.y)
    c.strokeStyle = stroke
    c.lineWidth = width * s
    c.stroke()
  }
  const disc = (p: XY, r: number, fill: string, border?: string, w = 1.2) => {
    c.beginPath()
    c.arc(p.x, p.y, r * s, 0, TAU)
    c.fillStyle = fill
    c.fill()
    if (border) {
      c.strokeStyle = border
      c.lineWidth = w * s
      c.stroke()
    }
  }
  c.save()
  c.lineJoin = 'round'
  c.lineCap = 'round'
  if (mode === 'ghost' || mode === 'compare' || mode === 'wire') {
    const thin = mode === 'ghost',
      wire = mode === 'wire'
    c.globalAlpha *= thin ? 0.32 : wire ? 1 : 0.89
    const chains = [
      ...roots.map((p, i) => [p, elbows[i], ends[i]]),
      [roots[0], neck, roots[1]],
      [roots[2], base, roots[3]],
      [base, neck, head],
    ]
    for (const [i, chain] of chains.entries()) line(chain, '#091216d9', i === 6 ? 13 : 9)
    for (const [i, chain] of chains.entries()) {
      line(chain, other ? ice : pale, i === 6 ? 8 : i < 2 ? 4.9 : 5.6)
      if (other) line(chain, '#143a4a', i === 6 ? 3.8 : 1.7)
    }
    disc(head, 12, other ? '#0f414f' : white, other ? ice : rim, 2)
    for (let i = 0; i < 4; i++) {
      disc(elbows[i], 4, other ? ice : white, rim)
      disc(
        ends[i],
        i === active ? 6.6 : 5,
        other ? '#0d303b' : i === active ? color : white,
        other ? ice : rim,
        1.8,
      )
    }
    disc(base, 5, other ? ice : white, rim, 2)
  } else {
    const border = 1.9 * s
    // A rounded taper between the anatomical endpoints gives a legible
    // silhouette at phone size, including the foreshortened far side.
    function bone(a: XY, b: XY, r: number, q: number, light: string, dark: string) {
      const angle = Math.atan2(b.y - a.y, b.x - a.x)
      const x = Math.sin(angle) * s,
        y = -Math.cos(angle) * s
      const grad = c.createLinearGradient(a.x - x * r, a.y - y * r, a.x + x * r, a.y + y * r)
      grad.addColorStop(0, dark)
      grad.addColorStop(0.53, light)
      grad.addColorStop(1, light)
      c.beginPath()
      c.arc(a.x, a.y, r * s, angle + Math.PI / 2, angle + Math.PI * 1.5)
      c.arc(b.x, b.y, q * s, angle - Math.PI / 2, angle + Math.PI / 2)
      c.closePath()
      c.strokeStyle = rim
      c.lineWidth = border * 1.8
      c.stroke()
      c.fillStyle = grad
      c.fill()
    }
    const far = pose.twist < 0 ? 1 : 0
    const movement = active >= 0 ? active % 2 : 1 - far
    const arm = (i: number) => {
      const a = roots[i],
        b = elbows[i],
        tip = ends[i]
      const distant = i % 2 === far && i !== active
      const light = distant ? '#d9e0dd' : pale,
        dark = distant ? '#8b9b9f' : slate
      const leg = i >= 2
      bone(a, b, leg ? 10 : 7, leg ? 6.3 : 4.8, light, dark)
      bone(b, tip, leg ? 6.5 : 5.3, leg ? 3.6 : 3.5, light, dark)
      disc(b, leg ? 5.7 : 4.9, light)
      disc(b, leg ? 2.7 : 2.2, rim)
      disc(b, 1.1, i === active ? accent : light)
      const near = lerp(tip, b, 0.23)
      if (i === active) line([lerp(tip, b, 0.08), near], accent, leg ? 7.5 : 7)
      if (leg) {
        // The toe, not the shoe midpoint, is the support point.
        const heel = {
          x: tip.x + clamp((b.x - tip.x) * 0.19, -5 * s, 5 * s) + (i === 2 ? -6 : 6) * s,
          y: tip.y - 4.4 * s,
        }
        line([heel, tip], rim, 11)
        line([heel, tip], i === active ? accent : light, 7)
        line(
          [
            { x: heel.x, y: heel.y + 3.4 * s },
            { x: tip.x, y: tip.y + 3.4 * s },
          ],
          rim,
          2.2,
        )
      }
      disc(tip, i === active ? 6.4 : 4.9, i === active ? accent : light, rim, 1.65)
      if (i === active) disc(tip, 1.9, rim)
    }
    // Paint from the far side forwards. The reaching wrist stays legible
    // when the two arms cross or both hands share one hold.
    arm(1 - movement)
    arm(2 + (1 - movement))
    arm(2 + movement)
    bone(neck, head, 5.8, 5, slate, '#879399')
    const left = roots[0],
      right = roots[1],
      hipL = roots[2],
      hipR = roots[3]
    const waist = lerp(base, neck, 0.23)
    const shoulder = lerp(neck, base, 0.04)
    const torso = c.createLinearGradient(left.x, left.y, right.x, right.y)
    torso.addColorStop(0, far === 0 ? '#a2b1b4' : pale)
    torso.addColorStop(0.53, pale)
    torso.addColorStop(1, far === 1 ? '#a2b1b4' : pale)
    const waistL = lerp(waist, lerp(hipL, left, 0.23), 0.59),
      waistR = lerp(waist, lerp(hipR, right, 0.23), 0.59)
    c.beginPath()
    c.moveTo(left.x, left.y - 5 * s)
    c.quadraticCurveTo(neck.x, neck.y - 12 * s, right.x, right.y - 5 * s)
    c.quadraticCurveTo(right.x + 5 * s, right.y + 8 * s, waistR.x, waistR.y)
    c.lineTo(hipR.x + 2 * s, hipR.y)
    c.quadraticCurveTo(base.x, base.y + 16 * s, hipL.x - 2 * s, hipL.y)
    c.lineTo(waistL.x, waistL.y)
    c.quadraticCurveTo(left.x - 5 * s, left.y + 8 * s, left.x, left.y - 5 * s)
    c.closePath()
    c.strokeStyle = rim
    c.lineWidth = border * 2
    c.stroke()
    c.fillStyle = torso
    c.fill()
    line(
      [lerp(left, shoulder, 0.35), lerp(shoulder, base, 0.13), lerp(right, shoulder, 0.35)],
      solo ? '#40bbd4' : '#94a5a9',
      2,
    )
    line([lerp(shoulder, base, 0.21), lerp(shoulder, base, 0.49)], solo ? '#40bbd4' : '#aec0bf', 1.7)
    line([lerp(hipL, waistL, 0.42), lerp(hipR, waistR, 0.42)], rim, 4)
    line([lerp(hipL, waistL, 0.42), lerp(hipR, waistR, 0.42)], solo ? ice : lime, 2.1)
    const light = c.createRadialGradient(head.x - 3 * s, head.y - 4 * s, 0, head.x, head.y, 14 * s)
    light.addColorStop(0, pale)
    light.addColorStop(0.62, pale)
    light.addColorStop(1, '#b4c3c4')
    c.beginPath()
    c.ellipse(head.x, head.y, 11.8 * s, 13.5 * s, pose.angle * 0.46, 0, TAU)
    c.fillStyle = light
    c.fill()
    c.lineWidth = border
    c.strokeStyle = rim
    c.stroke()
    arm(movement)
    if (handles) disc(base, 7.7, pale, rim)
  }
  for (const i of pose.strained) {
    const pt = project(pose.tips[i])
    c.setLineDash([4, 4])
    line([ends[i], pt], rim, 4)
    line([ends[i], pt], '#ff9958', 2.6)
    c.setLineDash([])
    disc(pt, 4.9, rim, '#ff9958', 1.8)
  }
  c.restore()
}
