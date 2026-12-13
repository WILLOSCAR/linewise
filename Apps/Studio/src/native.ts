import { selected, lerp } from './model.ts'
import type { Wall, Line } from './model.ts'
import { poseAt, describe } from './motion.ts'
import type { Clip } from './motion.ts'

// Narrow export surface. No original pixels, notes, attempts or observed track.
export function packPlan(wall: Wall, line: Line, clip: Clip) {
  return {
    schema: 1,
    line: line.id,
    name: line.title,
    model: line.original?.ids.length ? wall.model : 'manual',
    width: wall.width,
    height: wall.height,
    scale: wall.profile.wall,
    stature: wall.profile.height,
    wingspan: wall.profile.span,
    start: line.start,
    match: line.match,
    top: line.top,
    holds: selected(wall, line).map(({ id, x, y, radius, source }) => ({
      id,
      x,
      y,
      radius,
      volume: source === 'volume',
    })),
    poses: clip.frames.map((frame, i) => {
      const pose = poseAt(clip, i)
      return {
        ...lerp(pose.pelvis, pose.neck, 0.5),
        tips: frame.contacts,
        label: describe(clip, i, line).title,
        duration: clip.moves[i - 1]?.duration ?? 1,
        manual: i ? (clip.moves[i - 1].manual ?? false) : (line.plan?.initialManual ?? false),
      }
    }),
  }
}
type Channel = { postMessage: (data: string) => Promise<boolean> }
export function journal() {
  return (window as Window & { webkit?: { messageHandlers?: { linewise?: Channel } } }).webkit
    ?.messageHandlers?.linewise
}
