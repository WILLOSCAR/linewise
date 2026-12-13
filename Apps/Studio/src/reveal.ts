import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { reducedMotion } from './effects.ts'
import type { RefObject } from 'preact'
import { clamp } from './model.ts'

// Only crossfade on the same wall. A new user photo must never flash the
// previous one. Keep a transfer surface for less than one animation.
export function useReveal(
  canvas: RefObject<HTMLCanvasElement>,
  wall: string,
  line: string,
  ready: boolean,
  enabled: boolean,
) {
  const [reveal, draw] = useState(1),
    [trigger, bump] = useState(0)
  const previous = useRef<{ wall: string; line: string; trigger: number }>()
  const transfer = useRef<HTMLCanvasElement>()
  const next = useRef<number>()
  function finish() {
    if (next.current != null) cancelAnimationFrame(next.current)
    next.current = undefined
    transfer.current = undefined
    draw(1)
  }
  useLayoutEffect(() => {
    const prior = previous.current
    if (!ready) return
    previous.current = { wall, line, trigger }
    finish()
    if (
      !enabled ||
      reducedMotion() ||
      (prior?.line === line && prior.wall === wall && prior.trigger === trigger)
    )
      return
    const replay = prior && prior.trigger !== trigger
    const switching = prior && prior.wall === wall && !replay
    const el = canvas.current
    if (switching && el && el.width * el.height < 6200000) {
      const copy = document.createElement('canvas')
      copy.width = el.width
      copy.height = el.height
      copy.getContext('2d')?.drawImage(el, 0, 0)
      transfer.current = copy
    }
    const duration = replay ? 1530 : switching ? 540 : 820
    const start = performance.now()
    const tick = (stamp: number) => {
      const t = clamp((stamp - start) / duration)
      if (t === 1) {
        finish()
        return
      }
      draw(t)
      next.current = requestAnimationFrame(tick)
    }
    tick(start)
    return () => {
      if (next.current != null) cancelAnimationFrame(next.current)
    }
  }, [ready, wall, line, trigger, enabled])
  return {
    amount: enabled ? reveal : 1,
    transfer: transfer.current,
    restart: () => bump((v) => v + 1),
    finish,
  }
}
