import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { View } from './draw.ts'
import type { XY, Wall } from './model.ts'
import { clamp, mix } from './model.ts'
import { reducedMotion } from './effects.ts'
import { focusEase, rhythm } from './kinetics.ts'
import { constrainView, focalView, saveView, restoreView } from './viewport.ts'
import type { WorkspaceView } from './viewport.ts'

export function useCamera(
  store: WorkspaceView,
  key: string,
  wall: Wall,
  base: View,
  width: number,
  height: number,
  release: () => void,
) {
  const [view, render] = useState<View>()
  const active = useRef<number>()
  const stop = () => {
    if (active.current != null) cancelAnimationFrame(active.current)
    active.current = undefined
  }
  const save = (next?: View) => {
    const memory = store.positions
    if (next) {
      memory.set(key, saveView(next, base.scale, width, height))
      if (memory.size > 48) memory.delete(memory.keys().next().value!)
    } else memory.delete(key)
    render(next)
  }
  useLayoutEffect(() => {
    const saved = store.positions.get(key)
    render(
      saved && width > 1 && height > 1 ? restoreView(saved, wall, base.scale, width, height) : undefined,
    )
    return stop
  }, [key, width, height])
  const move = (next?: View) => {
    stop()
    release()
    save(next)
  }
  const limit = (v: View) => constrainView(v, wall, width, height)
  const glide = (from: View, to?: View) => {
    stop()
    release()
    const target = to ?? base
    if (reducedMotion()) return save(to)
    const start = performance.now()
    const tick = (now: number) => {
      const t = (now - start) / rhythm.focus
      if (t >= 1) {
        active.current = undefined
        save(to)
        return
      }
      const u = focusEase(t)
      save({
        x: mix(from.x, target.x, u),
        y: mix(from.y, target.y, u),
        scale: mix(from.scale, target.scale, u),
      })
      active.current = requestAnimationFrame(tick)
    }
    active.current = requestAnimationFrame(tick)
  }
  const zoom = (
    v: View,
    factor: number,
    center: XY = { x: width / 2, y: height / 2 },
    previous: XY = center,
    smooth = false,
  ) => {
    const scale = clamp(
      v.scale * factor,
      Math.min(width / wall.width, height / wall.height),
      base.scale * 6,
    )
    const target = limit(focalView(v, scale, center, previous))
    if (smooth) glide(v, target)
    else move(target)
  }
  return { view, move, zoom, glide, stop, limit, reset: () => save() }
}
