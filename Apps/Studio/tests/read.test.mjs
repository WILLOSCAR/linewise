import test from 'node:test'
import assert from 'node:assert/strict'
import {
  alignPlans,
  alternateLines,
  arrivals,
  phaseAt,
  drill,
  advance,
  traceOrder,
  labelSlot,
} from '../src/read.ts'
import { planFor, solvePlan } from '../src/motion.ts'

const plan = (pairs, initial = [1, 1, -1, -2]) => ({
  initial,
  style: 'steady',
  moves: pairs.map(([limb, to, duration = 1]) => ({ limb, to, duration })),
})
const a = plan([
  [1, 2],
  [3, 3],
  [0, 4],
  [2, 5],
  [1, 6],
  [0, 6],
])
const b = plan([
  [1, 2],
  [0, 4],
  [3, 5],
  [1, 6],
  [0, 6],
])
const wall = {
  width: 700,
  height: 920,
  profile: { height: 171, span: 174, wall: 420 },
  holds: Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    x: 255 + (i % 3) * 90,
    y: 814 - i * 140,
    radius: 19,
  })),
}
const l = { id: 'a', ids: [1, 2, 3, 4, 5, 6], start: 1, top: 6, plan: a }
test('align on common holds, including a skipped foothold, swapped foot and top match', () => {
  const map = alignPlans(a, b)
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(map), [0, 1, 1.5, 2, 3, 4, 5])
  assert.equal(map(2.5), 1.75)
  assert.equal(map(-10), 0)
  assert.equal(map(10), 5)
})
test('alignment is deterministic, monotone and reversible when anchors are unique, even with different orders', () => {
  const c = plan([
    [1, 2],
    [3, 3],
    [0, 4],
    [3, 3],
    [2, 4],
    [0, 6],
    [1, 6],
  ])
  for (const x of [a, b, c, plan([[2, 5]])]) {
    const m = alignPlans(c, x),
      back = alignPlans(x, c)
    for (let i = 0; i < 140; i++) {
      const t = i / 20
      assert.ok(m(t) < m(t + 0.05) + 1e-10)
      assert.ok(Math.abs(t - back(m(t))) < 1e-6)
    }
    assert.equal(m(7), x.moves.length)
  }
})
test('compare branches by wall hold identity instead of color or title', () => {
  const lines = [
    l,
    { ...l, id: 'same', plan: b, ids: l.ids.slice().reverse() },
    { ...l, id: 'blank', plan: undefined },
    { ...l, id: 'changed', ids: [1, 2, 4, 5, 6, 8] },
    { ...l, id: 'other', start: 3 },
  ]
  assert.deepEqual(
    alternateLines({ ...wall, lines }, l).map((x) => x.id),
    ['same'],
  )
})
test('inspector lists initial contacts and arrivals, not every repeated stance or inserted pause', () => {
  const s = plan([
    [1, 2],
    [1, 2],
    [0, 2],
    [1, 1],
    [3, 4],
  ])
  assert.deepEqual(arrivals(s, 1), [
    { step: 0, limb: 0 },
    { step: 0, limb: 1 },
    { step: 4, limb: 1 },
  ])
  assert.deepEqual(arrivals(s, 2), [
    { step: 1, limb: 1 },
    { step: 3, limb: 0 },
  ])
  assert.deepEqual(arrivals(s, 5), [])
})
test('route reveal draws the actual hand itinerary, with no synthetic final jump or duplicate top', () => {
  assert.deepEqual(traceOrder(l), [1, 2, 4, 6])
  assert.deepEqual(
    traceOrder({
      ...l,
      plan: plan([
        [1, 2],
        [1, 4],
        [1, 2],
      ]),
    }),
    [1, 2, 4, 2],
  )
  assert.deepEqual(traceOrder({ ...l, match: 2, plan: plan([[0, 4]], [1, 2, 3, 4]) }), [1, 2, 4])
})
test('phase labels are tied to the actual swing, including a static insert', () => {
  const clip = solvePlan(
    wall,
    l,
    plan([
      [1, 2],
      [1, 2],
    ]),
  )
  assert.deepEqual(
    [0, 0.1, 0.52, 0.94, 1, 1.42].map((t) => phaseAt(clip, t).text),
    ['起步', '移重心', '换手', '落稳', '落稳', '保持'],
  )
  assert.equal(phaseAt(solvePlan(wall, l, a), 1.36).text, '换脚')
})
test('playback carries fractional time across different durations, clamping end or looping at most three steps', () => {
  const moves = plan([
    [1, 2, 0.5],
    [0, 3, 2],
    [3, 2, 0.5],
    [0, 4, 1],
  ]).moves
  assert.equal(advance(moves, 0.9, 0.25), 1.1)
  assert.equal(advance(moves, 3.8, 0.45), 4)
  const range = drill(2, 2, 4)
  assert.deepEqual(range, { from: 1, to: 3 })
  assert.ok(Math.abs(advance(moves, 2.9, 0.25, range) - 1.1) < 1e-8)
  assert.deepEqual(drill(0, 5, 4), { from: 0, to: 3 })
  assert.deepEqual(drill(4, 3, 4), { from: 3, to: 4 })
})
test('label stays inside small stage and avoids both the climber and edge controls', () => {
  const bounds = { width: 352, height: 315 }
  const obstacles = [
    { x: 40, y: 54, r: 38 },
    { x: 110, y: 74, r: 30 },
    { x: 128, y: 128, r: 29 },
  ]
  const p = labelSlot({ x: 48, y: 60 }, 54, 21, bounds, obstacles, 1)
  assert.ok(p.x >= 6 && p.y >= 5 && p.x + 54 <= 346 && p.y + 21 <= 310)
  assert.ok(
    obstacles.every(
      (q) =>
        Math.hypot(Math.max(p.x - q.x, 0, q.x - p.x - 54), Math.max(p.y - q.y, 0, q.y - p.y - 21)) >=
        q.r,
    ),
  )
})
test('a real solve with either strategy can be synchronized without mutating either plan', () => {
  const plans = ['steady', 'reach'].map((s) => planFor(wall, l, s))
  const initial = JSON.stringify(plans)
  const map = alignPlans(...plans)
  for (let x = 0; x <= plans[0].moves.length; x += 0.02) assert.ok(Number.isFinite(map(x)))
  assert.equal(JSON.stringify(plans), initial)
})

