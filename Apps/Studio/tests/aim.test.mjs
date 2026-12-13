import test from 'node:test'
import assert from 'node:assert/strict'
import { fitPhoto, intentAt, wantedRoute, seekArrival } from '../src/aim.ts'

const grip = (id, x, y, source = 'model', radius = 8) => ({ id, x, y, radius, source, poly: [] })
const line = (id, ids) => ({ id, ids, start: ids[0], top: ids.at(-1), color: '绿' })
const wall = {
  current: 'a',
  width: 1000,
  height: 600,
  holds: [
    grip(1, 100, 250),
    grip(2, 190, 123),
    grip(3, 400, 270),
    grip(4, 600, 90),
    grip(5, 382, 271),
    grip(6, 404, 272, 'volume', 85),
  ],
  lines: [line('a', [1, 2]), line('b', [3, 4])],
}
test('preserve a camera tap through downsampling, offset preview and portrait letterbox', () => {
  const v = fitPhoto(4000, 2400, 400, 530)
  const shot = intentAt({ x: 160, y: 253 }, v, 4000, 2400)
  assert.equal(wantedRoute(wall, shot).line.id, 'b')
  assert.equal(wantedRoute(wall, shot).hold.id, 3)
  assert.equal(intentAt({ x: 99, y: 76 }, v, 4000, 2400), undefined)
  assert.equal(intentAt({ x: 0, y: 0 }, v, 0, 0), undefined)
  assert.equal(wantedRoute(wall, undefined), undefined)
  const port = fitPhoto(900, 1800, 1200, 900)
  assert.deepEqual(port, { scale: 0.5, x: 375, y: 0 })
  assert.equal(intentAt({ x: 855, y: 100 }, port, 900, 1800), undefined)
})
test('do not guess beyond the touch area, on stray holds, volumes or missing groups', () => {
  const pt = (x, y) => intentAt({ x, y }, { scale: 1, x: 0, y: 0 }, 1000, 600)
  assert.equal(wantedRoute(wall, pt(460, 275)), undefined)
  assert.equal(wantedRoute(wall, pt(382, 271)), undefined)
  assert.equal(wantedRoute(wall, pt(410, 270)).line.id, 'b')
  assert.equal(wantedRoute(wall, pt(900, 190)), undefined)
  assert.equal(wantedRoute({ ...wall, lines: [] }, pt(400, 270)), undefined)
  assert.equal(wantedRoute({ ...wall, lines: [line('c', [3])] }, pt(400, 270)), undefined)
  assert.equal(wantedRoute(wall, { x: NaN, y: 0.45, width: 1000 }), undefined)
})
test('respect the actual footprint of an irregular grip over a nearby centre', () => {
  const holds = [...wall.holds]
  holds[1] = {
    ...holds[1],
    poly: [
      { x: 130, y: 125 },
      { x: 190, y: 115 },
      { x: 185, y: 142 },
      { x: 137, y: 145 },
    ],
  }
  const shot = intentAt({ x: 140, y: 131 }, { x: 0, y: 0, scale: 1 }, 1000, 600)
  assert.equal(wantedRoute({ ...wall, holds }, shot).hold.id, 2)
})
test('on an overlapping route keep the current variant, never start an empty plan', () => {
  const shared = line('custom', [3, 4])
  const shot = intentAt({ x: 400, y: 270 }, { scale: 1, x: 0, y: 0 }, 1000, 600)
  const dup = { ...wall, lines: [...wall.lines, shared], current: 'custom' }
  assert.equal(wantedRoute(dup, shot).line.id, 'custom')
  const bad = { ...shared, plan: { moves: [] } }
  assert.equal(wantedRoute({ ...dup, lines: [bad] }, shot), undefined)
})
test('the closest actual arrival around the playhead wins, never a repeated static contact', () => {
  const plan = {
    initial: [1, 1, -1, -2],
    moves: [
      { limb: 0, to: 2 },
      { limb: 2, to: 1 },
      { limb: 1, to: 3 },
      { limb: 1, to: 3 },
      { limb: 0, to: 3 },
      { limb: 1, to: 2 },
    ],
  }
  assert.equal(seekArrival(plan, 2, 2).step, 1)
  assert.equal(seekArrival(plan, 2, 5.8).step, 6)
  assert.deepEqual(seekArrival(plan, 3, 4), { limb: 0, step: 5 })
  assert.equal(seekArrival(plan, 1, 0).step, 0)
  assert.equal(seekArrival(plan, 1, 1.9).step, 2)
  assert.equal(seekArrival(plan, 99, 4), undefined)
  assert.equal(seekArrival(plan, -1, 0), undefined)
})
test('show the start in photo space, merge matching limbs but never merge hands with feet', async () => {
  const { entryGrips } = await import('../src/aim.ts')
  assert.deepEqual(entryGrips([10, 10, 3, 4]), [
    { id: 10, name: '双手' },
    { id: 3, name: '左脚' },
    { id: 4, name: '右脚' },
  ])
  assert.deepEqual(entryGrips([1, 2, 1, 1]), [
    { id: 1, name: '左手' },
    { id: 2, name: '右手' },
    { id: 1, name: '双脚' },
  ])
  assert.deepEqual(entryGrips([1, 1, -1, -2]), [
    { id: 1, name: '双手' },
    { id: null, name: '双脚' },
  ])
  assert.deepEqual(entryGrips([1, 2, -1, 4]), [
    { id: 1, name: '左手' },
    { id: 2, name: '右手' },
    { id: null, name: '左脚' },
    { id: 4, name: '右脚' },
  ])
})
test('a fix on the paused photo follows the same hand and hold, then falls back to the closest valid step', async () => {
  const { resumeAfterCorrection } = await import('../src/aim.ts')
  const before = {
    initial: [1, 1, -1, -2],
    moves: [
      { limb: 0, to: 2 },
      { limb: 1, to: 3 },
    ],
  }
  const next = {
    initial: before.initial,
    moves: [
      { limb: 1, to: 5 },
      { limb: 0, to: 3 },
      { limb: 2, to: 1 },
      { limb: 1, to: 3 },
    ],
  }
  assert.equal(resumeAfterCorrection(before, next, 1.52), 4)
  assert.equal(resumeAfterCorrection(before, next, 0), 0)
  assert.equal(resumeAfterCorrection(before, next, 1), 1)
  assert.equal(resumeAfterCorrection(before, { ...next, moves: next.moves.slice(0, 2) }, 2), 2)
  assert.equal(resumeAfterCorrection(before, undefined, 2), 0)
})
