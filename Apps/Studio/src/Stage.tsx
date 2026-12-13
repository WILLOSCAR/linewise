import { useRef, useLayoutEffect, useMemo, useState } from 'preact/hooks'
import {
  ArrowDownToLine,
  ChevronDown,
  Check,
  Crop,
  Eye,
  EyeOff,
  Focus,
  Layers3,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  ScanLine,
  Settings2,
  X,
  Undo2,
  SunMedium,
  Route,
  Crosshair,
} from 'lucide-preact'
import { clamp, dist, selected } from './model.ts'
import type { XY, Hold, Limb } from './model.ts'
import { poseAt, dragPose } from './motion.ts'
import type { Handle } from './motion.ts'
import { underFinger } from './retouch.ts'
import { draw, frameView, followView, nearest, unproject, projected } from './draw.ts'
import type { Scene, Layers } from './draw.ts'
import { IconButton, Brand } from './controls.tsx'
import { useBackLayer, usePopover } from './navigation.ts'
import { useCamera } from './useCamera.ts'
import { useStepTime } from './useStepTime.ts'
import type { WorkspaceView } from './viewport.ts'
import { reducedMotion } from './effects.ts'
import { projection, rectangle, cropCorners, dragCorner } from './rectify.ts'
import { samples } from './photo.ts'
import { Inspector } from './Inspector.tsx'
import type { InspectCommand } from './Inspector.tsx'
import { CompareControl, LoopBar, Phase } from './ViewerTools.tsx'
import type { Player } from './Player.tsx'
import type { Display } from './compare.ts'
import { useReveal } from './reveal.ts'
import { intentAt, aimedHold, routeOf } from './aim.ts'
import { ContactResponse, FinderHint, useFirstFrame, usePlayerBounds } from './Pointing.tsx'
import type { Response } from './Pointing.tsx'
import { preference, remember } from './preferences.ts'
import type { Crop as Rect } from './photo.ts'

