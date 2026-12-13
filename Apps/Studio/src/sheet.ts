import { useLayoutEffect, useRef } from 'preact/hooks'
import { reducedMotion } from './effects.ts'
import { releaseSheet, rhythm, settle, travelSheet } from './kinetics.ts'
import { useBackLayer } from './navigation.ts'

type Pull = { id: number; origin: number; offset: number; samples: { t: number; y: number }[] }
const phone = () => matchMedia('(max-width: 840px)').matches
function translated(y: number) {
  return 'translate3d(0,' + y + 'px,0)'
}

// The native dialog owns focus, modality and accessibility. Only the
// heading and grip own downward drags. The body keeps native scrolling.
export function useSheet(onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null)
  const control = useRef<Animation>()
  const latest = useRef(onClose)
  const drag = useRef<Pull>()
  const leaving = useRef(false)
  latest.current = onClose
  const offset = () => {
    const m = getComputedStyle(ref.current!).transform
    return m === 'none' ? 0 : new DOMMatrixReadOnly(m).m42
  }
  const animate = (frames: Keyframe[], duration: number, finish?: () => void, easing = 'linear') => {
    const panel = ref.current!
    control.current?.cancel()
    control.current = undefined
    panel.style.transform = ''
    if (reducedMotion() || !panel.animate) {
      finish?.()
      return
    }
    const animation = panel.animate(frames, { duration, easing })
    control.current = animation
    animation.onfinish = () => {
      if (control.current !== animation) return
      control.current = undefined
      finish?.()
    }
  }
  const rebound = (from: number) => {
    animate(
      Array.from({ length: 21 }, (_, i) => ({ transform: translated(from * (1 - settle(i / 20))) })),
      rhythm.sheet,
    )
  }
  const dismiss = () => {
    const panel = ref.current
    if (!panel || leaving.current) return
    leaving.current = true
    const mobile = phone()
    const shift = offset()
    const finish = () => {
      leaving.current = false
      latest.current()
    }
    drag.current = undefined
    panel.dataset.state = 'leaving'
    animate(
      mobile
        ? [{ transform: translated(shift) }, { transform: translated(panel.offsetHeight + 24) }]
        : [
            { transform: 'none', opacity: 1 },
            { transform: 'translateY(12px) scale(.976)', opacity: 0 },
          ],
      mobile ? rhythm.release : rhythm.micro,
      finish,
      'cubic-bezier(.38,0,.7,.42)',
    )
  }
  useBackLayer(true, 100, dismiss)
  useLayoutEffect(() => {
    const panel = ref.current!
    const owner = document.activeElement
    panel.showModal()
    panel.querySelector<HTMLElement>('.modal-top h2')?.focus({ preventScroll: true })
    if (phone()) rebound(panel.offsetHeight + 16)
    else
      animate(
        [
          { opacity: 0, transform: 'translateY(14px) scale(.96)' },
          { opacity: 1, transform: 'none' },
        ],
        rhythm.surface,
        undefined,
        'cubic-bezier(.18,.83,.2,1)',
      )
    return () => {
      control.current?.cancel()
      control.current = undefined
      panel.close()
      if (owner instanceof HTMLElement && owner.isConnected && !document.querySelector('dialog[open]'))
        owner.focus({ preventScroll: true })
    }
  }, [])
  const start = (event: PointerEvent) => {
    if (
      !phone() ||
      leaving.current ||
      !event.isPrimary ||
      event.button !== 0 ||
      drag.current ||
      (event.target as Element).closest('button')
    )
      return
    const panel = ref.current!,
      y = offset()
    control.current?.cancel()
    control.current = undefined
    const heading = event.currentTarget as HTMLElement
    heading.setPointerCapture(event.pointerId)
    panel.dataset.state = 'pulling'
    panel.style.transform = translated(y)
    drag.current = {
      id: event.pointerId,
      origin: event.clientY - y,
      offset: y,
      samples: [{ t: event.timeStamp, y }],
    }
  }
  const move = (event: PointerEvent) => {
    const g = drag.current
    if (!g || g.id !== event.pointerId) return
    const y = (g.offset = travelSheet(event.clientY - g.origin))
    g.samples.push({ t: event.timeStamp, y })
    while (g.samples.length > 1 && event.timeStamp - g.samples[0].t > 105) g.samples.shift()
    ref.current!.style.transform = translated(y)
  }
  const end = (event: PointerEvent) => {
    const g = drag.current
    if (!g || g.id !== event.pointerId) return
    drag.current = undefined
    const panel = ref.current!
    panel.removeAttribute('data-state')
    const first = g.samples[0]
    const speed = (g.offset - first.y) / Math.max(32, event.timeStamp - first.t)
    if (event.type === 'pointerup' && releaseSheet(g.offset, speed, panel.offsetHeight)) dismiss()
    else rebound(g.offset)
  }
  return {
    ref,
    dismiss,
    events: {
      onPointerDown: start,
      onPointerMove: move,
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
  }
}