import { optionsFor, comparison } from '../src/compare.ts'
test('saved comparisons reuse true geometry even with different step counts and independent notes', () => {
  const copy = { ...l, id: 'test', plan: b, beta: 'one note', attempts: [{ outcome: 'sent' }] }
  const w = { ...wall, lines: [l, copy], current: 'a' }
  const start = JSON.stringify(w),
    base = solvePlan(w, l, a)
  const opts = optionsFor(w, l)
  assert.equal(opts[0].source, copy)
  const other = comparison(w, l, base, opts[0])
  assert.ok(other.differences.length)
  assert.equal(other.clip.moves.length, b.moves.length)
  assert.deepEqual(comparison(w, l, base, { key: 'same', source: l }).differences, [])
  assert.equal(start, JSON.stringify(w))
})

test('a paused load phase shows the actual retained grip before returning focus to the goal', async () => {
  const { retainedContact } = await import('../src/read.ts')
  const clip = {
    frames: [{ contacts: [8, 33, 2, 7] }, { contacts: [19, 33, 2, 7] }],
    moves: [{ limb: 0, to: 19, duration: 1.1 }],
  }
  assert.deepEqual(retainedContact(clip, 0.15), { id: 33, limb: 1 })
  assert.equal(retainedContact(clip, 0), undefined)
  assert.equal(retainedContact(clip, 0.54), undefined)
  assert.equal(retainedContact(clip, 1), undefined)
  assert.equal(retainedContact(clip, 0.1, true), undefined)
})

test('the comparison menu skips identical solutions and offers a distinct other-hand lead on a symmetric line', async () => {
  const { comparisonMenu } = await import('../src/compare.ts')
  const w = {
    width: 800,
    height: 1000,
    profile: { height: 170, span: 172, wall: 430 },
    holds: [
      { id: 1, x: 400, y: 630, radius: 36 },
      { id: 2, x: 400, y: 501, radius: 38 },
    ],
  }
  const l = { id: 'a', ids: [1, 2], start: 1, top: 2 }
  l.plan = planFor(w, l, 'steady')
  w.lines = [l, { ...l, id: 'b', title: '副本', plan: structuredClone(l.plan) }]
  const c = solvePlan(w, l, l.plan)
  const options = comparisonMenu(w, l, c)
  assert.equal(options.variants.length, 1)
  const variant = options.variants[0]
  assert.equal(variant.lead, 1 - l.plan.moves.find((m) => m.limb < 2).limb)
  const pair = options.generated.get(variant.key)
  assert.ok(pair.differences.length)
  assert.ok(pair.clip.frames.every((f) => f.contacts.length === 4))
  assert.deepEqual(pair.clip.frames.at(-1).contacts.slice(0, 2), [2, 2])
  const stretched = { ...w, holds: [w.holds[0], { ...w.holds[1], x: 800, y: 30 }] }
  const alt = comparisonMenu(stretched, l, solvePlan(stretched, l, l.plan))
  assert.ok(!alt.variants.some((o) => o.lead != null))
  assert.ok(alt.variants.length)
})

test('compact S and T stay near their own grip even if the only open row is far away', () => {
  const obstacles = Array.from({ length: 9 }, (_, i) => ({ x: 20 + 32 * i, y: 30, r: 32 }))
  const p = { x: 144, y: 18 }
  const q = labelSlot(p, 18, 18, { width: 300, height: 207 }, obstacles, 1, 14)
  assert.ok(Math.hypot(q.x + 9 - p.x, q.y + 9 - p.y) < 52)
})

test('a leader bends its placement away from a neighbouring grip', () => {
  const p = { x: 145, y: 114 }
  // The preferred short horizontal leader crosses a second tiny grip.
  const obstacles = [{ x: 125, y: 114, r: 10, grip: true }]
  const q = labelSlot(p, 54, 21, { width: 320, height: 220 }, obstacles, -1, 36)
  assert.ok(q.x > p.x || Math.abs(q.y + 10.5 - p.y) > 14)
})

test('a phase scrub has three equal targets and stays in the selected move even at the left edge', async () => {
  const { phaseFraction, phaseTravel } = await import('../src/read.ts')
  assert.equal(phaseFraction(-1), 0.001)
  assert.equal(phaseFraction(2), 1)
  for (const [x, t] of [
    [1 / 3, 0.16],
    [2 / 3, 0.88],
    [1, 1],
  ])
    assert.ok(Math.abs(phaseFraction(x) - t) < 1e-7)
  let last = 0
  for (let i = 1; i <= 100; i++) {
    const x = i / 100
    const u = phaseFraction(x)
    assert.ok(u > last)
    assert.ok(Math.abs(phaseTravel(u) - x) < 1e-6)
    last = u
  }
})
