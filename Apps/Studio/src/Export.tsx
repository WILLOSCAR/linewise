import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Download, Film, ImageDown, Square } from 'lucide-preact'
import type { Wall, Line } from './model.ts'
import type { Clip } from './motion.ts'
import { describe, poseAt } from './motion.ts'
import { timeline } from './timeline.ts'
import { accent, draw, frameView, followView, tone } from './draw.ts'
import { saveFile } from './store.ts'
import { phaseAt } from './read.ts'
import type { Interval } from './read.ts'
import { clamp, limbs } from './model.ts'
import { contrastText } from './compare.ts'
import type { Comparison } from './compare.ts'
import { ice } from './athlete.ts'
import { preference } from './preferences.ts'
import { makeOrbit, type Lens, type Orbit } from './orbit.ts'
import { Modal } from './controls.tsx'

type Props = {
  lens?: Lens
  wall: Wall
  line: Line
  clip: Clip
  image: HTMLImageElement
  position: number
  speed: number
  pair?: Comparison
  loop?: Interval | null
  close: () => void
}
const label = (x: number) => String(x).padStart(2, '0')
const formats = [
  'video/mp4;codecs=avc1.42E01F',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
]

// Use the live scene and solver. The export never draws the diary, grade,
// attempt timestamps, device identity or any inferred actual performance.
function paint(
  c: CanvasRenderingContext2D,
  props: Props,
  position: number,
  follow: boolean,
  orbit?: Orbit,
) {
  const { wall, line, clip, image, pair, loop } = props
  const width = 540,
    height = 675,
    top = 55,
    sceneH = 500
  const step = Math.ceil(position),
    total = clip.moves.length
  const { title, hint } = describe(clip, step, line)
  const base = frameView(wall, line, width, sceneH, false, clip, pair)
  const v = follow ? followView(wall, clip, position, width, sceneH, base, pair) : base
  c.setTransform(2, 0, 0, 2, 0, 0)
  c.fillStyle = '#121416'
  c.fillRect(0, 0, width, height)
  c.save()
  c.translate(0, top)
  c.beginPath()
  c.rect(0, 0, width, sceneH)
  c.clip()
  if (props.lens && orbit) orbit.paint(c, width, sceneH, position, props.lens)
  else
    draw(c, width, sceneH, v, {
      wall,
      line,
      image,
      clip,
      position,
      pulse: Math.sin(position * Math.PI) ** 2,
      layers: { person: true, center: true, path: true, ghost: false, isolate: false, spotlight: true },
      comparison: pair,
      exporting: true,
      follow: follow ? { base } : undefined,
      original: false,
      editing: false,
    })
  c.restore()
  c.save()
  c.translate(16, 13)
  c.scale(0.78, 0.78)
  c.fillStyle = accent
  c.fill(new Path2D('M3 29 16 7h7l-9 15h6l7-11 4 7-10 11H3Z M23 29 38 6h5L31 29Z'))
  c.beginPath()
  c.arc(32.2, 5.8, 3.4, 0, Math.PI * 2)
  c.fill()
  c.restore()
  c.textAlign = 'left'
  c.textBaseline = 'middle'
  const sport = (px: number) => 'italic 700 ' + px + 'px Barlow, sans-serif'
  const ui = (px: number, weight = 600) => weight + ' ' + px + 'px -apple-system, sans-serif'
  const text = (
    txt: string,
    x: number,
    y: number,
    style: string,
    color: string,
    max = 480,
    right = false,
  ) => {
    c.font = style
    c.fillStyle = color
    c.textAlign = right ? 'right' : 'left'
    c.fillText(txt, x, y, max)
  }
  text('LINEWISE', 54, 28, sport(28), '#fffefc')
  text(line.title, width - 20, 28, ui(16), tone(line), 296, true)
  const y = top + sceneH
  // An interval uses the full width but retains original move numbers.
  const first = loop?.from ?? 0,
    last = loop?.to ?? total
  const span = Math.max(1, last - first)
  c.fillStyle = '#30373a'
  c.fillRect(0, y, width, 4)
  c.fillStyle = accent
  c.fillRect(0, y, clamp((position - first) / span) * width, 4)
  c.fillStyle = '#0b1015'
  if (span <= 50) for (let i = 1; i < span; i++) c.fillRect((width * i) / span - 1, y, 2, 4)
  const warning = poseAt(clip, position).strained.length
  const gray = '#acb6b7',
    white = '#f4f6f6'
  const phase = phaseAt(clip, position)
  const clock = props.speed + '×' + (loop ? '    ' + label(first + 1) + ' – ' + label(last) : '')
  const arrival = (p: Clip, time: number) => {
    const m = p.moves[Math.ceil(time) - 1]
    if (!m) return '起步'
    if (p.frames[Math.ceil(time) - 1].contacts[m.limb] === m.to) return '保持姿势'
    return limbs[m.limb] + ' → ' + (m.to < 0 ? '地面' : '#' + (line.ids.indexOf(m.to) + 1))
  }
  if (pair) {
    const t = pair.sync(position)
    for (const [x, color, letter, time, movement] of [
      [20, accent, 'A', position, clip],
      [279, ice, 'B', t, pair.clip],
    ] as const) {
      text(letter + ' ' + label(Math.ceil(time)), x, y + 33, sport(31), color, 75)
      text(arrival(movement, time), x + 81, y + 34, ui(18), white, 145)
    }
    c.fillStyle = '#363b40'
    c.fillRect(width / 2 - 8, y + 22, 1, 24)
    const alert = warning || poseAt(pair.clip, t).strained.length
    text(
      alert ? '跨度偏大，请核对支点和墙高。' : contrastText(line, clip, position, pair.clip, t),
      20,
      y + 69,
      ui(17, 540),
      alert ? '#ffbe82' : white,
      490,
    )
    text('A / B   ·   按支点同步预演', 20, y + 98, ui(12), gray)
  } else {
    const move = clip.moves[step - 1]
    const target = wall.holds.find((p) => p.id === (move?.to ?? line.start))
    const titleWidth = target ? 325 : 392
    text(label(step), 19, y + 38, sport(48), accent, 65)
    text(title, 85, y + 35, ui(21, 700), white, titleWidth)
    text(
      warning ? '跨度偏大，请核对墙高和支点。' : hint,
      20,
      y + 70,
      ui(15, 520),
      warning ? '#ffbe82' : white,
      target ? 398 : 498,
    )
    text(
      (props.lens ? '3D   /   深度示意    ·    共 ' : 'BETA   /   二维动作预演    ·    共 ') +
        total +
        ' 步',
      20,
      y + 99,
      ui(12),
      gray,
    )
    if (step > 0) text(phase.text, 225, y + 99, ui(13), accent)
    if (target) {
      c.save()
      const x = width - 83,
        cy = y + 19,
        size = 62
      c.beginPath()
      c.roundRect(x, cy, size, size, 14)
      c.clip()
      const r = Math.max(
        15,
        target.radius * 1.55,
        ...target.poly.map((p) => 1.2 * Math.max(Math.abs(p.x - target.x), Math.abs(p.y - target.y))),
      )
      c.drawImage(image, target.x - r, target.y - r, r * 2, r * 2, x, cy, size, size)
      c.restore()
      c.beginPath()
      c.roundRect(x + 32, cy + 47, 35, 20, 7)
      c.fillStyle = tone(line)
      c.fill()
      text('#' + (line.ids.indexOf(target.id) + 1), x + 38, cy + 58, ui(13, 740), '#101419', 26)
    }
  }
  text(clock, width - 20, y + 99, ui(13), gray, 215, true)
  // The viewer may letterbox a portrait image against a translucent canvas.
  c.save()
  c.globalCompositeOperation = 'destination-over'
  c.fillStyle = '#101113'
  c.fillRect(0, 0, width, height)
  c.restore()
}

