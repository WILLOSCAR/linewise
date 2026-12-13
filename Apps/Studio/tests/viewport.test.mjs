import assert from 'node:assert/strict'
import { test } from 'node:test'
import { focalView, constrainView, saveView, restoreView } from '../src/viewport.ts'
import { projected, unproject } from '../src/draw.ts'

const view = { x: -43, y: -12, scale: 0.6 }
const photo = { width: 2048, height: 1260 }
test('the wall point under a moving pinch centre follows the gesture', () => {
  const a = { x: 166, y: 154 },
    b = { x: 196, y: 184 }
  for (const z of [0.58, 1.3, 2.5]) {
    const point = unproject(a, view)
    const target = projected(point, focalView(view, z, b, a))
    assert.ok(Math.hypot(target.x - b.x, target.y - b.y) < 0.00001)
  }
})
test('restoring a manual camera keeps its photo-space focus, and reveals no empty overscroll', () => {
  const view = { x: -533, y: -232, scale: 0.86 }
  const pose = saveView(view, 0.37, 390, 442)
  const restored = restoreView(pose, photo, 0.37, 390, 442)
  for (const [key, value] of Object.entries(restored)) assert.ok(Math.abs(value - view[key]) < 1e-8)
  const rotated = restoreView(pose, photo, 0.54, 712, 354)
  const p = projected(pose, rotated)
  assert.ok(Math.hypot(p.x - 356, p.y - 177) < 0.00001)
  const constrained = constrainView({ x: 260, y: -5000, scale: 0.22 }, photo, 390, 442)
  assert.equal(constrained.x, 0)
  assert.equal(constrained.y, (442 - 0.22 * photo.height) / 2)
})
