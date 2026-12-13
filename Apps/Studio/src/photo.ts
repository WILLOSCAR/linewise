import { tapWindows, candidateAtTap } from './retouch.ts'
import { expose, projection, rectangle, remap } from './rectify.ts'
import type { Raster } from './scales.ts'
import { groupLines, makeLine } from './vision.ts'
import { denseWall } from './scales.ts'
import { uid } from './model.ts'
import type { Wall, Hold, XY } from './model.ts'
declare const __MODEL__: string
declare const __WORKER__: string

// The entry script precedes the large data block in the offline file.
// Display the controls immediately. Local photos may decode while it streams.
let assets: { samples: string[]; wasm: string; model: string; notices: string }
export const samples = ['暖光岩壁', '双色直壁', '浅色岩壁', '密集仰角'].map((name) => ({
  name,
  image: '',
}))
export let notices = ''
export const assetsReady = new Promise<boolean>((resolve) => {
  function ready() {
    const data = document.getElementById('assets')
    try {
      if (!data?.textContent) throw new Error()
      assets = JSON.parse(data.textContent)
      samples.forEach((s, i) => (s.image = assets.samples[i]))
      notices = assets.notices
      resolve(true)
    } catch {
      resolve(false)
    } finally {
      data?.remove()
    }
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', ready, { once: true })
  else ready()
})
export type Crop = {
  x: number
  y: number
  width: number
  height: number
  corners?: XY[]
  light?: boolean
}
let worker: Worker | undefined
const bytes = (s: string) => {
  const raw = atob(s),
    out = new Uint8Array(raw.length)
  for (let i = 0; i < out.length; i++) out[i] = raw.charCodeAt(i)
  return out
}
export type MaskPreview = {
  width: number
  height: number
  values: Uint8ClampedArray
  detailed?: boolean
}
type Reflection = { canEnlarge: boolean; raster: (edge: number) => Raster }
type Progress = (stage: number, mask?: MaskPreview, src?: string) => void
// The Worker has one message handler and one session. A new photograph
// must not consume the result of a previous, smaller tap inference.
let inFlight: Promise<unknown> = Promise.resolve()
export function analyze(
  primary: Raster,
  secondary: Reflection | undefined,
  signal: AbortSignal,
  onStage: Progress,
  tap = false,
) {
  const job = inFlight.then(() => {
    signal.throwIfAborted()
    return infer(primary, secondary, signal, onStage, tap)
  })
  inFlight = job.then(
    () => undefined,
    () => undefined,
  )
  return job
}

function infer(
  primary: Raster,
  secondary: Reflection | undefined,
  signal: AbortSignal,
  onStage: Progress,
  tap: boolean,
): Promise<Hold[]> {
  const first = !worker
  let workerURL: string | undefined
  const release = () => {
    if (workerURL) URL.revokeObjectURL(workerURL)
    workerURL = undefined
  }
  if (!worker) {
    // WebKit can still be loading the blob after Worker() returns, especially
    // on a phone accessing a network origin. Wait for the first reply.
    workerURL = URL.createObjectURL(new Blob([__WORKER__], { type: 'text/javascript' }))
    try {
      worker = new Worker(workerURL)
    } catch (error) {
      release()
      throw error
    }
  }
  const current = worker
  return new Promise((resolve, reject) => {
    function stop(reason: string) {
      release()
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      current.terminate()
      if (worker === current) worker = undefined
      reject(new Error(reason))
    }
    const timeout = setTimeout(() => stop('识别超时'), tap ? 4500 : 45000)
    const cancel = () => stop('已取消')
    signal.addEventListener('abort', cancel, { once: true })
    current.onerror = (e) => stop(e.message)
    current.onmessage = ({ data, ports }) => {
      release()
      if (data.stage === 2 && data.mask && secondary) {
        const request = ports[0]
        try {
          const detailed = secondary.canEnlarge && denseWall(data.mask)
          const picture = secondary.raster(detailed ? 1664 : 1024)
          data.mask.detailed = detailed
          request.postMessage({ picture, detailed }, [picture.rgba.buffer])
          request.close()
        } catch {
          return stop('无法读取第二个识别尺度')
        }
      }
      if (data.stage) onStage(data.stage, data.mask)
      else if (data.error) stop(data.error)
      else {
        clearTimeout(timeout)
        signal.removeEventListener('abort', cancel)
        // The raster callback closes over the original full-size photo.
        // A reusable worker must not keep this alive between requests.
        current.onmessage = null
        current.onerror = null
        resolve(data.holds)
      }
    }
    try {
      const buffers = [primary.rgba.buffer]
      current.postMessage(
        {
          primary,
          reflect: !!secondary,
          tap,
          ...(first ? { wasm: bytes(assets.wasm), model: bytes(assets.model) } : {}),
        },
        buffers,
      )
    } catch {
      stop('照片无法送入本机模型')
    }
  })
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  return new Promise((resolve, reject) => {
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('打不开这张图片，请换用 JPG、PNG 或相机照片。'))
    img.src = src
  })
}
function canvas(img: HTMLImageElement, width: number, height: number, crop: Crop) {
  const el = document.createElement('canvas')
  el.width = width
  el.height = height
  const ctx = el.getContext('2d', { alpha: false })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
  return ctx
}

