import test from 'node:test'
import assert from 'node:assert/strict'
import { contains } from '../src/retouch.ts'
import { poseAt, solvePlan } from '../src/motion.ts'
import { lerp, dist } from '../src/model.ts'

const make = (id, x, y, w = 68, h = 60) => ({
  id,
  x,
  y,
  radius: Math.sqrt((w * h) / Math.PI),
  source: 'model',
  color: '绿',
  hue: 120,
  score: 0.98,
  poly: [
    [x - w / 2, y - h / 2],
    [x + w / 2, y - h / 2],
    [x + w / 2, y + h / 2],
    [x - w / 2, y + h / 2],
  ].map(([x, y]) => ({ x, y })),
})
const plan = { initial: [1, 2, 3, 4], moves: [{ limb: 0, to: 2, duration: 1.1 }], style: 'steady' }
const line = { ids: [1, 2, 3, 4], start: 1, top: 2 }
const wall = {
  width: 650,
  height: 1000,
  profile: { height: 172, span: 174, wall: 420 },
  holds: [make(1, 237, 285), make(2, 300, 145), make(3, 252, 675), make(4, 348, 675)],
}
test('tips on a narrow or concave hold share one interior interval, even after contour simplification', () => {
  const concave = {
    ...make(1, 280, 360),
    poly: [
      [238, 307],
      [322, 307],
      [322, 396],
      [296, 396],
      [296, 335],
      [265, 335],
      [265, 396],
      [238, 396],
    ].map(([x, y]) => ({ x, y })),
  }
  for (const shape of [make(1, 280, 360, 4, 110), concave]) {
    const clip = solvePlan({ ...wall, holds: [shape, ...wall.holds.slice(1)] }, line, {
      ...plan,
      initial: [1, 1, 3, 4],
      moves: [],
    })
    const [a, b] = clip.frames[0].tips
    assert.ok(a.x < b.x)
    for (let j = 0; j <= 10; j++) assert.ok(contains(shape, lerp(a, b, j / 10)))
  }
})
test('a small shortfall can be solved inside the observed grip while every planted tip stays still', () => {
  const before = JSON.stringify({ wall, line, plan })
  const clip = solvePlan(wall, line, plan)
  assert.deepEqual(
    clip.frames.map((f) => f.contacts),
    [
      [1, 2, 3, 4],
      [2, 2, 3, 4],
    ],
  )
  for (const f of clip.frames)
    for (const [k, id] of f.contacts.entries()) assert.ok(contains(wall.holds[id - 1], f.tips[k]))
  for (let j = 0; j <= 64; j++) {
    const p = poseAt(clip, j / 64)
    assert.deepEqual(p.strained, [], 'reach at ' + j)
    for (const k of [1, 2, 3]) assert.ok(dist(p.ends[k], clip.frames[0].tips[k]) < 1e-6)
  }
  assert.deepEqual(clip, solvePlan(wall, line, plan))
  assert.equal(JSON.stringify({ wall, line, plan }), before)
})
test('no invented contact area on user points, no extended limbs across a true gap', () => {
  for (const holds of [
    wall.holds.map((h) => ({ ...h, poly: [], source: 'user' })),
    wall.holds.map((h) => (h.id === 2 ? make(2, 300, 35) : h)),
    wall.holds.map((h) => make(h.id, h.x, h.y, 35, 1)),
  ]) {
    const clip = solvePlan({ ...wall, holds }, line, plan)
    assert.ok(poseAt(clip, 1).strained.length)
    for (const f of clip.frames)
      for (const [k, id] of f.contacts.entries()) assert.ok(contains(holds[id - 1], f.tips[k]))
  }
})
