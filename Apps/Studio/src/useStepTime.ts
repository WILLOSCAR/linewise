import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { clamp } from './model.ts'
import type { Clip } from './motion.ts'
import { reducedMotion } from './effects.ts'

// A discrete step plays its actual in-between solution. Scrubs and cuts
// (new plan, new wall, large seek, manual adjustment) are immediate.
export function useStepTime(clip: Clip | undefined, position: number, direct: boolean) {
  const [value, render] = useState<number>()
  const previous = useRef({ clip, position })
  const animation = useRef<number>()
  useLayoutEffect(() => {
    const old = previous.current,
      from = old.position
    previous.current = { clip, position }
    if (
      direct ||
      reducedMotion() ||
      !clip ||
      old.clip !== clip ||
      !Number.isInteger(position) ||
      Math.abs(position - from) !== 1
    ) {
      animation.current = undefined
      render(undefined)
      return
    }
    let id = 0
    const start = performance.now()
    animation.current = position
    const tick = (now: number) => {
      const t = clamp((now - start) / 480)
      if (t >= 1) {
        animation.current = undefined
        render(undefined)
        return
      }
      render(from + (position - from) * t)
      id = requestAnimationFrame(tick)
    }
    render(from)
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [clip, position, direct])
  return animation.current === position ? value : undefined
}
