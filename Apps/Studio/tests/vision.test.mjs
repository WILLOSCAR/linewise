import test from 'node:test'
import assert from 'node:assert/strict'
import { instances, groupLines, classify } from '../src/vision.ts'
const w = 128,
  n = w * w
const source = () => ({
  width: w,
  height: w,
  rgba: new Uint8ClampedArray(n * 4).fill(127),
  mask: new Float32Array(n * 3),
})
test('blank walls produce no holds or lines even in a saturated image', () => {
  const input = source()
  for (let i = 0; i < n; i++) input.rgba[i * 4] = 240
  assert.deepEqual(instances(input), [])
  assert.deepEqual(groupLines([], w, w), [])
})
test('touching silhouettes with separate interior seeds are distinct instances', () => {
  const input = source()
  for (let i = 0; i < n; i++) {
    const d = Math.min(...[27, 47].map((x) => Math.hypot((i % w) - x, Math.floor(i / w) - 80)))
    if (d < 11) {
      input.mask[i] = 0.98
      input.rgba.set([240, 210, 14, 255], 4 * i)
    }
    if (d < 7) input.mask[n + i] = 0.95
  }
  const found = instances(input)
  assert.equal(found.length, 2)
  for (const h of found) {
    assert.equal(h.color, '黄')
    assert.ok(h.poly.length >= 6)
  }
})
test('color wraps through red and keeps neutral holds', () => {
  assert.equal(classify(357, 0.8, 0.7), '红')
  assert.equal(classify(3, 0.88, 0.9), '红')
  assert.equal(classify(145, 0.02, 0.83), '白')
  assert.equal(classify(0, 0.08, 0.14), '黑')
})
test('two distant routes of the same color do not become one traversal', () => {
  const holds = [10, 112].flatMap((x) =>
    [100, 75, 50, 25].map((y) => ({ x, y, color: '蓝', id: x * 1000 + y, score: 0.9, radius: 4 })),
  )
  const lines = groupLines(holds, w, w)
  assert.equal(lines.length, 2)
  assert.ok(lines.every((line) => line.ids.length === 4 && line.start !== line.top))
})
test('warm and chalked samples on both sides of the hue boundary stay together', () => {
  const holds = [9, 14, 10, 16, 13, 11].map((hue, i) => ({
    id: i + 1,
    x: 50 + i * 2,
    y: 115 - i * 17,
    radius: 6,
    score: 1,
    hue,
    chroma: 0.53,
    light: 0.55,
    color: classify(hue, 0.53, 0.55),
  }))
  const [first, ...others] = groupLines(holds, w, w)
  assert.equal(first.ids.length, 6)
  assert.equal(others.length, 0)
})
test('blue strips next to different colored grips create a marked candidate, not extra holds', () => {
  const input = source()
  for (let i = 0; i < n; i++) {
    const x = i % w,
      y = Math.floor(i / w)
    for (const [j, level] of [25, 61, 97].entries()) {
      const d = Math.hypot(x - 60, y - level)
      if (d < 8) {
        input.mask[i] = 0.98
        input.rgba.set(
          [
            [230, 18, 25, 255],
            [35, 238, 33, 255],
            [230, 195, 25, 255],
          ][j],
          4 * i,
        )
      }
      if (d < 5) input.mask[n + i] = 0.95
      if (y >= level - 1 && y < level + 2 && x >= 69 && x < 76) input.rgba.set([22, 60, 239, 255], 4 * i)
    }
  }
  const found = instances(input)
  assert.equal(found.length, 3)
  const tape = groupLines(found, w, w).find((l) => l.fromTape)
  assert.equal(tape?.color, '蓝')
  assert.equal(tape?.ids.length, 3)
})
import { fuseReflected } from '../src/scales.ts'
test('two-scale fusion undoes reflection, interpolates pixel centers and never mixes heads', () => {
  const large = new Float32Array(4 * 2 * 3)
  const small = new Float32Array([0, 1, 0.5, 0, 1, 1])
  fuseReflected(large, 4, 2, small, 2, 1)
  const values = Array.from(large, (v) => Math.round(v * 1000))
  assert.deepEqual(values.slice(0, 4), [420, 315, 105, 0])
  for (const [i, v] of [0, 0.0525, 0.1575, 0.21].entries()) assert.ok(Math.abs(large[8 + i] - v) < 1e-6)
  assert.deepEqual(values.slice(16, 20), [420, 420, 420, 420])
})

