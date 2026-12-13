import test from 'node:test'
import assert from 'node:assert/strict'
import { frameView, projected } from '../src/draw.ts'
import { contrastText } from '../src/compare.ts'
import { solvePlan } from '../src/motion.ts'

const points = [
  [93, 991, 20],
  [531, 967, 25],
  [480, 690, 27],
  [535, 321, 12],
  [982, 20, 23],
]
const wall = {
  width: 1000,
  height: 1000,
  profile: { height: 172, span: 172, wall: 400 },
  holds: points.map(([x, y, radius], i) => ({ id: i + 1, x, y, radius, poly: [] })),
}
const line = { ids: [1, 2, 3, 4, 5], start: 3, top: 5 }
test('uncut overview includes the centres of boundary holds and room for the target stroke', () => {
  for (const [width, height] of [
    [334, 300],
    [311, 430],
    [786, 521],
    [1370, 575],
    [285, 270],
  ]) {
    const v = frameView(wall, line, width, height)
    for (const h of wall.holds) {
      const p = projected(h, v)
      assert.ok(
        p.x >= 7 && p.y >= 7 && p.x <= width - 7 && p.y <= height - 7,
        JSON.stringify([width, height, p]),
      )
    }
  }
})
test('overview does not cut through a real hold contour on an oblique traverse', () => {
  const w = {
    ...wall,
    width: 2100,
    holds: [
      {
        x: 538,
        y: 33,
        radius: 20,
        id: 1,
        poly: [
          { x: 510, y: 6 },
          { x: 547, y: 45 },
        ],
      },
      { x: 915, y: 485, radius: 19, id: 2, poly: [] },
      {
        x: 1258,
        y: 961,
        radius: 18,
        id: 3,
        poly: [
          { x: 1250, y: 997 },
          { x: 1247, y: 964 },
        ],
      },
    ],
  }
  const v = frameView(w, { ids: [1, 2, 3] }, 355, 450)
  for (const h of w.holds)
    for (const q of h.poly) {
      const p = projected(q, v)
      assert.ok(p.y >= 3 && p.y <= 447, JSON.stringify(p))
    }
})
test('when the current destination is shared, the comparison still identifies different retained contacts', () => {
  const plan = (to) => ({
    initial: [3, 3, 1, 2],
    moves: [
      { limb: 1, to },
      { limb: 2, to: 3 },
    ],
  })
  const a = solvePlan(wall, line, plan(4)),
    b = solvePlan(wall, line, plan(5))
  assert.ok(contrastText(line, a, 2, b, 2).includes('右手'))
  assert.ok(contrastText(line, a, 2, b, 2).includes('#4'))
  assert.ok(contrastText(line, a, 2, b, 2).includes('#5'))
  assert.equal(contrastText(line, a, 1, a, 1), '这一刻的支点和髋位相同')
})
