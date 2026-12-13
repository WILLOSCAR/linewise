import { useRef, useState, useLayoutEffect } from 'preact/hooks'
import { Pause, Play, RotateCcw } from 'lucide-preact'
import type { Hold } from './model.ts'
import { clamp, limbs } from './model.ts'
import type { Clip } from './motion.ts'
import { detailView, detailTime } from './detail.ts'
import { drawDetail } from './draw.ts'
import { phaseAt } from './read.ts'
import { reducedMotion } from './effects.ts'

// Inspect one reach without losing the main playback position, speed,
// follow setting or loop. User-initiated playback and scrubbing also work
// with reduced motion. Never animate autonomously in the background.
export function MoveDetail({
  clip,
  step,
  image,
  hold,
  tint,
}: {
  clip: Clip
  step: number
  image: HTMLImageElement
  hold: Hold
  tint: string
}) {
  const picture = useRef<HTMLCanvasElement>(null)
  const manual = reducedMotion()
  const [time, seek] = useState(manual ? 1 : 0)
  const [playing, play] = useState(!manual && !document.hidden)
  const progress = useRef(time)
  progress.current = time
  const move = clip.moves[step - 1]
  const frame = detailTime(step, time)
  const stage = phaseAt(clip, frame)
  const [{ width, height }, measure] = useState({ width: 1, height: 1 })
  const draw = useRef<(t: number) => void>()
  useLayoutEffect(() => {
    const el = picture.current!
    const resize = () => {
      const width = el.clientWidth,
        height = el.clientHeight
      if (width > 1 && height > 1) measure({ width, height })
    }
    const observer = new ResizeObserver(resize)
    resize()
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (width < 2 || height < 2) return
    const el = picture.current!
    const ratio = Math.min(devicePixelRatio || 1, 2.5)
    el.width = Math.round(width * ratio)
    el.height = Math.round(height * ratio)
    const c = el.getContext('2d')!
    const view = detailView(clip, step, width, height)
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    draw.current = (u) =>
      drawDetail(c, width, height, view, image, clip, detailTime(step, u), hold, tint)
    draw.current(progress.current)
  }, [width, height, clip, step, image, hold, tint])
  useLayoutEffect(() => draw.current?.(time), [time])
  useLayoutEffect(() => {
    if (!playing) return
    const start = progress.current
    const duration = clamp(move.duration * 1650, 1750, 2700)
    const began = performance.now()
    let id = 0
    const hide = () => {
      if (document.hidden) play(false)
    }
    const tick = (stamp: number) => {
      const next = clamp(start + Math.max(0, stamp - began) / duration)
      seek(next)
      if (next >= 1) play(false)
      else id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    document.addEventListener('visibilitychange', hide)
    return () => {
      cancelAnimationFrame(id)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [playing, move])
  const Glyph = playing ? Pause : time >= 1 ? RotateCcw : Play
  const caption = limbs[move.limb] + ' · ' + stage.text
  const control = playing ? '暂停特写' : time >= 1 ? '重看这一步' : '继续特写'
  return (
    <div class="micro-film" role="group" aria-label={'第 ' + step + ' 步特写'}>
      <button
        class="film-play"
        aria-label={control + ' · ' + caption}
        onClick={() => {
          if (time >= 1) seek(0)
          play(!playing)
        }}
      >
        <canvas ref={picture} aria-hidden="true" />
        <span class="film-hud">
          <span>{caption}</span>
          <Glyph size={15} />
        </span>
      </button>
      <div class="film-seek" style={{ '--passed': time * 100 + '%' }}>
        <input
          type="range"
          min={0}
          max={1}
          step=".001"
          value={time}
          aria-label="特写进度"
          aria-valuetext={stage.text}
          onPointerDown={() => play(false)}
          onInput={(e) => {
            play(false)
            seek(+e.currentTarget.value)
          }}
        />
      </div>
    </div>
  )
}