export async function localMask(image: HTMLImageElement, mark: Hold, signal: AbortSignal) {
  if (!(await assetsReady)) return
  signal.throwIfAborted()
  const edge = 448
  for (const area of tapWindows(image.naturalWidth, image.naturalHeight, mark)) {
    signal.throwIfAborted()
    const pixels = canvas(image, edge, edge, area).getImageData(0, 0, edge, edge)
    const result = await analyze(
      { width: edge, height: edge, rgba: pixels.data },
      undefined,
      signal,
      () => {},
      true,
    )
    const mask = candidateAtTap(mark, area, edge, result)
    if (mask) return mask
  }
}

export async function readWall(
  source: File | number | string,
  signal: AbortSignal,
  onStage: Progress,
  region?: Crop,
  manual = false,
): Promise<Wall> {
  const src =
    typeof source === 'number'
      ? samples[source].image
      : typeof source === 'string'
        ? source
        : URL.createObjectURL(source)
  try {
    let img = await loadImage(src)
    let crop = region ?? { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight }
    if (region?.corners || region?.light) {
      const full = { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight }
      let ctx = canvas(img, full.width, full.height, full)
      const pixels = ctx.getImageData(0, 0, full.width, full.height)
      if (region.light) expose(pixels.data)
      if (region.corners) {
        const at = projection(region.corners)
        const { width, height } = rectangle(region.corners)
        if (Math.min(width, height) < 40) throw new Error('选区过小，请重试。')
        const rgba = remap({ ...full, rgba: pixels.data }, width, height, at)
        ctx.canvas.width = width
        ctx.canvas.height = height
        ctx.putImageData(new ImageData(rgba, width, height), 0, 0)
        crop = { x: 0, y: 0, width, height }
      } else ctx.putImageData(pixels, 0, 0)
      img = await loadImage(ctx.canvas.toDataURL('image/png'))
    }
    const scale = Math.min(1, 2048 / Math.max(crop.width, crop.height))
    const width = Math.round(crop.width * scale),
      height = Math.round(crop.height * scale)
    if (Math.min(width, height) < 40) throw new Error('图像太小，请换一张更清晰的岩墙照片。')
    const image =
      typeof source === 'number' && !region
        ? src
        : canvas(img, width, height, crop).canvas.toDataURL('image/jpeg', 0.92)
    onStage(0, undefined, image)
    function raster(longEdge: number): Raster {
      const size = (x: number) =>
        Math.max(1, Math.round(((x / Math.max(width, height)) * longEdge) / 32)) * 32
      const w = size(width),
        h = size(height)
      const rgba = canvas(img, w, h, crop).getImageData(0, 0, w, h).data
      return { width: w, height: h, rgba }
    }
    signal.throwIfAborted()
    let model = manual ? 'manual' : __MODEL__,
      raw: Hold[] = []
    let w = width,
      h = height,
      reflection: number | undefined
    if (!manual && !(await assetsReady)) model = 'unavailable'
    signal.throwIfAborted()
    if (!manual && model !== 'unavailable') {
      for (const edge of [1280, 832]) {
        try {
          const full = raster(edge)
          w = full.width
          h = full.height
          reflection = undefined
          const secondary: Reflection | undefined =
            edge === 1280
              ? {
                  canEnlarge: Math.max(width, height) >= 1600,
                  raster: (size) => {
                    reflection = size
                    return raster(size)
                  },
                }
              : undefined
          raw = await analyze(full, secondary, signal, onStage)
          break
        } catch (e) {
          signal.throwIfAborted()
          if (edge === 1280) continue
          console.warn('Linewise inference unavailable', e)
          model = 'unavailable'
        }
      }
    }
    const toImage = (p: XY) => ({ x: (p.x * width) / w, y: (p.y * height) / h })
    const holds = raw.map((p) => ({
      ...p,
      ...toImage(p),
      poly: p.poly.map(toImage),
      radius: (p.radius * width) / w,
    }))
    const lines = groupLines(holds, width, height)
    if (!lines.length) lines.push(makeLine([], '黄', '自选线路'))
    return {
      id: uid(),
      updated: Date.now(),
      image,
      width,
      height,
      sample: typeof source === 'number' ? source : undefined,
      resolution: model === __MODEL__ ? Math.max(w, h) : undefined,
      reflection: model === __MODEL__ ? reflection : undefined,
      holds,
      lines,
      current: lines[0].id,
      profile: { height: 172, span: 174, wall: 420 },
      model,
    }
  } finally {
    if (source instanceof File) URL.revokeObjectURL(src)
  }
}
