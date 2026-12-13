import { memo } from 'preact/compat'
import type { Hold, Wall } from './model.ts'
import type { Clip } from './motion.ts'
import { poseAt } from './motion.ts'

// Uses the actual image crop and model contour, not a stock hold icon.
export const HoldDetail = memo(({ hold: h, wall, color }: { hold: Hold; wall: Wall; color: string }) => {
  const extent = Math.max(
    12,
    h.radius,
    ...h.poly.map((p) => Math.max(Math.abs(h.x - p.x), Math.abs(h.y - p.y))),
  )
  const r = Math.max(extent * 1.28, Math.min(wall.width, wall.height) * 0.021)
  return (
    <svg class="grip-photo" aria-hidden="true" viewBox={[h.x - r, h.y - r, 2 * r, 2 * r].join(' ')}>
      <image width={wall.width} height={wall.height} href={wall.image} />
      <g stroke={color} stroke-linejoin="round" stroke-width={r * 0.046} fill={color} fill-opacity=".15">
        {h.poly.length ? (
          <polygon points={h.poly.map((p) => p.x + ',' + p.y).join(' ')} />
        ) : (
          <circle cx={h.x} cy={h.y} r={h.radius} />
        )}
      </g>
    </svg>
  )
})
export const Posture = memo(({ clip, step }: { clip: Clip; step: number }) => {
  const pose = poseAt(clip, step),
    active = clip.moves[step - 1]?.limb
  const points = [...pose.bend, ...pose.ends, ...pose.roots, pose.head]
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const size =
    Math.max(
      Math.max(...xs) - Math.min(...xs),
      Math.max(...ys) - Math.min(...ys),
      clip.body.height * 0.58,
    ) * 1.22
  const center = (v: number[]) => (Math.max(...v) + Math.min(...v) - size) / 2
  const path = pose.roots.map((root, i) => [root, pose.bend[i], pose.ends[i]])
  path.push(
    [pose.roots[0], pose.neck, pose.roots[1]],
    [pose.roots[2], pose.pelvis, pose.roots[3]],
    [pose.pelvis, pose.neck, pose.head],
  )
  return (
    <svg
      aria-hidden="true"
      class="pose-mark"
      viewBox={[center(xs), center(ys), size, size].join(' ')}
      fill="none"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      {path.map((pts, i) => (
        <polyline
          key={i}
          points={pts.map((p) => p.x + ',' + p.y).join(' ')}
          stroke={i === active ? 'var(--mark)' : 'currentColor'}
          style={{ strokeWidth: size * (i === 6 ? 0.088 : 0.048) }}
        />
      ))}
      <circle cx={pose.head.x} cy={pose.head.y} r={size * 0.084} fill="currentColor" />
      {active != null && (
        <circle cx={pose.ends[active].x} cy={pose.ends[active].y} r={size * 0.061} fill="var(--mark)" />
      )}
    </svg>
  )
})
