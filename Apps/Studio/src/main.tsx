import { render } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  ArrowUpRight,
  Bookmark,
  Star,
  Camera,
  Check,
  ChevronDown,
  CircleHelp,
  Download,
  Ellipsis,
  FileImage,
  Film,
  Flag,
  ImagePlus,
  Layers,
  Library,
  LoaderCircle,
  NotebookPen,
  PencilLine,
  Grid2x2,
  Play,
  Plus,
  RotateCcw,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-preact'
import { active, colors, limbs } from './model.ts'
import type { Hold, Limb, Line, Plan, Wall, XY, Profile, Color } from './model.ts'
import {
  current,
  updateLine,
  newLine,
  revise,
  branch,
  prepare,
  restoreEdits,
  suggestHolds,
} from './editor.ts'
import { recommendOpening } from './recommend.ts'
import { refineTap } from './retouch.ts'
import { wantedRoute, resumeAfterCorrection } from './aim.ts'
import type { Intent } from './aim.ts'
import { readWall, localMask, samples, loadImage, notices, assetsReady } from './photo.ts'
import type { Crop } from './photo.ts'
import { download, loadWalls, saveWall, deleteWall } from './store.ts'
import { targetContact, biasPose } from './choreography.ts'
import { solvePlan, planFor, previewStep } from './motion.ts'
import { journal, packPlan } from './native.ts'
import { decodeArchive } from './archive.ts'
import { RouteAtlas } from './RouteAtlas.tsx'
import { routesByColor, addCue } from './log.ts'
import { useQuickCue } from './QuickCue.tsx'
import { LibraryView } from './Library.tsx'
import { Measure } from './Measure.tsx'
import { Capture } from './Capture.tsx'
import { SpacePreview } from './SpacePreview.tsx'
import { Export } from './Export.tsx'
import { Stage } from './Stage.tsx'
import { Moves, Transport, usePlayer } from './Player.tsx'
import { Editor, Journal, addAttempt } from './Record.tsx'
import { Brand, IconButton, Modal } from './controls.tsx'
import {
  bodySize,
  keepSize,
  photoProfile,
  croppedProfile,
  preference,
  remember,
  rememberWall,
  lastPosition,
  forgetWall,
} from './preferences.ts'
import { Scan, ScanIssue } from './Scan.tsx'
import type { Reading } from './Scan.tsx'
import { tone } from './draw.ts'
import { showWall, enterPhoto } from './effects.ts'
import { useBackLayer } from './navigation.ts'
import type { LibraryPosition } from './Library.tsx'
import { rhythm } from './kinetics.ts'
import type { WorkspaceView } from './viewport.ts'
import type { InspectCommand } from './Inspector.tsx'
import { comparisonMenu, comparison } from './compare.ts'
import type { Display } from './compare.ts'
import { Strip } from './ViewerTools.tsx'

type Mode = 'play' | 'edit' | 'notes'
type Sheet =
  | 'live'
  | 'source'
  | 'settings'
  | 'lines'
  | 'about'
  | 'credits'
  | 'delete'
  | 'guard'
  | 'options'
  | 'export'
  | 'space'
type Work = { wall: Wall; image: HTMLImageElement }
type Notice = { text: string; action?: string; fn?: () => void }
type Action = { message: string; title: string; run: () => void }

const swatchCount = () => {
  if (innerWidth <= 840 && innerHeight <= 530) return 2
  const max =
    innerWidth <= 355 ? 2 : innerWidth <= 380 ? 3 : innerWidth <= 414 ? 4 : innerWidth <= 460 ? 5 : 6
  return innerWidth <= 840 && innerHeight <= 810 ? Math.min(4, max) : max
}