type Props = Omit<Scene, 'pulse' | 'original' | 'layers' | 'crop'> & {
  suspended: boolean
  finding: boolean
  leaveFinder: () => void
  runLine: (id: string) => void
  workspace: WorkspaceView
  expand: boolean
  player: Player
  view: (value: Display) => void
  inspecting?: Hold
  dismiss: () => void
  seek: (step: number) => void
  correct: (command: InspectCommand) => void
  supplement?: (at: XY, existing?: Hold) => void
  pick: (id: string) => void
  toggle: () => void
  playing: boolean
  open: () => void
  settings: () => void
  handle: (part: Handle, xy: XY, to?: number) => void
  halt: () => void
  tap: (point: XY, hold?: Hold) => void
  drag: (hold: Hold, p: XY) => void
  readCrop: (box: Rect) => void
}
const inspectionDelay = 450
type Gesture = {
  timer?: number
  precision?: boolean
  sweeping?: boolean
  corner?: { index: number; points: XY[]; offset: XY }
  second?: boolean
  multitouch?: boolean
  flick?: { point: XY; time: number }[]
  began: number
  start: XY
  last: XY
  held?: Hold
  part?: Handle
  dragged: boolean
}
export function Stage(p: Props) {
  const canvas = useRef<HTMLCanvasElement>(null),
    { wall, line } = p
  const [{ w, h }, size] = useState({ w: 1, h: 1 })
  const key = JSON.stringify([wall.id, line.id])
  const [layers, updateLayers] = useState<Layers>(
    p.workspace.layers ?? {
      person: true,
      path: true,
      center: true,
      ghost: false,
      next: false,
      follow: preference('follow') === 'on',
      wire: preference('wire') === 'on',
      spotlight: preference('spotlight') !== 'off',
      others: false,
      numbers: false,
      isolate: false,
    },
  )
  function setLayers(next: Layers) {
    p.workspace.layers = next
    updateLayers(next)
  }
  const [menu, setMenu] = useState(false),
    [original, setOriginal] = useState(false)
  const [adjustCorner, placeCorner] = useState<XY>()
  const [crop, setCrop] = useState<XY[] | undefined>()
  const [perspective, straighten] = useState(false),
    [light, brighten] = useState(false)

  const between = useStepTime(
    p.clip,
    p.position,
    p.playing || p.editing || p.adjusting != null || p.suspended,
  )
  const [feedback, respond] = useState<Response>()
  const [press, pending] = useState<XY & { ready?: boolean }>()
  const touches = useRef(new Map<number, Gesture>())
  const [poseDrag, setPoseDrag] = useState<{ part: Handle; xy: XY }>()
  const [moving, move] = useState<{ id: number; point: XY }>()
  const controls =
    innerWidth > 840 ? 'desktop' : matchMedia('(pointer: coarse)').matches ? 'phone' : 'tablet'
  const finding = p.finding && !crop && !original && !layers.isolate
  const frameHeight = usePlayerBounds(canvas, wall.id, !!finding, p.playing, h, size)
  const base = useMemo(
    () =>
      frameView(
        wall,
        line,
        w,
        frameHeight,
        false,
        p.editing ? undefined : p.clip,
        p.comparison,
        controls,
      ),
    [wall.holds, line, w, frameHeight, p.editing, p.clip, p.comparison, controls],
  )
  const camera = useCamera(p.workspace, key, wall, base, w, h, () => {
    if (layers.follow) {
      setLayers({ ...layers, follow: false })
      remember('follow', 'off')
    }
  })
  const { view } = camera
  const canAdd =
    !!p.supplement &&
    !p.finding &&
    !p.playing &&
    !p.comparison &&
    !p.inspecting &&
    !p.editing &&
    p.adjusting == null &&
    !p.suspended
  const priorTap = useRef<{ at: XY; timer: number }>()
  const clearTap = () => {
    clearTimeout(priorTap.current?.timer)
    priorTap.current = undefined
    respond(undefined)
  }
  const position = between ?? p.position
  const tracking = layers.follow && !p.editing && p.adjusting == null && p.clip
  const full = frameView(wall, line, w, h, true)
  const normal = tracking
    ? followView(wall, tracking, position, w, frameHeight, base, p.comparison, controls)
    : base
  const intro = useFirstFrame(
    wall.id,
    line.id,
    p.playing,
    !!finding,
    view ?? full,
    normal,
    !!crop || !!view || p.editing || !!p.comparison || original,
  )
  const v = crop ? full : (view ?? intro.v)
  const bounded = (p: XY) => ({
    x: clamp(p.x, v.x, v.x + v.scale * wall.width),
    y: clamp(p.y, v.y, v.y + v.scale * wall.height),
  })
  useLayoutEffect(() => {
    const ref = canvas.current!
    const measure = () => {
      const rect = ref.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0)
        size((old) =>
          old.w === rect.width && old.h === rect.height ? old : { w: rect.width, h: rect.height },
        )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(ref)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    setOriginal(false)
    placeCorner(undefined)
    setMenu(false)
  }, [w, h, line.id, wall.id])
  useLayoutEffect(() => {
    setOriginal(false)
    setCrop(undefined)
  }, [p.editing, p.adjusting, line.id, wall.id])
  // Cancel a pending touch if the view changes beneath it, or if the app is
  // backgrounded. A late pointerup must never edit a different photo.
  useLayoutEffect(() => {
    const cancel = () => {
      for (const gesture of touches.current.values()) clearTimeout(gesture.timer)
      touches.current.clear()
      move(undefined)
      setPoseDrag(undefined)
      placeCorner(undefined)
      pending(undefined)
      camera.stop()
      clearTap()
    }
    const interrupt = (e: PointerEvent) => {
      if (e.target !== canvas.current) {
        if (touches.current.size) cancel()
        else {
          clearTap()
          camera.stop()
        }
      }
    }
    window.addEventListener('pointerdown', interrupt, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('pointerdown', interrupt, true)
      window.removeEventListener('blur', cancel)
      cancel()
    }
  }, [
    p.editing,
    p.adjusting,
    p.suspended,
    line.id,
    wall.id,
    w,
    h,
    !!crop,
    original,
    finding,
    !!p.supplement,
  ])
  const resume = useRef(p.workspace.seen === key ? key : null)
  if (key !== resume.current) resume.current = null
  p.workspace.seen = key
  const transition = useReveal(
    canvas,
    wall.id,
    line.id,
    w > 2 && h > 2,
    !resume.current &&
      !p.playing &&
      !p.editing &&
      !crop &&
      !original &&
      p.adjusting == null &&
      !p.comparison &&
      !p.inspecting,
  )
  // An explicit seek while the line is drawing takes priority over its introduction.
  const shown = useRef({ wall: wall.id, line: line.id, t: p.position })
  useLayoutEffect(() => {
    const last = shown.current
    if (wall.id === last.wall && line.id === last.line && p.position !== last.t && transition.amount < 1)
      transition.finish()
    shown.current = { wall: wall.id, line: line.id, t: p.position }
  }, [wall.id, line.id, p.position])
  const follow = () => {
    p.leaveFinder()
    const on = !layers.follow
    setLayers({ ...layers, follow: on })
    camera.stop()
    camera.reset()
    remember('follow', on ? 'on' : 'off')
    transition.finish()
  }
  useBackLayer(!!crop, 30, () => setCrop(undefined))
  useBackLayer(original, 31, () => setOriginal(false))
  usePopover(menu, 40, '.layer-menu,.layer-toggle', () => setMenu(false))
  useLayoutEffect(() => {
    if (p.suspended) return
    const ref = canvas.current!,
      dpr = Math.min(devicePixelRatio || 1, navigator.hardwareConcurrency <= 4 ? 1.65 : 2.5)
    const c = ref.getContext('2d')!
    if (ref.width !== Math.round(w * dpr) || ref.height !== Math.round(h * dpr)) {
      ref.width = Math.round(w * dpr)
      ref.height = Math.round(h * dpr)
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    const preview =
      poseDrag && p.clip && p.adjusting != null
        ? dragPose(
            p.clip,
            clamp(Math.ceil(p.position), 0, p.clip.moves.length),
            poseDrag.part,
            poseDrag.xy,
          )
        : undefined
    const proposal = feedback?.line
    const previewLine = proposal && proposal.id !== line.id
    draw(c, w, h, v, {
      ...p,
      line: previewLine ? proposal : line,
      clip: previewLine ? undefined : p.clip,
      comparison: previewLine ? undefined : p.comparison,
      position: previewLine ? 0 : position,
      overview: !!finding,
      focus: feedback?.hold?.id ?? p.inspecting?.id ?? p.focus,
      reveal: transition.amount,
      follow: tracking && !view ? { base, controls } : undefined,
      preview,
      original,
      crop,
      layers: finding
        ? { ...layers, others: !proposal, spotlight: false, person: false, center: false, ghost: false }
        : p.comparison
          ? { ...layers, person: true }
          : layers,
      showRetained: !p.playing && !p.editing && between == null,
      pulse: p.playing || between != null ? Math.sin(position * Math.PI) ** 2 : 0,
    })
    if (transition.transfer && transition.amount < 0.45) {
      c.save()
      c.globalAlpha = 1 - transition.amount / 0.45
      c.drawImage(transition.transfer, 0, 0, w, h)
      c.restore()
    }
    if (crop) {
      c.save()
      c.fillStyle = '#06091287'
      c.beginPath()
      c.rect(0, 0, w, h)
      const corners = cropCorners(crop, perspective).map((p) => projected(p, v))
      if (corners.length > 2) {
        c.moveTo(corners[0].x, corners[0].y)
        for (const pt of corners.slice(1)) c.lineTo(pt.x, pt.y)
        c.closePath()
      }
      if (corners.length) c.fill('evenodd')
      c.strokeStyle = '#c2f75b'
      c.lineWidth = 2
      if (corners.length) {
        c.beginPath()
        for (const pt of corners) c.lineTo(pt.x, pt.y)
        if (corners.length === 4) c.closePath()
        c.stroke()
      }
      for (const [i, pt] of corners.entries()) {
        c.beginPath()
        c.arc(pt.x, pt.y, perspective ? 10 : 5, 0, 2 * Math.PI)
        c.fillStyle = '#c2f75b'
        c.fill()
        if (perspective) {
          c.fillStyle = '#12170d'
          c.textAlign = 'center'
          c.textBaseline = 'middle'
          c.font = 'bold 11px Arial'
          c.fillText(String(i + 1), pt.x, pt.y + 0.5)
        }
      }
      c.restore()
    }
    if (poseDrag && poseDrag.part !== 'hips') {
      const snap = nearest(selected(wall, line), poseDrag.xy, v)
      if (snap) {
        const pt = projected(snap, v)
        c.beginPath()
        c.arc(pt.x, pt.y, Math.max(22, snap.radius * v.scale + 8), 0, 2 * Math.PI)
        c.strokeStyle = '#c2f75b'
        c.lineWidth = 3
        c.stroke()
      }
    }
    if (moving) {
      c.beginPath()
      c.arc(moving.point.x, moving.point.y, 14, 0, 2 * Math.PI)
      c.strokeStyle = '#fff'
      c.lineWidth = 2
      c.stroke()
    }
    const cursor =
      adjustCorner ??
      (press?.ready ? press : undefined) ??
      moving?.point ??
      (poseDrag && poseDrag.part !== 'hips' ? projected(poseDrag.xy, v) : undefined)
    if (cursor) {
      const r = Math.min(51, Math.min(w, h) * 0.135)
      const x = clamp(cursor.x, r + 6, w - r - 6)
      const y = cursor.y > r * 2 + 38 ? cursor.y - r - 35 : cursor.y + r + 35
      c.save()
      c.beginPath()
      c.arc(x, y, r, 0, Math.PI * 2)
      c.clip()
      c.fillStyle = '#101416'
      c.fillRect(x - r, y - r, 2 * r, 2 * r)
      const factor = press?.ready ? 3.25 : 2.35
      c.drawImage(
        p.image,
        x + (v.x - cursor.x) * factor,
        y + (v.y - cursor.y) * factor,
        wall.width * v.scale * factor,
        wall.height * v.scale * factor,
      )
      c.strokeStyle = '#fff'
      c.lineWidth = 3
      c.stroke()
      c.beginPath()
      c.arc(x, y, 7, 0, Math.PI * 2)
      c.moveTo(x - 13, y)
      c.lineTo(x + 13, y)
      c.moveTo(x, y - 13)
      c.lineTo(x, y + 13)
      c.strokeStyle = '#091118'
      c.lineWidth = 3.6
      c.stroke()
      c.strokeStyle = '#c5fb5e'
      c.lineWidth = 1.6
      c.stroke()
      c.restore()
      if (press?.ready) {
        c.save()
        const edge = y < cursor.y ? y + r - 7 : y - r + 7
        c.fillStyle = '#091110'
        c.beginPath()
        const bubble = p.editing ? '松开补点' : '松开补到' + line.color + '线'
        const span = p.editing ? 40 : 48,
          center = clamp(x, span + 5, w - span - 5)
        c.roundRect(center - span, edge - 11, span * 2, 22, 11)
        c.fill()
        c.fillStyle = '#c5fb5e'
        c.font = '600 12px system-ui'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(bubble, center, edge)
        c.restore()
      }
    }
  })
  function local(e: PointerEvent | WheelEvent) {
    const r = canvas.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  function hit(point: XY) {
    if (finding) {
      return aimedHold(wall, intentAt(projected(point, v), v, wall.width, wall.height))
    }
    return underFinger(
      selected(wall, line),
      layers.isolate && !p.editing ? [] : wall.holds.filter((h) => h.source !== 'user'),
      point,
      v.scale,
    )
  }
  const sweep = (at: XY) => {
    const hold = hit(unproject(at, v))
    respond({ at, hold, line: hold && routeOf(wall, hold), sweeping: true })
  }
  const pointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || p.suspended) return
    intro.finish()
    transition.finish()
    camera.stop()
    setMenu(false)
    canvas.current!.setPointerCapture(e.pointerId)
    const start = local(e),
      item = hit(unproject(start, v))
    const held = p.editing && item && line.ids.includes(item.id) ? item : undefined
    let part: Handle | undefined
    if (!crop && !original && p.adjusting != null && p.clip) {
      const pose = poseAt(p.clip, p.position)
      let gap = 22
      for (const [i, tip] of [...pose.tips, pose.pelvis].entries()) {
        const d = dist(start, projected(tip, v)) - (i === p.adjusting ? 3 : 0)
        if (d < gap) {
          part = i === 4 ? 'hips' : (i as Limb)
          gap = d
        }
      }
    }
    const second =
      priorTap.current != null && dist(start, priorTap.current.at) < 26 && !touches.current.size
    clearTap()
    if (
      !second &&
      !crop &&
      !original &&
      !p.editing &&
      p.adjusting == null &&
      !p.comparison &&
      !touches.current.size &&
      !p.inspecting &&
      dist(bounded(start), start) < 0.01
    ) {
      const owner = item ? routeOf(wall, item) : undefined
      respond({ at: start, hold: item, line: owner })
    }
    touches.current.set(e.pointerId, {
      second,
      began: performance.now(),
      start,
      last: start,
      dragged: false,
      held,
      part,
    })
    if (
      finding &&
      !second &&
      !menu &&
      touches.current.size === 1 &&
      dist(bounded(start), start) < 0.01
    ) {
      const g = touches.current.get(e.pointerId)!
      g.timer = window.setTimeout(() => {
        if (g.dragged || touches.current.size !== 1 || touches.current.get(e.pointerId) !== g) return
        g.sweeping = true
        sweep(g.last)
      }, 260)
    } else if (
      !crop &&
      !original &&
      (p.editing || (canAdd && !second && !menu && (!item || !line.ids.includes(item.id)))) &&
      !held &&
      touches.current.size === 1 &&
      dist(bounded(start), start) < 0.01
    ) {
      const gesture = touches.current.get(e.pointerId)!
      pending(start)
      gesture.timer = window.setTimeout(() => {
        if (
          gesture.dragged ||
          touches.current.size !== 1 ||
          touches.current.get(e.pointerId) !== gesture
        )
          return
        gesture.precision = true
        respond(undefined)
        pending({ ...gesture.last, ready: true })
      }, inspectionDelay)
    } else pending(undefined)
    if (crop && touches.current.size === 1) {
      const points = cropCorners(crop, perspective).map((pt) => projected(pt, v))
      const index = points
        .map((pt, i) => ({ i, d: dist(pt, start) }))
        .filter((a) => a.d < 23)
        .sort((a, b) => a.d - b.d)[0]?.i
      if (index != null) {
        const pt = points[index]
        touches.current.get(e.pointerId)!.corner = {
          index,
          points: crop,
          offset: { x: pt.x - start.x, y: pt.y - start.y },
        }
        placeCorner(pt)
      } else if (!perspective) {
        const pt = unproject(bounded(start), v)
        setCrop([pt, pt])
      } else if (crop.length < 4) placeCorner(bounded(start))
    }
    if (touches.current.size > 1) {
      setPoseDrag(undefined)
      move(undefined)
      for (const g of touches.current.values()) {
        clearTimeout(g.timer)
        g.precision = false
        g.sweeping = false
        g.multitouch = true
        g.second = false
        g.dragged = true
        g.part = undefined
        g.held = undefined
      }
    }
  }
  const pointerMove = (e: PointerEvent) => {
    const g = touches.current.get(e.pointerId)
    if (!g) return
    const point = local(e)
    if (g.sweeping) {
      sweep(point)
      g.last = point
      return
    }
    if (g.precision) {
      // Once the magnifier is visible, sliding adjusts the new contact.
      // Leaving the wall is a non-destructive way to cancel the gesture.
      pending(dist(bounded(point), point) < 0.01 ? { ...point, ready: true } : undefined)
      g.last = point
      return
    }
    if (dist(g.start, point) > (g.timer != null && e.pointerType === 'touch' ? 7 : 5)) {
      clearTimeout(g.timer)
      g.dragged = true
      if (feedback) respond(undefined)
      if (press) pending(undefined)
    }
    if (g.dragged && p.inspecting) p.dismiss()
    if (crop) {
      if (touches.current.size > 1) return
      if (g.corner) {
        const { points, index, offset } = g.corner
        const tip = bounded({ x: point.x + offset.x, y: point.y + offset.y })
        setCrop(dragCorner(points, perspective, index, unproject(tip, v)))
        placeCorner(tip)
      } else if (!perspective) setCrop([unproject(bounded(g.start), v), unproject(bounded(point), v)])
      else if (crop.length < 4) placeCorner(bounded(point))
    } else if (touches.current.size === 2) {
      const other = [...touches.current.values()].find((el) => el !== g)!
      const center = { x: (other.last.x + point.x) / 2, y: (other.last.y + point.y) / 2 }
      const prior = { x: (other.last.x + g.last.x) / 2, y: (other.last.y + g.last.y) / 2 }
      camera.zoom(v, dist(other.last, point) / Math.max(1, dist(other.last, g.last)), center, prior)
      move(undefined)
    } else if (g.dragged && g.part != null) {
      setPoseDrag({ part: g.part, xy: unproject(bounded(point), v) })
    } else if (g.dragged && g.held) move({ id: g.held.id, point })
    else if (g.dragged) {
      camera.move(camera.limit({ ...v, x: v.x + point.x - g.last.x, y: v.y + point.y - g.last.y }))
      if (!g.multitouch && e.pointerType === 'touch' && !p.editing && p.adjusting == null) {
        const trace = (g.flick ??= [])
        trace.push({ time: e.timeStamp, point })
        while (trace.length > 1 && e.timeStamp - trace[0].time > 96) trace.shift()
      }
    }
    g.last = point
  }
  const pointerUp = (e: PointerEvent) => {
    const g = touches.current.get(e.pointerId)
    touches.current.delete(e.pointerId)
    clearTimeout(g?.timer)
    pending(undefined)
    const point = unproject(local(e), v)
    respond(undefined)
    placeCorner(undefined)
    if (g && !g.corner && crop && perspective && crop.length < 4 && e.type === 'pointerup')
      setCrop([...crop, unproject(bounded(local(e)), v)])
    if (g && !crop && !original && e.type === 'pointerup') {
      if (g.dragged && g.part != null) {
        const xy = unproject(bounded(local(e)), v)
        p.handle(g.part, xy, nearest(selected(wall, line), xy, v)?.id)
      }
      if (moving && g.held && g.dragged) p.drag(g.held, point)
      if (g.dragged && g.flick?.length && !g.multitouch && !reducedMotion()) {
        const start = g.flick[0],
          dt = e.timeStamp - start.time
        if (dt > 16 && dt < 110 && dist(g.last, start.point) > 12) {
          const strength = Math.min(95 / dt, (Math.min(w, h) * 0.36) / dist(g.last, start.point))
          camera.glide(
            v,
            camera.limit({
              ...v,
              x: v.x + (g.last.x - start.point.x) * strength,
              y: v.y + (g.last.y - start.point.y) * strength,
            }),
          )
        }
      }
      if (
        !g.dragged &&
        point.x >= 0 &&
        point.x <= wall.width &&
        point.y >= 0 &&
        point.y <= wall.height
      ) {
        const grip =
          g.precision || (p.editing && g.timer != null && performance.now() - g.began >= inspectionDelay)
            ? undefined
            : hit(point)
        const at = local(e)
        if (g.precision && !p.editing) {
          if (!canAdd) return
          // Respect an unambiguous existing contour. A press on a volume
          // may instead be a small unrecognised grip attached to its face.
          const existing = hit(point)
          if (!existing || !line.ids.includes(existing.id))
            p.supplement?.(point, existing?.source === 'volume' ? undefined : existing)
          return
        }
        if (p.editing || p.adjusting != null) p.tap(point, grip)
        else if (g.second) {
          p.dismiss()
          p.player.play(false)
          const origin = finding ? full : base
          if (v.scale > origin.scale * 1.18) camera.glide(v, finding ? full : undefined)
          else camera.zoom(v, (2.35 * origin.scale) / v.scale, at, at, true)
        } else {
          // The contour and action are visible on contact. Only persist a
          // selection once a second tap can no longer turn it into a zoom.
          const owner = grip && routeOf(wall, grip)
          const choose = () => {
            if (finding && owner) {
              camera.reset()
              p.runLine(owner.id)
            }
          }
          if (g.sweeping) {
            choose()
            return
          }
          // Pause at lift, not after the double-tap timeout. A background
          // tap on the initial overview never plays an unrelated line.
          const pause = p.playing && !grip
          if (pause) p.player.play(false)
          if (!p.comparison && !p.inspecting) respond({ at, hold: grip, line: owner, pause })
          priorTap.current = {
            at,
            timer: window.setTimeout(() => {
              priorTap.current = undefined
              respond(undefined)
              if (finding && owner) choose()
              else if (!pause && (!finding || grip)) p.tap(point, grip)
            }, 220),
          }
        }
      }
    }
    setPoseDrag(undefined)
    move(undefined)
  }
  function selection(): Rect | undefined {
    const all = { x: 0, y: 0, width: wall.width, height: wall.height, light }
    if (!crop?.length) return light && !perspective ? all : undefined
    const corners = crop
    if (perspective) {
      if (corners.length < 4) return
      try {
        projection(corners)
      } catch {
        return
      }
      const size = rectangle(corners)
      return Math.min(size.width, size.height) >= 40 ? { ...all, corners } : undefined
    }
    if (corners.length < 2) return
    const [a, b] = corners
    const x = Math.min(a.x, b.x),
      y = Math.min(a.y, b.y)
    const width = Math.abs(a.x - b.x),
      height = Math.abs(a.y - b.y)
    if (Math.min(width, height) >= 40) return { x, y, width, height, light }
  }
  const region = selection()
  const instruction = perspective
    ? ['点击左上角', '点击右上角', '点击右下角', '点击左下角', '请顺时针选取四角'][crop?.length ?? 0]
    : crop?.length
      ? '请拖出更大的选区'
      : '在墙面拖出选区'
  const label = wall.sample == null ? '我的岩墙' : samples[wall.sample].name
  return (
    <div
      class={
        'stage' +
        (finding ? ' finding' : '') +
        (wall.width > wall.height ? ' landscape-wall' : '') +
        (p.playing && !menu ? ' playing' : '') +
        (p.adjusting != null ? ' tweaking' : '') +
        (crop ? ' cropping' : '') +
        (crop && light ? ' bright' : '')
      }
    >
      <div class="backdrop" style={{ backgroundImage: 'url(' + wall.image + ')' }} />
      <canvas
        ref={canvas}
        role="img"
        aria-label={label + ' · ' + line.title + ' · ' + line.ids.length + ' 个岩点'}
        onWheel={(e) => {
          e.preventDefault()
          if (!crop) {
            p.dismiss()
            transition.finish()
          }
          if (!crop) camera.zoom(v, Math.exp(-e.deltaY * 0.0025), local(e))
        }}
        onContextMenu={(e) => {
          if (p.editing || finding || canAdd) e.preventDefault()
        }}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={pointerUp}
      />
      {feedback && !original && !crop && (
        <ContactResponse
          wall={wall}
          feedback={feedback}
          current={line}
          step={p.position}
          playing={p.playing}
          finding={!!finding}
          width={w}
          height={h}
        />
      )}
      {finding && !feedback && !menu && <FinderHint />}
      {press && (
        <div
          class="press-meter"
          data-ready={press.ready ? 'yes' : 'no'}
          style={{ left: press.x, top: press.y }}
        >
          <svg viewBox="0 0 48 48">
            <circle cx={24} cy={24} r={21} pathLength={1} />
          </svg>
        </div>
      )}
      {crop && (
        <div class="glass crop-modes">
          <button
            class={!perspective ? 'on' : ''}
            onClick={() => {
              straighten(false)
              setCrop([])
            }}
          >
            框选
          </button>
          <button
            class={perspective ? 'on' : ''}
            onClick={() => {
              straighten(true)
              setCrop([])
            }}
          >
            透视校正
          </button>
          <button aria-pressed={light} class={light ? 'on' : ''} onClick={() => brighten(!light)}>
            <SunMedium size={16} />
            提亮
          </button>
          <IconButton title="取消框选" onClick={() => setCrop(undefined)}>
            <X />
          </IconButton>
        </div>
      )}
      <div class="stage-top floating">
        <button
          class="glass wall-picker"
          onClick={() => {
            p.dismiss()
            p.open()
          }}
        >
          <Brand compact />
          <span class="wall-name">
            <ScanLine size={17} />
            {wall.sample != null && <span class="sample-label">示例</span>}
            {label}
            <ChevronDown size={14} />
          </span>
        </button>
        <div class="glass tool-row">
          <IconButton
            title={original ? '恢复标记' : '查看原图'}
            active={original}
            onClick={() => {
              p.dismiss()
              setOriginal(!original)
              setMenu(false)
            }}
          >
            {original ? <EyeOff /> : <Eye />}
          </IconButton>
          <IconButton
            title="图层"
            extra="layer-toggle"
            active={menu}
            onClick={() => {
              p.dismiss()
              setMenu(!menu)
            }}
          >
            <Layers3 />
          </IconButton>
          <IconButton title={p.expand ? '退出全屏' : '全屏预演'} onClick={p.toggle}>
            {p.expand ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
        </div>
      </div>
      {menu && (
        <div class="layer-menu glass">
          {!p.editing && p.clip && (
            <button
              class="trace-control"
              onClick={() => {
                p.halt()
                setMenu(false)
                setOriginal(false)
                setLayers({ ...layers, path: true })
                resume.current = null
                transition.restart()
              }}
            >
              <Route />
              重绘线路
            </button>
          )}
          {(
            [
              ['person', '攀爬人形'],
              ['follow', '镜头跟随'],
              ['spotlight', '动作聚光'],
              ['path', '线路和轨迹'],
              ['numbers', '岩点编号'],
              ['center', '重心轨迹'],
              ['ghost', '上一姿势'],
              ['next', '下一姿势'],
              ['wire', '简笔骨架'],
              ['others', '其他线路'],
              ['isolate', '只看这条线'],
            ] as [keyof Layers, string][]
          )
            .filter(([k]) => k !== 'follow' || (p.clip && !p.editing && p.adjusting == null))
            .map(([key, label]) => (
              <button
                key={key}
                aria-pressed={layers[key]}
                onClick={() => {
                  setOriginal(false)
                  if (key === 'follow') {
                    follow()
                    return
                  }
                  p.leaveFinder()
                  if (key === 'wire' || key === 'spotlight') remember(key, layers[key] ? 'off' : 'on')
                  const next = { ...layers, [key]: !layers[key] }
                  if (key === 'others' && next.others) next.isolate = false
                  if (key === 'isolate' && next.isolate) next.others = false
                  setLayers(next)
                }}
              >
                {label}
                {layers[key] && <Check size={17} />}
              </button>
            ))}
        </div>
      )}
      {p.inspecting && !crop && !original && !p.playing && p.adjusting == null && !p.editing && (
        <Inspector
          key={p.inspecting.id}
          hold={p.inspecting}
          clip={p.comparison ? undefined : p.clip}
          image={p.image}
          position={p.position}
          line={line}
          wall={wall}
          point={projected(p.inspecting, v)}
          size={w + 'x' + h}
          close={p.dismiss}
          act={p.correct}
          seek={p.seek}
          pick={p.pick}
        />
      )}
      {p.player.loop && !p.editing && !crop && !menu && <LoopBar player={p.player} />}
      {p.comparison && !crop && !original && !menu && (
        <CompareControl
          compare={p.comparison}
          display={p.display ?? 'both'}
          view={p.view}
          position={position}
        />
      )}
      {p.clip && p.playing && !original && !crop && !menu && !p.comparison && (
        <Phase clip={p.clip} position={position} line={line} />
      )}
      <div class="glass tools">
        {p.clip && !p.editing && p.adjusting == null && (
          <IconButton
            title={layers.follow ? '关闭跟随' : '跟随动作'}
            active={layers.follow}
            onClick={follow}
          >
            <Crosshair />
          </IconButton>
        )}
        <IconButton
          extra="zoom-button"
          title="放大"
          onClick={() => camera.zoom(v, 1.28, undefined, undefined, true)}
        >
          <Plus />
        </IconButton>
        <IconButton
          extra="zoom-button"
          title="缩小"
          onClick={() => camera.zoom(v, 0.78, undefined, undefined, true)}
        >
          <Minus />
        </IconButton>
        <IconButton
          title="适应窗口"
          onClick={() =>
            finding
              ? camera.glide(v, full)
              : camera.glide(v, view || tracking ? undefined : frameView(wall, line, w, h, true))
          }
        >
          <Focus />
        </IconButton>
      </div>
      <div class="stage-bottom floating">
        {!crop && (
          <div class="glass tool-row">
            <button
              class="body-settings"
              aria-label={wall.profile.height + ' cm'}
              title="身高与画面比例"
              onClick={p.settings}
            >
              <Settings2 size={16} />
              <span>
                {wall.profile.height}
                <span class="units"> cm</span>
              </span>
            </button>
            <IconButton
              title="框选精读"
              onClick={() => {
                p.dismiss()
                p.halt()
                setCrop([])
                straighten(false)
                brighten(false)
                setOriginal(false)
                setMenu(false)
              }}
            >
              <Crop />
            </IconButton>
          </div>
        )}
        {crop && (
          <div class="glass tool-row crop">
            {crop.length > 0 && (
              <IconButton title="重选" onClick={() => setCrop(perspective ? crop.slice(0, -1) : [])}>
                <Undo2 />
              </IconButton>
            )}
            {!region ? (
              <span>{instruction}</span>
            ) : (
              <button
                class="on"
                onClick={() => {
                  setCrop(undefined)
                  p.readCrop(region)
                }}
              >
                <ArrowDownToLine />
                {perspective ? '校正并精读' : crop.length ? '精读选区' : '提亮整张照片'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
