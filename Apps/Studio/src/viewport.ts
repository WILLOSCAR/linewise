import { clamp } from './model.ts'
import type { Wall, XY } from './model.ts'
import type { Lens } from './orbit.ts'
import type { Layers, View } from './draw.ts'

type Photo = Pick<Wall, 'width' | 'height'>
type Bookmark = XY & { ratio: number }
export type WorkspaceView = {
  layers?: Layers
  orbit?: Map<string, Lens>
  positions: Map<string, Bookmark>
  seen?: string
}

export function constrainView(next: View, wall: Photo, width: number, height: number) {
  const limit = (n: number, length: number, space: number) =>
    length < space ? (space - length) / 2 : clamp(n, space - length, 0)
  return {
    ...next,
    x: limit(next.x, next.scale * wall.width, width),
    y: limit(next.y, next.scale * wall.height, height),
  }
}
export function focalView(v: View, scale: number, at: XY, from: XY = at) {
  return {
    x: at.x - ((from.x - v.x) * scale) / v.scale,
    y: at.y - ((from.y - v.y) * scale) / v.scale,
    scale,
  }
}
// Use a point on the actual photo and zoom relative to its route.
// A device rotation or a differently sized journal never reuses screen pixels.
export function saveView(v: View, base: number, width: number, height: number): Bookmark {
  return { x: (width / 2 - v.x) / v.scale, y: (height / 2 - v.y) / v.scale, ratio: v.scale / base }
}
export function restoreView(saved: Bookmark, wall: Photo, base: number, width: number, height: number) {
  const scale = clamp(
    saved.ratio * base,
    Math.min(width / wall.width, height / wall.height, base),
    base * 6,
  )
  return constrainView(
    { scale, x: width / 2 - saved.x * scale, y: height / 2 - saved.y * scale },
    wall,
    width,
    height,
  )
}