function App() {
  const [atlasColor, filterAtlas] = useState<Color>()
  const [visibleSwatches, swatches] = useState(swatchCount)
  useEffect(() => {
    const resize = () => swatches(swatchCount())
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  function atlas(color?: Color) {
    filterAtlas(color)
    show('lines')
  }
  const [work, setWork] = useState<Work>()
  const latest = useRef<Work>()
  const [library, setLibrary] = useState<Wall[]>([]),
    [book, openBook] = useState(false)
  const [fromLibrary, origin] = useState(false)
  const workspace = useRef<WorkspaceView>({ positions: new Map() })
  const collection = useRef<LibraryPosition>({ filter: 'all', offset: 0 })
  const [sheet, modal] = useState<Sheet>()
  const [message, notify] = useState<Notice>()
  const [loading, setLoading] = useState<Reading>()
  // Only an incoming photo opens in full-wall pointing mode. Never restart
  // an existing project, a sample, a friend's archive or an edited sequence.
  const [opening, openPhoto] = useState<string>()
  const [scanChoice, fromScan] = useState<{ id: string; point: Intent }>()
  const [autosave, auto] = useState(() => preference('auto') !== 'off')
  const initial = useRef(true)
  const [ready, loaded] = useState(false)
  const [failure, fail] = useState('')
  const [mode, tab] = useState<Mode>('play'),
    [focus, select] = useState<number>()
  const [inspecting, inspect] = useState<number>()
  const [refining, refiningMark] = useState<Hold>()
  const refineAbort = useRef(new AbortController())
  const [other, contrast] = useState<string>()
  const [display, view] = useState<Display>('both')
  const [adjust, setAdjust] = useState<Limb>()
  const [expanded, expand] = useState(false),
    [dirty, setDirty] = useState(false)
  const [saving, busy] = useState(false),
    [error, setError] = useState('')
  const [action, ask] = useState<Action>()
  const [pending, remove] = useState<Wall>()
  const [recent, setRecent] = useState('')
  const history = useRef<{ past: Wall[]; future: Wall[] }>({ past: [], future: [] })
  const revision = useRef(0),
    abort = useRef<AbortController>()
  const backup = useRef<HTMLInputElement>(null)
  const [manualMode, selectManual] = useState(false)
  const camera = useRef<HTMLInputElement>(null),
    file = useRef<HTMLInputElement>(null)
  const wall = work?.wall,
    line = wall && current(wall)
  const palette = useMemo(
    () => (wall ? routesByColor(wall, visibleSwatches) : []),
    [wall, visibleSwatches],
  )
  useEffect(() => {
    const stop = refineAbort.current
    return () => {
      stop.abort()
      refineAbort.current = new AbortController()
    }
  }, [wall?.id, line?.id])
  const saved = library.some((w) => w.id === wall?.id)
  const clip = useMemo(
    () => (wall && line?.plan ? solvePlan(wall, line, line.plan) : undefined),
    [line?.plan, wall?.profile, wall?.holds],
  )
  const suggestions = useMemo(() => (wall && mode === 'edit' ? suggestHolds(wall) : []), [wall, mode])
  const player = usePlayer(clip)
  const comparing = !!other && mode === 'play' && adjust == null
  const finding =
    !!opening &&
    opening === wall?.id &&
    !!clip &&
    mode === 'play' &&
    !book &&
    !expanded &&
    !comparing &&
    adjust == null &&
    !player.playing &&
    player.position === 0 &&
    inspecting == null
  useLayoutEffect(() => {
    if (opening && !finding) openPhoto(undefined)
  }, [opening, finding])
  // A choice made on the scan belongs to the same physical photo. Start
  // with that fit before moving in, even on a cold load. A newer gesture,
  // photo, modal or hidden tab always takes precedence over queued play.
  useLayoutEffect(() => {
    if (!scanChoice) return
    const drop = () => fromScan(undefined)
    if (loading || sheet || !finding || !wall || wall.id !== scanChoice.id || document.hidden) {
      drop()
      return
    }
    const launch = requestAnimationFrame(() => {
      drop()
      const target = wantedRoute(wall, scanChoice.point)
      if (target) playHere(target.line.id)
      else alert('这个位置还没有线路，换个岩点试试')
    })
    window.addEventListener('pointerdown', drop, true)
    document.addEventListener('visibilitychange', drop)
    return () => {
      cancelAnimationFrame(launch)
      window.removeEventListener('pointerdown', drop, true)
      document.removeEventListener('visibilitychange', drop)
    }
  }, [scanChoice, loading, sheet, finding, wall?.id])
  const choices = useMemo(() => {
    if (wall && line?.plan && clip && comparing) return comparisonMenu(wall, line, clip)
  }, [wall, line, clip, comparing])
  const variants = choices?.variants ?? []
  const variant = variants.find((v) => v.key === other) ?? variants[0]
  const pair = useMemo(() => {
    if (!wall || !line?.plan || !clip || !variant || !choices) return
    return choices.generated.get(variant.key) ?? comparison(wall, line, clip, variant)
  }, [choices, variant])
  useLayoutEffect(() => {
    if (
      other === 'auto' &&
      player.position === 0 &&
      pair?.differences.length &&
      pair.differences[0] !== 0
    ) {
      player.go(pair.differences[0])
    }
  }, [other])
  function compare(key?: string) {
    showWall()
    inspect(undefined)
    contrast(key)
    view('both')
    player.go(player.step)
  }
  function keepOther() {
    if (!wall || !line || !pair) return
    const target = pair.variant.source
    const step = Math.round(pair.sync(player.position))
    if (target) pick(target.id)
    else {
      const fresh = updateLine(branch(wall), {
        title: (line.title + ' · ' + pair.variant.title).slice(0, 128),
        plan: pair.plan,
        beta: '',
        pinned: undefined,
      })
      apply(fresh, true, true)
      setTab('play')
      setRecent('')
      alert('已保存为独立方案，原动作和记录已保留')
    }
    player.openStep(current(latest.current!.wall), step)
  }
  useEffect(() => {
    if (player.playing || adjust != null) inspect(undefined)
    if (adjust != null) contrast(undefined)
  }, [player.playing, adjust])
  useEffect(() => {
    inspect(undefined)
  }, [player.step])
  useEffect(() => {
    if (!pair) return
    const choices = pair.differences
    if (choices.length && !choices.includes(player.step))
      player.go(choices.find((i) => i >= player.step) ?? choices[0])
  }, [pair])
  const entries = line ? active(line) : []
  const done = entries.some((a) => a.outcome === 'sent')
  const alert = (text: string, fn?: () => void, label?: string) => notify({ text, fn, action: label })

  useEffect(() => {
    void assetsReady.then((ok) => {
      loaded(true)
      if (!ok && initial.current) fail('本机资源没有载入完整。可以直接拍摄或选图，手动建立线路。')
    })
    async function resume() {
      let rows: Wall[] = []
      try {
        rows = await loadWalls()
        setLibrary(rows)
      } catch {
        setError('无法访问本机线路库，可导出当前记录。')
      }
      if (!initial.current) return
      const last = rows.find((w) => w.id === preference('last') && w.sample == null)
      if (last) {
        try {
          const image = await loadImage(last.image)
          if (initial.current) reset(last, image)
          return
        } catch {
          alert('上次的照片未能打开，可在线路库导出原记录。')
        }
      }
      if ((await assetsReady) && initial.current) void scan(0)
    }
    void resume()
    return () => {
      initial.current = false
      abort.current?.abort()
    }
  }, [])
  // Active playback checkpoints once per move. A deliberate pause or
  // scrub stores the fractional position, scoped to this route.
  // Do not synchronously write localStorage on every pointer move.
  const checkpoint = player.scrubbing ? undefined : player.playing ? player.step : player.position
  // Commit the resume pointer before the first saved frame is visible.
  // A user can close the tab as soon as the star replaces the spinner.
  useLayoutEffect(() => {
    if (wall && saved && !dirty && checkpoint != null) rememberWall(wall, checkpoint)
  }, [wall?.id, line?.id, saved, dirty, checkpoint, player.playing])
  useEffect(() => {
    const pause = () => {
      if (document.hidden) {
        player.play(false)
        player.scrub(false)
      }
    }
    document.addEventListener('visibilitychange', pause)
    return () => document.removeEventListener('visibilitychange', pause)
  }, [])
  useEffect(() => {
    if (!message) return
    const id = setTimeout(() => notify(undefined), message.action ? 5500 : 2800)
    return () => clearTimeout(id)
  }, [message])
  useEffect(() => {
    if (!dirty && !saving) return
    const fn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    addEventListener('beforeunload', fn)
    return () => removeEventListener('beforeunload', fn)
  }, [dirty, saving])
  useEffect(() => {
    function hotkeys(e: KeyboardEvent) {
      if (
        sheet ||
        book ||
        loading ||
        !wall ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target as HTMLElement)?.matches('input,textarea,select,button')
      )
        return
      if (e.code === 'Space' && mode !== 'edit') {
        e.preventDefault()
        setAdjust(undefined)
        player.toggle()
      }
      if (e.key === 'ArrowRight') player.next()
      if (e.key === 'ArrowLeft') player.prev()
    }
    window.addEventListener('keydown', hotkeys)
    return () => window.removeEventListener('keydown', hotkeys)
  })
  function show(s?: Sheet) {
    inspect(undefined)
    player.play(false)
    modal(s)
  }
  function confirm(message: string, title: string, run: () => void) {
    ask({ message, title, run })
    show('guard')
  }
  function beforeLeave(run: () => void) {
    if (dirty || saving) confirm('当前岩墙还有未保存的修改。离开后会丢失这些修改。', '放弃并继续', run)
    else run()
  }
  function assign(next: Work) {
    latest.current = next
    setWork(next)
  }
  function setTab(next: Mode) {
    // A hardware Back may remove the note before the browser sends blur.
    if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur()
    tab(next)
    contrast(undefined)
    inspect(undefined)
    player.play(false)
    select(undefined)
    setAdjust(undefined)
    showWall()
  }
  function showWork() {
    if (!book && work) {
      setTab(line?.plan ? 'play' : 'edit')
      return
    }
    origin(false)
    openBook(false)
    if (!work && !loading && ready && samples[0].image) void scan(0)
  }
  function showBook() {
    if (book) {
      document.querySelector('.library')?.scrollTo({ top: 0, behavior: 'instant' })
      return
    }
    origin(false)
    player.play(false)
    inspect(undefined)
    endScan()
    notify(undefined)
    openBook(true)
  }
  // Close one visible surface per Back. A card entered from the collection
  // returns to the same filter and scroll position before leaving the tab.
  useBackLayer(book || fromLibrary, 1, showWork)
  useBackLayer(fromLibrary && !book, 2, showBook)
  useBackLayer(!book && (mode === 'notes' || (mode === 'edit' && !!line?.plan)), 5, () =>
    setTab(line?.plan ? 'play' : 'edit'),
  )
  useBackLayer(!book && !!other, 10, () => contrast(undefined))
  useBackLayer(!book && adjust != null, 15, () => setAdjust(undefined))
  useBackLayer(!book && expanded, 20, () => expand(false))
  useBackLayer(!book && inspecting != null, 25, () => inspect(undefined))
  useBackLayer(!!loading && !!work, 90, endScan)
  function reset(w: Wall, image: HTMLImageElement, preview = false) {
    origin(false)
    initial.current = false
    openPhoto(undefined)
    const wall = prepare(w),
      l = current(wall)
    showWall()
    assign({ wall, image })
    history.current = { past: [], future: [] }
    setDirty(false)
    setRecent('')
    openBook(false)
    modal(undefined)
    expand(false)
    fail('')
    setTab(l.plan ? 'play' : 'edit')
    const start = preview && l.plan ? previewStep(solvePlan(wall, l, l.plan)) : lastPosition(wall)
    player.openStep(l, l.pinned ?? start)
  }
  async function scan(source: File | number | string, region?: Crop, manual = false) {
    initial.current = false
    abort.current?.abort()
    refineAbort.current.abort()
    refineAbort.current = new AbortController()
    const controller = (abort.current = new AbortController())
    const src =
      typeof source === 'number'
        ? samples[source].image
        : typeof source === 'string'
          ? source
          : URL.createObjectURL(source)
    modal(undefined)
    openBook(false)
    notify(undefined)
    player.play(false)
    fail('')
    const save = autosave && typeof source !== 'number'
    const sourceWall = region && latest.current?.wall.image === source ? latest.current.wall : undefined
    origin(false)
    const reading: Reading = { stage: 0, src, save, manual, demo: typeof source === 'number' }
    let intent: Intent | undefined, scanned: string | undefined
    if (source instanceof File && !manual && !region)
      reading.aim = {
        signal: controller.signal,
        select: (point) => {
          if (controller.signal.aborted) return
          if (scanned) fromScan({ id: scanned, point })
          else intent = point
        },
      }
    setLoading(reading)
    try {
      const w = await readWall(
        source,
        controller.signal,
        (stage, mask, image) => {
          if (controller.signal.aborted) return
          if (image) reading.src = image
          if (mask || !stage) reading.mask = mask
          setLoading({ ...reading, stage })
        },
        region,
        manual,
      )
      const img = await loadImage(w.image)
      controller.signal.throwIfAborted()
      const profile =
        sourceWall && region
          ? croppedProfile(sourceWall, region)
          : photoProfile(w.profile, w.sample != null)
      const target = wantedRoute(w, intent)
      const ready = target
        ? prepare({ ...w, profile, current: target.line.id })
        : recommendOpening({ ...w, profile })
      controller.signal.throwIfAborted()
      reset(ready, img, w.sample != null)
      scanned = ready.id
      if (reading.aim && current(ready).plan?.moves.length) {
        openPhoto(ready.id)
        if (intent) fromScan({ id: ready.id, point: intent })
      }
      if (save && w.model !== 'unavailable' && (manual || current(ready).ids.length)) {
        setDirty(true)
        void persist(latest.current!.wall, true)
      }
      if (w.model === 'unavailable')
        alert('本机模型启动失败，可手动标点。', () => scan(source, region), '重试')
      else if (!current(w).ids.length && !manual)
        alert('没有找到完整线路，点起点和顶点即可开始。', openSource, '换张图')
      else if (sourceWall && profile.wall !== sourceWall.profile.wall)
        alert('选区高度估计为 ' + profile.wall + ' cm', () => modal('settings'), '校准')
    } catch (e) {
      if (!controller.signal.aborted) {
        const reason = e instanceof Error ? e.message : '无法读取照片'
        if (latest.current) alert(reason, openSource, '重新选择')
        else fail(reason)
      }
    } finally {
      if (source instanceof File) URL.revokeObjectURL(src)
      if (abort.current === controller) setLoading(undefined)
    }
  }
  async function persist(w: Wall, silent = false) {
    const version = ++revision.current
    busy(true)
    try {
      await saveWall(w)
      setLibrary((rows) => [w, ...rows.filter((r) => r.id !== w.id)])
      if (version === revision.current) {
        if (latest.current?.wall === w) setDirty(false)
        setError('')
        if (!silent) alert('已保存到本机线路库')
      }
    } catch {
      if (version === revision.current) {
        setDirty(true)
        setError('未能保存，请检查本机存储空间或导出。')
      }
    } finally {
      if (version === revision.current) busy(false)
    }
  }
  function apply(next: Wall, log = true, store = false) {
    const now = latest.current!
    if (log) {
      history.current.past = [...history.current.past.slice(-39), now.wall]
      history.current.future = []
    }
    const updated = prepare({ ...next, updated: Date.now() })
    assign({ ...now, wall: updated })
    setDirty(true)
    if (saved || store || (saving && now.wall.id === updated.id)) void persist(updated, true)
    return updated
  }
  function patch(fields: Partial<Line>, store = false) {
    const w = latest.current?.wall
    if (w && w.id === wall?.id && w.current === line?.id)
      apply(updateLine(w, fields), !fields.attempts && fields.beta == null, store)
  }
  function undo(redo = false, restore?: number) {
    const { past, future } = history.current
    const w = (redo ? future : past).pop()
    if (!w) return
    ;(redo ? past : future).push(latest.current!.wall)
    apply(restoreEdits(w, latest.current!.wall), false)
    select(undefined)
    setAdjust(undefined)
    player.openStep(current(w), restore ?? player.step)
  }
  function pick(id: string, running = false) {
    if (!wall) return
    openPhoto(undefined)
    notify(undefined)
    const updated = prepare({ ...latest.current!.wall, current: id })
    showWall()
    assign({ ...latest.current!, wall: updated })
    history.current = { past: [], future: [] }
    const line = current(updated)
    const step = line.pinned ?? lastPosition(updated)
    const length = line.plan?.moves.length ?? 0
    player.openStep(line, running && step >= length ? 0 : step)
    setTab(line.plan ? 'play' : 'edit')
    if (running && length) player.play(true)
    setRecent('')
    modal(undefined)
    if (saved || saving) void persist(updated, true)
  }
  // Pause, editing and comparison have their own intent. Only an explicit
  // route switch in a running preview carries playback to the new line.
  function switchPreview(id: string) {
    if (wall?.current !== id) pick(id, player.playing && mode === 'play' && !pair && adjust == null)
  }
  function playHere(id: string) {
    if (!wall || document.hidden || !wall.lines.some((l) => l.id === id)) return
    if (wall.current !== id) pick(id)
    else {
      openPhoto(undefined)
      inspect(undefined)
      player.go(0)
    }
    player.play(true)
  }
  function blank() {
    const currentWall = latest.current!.wall
    const next = newLine(currentWall)
    if (next !== currentWall) apply(next)
    setRecent('')
    setTab('edit')
    player.go(0)
    modal(undefined)
  }
  async function outlineTap(w: Wall, mark: Hold) {
    if (!w.resolution || !latest.current || mark.source !== 'user' || mark.poly.length) return
    const signal = refineAbort.current.signal
    const before = revision.current
    refiningMark(mark)
    try {
      const mask = await localMask(latest.current.image, mark, signal)
      const live = latest.current?.wall
      if (!mask || signal.aborted || live?.id !== w.id) return
      const replace = (wall: Wall) => refineTap(wall, w.current, mark, mask)
      const next = replace(live)
      if (next === live) return
      for (const key of ['past', 'future'] as const)
        history.current[key] = history.current[key].map(replace)
      apply(next, false, revision.current !== before)
    } catch {
      // Local refinement is optional. The authored contact is already usable.
    } finally {
      refiningMark((active) => (active === mark ? undefined : active))
    }
  }
  function changeScene(next: Wall, direct = false, completeTap = false, supplement = false) {
    function change() {
      const w = apply(next)
      if (completeTap) void outlineTap(w, w.holds.at(-1)!)
      const before = player.position
      const changed = current(w)
      const resume = direct ? resumeAfterCorrection(line?.plan, changed.plan, before) : 0
      player.openStep(changed, resume)
      setTab(direct && changed.plan ? 'play' : 'edit')
      if (direct && changed.plan) {
        const past = history.current.past
        alert(
          supplement ? '已补入' + changed.color + '线 · 动作已更新' : '已更新线路与动作',
          () => {
            if (
              latest.current?.wall.id === w.id &&
              latest.current.wall.current === w.current &&
              history.current.past === past
            )
              undo(false, before)
            else alert('线路已变化，可在编辑中逐步撤销')
          },
          '撤销',
        )
        return
      }
      if (current(w).ids.length) select(current(w).ids.find((id) => !line?.ids.includes(id)) ?? focus)
    }
    if (line?.plan?.custom)
      confirm('更改岩点将重算这条线的自定义动作。可先在更多菜单中复制一份备选。', '重新计算', change)
    else change()
  }
  function moveTip(limb: Limb, target?: number) {
    if (!line?.plan) return
    if (target == null || (target >= 0 && !line.ids.includes(target))) {
      alert('请选择这条线路上带编号的岩点')
      return
    }
    const result = targetContact(line.plan, player.step, limb, target)
    changePlan(result.plan)
    player.cue(result.step)
    setAdjust(limb)
    alert(
      result.step !== player.step
        ? '已插入一步，保留其余三个支点'
        : limbs[limb] + '已调整，后续姿态已重算',
    )
  }
  function tap(point: XY, item?: Hold) {
    if (!line || !wall) return
    if (adjust != null && line.plan) {
      moveTip(adjust, item?.id)
    } else if (mode === 'edit') {
      if (item && line.ids.includes(item.id)) select(item.id)
      else changeScene(revise(wall, 'add', item?.id ?? 0, item ? undefined : point), false, !item)
    } else if (item) {
      const belongs = line.ids.includes(item.id)
      const owner = !belongs ? wall.lines.find((l) => l.ids.includes(item.id)) : undefined
      if (owner) {
        switchPreview(owner.id)
        return
      }
      if (mode !== 'play') setTab('play')
      player.play(false)
      inspect(inspecting === item.id ? undefined : item.id)
    } else if (inspecting != null) inspect(undefined)
    else if (mode === 'play') player.toggle()
  }
  function correct(command: InspectCommand) {
    if (!wall || inspecting == null) return
    const id = inspecting
    inspect(undefined)
    if (command === 'correct') {
      setTab('edit')
      select(id)
    } else changeScene(revise(wall, command, id), true)
  }
  function locate(step: number) {
    player.go(step)
    inspect(undefined)
  }
  function changePlan(plan: Plan | Plan['style']) {
    if (!line || !wall) return
    inspect(undefined)
    contrast(undefined)
    if (typeof plan === 'string') {
      if (line.plan?.style === plan && !line.plan.custom && line.plan.lead == null) return
      const run = () => {
        patch({ plan: planFor(wall, line, plan), pinned: undefined })
        player.go(0)
      }
      if (line.plan?.custom) confirm('切换方案会替换手动调整的动作。', '切换方案', run)
      else run()
    } else {
      patch({ plan, pinned: line.plan?.moves.length === plan.moves.length ? line.pinned : undefined })
    }
  }
  function sendPlan() {
    const channel = journal()
    if (!clip || !wall || !line || !channel) return
    confirm(
      '将当前线路和计划动作复制到 iPhone 训练日志。照片、笔记与尝试留在这里，导入不会增加尝试次数。',
      '加入训练日志',
      async () => {
        try {
          if (!(await channel.postMessage(JSON.stringify(packPlan(wall, line, clip))))) throw new Error()
          alert('预演已加入训练日志')
        } catch {
          alert('导入失败，请核对动作后重试')
        }
      },
    )
  }
  const shortcuts = useQuickCue(
    line,
    player.step,
    !!clip && mode === 'play' && !pair && !book && !sheet && !loading && !expanded && adjust == null,
    () => player.play(false),
    (step, action) => {
      if (!line || !wall) return
      const before = line.beta
      const next = addCue(before, line, step, action)
      if (next === before) return
      patch({ beta: next }, true)
      const label = step ? '第 ' + step + ' 步' : '起步'
      alert(
        label + ' · 已记下「' + action + '」',
        () => {
          const live = latest.current?.wall
          if (live?.id !== wall.id || live.current !== line.id || current(live).beta !== next)
            return alert('笔记已变化，原有内容已保留')
          patch({ beta: before }, true)
        },
        '撤销',
      )
    },
  )
  function record() {
    const l = current(latest.current!.wall)
    const attempts = addAttempt(l)
    patch({ attempts }, true)
    setRecent(attempts.at(-1)!.id)
  }
  function finishAttempt(success: boolean) {
    const l = current(latest.current!.wall)
    patch(
      {
        attempts: l.attempts.map((a) =>
          a.id !== recent ? a : success ? { ...a, outcome: 'sent' } : { ...a, retracted: true },
        ),
      },
      true,
    )
    setRecent('')
    alert(success ? '已标记这次完攀' : '已撤销这次尝试')
  }
  function star(row: Wall, item: Line) {
    const editing = latest.current?.wall.id === row.id
    const source = editing ? latest.current!.wall : row
    const next = {
      ...source,
      updated: Date.now(),
      lines: source.lines.map((l) => (l.id === item.id ? { ...l, favorite: !l.favorite } : l)),
    }
    if (editing) apply(next, false, true)
    else
      void saveWall(next)
        .then(() => {
          setLibrary((rows) => rows.map((w) => (w === row ? next : w)))
        })
        .catch(() => alert('未能更新收藏，请检查本机存储空间'))
  }
  function openSaved(row: Wall, hero: HTMLElement | null) {
    beforeLeave(async () => {
      try {
        const image = await loadImage(row.image)
        enterPhoto(hero, () => {
          reset(row, image)
          origin(true)
          if (library.find((w) => w.id === row.id)?.current !== row.current)
            void persist(latest.current!.wall, true)
        })
      } catch {
        alert('无法打开这张照片，可在库里先导出记录。')
      }
    })
  }
  function importArchive(file?: File) {
    if (!file) return
    modal(undefined)
    beforeLeave(async () => {
      try {
        if (file.size > 32 * 1024 * 1024) throw new Error()
        const row = decodeArchive(await file.text())
        const img = await loadImage(row.image)
        if (img.naturalWidth !== row.width || img.naturalHeight !== row.height) throw new Error()
        reset(row, img)
        setDirty(true)
        await persist(latest.current!.wall)
      } catch {
        alert('没有导入。请使用 Linewise 导出的完整 JSON 记录。')
      }
    })
  }
  function endScan() {
    initial.current = false
    abort.current?.abort()
    setLoading(undefined)
  }
  function capture() {
    if (
      journal() ||
      navigator.maxTouchPoints > 0 ||
      matchMedia('(pointer:coarse)').matches ||
      !navigator.mediaDevices?.getUserMedia
    )
      camera.current?.click()
    else {
      endScan()
      show('live')
    }
  }
  function importFile(photo?: File) {
    if (photo) beforeLeave(() => scan(photo, undefined, manualMode))
  }
  function profile(data: Profile, grade: string, title: string, color: Color, changeDefault?: boolean) {
    if (!line || !wall) return
    const next = updateLine(
      { ...wall, profile: data },
      { grade, title, color, edited: color !== line.color || line.edited },
    )
    const scaleChanged = JSON.stringify(data) !== JSON.stringify(wall.profile)
    if (scaleChanged)
      next.lines = next.lines.map((l) =>
        l.plan && !l.plan.custom
          ? { ...l, plan: planFor(next, l, l.plan.style, l.plan.lead), pinned: undefined }
          : l,
      )
    apply(next)
    if (scaleChanged) player.go(0)
    if (changeDefault !== undefined && !keepSize(changeDefault ? data : undefined))
      alert('比例已应用于当前照片，本机偏好未能保存。')
    modal(undefined)
  }
  function clear() {
    if (!pending) return
    void deleteWall(pending.id)
      .then(() => {
        setLibrary((rows) => rows.filter((r) => r.id !== pending.id))
        if (pending.id === wall?.id) {
          latest.current = undefined
          setWork(undefined)
          setDirty(false)
          history.current = { past: [], future: [] }
        }
        forgetWall(pending.id)
        remove(undefined)
        modal(undefined)
        alert('已从本机删除')
      })
      .catch(() => alert('删除失败，请重试'))
  }
  const close = () => modal(undefined)
  function openSource() {
    if (loading || initial.current) endScan()
    show('source')
  }
  const ticked = entries.some((a) => a.id === recent && a.outcome === 'unresolved')
  const undoProps = {
    undo: () => undo(),
    redo: () => undo(true),
    canUndo: !!history.current.past.length,
    canRedo: !!history.current.future.length,
  }
  return (
    <div class={'app' + (expanded ? ' expanded' : '')}>
      <input
        hidden
        ref={backup}
        type="file"
        accept=".json,application/json"
        aria-label="从备份文件恢复"
        onChange={(e) => {
          importArchive(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      <input
        hidden
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="拍摄岩墙"
        onChange={(e) => {
          importFile(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      <input
        hidden
        ref={file}
        type="file"
        accept="image/*"
        aria-label="导入照片"
        onChange={(e) => {
          importFile(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      <header>
        <Brand />
        <nav aria-label="主导航" data-active={book ? 'library' : 'wall'}>
          <button
            class={!book ? 'chosen' : ''}
            aria-current={!book ? 'page' : undefined}
            onClick={showWork}
          >
            <ScanLine />
            读线
          </button>
          <button
            class={book ? 'chosen' : ''}
            aria-current={book ? 'page' : undefined}
            onClick={showBook}
          >
            <Library />
            线路库
          </button>
        </nav>
        <div class="right">
          <IconButton title="使用帮助" extra="help" onClick={() => show('about')}>
            <CircleHelp />
          </IconButton>
          <button
            class="album"
            aria-label="相册"
            title="从相册直接选图"
            onClick={() => file.current?.click()}
          >
            <ImagePlus size={18} />
            <span>相册</span>
          </button>
          <button class="primary new" aria-label="拍摄" onClick={capture}>
            <Camera />
            拍摄
          </button>
        </div>
      </header>
      {error && (
        <button class="failure" onClick={() => wall && download(wall)}>
          {error}
        </button>
      )}
      {book ? (
        <LibraryView
          position={collection.current}
          walls={library}
          star={star}
          add={openSource}
          restore={() => backup.current?.click()}
          open={openSaved}
          remove={(w) => {
            remove(w)
            show('delete')
          }}
          back={showWork}
        />
      ) : work && wall && line ? (
        <main
          aria-hidden={sheet === 'space' || undefined}
          class={
            (pair ? 'comparing ' : '') +
            (adjust != null ? 'adjusting ' : '') +
            (ticked ? 'pending-attempt ' : '') +
            mode
          }
          style={{ '--route': tone(line) }}
        >
          <section class="viewer">
            <Stage
              finding={finding}
              runLine={playHere}
              leaveFinder={() => openPhoto(undefined)}
              suspended={sheet === 'space' || !!loading}
              workspace={workspace.current}
              wall={wall}
              line={line}
              player={player}
              inspecting={inspecting != null ? wall.holds.find((h) => h.id === inspecting) : undefined}
              dismiss={() => inspect(undefined)}
              seek={locate}
              correct={correct}
              supplement={
                mode === 'play'
                  ? (point, grip) => {
                      changeScene(
                        revise(wall, 'add', grip?.id ?? 0, grip ? undefined : point),
                        true,
                        !grip,
                        true,
                      )
                    }
                  : undefined
              }
              pick={pick}
              comparison={pair}
              display={display}
              view={view}
              clip={clip}
              image={work.image}
              position={player.position}
              editing={mode === 'edit'}
              suggestions={suggestions}
              focus={focus}
              adjusting={adjust}
              playing={player.playing}
              tap={tap}
              halt={() => player.go(player.step)}
              handle={(part, xy, to) => {
                if (!line.plan) return
                if (part === 'hips') changePlan(biasPose(line.plan, player.step, xy))
                else moveTip(part, to)
              }}
              drag={(h, p) => changeScene(revise(wall, 'move', h.id, p))}
              settings={() => show('settings')}
              open={openSource}
              expand={expanded}
              toggle={() => expand(!expanded)}
              readCrop={(r) => beforeLeave(() => scan(wall.image, r))}
            />
            {clip && mode !== 'edit' ? (
              <>
                <Transport
                  player={player}
                  clip={clip}
                  line={line}
                  onPlay={() => {
                    inspect(undefined)
                    setAdjust(undefined)
                  }}
                />
                {mode === 'play' && adjust == null && (
                  <div class="wide-strip">
                    <Strip clip={clip} line={line} player={player} compare={pair} />
                  </div>
                )}
              </>
            ) : (
              <div class="edit-bar">
                <ScanLine size={19} />
                <span>点选 · 拖动 · 长按补点</span>
                <button class="primary" disabled={!clip} onClick={() => setTab('play')}>
                  开始预演 <Play size={16} />
                </button>
              </div>
            )}
          </section>
          <aside>
            <div class="line-head">
              <div class="headline">
                <button class="title" title={line.title} onClick={() => atlas()}>
                  <span class="swatch" style={{ background: colors[line.color] }} />
                  <span class="route-name">
                    <h1>{line.title}</h1>
                    <small>
                      {line.ids.length} 个岩点 · {clip?.moves.length ?? 0} 步
                    </small>
                  </span>
                  <ChevronDown size={18} />
                </button>
                <div class="row">
                  <IconButton
                    title={
                      saving
                        ? '正在保存'
                        : !saved || dirty
                          ? '保存岩墙'
                          : line.favorite
                            ? '取消收藏'
                            : '收藏这条线路'
                    }
                    active={!!line.favorite && saved && !dirty}
                    disabled={saving}
                    onClick={() => (saved && !dirty ? star(wall, line) : persist(latest.current!.wall))}
                  >
                    {saving ? (
                      <LoaderCircle class="spin" />
                    ) : saved && !dirty ? (
                      <span class="stored" title="已保存到本机">
                        <Star fill={line.favorite ? 'currentColor' : 'none'} />
                      </span>
                    ) : (
                      <Bookmark />
                    )}
                  </IconButton>
                  <IconButton title="更多操作" onClick={() => show('options')}>
                    <Ellipsis />
                  </IconButton>
                </div>
              </div>
              <div class="metadata">
                {line.grade && (
                  <>
                    <span>{line.grade}</span>
                    <em />
                  </>
                )}
                <span>{line.ids.length} 个岩点</span>
                <em />
                <span>{clip?.moves.length ?? 0} 步动作</span>
                <em />
                <button onClick={() => show('about')}>
                  <Sparkles />
                  {!line.original?.ids.length
                    ? '手动标点'
                    : line.edited
                      ? '手动校正'
                      : line.fromTape
                        ? '胶带建议'
                        : 'AI 建议'}
                </button>
              </div>
              <div class="palette">
                {palette.map(({ line: l, count }) => (
                  <button
                    key={l.id}
                    title={count > 1 ? l.color + '色 · ' + count + ' 条' : l.title}
                    aria-label={
                      count > 1 && l.color === line.color
                        ? '查看' + count + '条' + l.color + '色线路'
                        : '切换到' + l.title
                    }
                    aria-pressed={l.color === line.color}
                    onClick={() =>
                      l.color === line.color && count > 1 ? atlas(l.color) : switchPreview(l.id)
                    }
                    style={{ '--color': colors[l.color] }}
                  >
                    <i>{l.color === line.color && <Check size={15} strokeWidth={3} />}</i>
                    {count > 1 && <span class="color-count">{count}</span>}
                  </button>
                ))}
                <button class="all" aria-label="全部" title="全部线路" onClick={() => atlas()}>
                  <span>全部</span> <ChevronDown size={13} />
                  <Grid2x2 class="all-mark" size={17} />
                </button>
              </div>
            </div>
            <div class="tabs">
              {(['play', 'edit', 'notes'] as const).map((m, i) => (
                <button
                  key={m}
                  aria-pressed={mode === m}
                  {...(m === 'notes' && mode === 'play' && !pair ? shortcuts.trigger : {})}
                  class={
                    mode === m ? 'on' : m === 'notes' && mode === 'play' && !pair ? 'cue-trigger' : ''
                  }
                  onClick={(e) =>
                    m === 'notes' && mode === 'play' && !pair
                      ? shortcuts.invoke(e, () => setTab(m))
                      : setTab(m)
                  }
                >
                  {i === 1 ? <PencilLine size={15} /> : i === 2 ? <NotebookPen size={15} /> : null}
                  {['动作预演', '编辑岩点', '我的 Beta'][i]}
                  {m === 'notes' && line.beta && <i />}
                </button>
              ))}
            </div>
            {mode === 'play' && clip ? (
              <Moves
                space={() => show('space')}
                key={line.id}
                wall={wall}
                pair={pair}
                compare={compare}
                alternatives={variants}
                keepOther={keepOther}
                inspect={(id) => {
                  player.play(false)
                  inspect(id)
                }}
                clip={clip}
                player={player}
                line={line}
                change={changePlan}
                ground={moveTip}
                adjust={adjust}
                setAdjust={setAdjust}
                pin={(n) => {
                  patch({ pinned: n }, true)
                  alert(n == null ? '已取消固定' : '下次打开会回到第 ' + n + ' 步')
                }}
                {...undoProps}
              />
            ) : mode === 'notes' ? (
              <Journal
                key={line.id}
                step={player.step}
                line={line}
                update={(patches) => patch(patches, true)}
                record={record}
                openStep={(i) => {
                  setTab('play')
                  player.go(i)
                }}
              />
            ) : (
              <Editor
                wall={wall}
                suggestions={suggestions.length}
                focusing={!!refining && refining.id === focus && wall.holds.includes(refining)}
                focus={focus}
                select={select}
                edit={changeScene}
                {...undoProps}
                finish={() => setTab('play')}
                empty={blank}
              />
            )}
            {mode === 'play' && clip && (
              <>
                {/* Reading B never records a physical attempt against A.
                    Leave a pending attempt's undo action available. */}
                {(!pair || ticked) && (
                  <div class="session">
                    {ticked ? (
                      <>
                        <button class="text" onClick={() => finishAttempt(false)}>
                          <RotateCcw />
                          撤销
                        </button>
                        <button class="soft" onClick={record}>
                          <Plus size={14} />
                          再记一次
                        </button>
                        <button class="primary" onClick={() => finishAttempt(true)}>
                          <Flag />
                          这次完攀
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          class="counts"
                          onClick={() => setTab('notes')}
                          aria-label={entries.length + ' 次尝试' + (done ? ' · 已完攀' : '')}
                          title={done ? '已完攀 · 查看记录' : '查看尝试记录'}
                        >
                          <Flag
                            size={16}
                            class={done ? 'on' : ''}
                            fill={done ? 'currentColor' : 'none'}
                          />
                          <span>
                            {entries.length} 次尝试{done && <span class="sent-label"> · 已完攀</span>}
                          </span>
                        </button>
                        <button class="soft record" aria-label="记一次尝试" onClick={record}>
                          <Plus />
                          记一次尝试
                        </button>
                      </>
                    )}
                  </div>
                )}
                {adjust == null && (
                  <div class="narrow-strip">
                    <Strip clip={clip} line={line} player={player} compare={pair} />
                  </div>
                )}
              </>
            )}
          </aside>
        </main>
      ) : (
        !loading &&
        (!ready ? (
          <div class="empty boot">
            <ScanLine />
            <h2>拍下想爬的这条线</h2>
            <div class="row">
              <button class="primary" onClick={capture}>
                <Camera />
                拍摄岩墙
              </button>
              <button class="soft" onClick={() => file.current?.click()}>
                <ImagePlus />
                从相册导入
              </button>
            </div>
            <p>示例加载中 · 可直接选图</p>
          </div>
        ) : failure ? (
          <ScanIssue text={failure} retry={openSource} />
        ) : (
          <div class="empty">
            <ImagePlus />
            <h2>{failure || '从一张岩墙照片开始'}</h2>
            <button class="primary" onClick={openSource}>
              选择岩墙
            </button>
          </div>
        ))
      )}
      {loading && <Scan reading={loading} cancel={endScan} />}
      {shortcuts.rail}
      {message && (
        <div role="status" class="toast">
          {message.text}
          {message.fn && (
            <button
              class="text"
              onClick={() => {
                notify(undefined)
                message.fn!()
              }}
            >
              {message.action}
            </button>
          )}
        </div>
      )}
      {sheet === 'live' && (
        <Capture
          close={close}
          accept={importFile}
          album={() => {
            close()
            file.current?.click()
          }}
        />
      )}
      {sheet === 'source' && (
        <Modal title="添加岩墙" close={close} extra="source">
          <p>尽量正对岩墙，让起点和顶点同时入镜，避开他人。照片只在本机处理。</p>
          <div class="choices">
            <button onClick={capture}>
              <Camera />
              拍摄岩墙
            </button>
            <button onClick={() => file.current?.click()}>
              <FileImage />
              从相册导入
            </button>
          </div>
          <label class="auto-read">
            <input
              type="checkbox"
              checked={!manualMode}
              onChange={(e) => selectManual(!e.currentTarget.checked)}
            />
            自动识别岩点和线路
          </label>
          <label class="auto-read">
            <input
              type="checkbox"
              checked={autosave}
              onChange={(e) => {
                const on = e.currentTarget.checked
                auto(on)
                remember('auto', on ? 'on' : 'off')
              }}
            />
            新照片识别后自动保存到本机
          </label>
          <div class="subhead">
            <b>试试真实岩墙</b>
            <small>{manualMode ? '手动建线' : '现场识别'}</small>
          </div>
          <div class="samples">
            {ready &&
              samples
                .filter((s) => s.image)
                .map(({ name, image }, i) => (
                  <button key={name} onClick={() => beforeLeave(() => scan(i, undefined, manualMode))}>
                    <img src={image} alt="" />
                    <span>{name}</span>
                  </button>
                ))}
          </div>
          <div class="row between">
            <button
              class="text manual"
              onClick={() => {
                close()
                if (wall) blank()
                else if (samples[0].image) void scan(0, undefined, true)
              }}
            >
              <Plus />在{wall ? '当前' : '示例'}照片上手动建线
            </button>
            <button class="text manual" onClick={() => backup.current?.click()}>
              <Upload />
              导入记录
            </button>
          </div>
        </Modal>
      )}
      {sheet === 'lines' && wall && (
        <RouteAtlas wall={wall} initial={atlasColor} close={close} pick={pick} blank={blank} />
      )}
      {sheet === 'options' && wall && (
        <Modal title="线路选项" close={close}>
          <div class="line-list">
            {clip && (
              <button onClick={() => show('export')}>
                <Film />
                导出预演
              </button>
            )}
            <button onClick={() => show('settings')}>
              <SlidersHorizontal />
              线路名称、等级与身材
            </button>
            <button
              onClick={() => {
                apply(branch(wall))
                setRecent('')
                close()
                setTab('play')
                alert('已复制线路与动作，尝试记录分开保存')
              }}
            >
              <Layers />
              复制为备选 Beta
            </button>
            <button onClick={blank}>
              <Plus />
              手动选一条线
            </button>
            {journal() && clip && (
              <button onClick={sendPlan}>
                <NotebookPen />
                复制到训练日志
              </button>
            )}
            <button
              onClick={() => {
                download(wall)
                close()
              }}
            >
              <Download />
              导出照片与记录
            </button>
            <button onClick={() => show('about')}>
              <CircleHelp />
              使用帮助与模型说明
            </button>
          </div>
        </Modal>
      )}
      {sheet === 'space' && clip && wall && line && work && (
        <SpacePreview
          workspace={workspace.current}
          wall={wall}
          line={line}
          clip={clip}
          image={work.image}
          player={player}
          close={() => {
            player.play(false)
            close()
          }}
        />
      )}
      {sheet === 'export' && clip && wall && line && work && (
        <Export
          wall={wall}
          line={line}
          image={work.image}
          clip={clip}
          position={player.position}
          speed={player.speed}
          pair={pair}
          loop={player.loop}
          close={close}
        />
      )}
      {sheet === 'settings' && wall && line && (
        <Settings wall={wall} line={line} close={close} save={profile} />
      )}
      {sheet === 'about' && (
        <Modal title="使用 Linewise" close={close}>
          <div class="instructions">
            <h3>
              <ScanLine />
              先读线
            </h3>
            <p>
              拍照后直接点想爬的岩点，识别时就能选。出线后按住滑选，松开播放。模型按轮廓、颜色和位置分组。相邻岩点旁反复出现的彩色胶带可生成标记线。同色、标签线、遮挡和大造型可能误判，请在「编辑岩点」中核对。也可新建自选线路，选中起点和顶点后查看补点建议。长按漏点，出现放大镜后滑动对准，松手补点。
            </p>
            <h3>
              <Play />
              再预演
            </h3>
            <p>
              点岩点看单步特写，不改变原进度。双击墙面放大，再双击复位。拖动时间轴看全程，在「移重心、换手脚、落稳」上左右拖动慢看一步。松手暂停，也可循环练习一到三步。绿色轨迹跟随骨盆，橙色虚线提示跨度。点准星跟随动作，双指缩放可退出跟随。用
              3D 转到侧面看手脚，深度是示意。键盘可用空格和方向键。
            </p>
            <h3>
              <Layers />
              对比 Beta
            </h3>
            <p>
              两种预演按共同支点同步。蓝色是备选 B，点 A 或 B
              单独看，点「下一处差异」跳到不同姿势。用「另存 B」保留两个版本。
            </p>
            <h3>
              <NotebookPen />
              留下想法
            </h3>
            <p>
              新照片识别后默认保存在本机，可在照片菜单关闭。示例需手动保存。点星标收藏单条线，钉住关键一步。长按「我的
              Beta」滑到一个提示，松手记在这一步。笔记和尝试会自动保存，可在线路库导出备份。清理浏览器数据会删除记录。
            </p>
            <p>模型在本机处理照片，动作由二维几何规划生成。仅供比较动作思路，不能判断真实可行性。</p>
          </div>
          <button class="text" onClick={() => show('credits')}>
            查看模型与照片来源 <ArrowUpRight />
          </button>
        </Modal>
      )}
      {sheet === 'credits' && (
        <Modal title="来源与许可" close={close}>
          <pre>{notices}</pre>
        </Modal>
      )}
      {sheet === 'delete' && pending && (
        <Modal title="删除这面岩墙？" close={close}>
          <p>
            将从本机移除「{current(pending).title}」所在照片及其全部线路、Beta
            和尝试记录。此操作不可撤销。
          </p>
          <div class="row end">
            <button class="soft" onClick={close}>
              取消
            </button>
            <button class="soft danger" onClick={clear}>
              确认删除
            </button>
          </div>
        </Modal>
      )}
      {sheet === 'guard' && action && (
        <Modal title="确认修改" close={close}>
          <p>{action.message}</p>
          <div class="row end">
            <button class="soft" onClick={close}>
              取消
            </button>
            <button
              class="primary"
              onClick={() => {
                close()
                action.run()
              }}
            >
              {action.title}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function Settings({
  wall,
  line,
  close,
  save,
}: {
  wall: Wall
  line: Line
  close: () => void
  save: (p: Profile, g: string, t: string, c: Color, changeDefault?: boolean) => void
}) {
  const [p, profile] = useState(wall.profile),
    [grade, g] = useState(line.grade),
    [name, n] = useState(line.title)
  const [color, choose] = useState<Color>(line.color)
  const [measuring, measure] = useState(false)
  const [mine] = useState(bodySize)
  const matches = mine?.height === wall.profile.height && mine?.span === wall.profile.span
  const [useMine, reuse] = useState(matches)
  const [forget, clearMine] = useState(false)
  if (measuring)
    return (
      <Measure
        wall={wall}
        back={() => measure(false)}
        apply={(height) => {
          profile({ ...p, wall: height })
          measure(false)
        }}
      />
    )
  return (
    <Modal title="线路与比例" close={close}>
      <div class="fields">
        <label>
          线路名称
          <input maxLength={32} value={name} onInput={(e) => n(e.currentTarget.value)} />
        </label>
        <label>
          岩馆等级
          <input
            maxLength={15}
            placeholder="选填"
            value={grade}
            onInput={(e) => g(e.currentTarget.value)}
          />
        </label>
      </div>
      <div class="color-choices">
        {(Object.keys(colors) as Color[]).map((c) => (
          <button
            key={c}
            aria-label={c + '色高亮'}
            aria-pressed={color === c}
            style={{ background: colors[c] }}
            onClick={() => choose(c)}
          >
            {c === color && <Check size={14} />}
          </button>
        ))}
      </div>
      <p>以下比例用于这张照片上的所有预演。墙高指画面从上到下的大致实际高度。</p>
      {(
        [
          ['height', '身高', 120, 220],
          ['span', '臂展', 110, 245],
          ['wall', '画面高度', 200, 800],
        ] as const
      ).map(([key, label, min, max]) => (
        <label class="measurement" key={key}>
          <span>
            {label}
            <b>{p[key]} cm</b>
          </span>
          <input
            type="range"
            min={min}
            max={max}
            value={p[key]}
            onInput={(e) => profile({ ...p, [key]: +e.currentTarget.value })}
          />
        </label>
      ))}
      <button class="text" onClick={() => measure(true)}>
        在照片上用已知距离校准 <ArrowUpRight size={14} />
      </button>
      <div class="size-pref">
        <label class="auto-read">
          <input
            type="checkbox"
            checked={useMine}
            onChange={(e) => {
              reuse(e.currentTarget.checked)
              clearMine(false)
            }}
          />
          新照片沿用此身高与臂展
        </label>
        {!useMine && mine && !matches && (
          <div class="row">
            {!forget && (
              <button
                class="text"
                onClick={() => {
                  profile({ ...p, ...mine })
                  reuse(true)
                }}
              >
                套用已存的 {mine.height} / {mine.span} cm
              </button>
            )}
            <button class="text" onClick={() => clearMine(!forget)}>
              {forget ? '撤销清除' : '清除偏好'}
            </button>
          </div>
        )}
        <small>
          {forget || (matches && !useMine)
            ? '应用后新照片将恢复默认身高和臂展。'
            : '偏好仅存本机，画面高度只用于这张照片。'}
        </small>
      </div>
      <p>调整比例会重算建议动作，已手动编排的接触顺序保留。</p>
      <button
        class="primary full"
        onClick={() =>
          save(
            p,
            grade.trim(),
            name.trim() || line.title,
            color,
            useMine ? true : forget || matches ? false : undefined,
          )
        }
      >
        应用设置
      </button>
    </Modal>
  )
}
for (const [key, ms] of Object.entries(rhythm))
  document.documentElement.style.setProperty('--time-' + key, ms + 'ms')
render(<App />, document.getElementById('app')!)