export function Export(p: Props) {
  const orbit = useRef<Orbit>()
  useLayoutEffect(() => {
    if (!p.lens) return
    const sketch = makeOrbit(p.wall, p.line, p.clip, p.image)
    orbit.current = sketch
    return () => sketch.dispose()
  }, [p.clip, p.lens])
  const [follow, track] = useState(() => preference('follow') === 'on')
  const [duo, together] = useState(!!p.pair)
  const [short, partial] = useState(!!p.loop)
  const options = { ...p, loop: short ? p.loop : null, pair: duo ? p.pair : undefined }
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, fail] = useState(''),
    [progress, report] = useState<number>()
  const [output, setOutput] = useState<{ url: string; blob: Blob; ext: string }>()
  const active = useRef<AbortController>()
  const run = timeline(p.clip.moves, p.speed, options.loop)
  const name =
    'Linewise-' +
    p.line.id +
    (p.lens ? '-3D' : '') +
    (duo ? '-AB' : '') +
    (short ? '-' + (run.from + 1) + '-' + run.to : '')
  const mime =
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
      ? formats.find((t) => MediaRecorder.isTypeSupported(t))
      : undefined
  useLayoutEffect(() => {
    paint(canvas.current!.getContext('2d')!, options, p.position, follow, orbit.current)
  }, [follow, short, duo])
  useEffect(() => () => active.current?.abort(), [])
  useEffect(
    () => () => {
      if (output) URL.revokeObjectURL(output.url)
    },
    [output],
  )
  function still() {
    canvas.current!.toBlob((blob) => (blob ? saveFile(blob, name + '.png') : fail('图片导出失败。')))
  }
  async function movie() {
    if (!mime || progress != null) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    const el = canvas.current!,
      c = el.getContext('2d')!
    let frame = 0,
      stream: MediaStream | undefined
    report(0)
    fail('')
    try {
      paint(c, options, run.from, follow, orbit.current)
      stream = el.captureStream(30)
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5200000 })
      const bytes: Blob[] = []
      const blob = await new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (e) => {
          if (e.data.size) bytes.push(e.data)
        }
        recorder.onerror = reject
        recorder.onstop = () => resolve(new Blob(bytes, { type: recorder.mimeType.split(';')[0] }))
        signal.addEventListener(
          'abort',
          () => {
            if (recorder.state !== 'inactive') recorder.stop()
            else reject()
          },
          { once: true },
        )
        recorder.start()
        const start = performance.now()
        const paintFrame = (time: number) => {
          if (signal.aborted || recorder.state === 'inactive') return
          const elapsed = Math.max(0, (time - start) * 0.001)
          paint(c, options, run.at(elapsed), follow, orbit.current)
          report(Math.min(100, Math.floor((elapsed / run.duration) * 100)))
          if (elapsed >= run.duration) recorder.stop()
          else frame = requestAnimationFrame(paintFrame)
        }
        frame = requestAnimationFrame(paintFrame)
      })
      if (!signal.aborted) {
        if (!blob.size) throw new Error()
        setOutput({
          url: URL.createObjectURL(blob),
          blob,
          ext: blob.type.includes('mp4') ? 'mp4' : 'webm',
        })
      }
    } catch {
      if (!signal.aborted) fail('当前浏览器无法录制视频，可保存这一步的图片。')
    } finally {
      cancelAnimationFrame(frame)
      stream?.getTracks().forEach((track) => track.stop())
      report(undefined)
      if (canvas.current) paint(c, options, p.position, follow, orbit.current)
    }
  }
  return (
    <Modal title={p.lens ? '导出空间预演' : '导出预演'} close={p.close} extra="export">
      <div class="poster">
        <canvas ref={canvas} width={1080} height={1350} hidden={!!output} />
        {output && <video controls playsInline muted src={output.url} />}
      </div>
      {error && <p role="alert">{error}</p>}
      {output ? (
        <button class="primary full" onClick={() => saveFile(output.blob, name + '.' + output.ext)}>
          <Download />
          保存 {output.ext.toUpperCase()} · {(output.blob.size / 1048576).toFixed(1)} MB
        </button>
      ) : progress == null ? (
        <>
          {p.pair && (
            <label class="auto-read">
              <input type="checkbox" checked={duo} onChange={(e) => together(e.currentTarget.checked)} />
              导出 A/B 叠加
            </label>
          )}
          {p.loop && mime && (
            <label class="auto-read">
              <input
                type="checkbox"
                checked={short}
                onChange={(e) => partial(e.currentTarget.checked)}
              />
              仅导出循环片段（第 {p.loop.from + 1}
              {p.loop.to > p.loop.from + 1 ? '–' + p.loop.to : ''} 步）
            </label>
          )}
          {!p.lens && (
            <label class="auto-read">
              <input type="checkbox" checked={follow} onChange={(e) => track(e.currentTarget.checked)} />
              镜头跟随动作
            </label>
          )}
          <p>
            {p.lens && (p.lens.sweep ? '按环绕镜头导出。' : '按当前视角导出。')}
            包含照片和线路名称，不含笔记与尝试。
            {mime
              ? (short ? '视频从循环起点开始，约 ' : '视频从起点开始，约 ') +
                Math.ceil(run.duration) +
                ' 秒。'
              : '当前浏览器支持导出图片。'}
          </p>
          <div class="row end">
            <button class="soft" onClick={still}>
              <ImageDown />
              保存图片
            </button>
            {mime && (
              <button class="primary" onClick={movie}>
                <Film />
                生成视频
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p role="status">生成中 {progress}% · 请保持页面在前台</p>
          <button class="soft full" onClick={() => active.current?.abort()}>
            <Square size={14} />
            取消生成
          </button>
        </>
      )}
    </Modal>
  )
}