test('weak regions and vague volumes do not take over the automatic suggestions', () => {
  const input = source()
  for (let i = 0; i < n; i++) {
    const x = i % w,
      y = Math.floor(i / w)
    if (x > 15 && x < 50 && y > 40 && y < 60) input.mask[i] = input.mask[i + n] = 0.77
    if (x > 70 && x < 110 && y > 60 && y < 85) input.mask[i] = input.mask[i + n] = 0.86
  }
  assert.equal(instances(input).length, 1)
  assert.equal(instances(input, true).length, 0)
})

test('same green grips stay connected across a cool skylight and a neutral spotlight', () => {
  const w = 256,
    n = w * w
  const input = {
    width: w,
    height: w,
    mask: new Float32Array(3 * n),
    rgba: new Uint8ClampedArray(n * 4),
  }
  for (let i = 0; i < n; i++) {
    const x = i % w,
      y = Math.floor(i / w)
    const warm = y > 128
    const d = Math.min(...[42, 90, 165, 222].map((v) => Math.hypot(x - 88, y - v)))
    const tint = warm ? [1, 1, 1] : [0.82, 0.93, 1.38]
    const surface = d < 9 ? [74, 146, 94] : [120, 120, 120]
    input.rgba.set([...surface.map((k, j) => k * tint[j]), 255], 4 * i)
    if (d < 9) input.mask[i] = 0.99
    if (d < 7) input.mask[i + n] = 0.98
  }
  const h = instances(input)
  assert.equal(h.length, 4)
  const [first, ...rest] = groupLines(h, w, w)
  assert.equal(first.ids.length, 4)
  assert.equal(first.color, '绿')
  assert.equal(rest.length, 0)
})

test('a saturated backdrop and a colored panel cannot become a white-balance reference', () => {
  const input = source()
  for (let i = 0; i < n; i++) {
    const x = i % w,
      y = Math.floor(i / w)
    const d = Math.min(Math.hypot(x - 34, y - 47), Math.hypot(x - 85, y - 78))
    const rgb = d < 9 ? [200, 120, 12] : x < 64 ? [22, 29, 218] : [170, 170, 170]
    input.rgba.set([...rgb, 255], 4 * i)
    if (d < 9) input.mask[i] = 0.99
    if (d < 6) input.mask[i + n] = 0.99
  }
  const copy = input.rgba.slice()
  const [left, right] = instances(input)
  assert.equal(left.hue, right.hue)
  assert.equal(left.color, '橙')
  assert.equal(left.color, right.color)
  assert.deepEqual(copy, input.rgba)
})

test('warm light does not join dark and pale neutral problems on a close wall', () => {
  const holds = [0.25, 0.72].flatMap((light, j) =>
    [0, 1, 2, 3].map((i) => ({
      id: 4 * j + i + 1,
      x: 44 + j * 18,
      y: 105 - 19 * i,
      radius: 5,
      hue: 33,
      chroma: 0.22,
      color: light < 0.5 ? '黑' : '白',
      light,
      score: 1,
      source: 'model',
    })),
  )
  const lines = groupLines(holds, w, w)
  assert.deepEqual(
    lines.map((l) => l.ids.length),
    [4, 4],
  )
  assert.ok(lines.every((l) => l.ids.every((id) => id < 5 === l.ids[0] < 5)))
})
test('allow a muted cyan route to vary in hue without relaxing distinct vivid colours', () => {
  const holds = [0, 1, 2, 3, 4, 5].map((i) => ({
    id: i + 1,
    x: 57 + i * 2,
    y: 113 - 17 * i,
    radius: 4,
    hue: i < 3 ? 172 : 198,
    chroma: 0.32,
    light: 0.48,
    color: i < 3 ? '青' : '蓝',
    score: 1,
    source: 'model',
  }))
  assert.equal(groupLines(holds, w, w)[0].ids.length, 6)
  assert.deepEqual(
    groupLines(
      holds.map((h) => ({ ...h, chroma: 0.81 })),
      w,
      w,
    ).map((l) => l.ids.length),
    [3, 3],
  )
})

