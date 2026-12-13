import { clamp } from './model.ts'
import type { XY } from './model.ts'
import type { Clip } from './motion.ts'
import type { View } from './draw.ts'
import { poseAt } from './motion.ts'

// The selected move owns both end caps. At u = 0 choose its opening
// instant, not the previous step's caption and point of interest.
export const detailTime = (step: number, u: number) => step - 1 + clamp(u, 0.00001, 1)

// Frame this one contact in *wall* coordinates. The pose, route markings
// and trajectory share a fixed transform across play, reverse and pause.
export function detailView(clip: Clip, step: number, width: number, height: number): View {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  const H = clip.body.height,
    limb = clip.moves[step - 1].limb
  const keep = (p: XY, r = 0.05) => {
    x0 = Math.min(x0, p.x - H * r)
    y0 = Math.min(y0, p.y - H * r)
    x1 = Math.max(x1, p.x + H * r)
    y1 = Math.max(y1, p.y + H * r)
  }
  for (let i = 0; i <= 20; i++) {
    const pose = poseAt(clip, detailTime(step, i / 20))
    keep(pose.pelvis, 0.08)
    keep(pose.roots[limb])
    keep(pose.bend[limb])
    keep(pose.ends[limb], 0.08)
    keep(pose.tips[limb], 0.085)
    // A foot close-up includes the opposite knee and hip. A hand
    // close-up includes the climber's head and supporting shoulder.
    if (limb < 2) {
      keep(pose.head, 0.08)
      keep(pose.roots[limb ^ 1])
    } else keep(pose.bend[limb ^ 1])
  }
  const scale = Math.max(0.0001, Math.min((width - 13) / (x1 - x0), (height - 13) / (y1 - y0)))
  return { x: (width - scale * (x0 + x1)) / 2, y: (height - scale * (y0 + y1)) / 2, scale }
}
