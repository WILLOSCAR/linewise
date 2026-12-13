import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { ScanLine, Check, LockKeyhole, TriangleAlert, X, ScanSearch, CheckCheck } from 'lucide-preact'
import type { MaskPreview } from './photo.ts'
import { useEntrance } from './effects.ts'
import { fitPhoto, intentAt } from './aim.ts'
import type { Intent } from './aim.ts'
export type Reading = {
  stage: number
  src: string
  mask?: MaskPreview
  demo: boolean
  manual: boolean
  save: boolean
  aim?: { signal: AbortSignal; select: (point: Intent) => void }
}
export function Scan({ reading: r, cancel }: { reading: Reading; cancel: () => void }) {
  const target = useRef<HTMLCanvasElement>(null)
  const source = useRef<HTMLImageElement>(null)
  const [aspect, setAspect] = useState(1)
  const [anchor, place] = useState<{ x: number; y: number }>()
  const [locked, lock] = useState(false)
  const gesture = useRef<AbortController>()
  useLayoutEffect(() => {
    place(undefined)
    lock(false)
  }, [r.aim])
  const start = (event: PointerEvent) => {
    const img = source.current,
      aim = r.aim
    if (!img || !aim || !img.naturalWidth || event.button !== 0) return
    if (gesture.current) {
      gesture.current.abort()
      return
    }
    if (!event.isPrimary) return
    const box = img.getBoundingClientRect()
    const v = fitPhoto(img.naturalWidth, img.naturalHeight, box.width, box.height)
    const width = img.naturalWidth,
      height = img.naturalHeight
    const at = (e: PointerEvent) =>
      intentAt({ x: e.clientX - box.left, y: e.clientY - box.top }, v, width, height)
    const initial = at(event)
    if (!initial) return
    const picker = new AbortController()
    const cancel = () => picker.abort()
    const opts = { signal: picker.signal, capture: true }
    gesture.current = picker
    lock(false)
    place(initial)
    // The scan can finish with the finger still down. Keep the *original*
    // coordinate system until release, without holding up the loaded wall.
    const up = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      const point = at(e)
      picker.abort()
      if (!point || aim.signal.aborted) return
      place(point)
      lock(true)
      aim.select(point)
    }
    picker.signal.addEventListener(
      'abort',
      () => {
        aim.signal.removeEventListener('abort', cancel)
        place(anchor)
        lock(locked)
        gesture.current = undefined
      },
      { once: true },
    )
    aim.signal.addEventListener('abort', cancel, { once: true })
    window.addEventListener('pointerup', up, opts)
    window.addEventListener('pointerdown', cancel, opts)
    window.addEventListener('pointercancel', cancel, opts)
    // A focused Album button blurs on mouse down. Only loss of the
    // entire window should cancel this pointer, not an element blur.
    window.addEventListener('blur', cancel, { signal: picker.signal })
    window.addEventListener('resize', cancel, opts)
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== event.pointerId) return
        const point = at(e)
        place(point)
      },
      opts,
    )
  }
  const steps = r.manual
    ? ['读取照片']
    : ['读取照片', '定位岩点', r.mask?.detailed ? '分区精读' : '核对轮廓', '生成线路']
  const text = useEntrance<HTMLHeadingElement>(r.stage)
  useLayoutEffect(() => {
    const canvas = target.current
    const mask = r.mask
    if (!canvas || !mask) return
    const { width, height, values } = mask
    const c = canvas.getContext('2d')!
    const frame = c.createImageData(width, height)
    for (let i = 0; i < values.length; i++) {
      frame.data[4 * i] = 194
      frame.data[4 * i + 1] = 249
      frame.data[4 * i + 2] = 89
      frame.data[4 * i + 3] = values[i]
    }
    c.putImageData(frame, 0, 0)
  }, [r.mask])
  return (
    <div class={'loading' + (r.aim ? ' aim-scan' : '')} role="status" aria-live="polite">
      <div
        class={'read-photo' + (aspect > 1 ? ' landscape-wall' : '')}
        onPointerDown={start}
        onContextMenu={(event) => {
          if (r.aim) event.preventDefault()
        }}
      >
        <img
          ref={source}
          alt=""
          src={r.src}
          draggable={false}
          onLoad={({ currentTarget: img }) => {
            if (img.naturalHeight) setAspect(img.naturalWidth / img.naturalHeight)
          }}
        />
        {r.mask && (
          <canvas width={r.mask.width} height={r.mask.height} ref={target} aria-hidden="true" />
        )}
        {anchor && (
          <div class="scan-space" aria-hidden="true" style={{ '--aspect': aspect }}>
            <div
              class="scan-anchor"
              data-locked={locked}
              style={{ '--dx': anchor.x - 0.5, '--dy': anchor.y - 0.5 }}
            >
              <i />
            </div>
          </div>
        )}
        <div class="focus-frame" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <div class="sweep" aria-hidden="true" />
        <span class="scan-tag">
          <ScanLine />
          {r.demo ? '示例岩墙' : '我的岩墙'}
        </span>
      </div>
      <div class="scan-copy">
        <div class="subhead">
          <h2 ref={text}>{steps[r.stage] ?? steps[0]}</h2>
          <button class="cancel-read" onClick={cancel}>
            <X />
            取消
          </button>
        </div>
        {steps.length > 1 && (
          <div class="read-milestones" aria-hidden="true">
            {steps.map((step, i) => (
              <span key={step} class={i < r.stage ? 'passed' : i === r.stage ? 'working' : ''}>
                <i />
                {i < r.stage && <Check />}
                {step}
              </span>
            ))}
          </div>
        )}
        {r.aim && (
          <div class="aim-invite">
            {locked ? <CheckCheck /> : <ScanSearch />}
            {locked ? '已记下位置，找到后直接播放' : '点一下想爬的岩点，识别后直接播放'}
          </div>
        )}
        <p>
          <LockKeyhole />
          {r.demo
            ? '示例正在本机识别。可直接拍照或选图。'
            : r.save
              ? '只在本机处理并自动保存'
              : '只在本机处理，照片不会上传'}
        </p>
      </div>
    </div>
  )
}
export function ScanIssue({ text, retry }: { text: string; retry: () => void }) {
  return (
    <div class="empty read-issue">
      <TriangleAlert />
      <h2>这张图没能打开</h2>
      <p>{text}</p>
      <button class="primary" onClick={retry}>
        重新选图
      </button>
    </div>
  )
}