function separated(lower = [88, 77], upper = [28, 15], topX = 52, topHue = 42) {
  return [...lower, ...upper].map((y, i) => {
    const high = i >= lower.length
    const hue = high ? topHue : 42
    return {
      id: i + 1,
      x: high ? topX : 50,
      y,
      score: 0.96,
      radius: 3,
      color: classify(hue, 0.7, 0.8),
      hue,
      chroma: 0.7,
      light: 0.8,
    }
  })
}
function column() {
  return [101, 107, 118, 124, 135, 141].map((hue, i) => ({
    id: i + 1,
    x: 50,
    y: 90 - 15 * i,
    score: 0.98,
    hue,
    color: '绿',
    chroma: 0.7,
    light: 0.7,
    radius: 4,
  }))
}
test('a short green fragment can complete a nearby column across a hue shift', () => {
  const lines = groupLines(column().slice(0, 4), 100, 100)
  assert.equal(lines.length, 1)
  assert.deepEqual([...lines[0].ids].sort(), [1, 2, 3, 4])
})
test('a gap cannot promote a pair of isolated dots, a different pigment, tape or distant lane', () => {
  assert.equal(groupLines(separated([85], [35]), 100, 100).length, 0)
  for (const wall of [
    separated(),
    separated(undefined, undefined, 81),
    separated(undefined, undefined, 52, 64),
    separated([95, 86], [19, 6]),
  ]) {
    assert.equal(groupLines(wall, 100, 100).length, 2)
  }
  const marked = column()
    .slice(0, 4)
    .map((h, i) => ({ ...h, marked: i < 2 ? '蓝' : '红' }))
  assert.equal(groupLines(marked, 100, 100).filter((l) => !l.fromTape).length, 2)
})
test('matching near neighbours cannot chain across several vertical breaks', () => {
  const groups = groupLines(column(), 100, 100)
  assert.equal(groups.length, 2)
  assert.ok(Math.max(...groups.map((l) => l.ids.length)) <= 4)
})

test('a diagonal pinch does not disconnect either side of an observed silhouette', async () => {
  const { contains } = await import('../src/retouch.ts')
  for (const turn of [0, 1, 2, 3]) {
    const input = source()
    let total = 0
    // The cutout touches an interior notch at a grid vertex. Two directed
    // edges originate at that vertex. A single-successor map loses one.
    for (let u = 0; u < 34; u++)
      for (let v = 0; v < 34; v++) {
        const x = turn % 2 ? 33 - u : u,
          y = turn > 1 ? 33 - v : v
        if ((x < 14 && y < 14) || (x >= 14 && y >= 14 && x < 29 && y < 29)) continue
        const k = u + 32 + (v + 40) * w
        input.mask[k] = input.mask[k + n] = 0.99
        total++
      }
    const [hold] = instances(input)
    assert.ok(hold && contains(hold, hold), 'the contact remains in the simplified contour')
    let overlap = 0,
      outside = 0
    for (let u = 0; u < 34; u++)
      for (let v = 0; v < 34; v++) {
        if (contains(hold, { x: u + 32.5, y: v + 40.5 })) {
          if (input.mask[u + 32 + (v + 40) * w]) overlap++
          else outside++
        }
      }
    assert.ok(overlap / (total + outside) > 0.92, 'both sides traced at rotation ' + turn)
  }
})
