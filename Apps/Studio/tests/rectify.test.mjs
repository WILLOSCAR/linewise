import test from 'node:test'
import assert from 'node:assert/strict'
import { projection, remap, expose } from '../src/rectify.ts'

test('projective undo maps every corner and sends center to the diagonal intersection', () => {
  const corners = [
    { x: 100, y: 10 },
    { x: 300, y: 10 },
    { x: 400, y: 210 },
    { x: 0, y: 210 },
  ]
  const q = projection(corners)
  for (const [i, [u, v]] of [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].entries()) {
    const p = q(u, v)
    assert.ok(Math.abs(p.x - corners[i].x) < 1e-6 && Math.abs(p.y - corners[i].y) < 1e-6)
  }
  assert.ok(Math.abs(q(0.5, 0.5).y - (10 + 200 / 3)) < 1e-5)
  assert.throws(() => projection([corners[0], corners[3], corners[1], corners[2]]))
})
test('identity sampling preserves the original, lighting adjustment keeps transparency unchanged', () => {
  const source = new Uint8ClampedArray([30, 32, 34, 255, 1, 4, 6, 255, 21, 0, 33, 255, 10, 40, 50, 255])
  const out = remap(
    { rgba: source, width: 2, height: 2 },
    2,
    2,
    projection([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
    ]),
  )
  assert.deepEqual(out, source)
  expose(out)
  assert.ok(out[0] > 30 && out[3] === 255)
  assert.equal(source[0], 30)
})

test('a crop corner moves independently, even after crossing its diagonal or switching to perspective', async () => {
  const { cropCorners, dragCorner } = await import('../src/rectify.ts')
  const r = [
    { x: 20, y: 25 },
    { x: 80, y: 78 },
  ]
  const box = cropCorners(r, false)
  assert.deepEqual(box, [r[0], { x: 80, y: 25 }, r[1], { x: 20, y: 78 }])
  for (let i = 0; i < 4; i++) {
    const point = { x: 55, y: 95 }
    assert.deepEqual(dragCorner(r, false, i, point), [box[(i + 2) % 4], point])
    const q = dragCorner(box, true, i, point)
    assert.deepEqual(
      q,
      box.map((p, j) => (i === j ? point : p)),
    )
    assert.equal(box[i].x === point.x, false)
  }
  assert.deepEqual(cropCorners([r[0]], false), [])
  assert.deepEqual(cropCorners([r[0]], true), [r[0]])
})
