import { useRef, useLayoutEffect, useState } from 'preact/hooks'
import { ArrowDownToLine, Box, Grid2x2, MoveHorizontal, Rotate3D, RotateCcw } from 'lucide-preact'
import { Modal, IconButton } from './controls.tsx'
import { Transport, type Player } from './Player.tsx'
import { LoopBar } from './ViewerTools.tsx'
import { Export } from './Export.tsx'
import { type Clip } from './motion.ts'
import { useStepTime } from './useStepTime.ts'
import { clamp, dist, mix, limbs, type XY, type Wall, type Line } from './model.ts'
import { initialLens, makeOrbit, yawAt, type Lens, type Orbit } from './orbit.ts'
import { focusEase, rhythm } from './kinetics.ts'
import { reducedMotion } from './effects.ts'
import { tone } from './draw.ts'
import { phaseAt } from './read.ts'

import type { WorkspaceView } from './viewport.ts'

type Props = {
  workspace: WorkspaceView
  wall: Wall
  line: Line
  clip: Clip
  player: Player
  image: HTMLImageElement
  close: () => void
}
type Touch = { start: XY; at: XY; moved: boolean; time: number; speed: number }
export function SpacePreview({ workspace, player: p, wall, line, clip, image, close }: Props) {
  const [exporting, share] = useState(false)
  const key = JSON.stringify([wall.id, line.id])
  const [lens, set] = useState(() => workspace.orbit?.get(key) ?? initialLens())
  const [touched, touch] = useState(() => !!workspace.orbit?.has(key))
  const latest = useRef(lens)
  latest.current = lens
  useLayoutEffect(
    () => () => {
      const views = (workspace.orbit ??= new Map())
      views.set(key, latest.current)
      if (views.size > 48) views.delete(views.keys().next().value!)
    },
    [workspace, key],
  )
  const exportPanel = () => {
    p.play(false)
    share(true)
  }
  const [size, resize] = useState({ w: 0, h: 0 })
  const [simple, wire] = useState(false)
  const [gap, warn] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const painter = useRef<Orbit>()
  const frame = useRef<number>()
  const lastTap = useRef(0)
  const touches = useRef(new Map<number, Touch>())
  const position = useStepTime(clip, p.position, p.playing || exporting) ?? p.position
  const step = Math.ceil(position),
    move = clip.moves[step - 1]
  const phase = phaseAt(clip, position)
  const target = move ? line.ids.indexOf(move.to) + 1 : line.ids.indexOf(line.start) + 1
  const yaw = yawAt(lens, position, clip)
  const stop = () => {
    if (frame.current != null) cancelAnimationFrame(frame.current)
    frame.current = undefined
  }
  function aim(towards: Lens, from: Lens = { ...lens, yaw, sweep: false }) {
    stop()
    if (reducedMotion()) return set({ ...towards, paper: lens.paper })
    const start = performance.now()
    set(from)
    const tick = (now: number) => {
      const t = (now - start) / rhythm.focus
      if (t >= 1) {
        set((prior) => ({ ...towards, paper: prior.paper }))
        frame.current = undefined
        return
      }
      const s = focusEase(t)
      set((previous) => ({
        ...towards,
        paper: previous.paper,
        sweep: false,
        yaw: mix(from.yaw, yawAt(towards, position, clip), s),
        pitch: mix(from.pitch, towards.pitch, s),
        zoom: mix(from.zoom, towards.zoom, s),
      }))
      frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }
  useLayoutEffect(() => {
    if (exporting) return
    const c = canvas.current!
    const scene = makeOrbit(wall, line, clip, image)
    painter.current = scene
    const measure = () => {
      const w = c.parentElement!.clientWidth,
        h = c.parentElement!.clientHeight
      if (w > 0 && h > 0) resize({ w, h })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(c.parentElement!)
    measure()
    const cancel = () => {
      touches.current.clear()
      stop()
      lastTap.current = 0
    }
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      cancel()
      observer.disconnect()
      scene.dispose()
      painter.current = undefined
    }
  }, [clip, exporting])
  useLayoutEffect(() => {
    if (!canvas.current || !painter.current || size.w < 1) return
    const scene = painter.current,
      c = canvas.current
    const dpr = Math.min(devicePixelRatio || 1, navigator.hardwareConcurrency <= 4 ? 1.5 : 2)
    const { w, h } = size
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
    }
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const strained = scene.paint(ctx, w, h, position, lens)
    if (strained !== gap) warn(strained)
    if (scene.simple !== simple) wire(scene.simple)
  }, [size, lens, position, exporting])
  const turn = (angle: number) => {
    touch(true)
    aim({ ...lens, yaw: angle, pitch: angle === 0 ? 0 : 8, sweep: false })
  }
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    stop()
    canvas.current!.setPointerCapture(e.pointerId)
    const at = { x: e.clientX, y: e.clientY }
    touches.current.set(e.pointerId, { start: at, at, moved: false, time: e.timeStamp, speed: 0 })
    if (touches.current.size > 1) for (const g of touches.current.values()) g.moved = true
  }
  const drag = (e: PointerEvent) => {
    const current = touches.current.get(e.pointerId)
    if (!current) return
    const at = { x: e.clientX, y: e.clientY }
    if (!current.moved && dist(at, current.start) < 4) return
    current.moved = true
    touch(true)
    const fingers = touches.current
    if (fingers.size === 1) {
      const dyaw = ((current.at.x - at.x) * 145) / size.w
      current.speed = dyaw / Math.max(8, e.timeStamp - current.time)
      current.time = e.timeStamp
      set({
        ...lens,
        yaw: clamp(yaw + dyaw, -76, 76),
        pitch: clamp(lens.pitch + ((at.y - current.at.y) * 105) / size.h, -32, 32),
        sweep: false,
      })
    } else if (fingers.size === 2) {
      const other = [...fingers.values()].find((f) => f !== current)!
      const ratio = dist(at, other.at) / Math.max(1, dist(current.at, other.at))
      set((prev) => ({ ...prev, zoom: clamp(prev.zoom * ratio, 0.73, 2.4) }))
      current.speed = other.speed = 0
    }
    current.at = at
  }
  const up = (e: PointerEvent) => {
    const g = touches.current.get(e.pointerId)
    if (!g) return
    touches.current.delete(e.pointerId)
    if (e.type !== 'pointerup' || touches.current.size) return
    if (!g.moved) {
      if (lastTap.current && e.timeStamp - lastTap.current < 280) {
        aim(initialLens())
        lastTap.current = 0
      } else lastTap.current = e.timeStamp
    } else if (!reducedMotion() && e.timeStamp - g.time < 92 && Math.abs(g.speed) > 0.08) {
      aim({ ...lens, yaw: clamp(yaw + clamp(79 * g.speed, -25, 25), -76, 76), sweep: false })
    }
  }
  if (exporting)
    return (
      <Export
        wall={wall}
        line={line}
        clip={clip}
        position={p.position}
        image={image}
        speed={p.speed}
        loop={p.loop}
        lens={lens}
        close={() => share(false)}
      />
    )
  return (
    <Modal title="空间预演" extra="orbit" close={close}>
      <div class="space-view" style={{ '--route': tone(line) }}>
        <div class="orbit-viewport">
          <canvas
            ref={canvas}
            role="img"
            tabIndex={0}
            aria-label={line.title + ' · 可旋转的三维姿势。拖动旋转，双击还原。'}
            data-surface={simple ? 'wire' : 'webgl'}
            onPointerDown={down}
            onPointerMove={drag}
            onPointerUp={up}
            onPointerCancel={up}
            onLostPointerCapture={up}
            onWheel={(e) => {
              e.preventDefault()
              touch(true)
              stop()
              set({ ...lens, zoom: clamp(lens.zoom * Math.exp(-e.deltaY * 0.002), 0.73, 2.4) })
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault()
                turn(clamp(yaw + (e.key === 'ArrowRight' ? 15 : -15), -76, 76))
              }
              if (e.key === 'Home') aim(initialLens())
            }}
          />
          <div class="orbit-badge glass">
            <Box size={16} />
            <span class="orbit-yaw">{Math.round(yaw)}°</span>
            {Math.abs(lens.zoom - 1) > 0.049 && <span class="orbit-zoom">{lens.zoom.toFixed(1)}×</span>}
            {simple && '线框'}
          </div>
          <div class="orbit-tools glass">
            <IconButton
              active={lens.paper}
              title="切换网格"
              onClick={() => set({ ...lens, paper: !lens.paper })}
            >
              <Grid2x2 />
            </IconButton>
            <IconButton title="还原视角" onClick={() => aim(initialLens())}>
              <RotateCcw />
            </IconButton>
          </div>
          {p.loop && <LoopBar player={p} />}
          {gap ? (
            <div class="orbit-gap">跨度偏大，核对支点</div>
          ) : (
            !touched &&
            !p.playing && (
              <div class="orbit-hint">
                <MoveHorizontal />
                拖动旋转 · 双击还原
              </div>
            )
          )}
        </div>
        <Transport player={p} clip={clip} line={line} onPlay={() => touch(true)} />
      </div>
      <div class="orbit-current">
        <div>
          <b>
            {move ? limbs[move.limb] : '起步'} · {target ? '#' + target : '地面'}
          </b>
          <span>{phase.text}</span>
        </div>
        <button class="soft orbit-save" onClick={exportPanel}>
          <ArrowDownToLine />
          导出此视角
        </button>
      </div>
      <div class="angles" role="group" aria-label="观察角度">
        {([-60, 0, 60] as const).map((a, i) => (
          <button key={a} aria-pressed={!lens.sweep && Math.abs(yaw - a) < 0.5} onClick={() => turn(a)}>
            {['左侧', '正面', '右侧'][i]}
          </button>
        ))}
        <button
          aria-pressed={lens.sweep}
          onClick={() => {
            touch(true)
            if (lens.sweep) {
              stop()
              set({ ...lens, yaw, sweep: false })
            } else aim({ ...lens, sweep: true })
          }}
        >
          <Rotate3D />
          自动环绕
        </button>
      </div>
      <p class="orbit-disclaimer">岩点来自照片。墙面按平面处理，身体深度为动作示意。</p>
    </Modal>
  )
}
