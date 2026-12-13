import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Pointer, ScanLine, Play, Pause, MapPin, Hand, Footprints } from 'lucide-preact'
import type { View } from './draw.ts'
import { tone } from './draw.ts'
import { reducedMotion } from './effects.ts'
import { focusEase, rhythm } from './kinetics.ts'
import type { Hold, Line, XY, Wall } from './model.ts'
import { clamp, mix, colors, limbs } from './model.ts'
import { HoldDetail } from './illustrations.tsx'
import { seekArrival } from './aim.ts'

// The large photo gives back space to the move strip on a phone. Clip
// one canvas behind the controls rather than resizing and re-uploading
// the backing store on each frame. Compose towards the final bounds.
export function usePlayerBounds(
  canvas: { current: HTMLCanvasElement | null },
  key: string,
  finding: boolean,
  playing: boolean,
  height: number,
  measure: (next: { w: number; h: number }) => void,
) {
  const last = useRef({ key, finding })
  const [goal, target] = useState<number>()
  useLayoutEffect(() => {
    const previous = last.current
    last.current = { key, finding }
    if (!previous.finding || previous.key !== key || finding || !playing || reducedMotion()) return
    const image = canvas.current,
      stage = image?.parentElement,
      viewer = stage?.parentElement
    if (!image || !stage || !viewer || !viewer.animate) return
    const next = stage.getBoundingClientRect().height
    const shift = height - next
    if (shift < 2 || next < 1) return
    const end = viewer.getBoundingClientRect().height
    image.style.height = height + 'px'
    target(next)
    const animation = viewer.animate([{ height: end + shift + 'px' }, { height: end + 'px' }], {
      duration: rhythm.focus,
      easing: 'cubic-bezier(.22,.72,.24,1)',
    })
    let done = false
    const finish = () => {
      if (done) return
      done = true
      window.removeEventListener('resize', finish)
      animation.cancel()
      image.style.removeProperty('height')
      target(undefined)
      if (!image.isConnected) return
      const r = image.getBoundingClientRect()
      if (r.width && r.height) measure({ w: r.width, h: r.height })
    }
    window.addEventListener('resize', finish)
    animation.onfinish = finish
    return finish
  }, [key, finding, playing])
  return goal ?? height
}

// Preserve the part of the full picture a user pointed at until the route
// takes over. This is independent of manual zoom bookmarks and follow mode.
export function useFirstFrame(
  key: string,
  route: string,
  playing: boolean,
  wide: boolean,
  full: View,
  target: View,
  skip: boolean,
) {
  const previous = useRef({ key, route, wide })
  const last = useRef(full)
  const seen = useRef(full)
  const [fraction, update] = useState(1)
  const frame = useRef<number>()
  const finish = () => {
    if (frame.current != null) cancelAnimationFrame(frame.current)
    frame.current = undefined
    update(1)
  }
  useLayoutEffect(() => {
    const prior = previous.current
    previous.current = { key, route, wide }
    finish()
    const switching = prior.route !== route && playing
    if (wide || (!prior.wide && !switching) || prior.key !== key || skip || reducedMotion()) return
    last.current = seen.current
    const start = performance.now()
    const tick = (time: number) => {
      const t = clamp((time - start) / rhythm.focus)
      if (t === 1) return finish()
      update(focusEase(t))
      frame.current = requestAnimationFrame(tick)
    }
    tick(start)
    return () => {
      if (frame.current != null) cancelAnimationFrame(frame.current)
    }
  }, [key, route, wide, skip, playing])
  const v = wide
    ? full
    : fraction < 1 && !skip
      ? {
          x: mix(last.current.x, target.x, fraction),
          y: mix(last.current.y, target.y, fraction),
          scale: mix(last.current.scale, target.scale, fraction),
        }
      : target
  useLayoutEffect(() => {
    seen.current = v
  })
  return { v, finish }
}

export type Response = { at: XY; hold?: Hold; line?: Line; sweeping?: boolean; pause?: boolean }
export function ContactResponse({
  feedback,
  wall,
  playing,
  finding,
  current,
  step,
  width,
  height,
}: {
  feedback: Response
  wall: Wall
  playing: boolean
  finding: boolean
  current: Line
  step: number
  width: number
  height: number
}) {
  const { hold, line, at } = feedback
  const sailing = !!(line && finding)
  const paused = playing || feedback.pause
  const contact =
    hold && line && line.id === current.id && line.plan && !finding
      ? seekArrival(line.plan, hold.id, step)
      : undefined
  const color = line ? tone(line) : hold ? colors[hold.color] : '#c5fb5e'
  const label = sailing
    ? line.title
    : contact
      ? (contact.step ? '第 ' + contact.step + ' 步' : '起步') + ' · ' + limbs[contact.limb]
      : line?.title ||
        (finding && feedback.sweeping
          ? '移到岩点上'
          : hold
            ? '未归线'
            : finding
              ? '这里没有线路'
              : paused
                ? '暂停'
                : '播放')
  const mark = contact ? (
    contact.limb < 2 ? (
      <Hand />
    ) : (
      <Footprints />
    )
  ) : sailing ? (
    <Play />
  ) : line ? (
    <ScanLine />
  ) : hold || finding ? (
    <MapPin />
  ) : paused ? (
    <Pause />
  ) : (
    <Play />
  )
  // Finger occlusion matters most on a dense wall. Keep the photograph
  // out of the short-tap path, where the contour alone is sufficient.
  const detail = sailing && feedback.sweeping && hold && line ? { hold, line } : undefined
  const above = at.y > Math.min(height * 0.52, 116)
  const dx = detail ? 92 : 84
  const dy = detail ? 34 : 20
  const offset = detail ? 78 : above ? 61 : 66
  return (
    <div class="point-response" aria-hidden="true" style={{ '--mark': color }}>
      <b style={{ left: at.x, top: at.y }} />
      <span
        class={detail ? 'sweep-detail' : ''}
        style={{
          left: clamp(at.x, dx, width - dx),
          top: clamp(at.y + (above ? -offset : offset), dy, height - dy),
        }}
      >
        {detail ? (
          <>
            <HoldDetail hold={detail.hold} wall={wall} color={color} />
            <strong>{label}</strong>
            <small>{detail.line.ids.length} 个岩点</small>
            <em>
              <Play size={12} fill="currentColor" />
              松开播放
            </em>
          </>
        ) : (
          <>
            {mark}
            {label}
            {sailing && <em>播放</em>}
          </>
        )}
      </span>
    </div>
  )
}
export function FinderHint() {
  return (
    <div class="finder-hint">
      <Pointer size={16} />
      <span>点岩点，直接播放</span>
    </div>
  )
}
