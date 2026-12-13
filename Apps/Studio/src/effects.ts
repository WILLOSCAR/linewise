import { animate } from 'motion/mini'
import { rhythm } from './kinetics.ts'
import { useLayoutEffect, useRef } from 'preact/hooks'

// Only explicit navigation should bring the canvas back on a phone. The
// playback clock must never pull someone away from a note or the step list.
export function showWall() {
  const main = document.querySelector('main')
  if (main && main.scrollTop > 0) main.scrollTo({ top: 0, behavior: 'instant' })
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// Keep UI motion native and interruptible. It never drives contact timing.
export function appear(el: HTMLElement | null, kind: 'cue' | 'peek' | 'surface' = 'cue') {
  if (!el || reducedMotion() || !el.animate) return
  const start = {
    cue: 'translateY(6px)',
    peek: 'scale(.94)',
    surface: 'translateY(14px)',
  }[kind]
  const control = animate(
    el,
    { opacity: [0.25, 1], transform: [start, 'none'] },
    { duration: (kind === 'cue' ? rhythm.micro : rhythm.surface) / 1000, ease: [0.18, 0.83, 0.2, 1] },
  )
  return () => control.cancel()
}
export function useEntrance<T extends HTMLElement>(key: unknown, type?: Parameters<typeof appear>[1]) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => appear(ref.current, type), [key])
  return ref
}

// Only link two representations of the same wall. The browser captures
// the actual canvas and card; no extra photo is decoded for this effect.
export function enterPhoto(source: HTMLElement | null, update: () => void) {
  if (
    !source?.isConnected ||
    reducedMotion() ||
    !document.startViewTransition ||
    source.getBoundingClientRect().bottom < 0 ||
    source.getBoundingClientRect().top > innerHeight
  ) {
    update()
    return
  }
  let target: HTMLElement | null = null,
    changed = false
  const swap = () => {
    if (changed) return
    changed = true
    source.style.viewTransitionName = ''
    update()
  }
  source.style.viewTransitionName = 'linewise-photo'
  try {
    const transition = document.startViewTransition(async () => {
      swap()
      // Preact flushes the work and the first canvas layout in microtasks.
      await new Promise((resolve) => setTimeout(resolve, 0))
      target = document.querySelector<HTMLElement>('.stage canvas')
      if (target) target.style.viewTransitionName = 'linewise-photo'
    })
    transition.ready.catch(() => {})
    const finish = () => {
      swap()
      if (target) target.style.viewTransitionName = ''
    }
    transition.finished.then(finish, finish)
  } catch {
    swap()
  }
}
