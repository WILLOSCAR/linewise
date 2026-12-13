import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import { fuseReflected, tiledReflection } from './scales.ts'
import type { Raster } from './scales.ts'
import { instances } from './vision.ts'
import type { Hold } from './model.ts'
declare const __ORT_LOADER__: string
const send = (message: unknown) => self.postMessage(message)
const unpack = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(
    await new Response(
      new Response(bytes).body!.pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer(),
  )

let session: Promise<InferenceSession>
async function boot(wasm: Uint8Array<ArrayBuffer>, model: Uint8Array<ArrayBuffer>) {
  env.wasm.numThreads = 1
  const loader = 'data:text/javascript;base64,' + btoa(__ORT_LOADER__)
  const binary = 'data:application/wasm,'
  env.wasm.wasmBinary = await unpack(wasm)
  env.wasm.wasmPaths = { mjs: loader, wasm: binary }
  return InferenceSession.create(await unpack(model), { executionProviders: ['wasm'] })
}
async function predict(model: InferenceSession, { width, height, rgba }: Raster, flip = false) {
  const n = width * height
  const input = new Float32Array(3 * n)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x,
        p = 4 * (y * width + (flip ? width - 1 - x : x))
      for (let c = 0; c < 3; c++) input[c * n + i] = (rgba[p + c] / 255 - 0.45) * 4
    }
  const result = await model.run({ image: new Tensor('float32', input, [1, 3, height, width]) })
  return result.masks.data as Float32Array
}
self.onmessage = async ({ data }) => {
  const { primary } = data as { primary: Raster }
  const { width, height, rgba } = primary,
    n = width * height
  try {
    if (!session) session = boot(data.wasm, data.model)
    const model = await session
    send({ stage: 1 })
    const mask = await predict(model, primary)
    let fine = false
    if (data.reflect) {
      // A small real first-pass matte while the reflected scale runs.
      // This preview is never used for grouping or persisted as a detection.
      const w = width / 4,
        h = height / 4
      const values = new Uint8ClampedArray(w * h)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          values[y * w + x] = (mask[(y * 4 + 2) * width + x * 4 + 2] - 0.32) * 280
      // Request just one follow-up raster, once there is evidence for
      // the right scale. A one-shot port can't receive another job's reply.
      const { port1, port2 } = new MessageChannel()
      const answer = new Promise<{ picture: Raster; detailed: boolean }>((resolve) => {
        port1.onmessage = (event) => resolve(event.data)
      })
      self.postMessage(
        { stage: 2, mask: { width: w, height: h, values } },
        { transfer: [port2, values.buffer] },
      )
      const { picture: secondary, detailed } = await answer
      port1.close()
      fine = detailed
      const reflected = fine
        ? await tiledReflection(secondary, (tile) => predict(model, tile, true))
        : await predict(model, secondary, true)
      fuseReflected(mask, width, height, reflected, secondary.width, secondary.height)
    }
    send({ stage: 3 })
    const holds: Hold[] = instances({ width, height, rgba, mask }, false, !!data.tap, fine)
    if (data.tap) {
      send({ holds })
      return
    }
    // Keep geometric volumes selectable but outside automatic color routes.
    const v = mask.subarray(2 * n)
    mask.set(v, 0)
    mask.set(v, n)
    const volumes = instances({ width, height, rgba, mask }, true)
    for (const volume of volumes) holds.push({ ...volume, id: holds.length + 1 })
    send({ holds })
  } catch (err) {
    send({ error: String(err) })
  }
}
