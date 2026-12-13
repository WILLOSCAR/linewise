// A small reflected view helps reject spurious edges. Both feature maps
// use pixel centers, not the upper-left vertex of the corresponding pixel.
export function fuseReflected(
  large: Float32Array,
  w: number,
  h: number,
  reflected: Float32Array,
  sw: number,
  sh: number,
) {
  for (let y = 0; y < h; y++) {
    const sy = Math.max(0, ((y + 0.5) * sh) / h - 0.5),
      top = Math.floor(sy),
      bottom = Math.min(sh - 1, top + 1)
    const t = sy - top
    for (let x = 0; x < w; x++) {
      const sx = Math.max(0, ((w - x - 0.5) * sw) / w - 0.5),
        left = Math.floor(sx),
        right = Math.min(sw - 1, left + 1)
      const u = sx - left
      for (let c = 0; c < 3; c++) {
        const i = c * w * h + y * w + x,
          j = (c * sh + top) * sw,
          k = (c * sh + bottom) * sw
        const a = (1 - u) * reflected[j + left] + u * reflected[j + right]
        const b = (1 - u) * reflected[k + left] + u * reflected[k + right]
        large[i] = 0.58 * large[i] + 0.42 * ((1 - t) * a + t * b)
      }
    }
  }
}
export type Raster = { width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> }

// Estimate crowding from the *existing* quarter-scale probability matte.
// Count small connected components rather than high confidence pixels:
// one large volume, a few jugs or per-pixel noise should not trigger tiles.
export function denseWall({
  width: w,
  height: h,
  values,
}: {
  width: number
  height: number
  values: Uint8ClampedArray
}) {
  const n = w * h,
    seen = new Uint8Array(n),
    pending = new Int32Array(n)
  const minimum = Math.max(3, Math.round(n * 0.000045)),
    tiny = Math.round(n * 0.00091)
  let total = 0,
    small = 0,
    size = 0
  function take(p: number) {
    if (!seen[p] && values[p] >= 99) {
      seen[p] = 1
      pending[size++] = p
    }
  }
  for (let id = 0; id < n; id++) {
    if (seen[id] || values[id] < 99) continue
    size = 0
    take(id)
    for (let i = 0; i < size; i++) {
      const p = pending[i]
      if (p % w > 0) take(p - 1)
      if (p % w !== w - 1) take(p + 1)
      if (p >= w) take(p - w)
      if (p < n - w) take(p + w)
    }
    if (size < minimum) continue
    total++
    if (size <= tiny) small++
    if (total >= 72 && small >= 34) return true
  }
  return false
}

// The mirrored fine-scale pass uses the same model. Limit each input to
// less than a 1280 square. In mirrored space the first horizontal crop
// reads from the right of the source. Vertical crop order is unchanged.
export async function tiledReflection(source: Raster, predict: (tile: Raster) => Promise<Float32Array>) {
  const { width: w, height: h, rgba } = source
  const horizontal = w >= h
  const length = horizontal ? w : h
  const overlap = 96,
    cut = length / 2
  const tw = horizontal ? cut + overlap : w,
    th = horizontal ? h : cut + overlap
  const buffer = new Uint8ClampedArray(4 * tw * th)
  const tile = (index: number) => {
    const start = horizontal ? (1 - index) * (cut - overlap) : index * (cut - overlap)
    for (let y = 0; y < th; y++) {
      const i = horizontal ? y * w + start : (y + start) * w
      buffer.set(rgba.subarray(i * 4, (i + tw) * 4), y * tw * 4)
    }
    return predict({ width: tw, height: th, rgba: buffer })
  }
  const a = await tile(0),
    b = await tile(1)
  const combined = new Float32Array(3 * w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = horizontal ? x : y
      const weight = Math.min(1, Math.max(0, (p - cut + 48) / 96))
      const i = y * tw + x,
        j = i - (cut - overlap) * (horizontal ? 1 : tw)
      for (let plane = 0; plane < 3; plane++) {
        const offset = tw * th * plane
        const left = weight === 1 ? 0 : a[offset + i]
        const right = weight === 0 ? 0 : b[offset + j]
        combined[plane * w * h + y * w + x] = left + (right - left) * weight
      }
    }
  }
  return combined
}
