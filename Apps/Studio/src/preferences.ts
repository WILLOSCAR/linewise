import type { Crop } from './photo.ts'
import type { Profile, Wall } from './model.ts'
import { clamp, dist } from './model.ts'

// Preferences are optional. A private browser or restricted web view can
// deny localStorage while still allowing a one-off photo session.
export function preference(key: string) {
  try {
    return localStorage.getItem('linewise.' + key)
  } catch {
    return null
  }
}
export function remember(key: string, value: string | undefined) {
  try {
    if (value === undefined) localStorage.removeItem('linewise.' + key)
    else localStorage.setItem('linewise.' + key, value)
  } catch {}
}
export const speeds = [0.25, 0.5, 0.75, 1, 1.5, 2]
export function playbackRate() {
  const speed = Number(preference('speed'))
  return speeds.includes(speed) ? speed : 1
}
// Key the playhead by line as well as by photo. Read the older single-line
// representation so existing users retain their last scrubbed step.
function steps(w: Wall): Record<string, number> {
  const data = preference('step.' + w.id) ?? ''
  const result: Record<string, number> = Object.create(null)
  if (data.startsWith('{')) {
    try {
      const values = JSON.parse(data)
      for (const line of w.lines) if (Number.isFinite(values[line.id])) result[line.id] = values[line.id]
    } catch {}
  } else {
    const [id, step] = data.split('@')
    if (id && Number.isInteger(+step)) result[id] = Number(step)
  }
  return result
}
export function rememberWall(w: Wall, position: number) {
  if (w.sample == null) remember('last', w.id)
  const byLine = steps(w)
  byLine[w.current] = Math.round(position * 1000) / 1000
  remember('step.' + w.id, JSON.stringify(byLine))
}
export function lastStep(w: Wall) {
  return Math.ceil(lastPosition(w))
}
export function lastPosition(w: Wall) {
  const count = w.lines.find((l) => l.id === w.current)?.plan?.moves.length ?? 0
  return clamp(steps(w)[w.current] ?? 0, 0, count)
}
export function forgetWall(id: string) {
  if (preference('last') === id) remember('last', undefined)
  remember('step.' + id, undefined)
}

// New photos share only deliberately remembered body dimensions. Examples,
// archives, and wall calibration remain independent of this preference.
type Size = Pick<Profile, 'height' | 'span'>
export function bodySize(): Size | undefined {
  try {
    const p = JSON.parse(preference('size') ?? 'null')
    if (
      p &&
      Number.isFinite(p.height) &&
      p.height >= 120 &&
      p.height <= 220 &&
      Number.isFinite(p.span) &&
      p.span >= 110 &&
      p.span <= 245
    )
      return { height: p.height, span: p.span }
  } catch {}
}

export function keepSize(p?: Size) {
  const next = p ? JSON.stringify({ height: p.height, span: p.span }) : undefined
  remember('size', next)
  return preference('size') === (next ?? null)
}

export function photoProfile(defaults: Profile, example: boolean): Profile {
  return example ? defaults : { ...defaults, ...bodySize() }
}

// Reframing changes pixels per centimetre. For a keystone correction,
// average the two side lengths before resampling. This is still an estimate.
export function croppedProfile(
  source: Pick<Wall, 'profile' | 'height'>,
  region: Pick<Crop, 'height' | 'corners'>,
): Profile {
  const quad = region.corners
  const extent = quad ? (dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2 : region.height
  const cm = Math.round((source.profile.wall * extent) / source.height)
  return { ...source.profile, wall: clamp(cm, 200, 800) }
}
