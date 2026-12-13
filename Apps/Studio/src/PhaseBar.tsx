import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { clamp } from './model.ts'
import { showWall } from './effects.ts'
import { phaseTravel, phaseFraction } from './read.ts'
import type { phaseAt } from './read.ts'
import type { Player } from './Player.tsx'

type Drag = {
  id: number
  x: number
  y: number
  left: number
  width: number
  from: number
  running: boolean
  active: boolean
  abort: AbortController
}
export function PhaseBar({
  player: p,
  phase,
  hand,
}: {
  player: Player
  phase: ReturnType<typeof phaseAt>
  hand: boolean
}) {
  const bar = useRef<HTMLDivElement>(null)
  const pointer = useRef<Drag>()
  const block = useRef(false)
  const [scrubbing, show] = useState(false)
  const base = p.step - 1
  const place = (drag: Drag, x: number) => base + phaseFraction((x - drag.left) / drag.width)
  const release = () => {
    pointer.current?.abort.abort()
    p.scrub(false)
    pointer.current = undefined
    show(false)
  }
  useLayoutEffect(
    () => () => {
      if (pointer.current) {
        pointer.current.abort.abort()
        p.scrub(false)
      }
    },
    [],
  )
  const start = (e: PointerEvent) => {
    block.current = false
    if (!e.isPrimary || e.button !== 0 || !bar.current) return
    const { left, width } = bar.current.getBoundingClientRect()
    const abort = new AbortController()
    const drag: Drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      left,
      width,
      from: p.position,
      running: p.playing,
      active: false,
      abort,
    }
    pointer.current = drag
    const cancel = () => {
      if (pointer.current !== drag) return
      release()
      block.current = true
      p.cue(drag.from)
      if (drag.running && !document.hidden && document.hasFocus()) p.play(true)
    }
    const options = { signal: abort.signal }
    for (const type of ['blur', 'resize', 'pointercancel'])
      window.addEventListener(type, cancel, options)
    document.addEventListener('visibilitychange', cancel, options)
    window.addEventListener('pointerdown', cancel, { ...options, capture: true })
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    p.play(false)
  }
  const move = (e: PointerEvent) => {
    const g = pointer.current
    if (!g || e.pointerId !== g.id) return
    const dx = Math.abs(e.clientX - g.x)
    if (!g.active) {
      if (dx < 5 || dx < Math.abs(e.clientY - g.y)) return
      g.active = block.current = true
      p.scrub(true)
      show(true)
    }
    p.cue(place(g, e.clientX))
  }
  const end = (e: PointerEvent) => {
    const g = pointer.current
    if (!g || g.id !== e.pointerId) return
    release()
    if (g.active) p.go(place(g, e.clientX))
  }
  const nudge = (e: KeyboardEvent) => {
    const delta = e.key === 'ArrowLeft' ? -0.025 : e.key === 'ArrowRight' ? 0.025 : 0
    if (!delta) return
    e.preventDefault()
    p.go(base + clamp(phase.u + delta, 0.001, 1))
  }
  return (
    <div
      class={'phases' + (scrubbing ? ' sliding' : '')}
      ref={bar}
      role="group"
      aria-label="分解动作"
      style={{ '--u': phaseTravel(phase.u) * 100 + '%' }}
    >
      {['移重心', hand ? '换手' : '换脚', '落稳'].map((label, i) => (
        <button
          key={i}
          aria-pressed={phase.index === i}
          title="左右拖动慢看，用方向键微调"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onKeyDown={nudge}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => {
            if (block.current && e.detail !== 0) return
            showWall()
            p.go(base + [0.15, 0.54, 1][i])
          }}
        >
          {label}
        </button>
      ))}
      {scrubbing && (
        <span class="phase-tip" aria-hidden="true">
          <span>{phase.text}</span>
          <i />
          <strong>{Math.round(phase.u * 100)}%</strong>
        </span>
      )}
    </div>
  )
}
