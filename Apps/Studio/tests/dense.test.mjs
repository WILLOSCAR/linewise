import test from 'node:test'
import assert from 'node:assert/strict'
import { denseWall, tiledReflection } from '../src/scales.ts'

function matte(n, span = 4) {
  const width = 320,
    height = 216,
    values = new Uint8ClampedArray(width * height)
  for (let i = 0; i < n; i++) {
    const left = (i % 16) * 20,
      top = Math.floor(i / 16) * 20
    for (let j = top; j < top + span; j++) values.fill(235, j * width + left, j * width + left + span)
  }
  return { width, height, values }
}
test('reserve the expensive reflection for dense small contacts', () => {
  assert.equal(denseWall(matte(120)), true)
  assert.equal(denseWall(matte(34)), false)
  assert.equal(denseWall(matte(124, 15)), false)
  assert.equal(denseWall(matte(150, 1)), false)
  const filled = matte(0)
  filled.values.fill(255)
  assert.equal(denseWall(filled), false)
})

for (const [width, height] of [
  [1664, 736],
  [1056, 1664],
  [1664, 1664],
]) {
  test(
    'overlapping inference keeps reflected coordinates in all three planes ' + width + '×' + height,
    async () => {
      const rgba = new Uint8ClampedArray(width * height * 4)
      for (let i = 0; i < width * height; i++) {
        rgba[4 * i] = i % 233
        rgba[4 * i + 1] = Math.floor(i / width) % 227
        rgba[4 * i + 2] = (i % width) % 241
      }
      const parts = []
      const map = await tiledReflection({ width, height, rgba }, async (tile) => {
        const n = tile.width * tile.height
        parts.push(n)
        const result = new Float32Array(3 * n)
        for (let j = 0; j < n; j++) {
          const pixel = (Math.floor(j / tile.width) + 1) * tile.width - 1 - (j % tile.width)
          for (let k = 0; k < 3; k++) result[k * n + j] = tile.rgba[pixel * 4 + k]
        }
        return result
      })
      assert.equal(parts.length, 2)
      assert.ok(Math.max(...parts) < 1280 * 1280)
      assert.equal(map.length, 3 * width * height)
      for (let y = 0; y < height; y += 7)
        for (let x = 0; x < width; x += 7) {
          for (let k = 0; k < 3; k++) {
            const at = k * width * height + y * width + x
            assert.equal(map[at], rgba[4 * (y * width + width - 1 - x) + k])
          }
        }
    },
  )
}
test('do not sample the boundary context lost at the join', async () => {
  const width = 1664,
    height = 64,
    rgba = new Uint8ClampedArray(4 * width * height)
  let index = 0
  const logits = await tiledReflection({ width, height, rgba }, async (tile) => {
    const id = index++,
      values = new Float32Array(tile.width * tile.height * 3)
    for (let i = 0; i < values.length; i++) {
      const x = i % tile.width
      values[i] = (id === 0 ? x >= tile.width - 44 : x < 44) ? 0 : 1
    }
    return values
  })
  assert.ok(logits.every((value) => value === 1))
})
