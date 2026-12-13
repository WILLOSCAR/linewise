import test from 'node:test'
import assert from 'node:assert/strict'
import { dist } from '../src/model.ts'
import { planFor, solvePlan, poseAt, editMove } from '../src/motion.ts'
const wall = {
  width: 600,
  height: 800,
  profile: { height: 172, span: 175, wall: 420 },
  holds: [
    [192, 742],
    [346, 738],
    [263, 603],
    [376, 523],
    [235, 436],
    [341, 341],
    [210, 223],
    [320, 105],
  ].map(([x, y], i) => ({ x, y, id: i + 1, radius: 19 })),
}
const line = { ids: wall.holds.map((p) => p.id), start: 3, top: 8 }
const plan = () => planFor(wall, line, 'steady')
test('deterministic, four explicit contacts, two hands finish and feet progress', () => {
  const p = plan()
  assert.deepEqual(p, plan())
  assert.deepEqual(p.initial.slice(0, 2), [3, 3])
  assert.ok(p.moves.some((m) => m.limb >= 2))
  const clip = solvePlan(wall, line, p)
  assert.deepEqual(clip.frames.at(-1).contacts.slice(0, 2), [8, 8])
  assert.ok(clip.frames.every((f) => f.contacts.length === 4))
})
test('every intermediate frame preserves stationary contacts, continuity and finite joints', () => {
  const clip = solvePlan(wall, line, plan())
  for (const [i, m] of clip.moves.entries()) {
    const start = poseAt(clip, i)
    let last = start
    for (let j = 1; j <= 50; j++) {
      const pose = poseAt(clip, i + j / 50)
      for (let k = 0; k < 4; k++) {
        if (k !== m.limb) assert.ok(dist(pose.tips[k], start.tips[k]) < 1e-6)
        assert.ok(dist(pose.bend[k], last.bend[k]) < clip.body.height * 0.14)
        assert.ok(dist(pose.tips[k], last.tips[k]) < clip.body.height * 0.09)
      }
      last = pose
    }
  }
})
test('manual retargeting affects one symbolic contact, leaves source plan unchanged', () => {
  const p = plan(),
    before = structuredClone(p)
  const changed = editMove(p, 0, { limb: 0, to: 7, duration: 2 })
  assert.deepEqual(p, before)
  assert.deepEqual(changed.moves.slice(1), p.moves.slice(1))
  assert.equal(changed.moves[0].to, 7)
  assert.ok(changed.custom)
})
test('unreachable spans are visible findings and keep locked endpoints', () => {
  const p = plan()
  p.initial = [8, 3, 1, 2]
  const c = solvePlan(wall, line, p)
  assert.ok(poseAt(c, 0).strained.length)
  assert.ok(dist(poseAt(c, 0).tips[0], wall.holds[7]) < 10)
})

import { packPlan } from '../src/native.ts'
test('native copy explicitly whitelists geometry, contacts and intent without carrying media or real events', () => {
  const clip = solvePlan(wall, line, plan())
  const data = packPlan(
    { ...wall, image: 'PRIVATE', model: 'test' },
    {
      ...line,
      id: 'a-123',
      title: 'line',
      beta: 'PRIVATE',
      original: line,
      attempts: [{ id: 'PRIVATE' }],
    },
    clip,
  )
  assert.equal(data.model, 'test')
  assert.equal(data.poses.length, clip.frames.length)
  assert.deepEqual(data.poses[1].tips, clip.frames[1].contacts)
  assert.equal(data.poses[1].duration, clip.moves[0].duration)
  assert.ok(!JSON.stringify(data).includes('PRIVATE'))
})
test('an impossible edit leaves the target in place without drawing rubber limbs', () => {
  const p = plan()
  p.initial = [8, 3, 1, 2]
  const c = solvePlan(wall, line, p)
  const pose = poseAt(c, 0)
  for (let k = 0; k < 4; k++) {
    const max = k < 2 ? c.body.arm : c.body.leg
    assert.ok(dist(pose.ends[k], pose.roots[k]) <= max * 1.046)
    if (pose.strained.includes(k)) assert.ok(dist(pose.ends[k], pose.tips[k]) > 0)
  }
})
import { targetContact, biasPose, swapStep, insertPause } from '../src/choreography.ts'
test('changing a different limb inserts a new move and preserves the other three contacts', () => {
  const p = plan(),
    first = p.moves[0].limb,
    k = first === 0 ? 1 : 0
  const before = solvePlan(wall, line, p).frames[1]
  const update = targetContact(p, 1, k, 5)
  const after = solvePlan(wall, line, update.plan).frames[update.step]
  assert.equal(update.step, 2)
  for (let i = 0; i < 4; i++) assert.equal(after.contacts[i], i === k ? 5 : before.contacts[i])
  assert.deepEqual(update.plan.moves.slice(2), p.moves.slice(1))
  const pause = insertPause(p, 1, k)
  const chosen = targetContact(pause, 2, first, 6)
  assert.equal(chosen.step, 2)
  assert.equal(chosen.plan.moves.length, p.moves.length + 1)
})
test('adjusting hips preserves contacts and cadence, and can be reset independently', () => {
  const p = plan(),
    start = solvePlan(wall, line, p).frames[0]
  const aimed = biasPose(p, 0, { x: start.pelvis.x + 15, y: start.pelvis.y + 6 })
  const changed = solvePlan(wall, line, aimed)
  assert.ok(dist(changed.frames[0].pelvis, start.pelvis) > 1)
  assert.deepEqual(changed.frames[0].contacts, start.contacts)
  assert.deepEqual(changed.moves, p.moves)
  assert.deepEqual(solvePlan(wall, line, biasPose(aimed, 0)).frames[0], start)
})
test('step reordering moves intent and duration and is reversible without mutating the source', () => {
  const p = plan(),
    first = p.moves[0]
  const shifted = swapStep(p, 1, 1)
  assert.deepEqual(shifted.moves[1], first)
  assert.deepEqual(swapStep(shifted, 2, -1).moves, p.moves)
  assert.deepEqual(swapStep(p, 1, -1), p)
})

import { recommendOpening, measureWall } from '../src/recommend.ts'
test('opening suggestion favors a continuous candidate while keeping the harder line and real scale', () => {
  const normal = { ...line, id: 'normal' }
  const split = { ...line, id: 'broken', ids: [1, 2, 3, 8], start: 3 }
  const input = { ...wall, lines: [split, normal], current: split.id }
  const result = recommendOpening(input)
  assert.equal(result.current, 'normal')
  assert.equal(result.lines.length, 2)
  assert.equal(input.lines[0].id, 'broken')
  assert.deepEqual(result.profile, input.profile)
  assert.equal(result.lines.find((l) => l.id === 'broken').ids.length, 4)
})
test('known distance calibration keeps physical scale invariant when the photo is resized', () => {
  assert.equal(
    measureWall(
      1200,
      [
        { x: 10, y: 10 },
        { x: 250, y: 330 },
      ],
      150,
    ),
    450,
  )
  assert.equal(
    measureWall(
      600,
      [
        { x: 5, y: 5 },
        { x: 125, y: 165 },
      ],
      150,
    ),
    450,
  )
  assert.equal(
    measureWall(
      600,
      [
        { x: 5, y: 5 },
        { x: 5, y: 5 },
      ],
      150,
    ),
    undefined,
  )
  assert.equal(measureWall(600, [], 0), undefined)
})

test('a match frees the lower handhold for the foot before a distant reach', () => {
  const wall = {
    width: 1200,
    height: 1400,
    profile: { height: 170, span: 172, wall: 476 },
    holds: [
      [-22, -48, 3],
      [0, 0, 3],
      [-21, 27, 3],
      [-2, 58, 4],
      [-11, 67, 3],
      [27, 91, 3],
      [-25, 103, 3],
      [-6, 128, 4],
    ].map(([x, y, r], i) => ({ x: 600 + x * 5, y: 1020 - y * 5, id: i + 1, radius: r * 5 })),
  }
  const line = { ids: wall.holds.map((p) => p.id), start: 2, top: 8 }
  const plan = planFor(wall, line, 'steady')
  const clip = solvePlan(wall, line, plan)
  assert.ok(clip.frames.every((_, i) => !poseAt(clip, i).strained.length))
  assert.ok(clip.frames.some((f) => f.contacts[0] === f.contacts[1] && f.contacts[0] === 4))
  assert.deepEqual(clip.frames.at(-1).contacts.slice(0, 2), [8, 8])
})

test('on a symmetric base the shoulder follows the higher hand, with mirrored left and right poses', () => {
  const stance = (difference) => {
    const image = {
      width: 700,
      height: 1000,
      profile: { height: 172, span: 174, wall: 420 },
      holds: [
        [249, 310 - difference / 2],
        [451, 310 + difference / 2],
        [240, 611],
        [460, 611],
      ].map(([x, y], i) => ({ x, y, id: i + 1, radius: 18 })),
    }
    const l = { ids: [1, 2, 3, 4], start: 1, top: 2 }
    const clip = solvePlan(image, l, { initial: [1, 2, 3, 4], moves: [], style: 'steady' })
    return poseAt(clip, 0)
  }
  for (const d of [65, 125, 170]) {
    const left = stance(d),
      right = stance(-d)
    assert.ok(left.roots[0].y < left.roots[1].y)
    assert.ok(right.roots[1].y < right.roots[0].y)
    assert.ok(Math.abs(left.roots[0].y - right.roots[1].y) < 1)
    assert.ok(Math.abs(left.roots[0].x + right.roots[1].x - 700) < 1)
    assert.deepEqual(left.strained, [])
    assert.deepEqual(right.strained, [])
  }
})

test('inserting a hold preserves a manually positioned pelvis without a second dip', () => {
  const original = biasPose(plan(), 1, { x: 285, y: 665 })
  const paused = insertPause(original, 1, 2)
  const clip = solvePlan(wall, line, paused)
  const base = poseAt(clip, 1)
  for (const t of [1.25, 1.5, 1.75, 2]) {
    const p = poseAt(clip, t)
    assert.ok(dist(p.pelvis, base.pelvis) < 1e-6)
    assert.ok(dist(p.head, base.head) < 1e-6)
    for (const k of [0, 1, 2, 3]) assert.ok(dist(p.ends[k], base.ends[k]) < 1e-6)
  }
})
test('a high left reach clears the supporting hand in projection while keeping the three locks', () => {
  const w = {
    width: 1000,
    height: 1250,
    profile: { height: 172, span: 174, wall: 430 },
    holds: [
      [-18, 26, 5],
      [0, 0, 5],
      [-25, 54, 5],
      [29, 62, 4],
      [4, -36, 5],
    ].map(([x, y, r], i) => ({ id: i + 1, x: 500 + 5 * x, y: 440 + 5 * y, radius: 5 * r })),
  }
  const line = { ids: [1, 2, 3, 4, 5], start: 1, top: 5 }
  const p = { initial: [1, 2, 3, 4], moves: [{ limb: 0, to: 5, duration: 1.5 }], style: 'steady' }
  const clip = solvePlan(w, line, p)
  const a = poseAt(clip, 0)
  for (let j = 1; j <= 60; j++) {
    const b = poseAt(clip, j / 60)
    assert.ok(dist(b.head, b.ends[1]) > 0.064 * clip.body.height)
    assert.deepEqual(b.strained, [])
    for (const k of [1, 2, 3]) assert.ok(dist(a.ends[k], b.ends[k]) < 0.001)
  }
})

// Geometry in units of 1% of the reference climber's height.
function wallWithGap(heights, narrow = false) {
  const holds = [[-40, -35, 4], [30, -40, 4], [0, 0, 7], ...heights].map(([dx, dy, r], i) => {
    const x = 450 + dx * 4,
      y = 870 - dy * 4,
      d = narrow ? 8 : 4 * r,
      e = narrow ? 55 : d
    return {
      x,
      y,
      id: i + 1,
      radius: r * 4,
      poly: [
        { x: x - d, y: y - e },
        { x: x + d, y: y - e },
        { x: x + d, y: y + e },
        { x: x - d, y: y + e },
      ],
    }
  })
  return [
    { width: 900, height: 1200, profile: { height: 170, span: 170, wall: 510 }, holds },
    { ids: holds.map((p) => p.id), start: 3, top: holds.length },
  ]
}

test('a wide grip can take both feet after the hands clear it, a narrow silhouette cannot', () => {
  for (const narrow of [false, true]) {
    const [w, l] = wallWithGap(
      [
        [10, 40, 7],
        [60, 100, 6],
        [30, 150, 7],
      ],
      narrow,
    )
    const clip = solvePlan(w, l, planFor(w, l, 'steady'))
    const together = clip.frames.filter(({ contacts: c }) => c[2] === c[3])
    assert.equal(together.length > 0, !narrow)
    if (narrow) continue
    for (const { contacts: c } of together) assert.ok(!c.slice(0, 2).includes(c[2]))
    assert.deepEqual(clip.frames.at(-1).contacts.slice(0, 2), [6, 6])
    for (let j = 0; j <= clip.moves.length * 40; j++) assert.deepEqual(poseAt(clip, j / 40).strained, [])
  }
})

test('a long move can reduce its travel arc without pulling any planted limb off the wall', () => {
  const [w, l] = wallWithGap([
    [30, 40, 7],
    [10, 75, 6],
    [10, 100, 6],
    [50, 150, 7],
  ])
  const moves = [
    [1, 4],
    [0, 5],
    [1, 5],
    [2, 3],
    [3, 4],
    [0, 6],
    [1, 6],
    [2, 5],
    [1, 7],
    [0, 7],
  ].map(([limb, to]) => ({ limb, to, duration: 1.2 }))
  const plan = { initial: [3, 3, 1, 2], style: 'steady', moves }
  const clip = solvePlan(w, l, plan)
  for (let i = 0; i < moves.length; i++) {
    const start = poseAt(clip, i)
    for (let n = 1; n <= 80; n++) {
      const pose = poseAt(clip, i + n / 80)
      assert.deepEqual(pose.strained, [], i + '+' + n + '/80')
      for (let k = 0; k < 4; k++)
        if (k !== moves[i].limb) assert.ok(dist(start.ends[k], pose.ends[k]) < 1e-6)
    }
  }
})

test('a forearm clearing the face in projection can preserve all three planted contacts', () => {
  const w = {
    width: 1000,
    height: 1250,
    profile: { height: 172, span: 174, wall: 430 },
    holds: [
      [-30, 25],
      [-5, 0],
      [-20, 55],
      [22, 65],
      [-5, -10],
    ].map(([x, y], i) => ({ id: i + 1, x: 500 + 5 * x, y: 440 + 5 * y, radius: 21 })),
  }
  const l = { ids: [1, 2, 3, 4, 5], start: 2, match: 1, top: 5 }
  const plan = { initial: [1, 2, 3, 4], moves: [{ limb: 0, to: 5, duration: 1.3 }], style: 'steady' }
  const clip = solvePlan(w, l, plan)
  for (let i = 0; i <= 80; i++) {
    const p = poseAt(clip, i / 80)
    assert.deepEqual(p.strained, [])
    for (let k = 1; k < 4; k++) assert.ok(dist(p.ends[k], clip.frames[0].tips[k]) < 1e-6)
    for (let k = 0; k < 2; k++)
      for (const tip of [p.ends[k], p.roots[k]]) {
        const e = p.bend[k]
        for (let j = 0; j <= 25; j++) {
          const pt = { x: e.x + ((tip.x - e.x) * j) / 25, y: e.y + ((tip.y - e.y) * j) / 25 }
          assert.ok(dist(pt, p.head) > clip.body.height * 0.065)
        }
      }
  }
})

test('movement cues use current route numbers and real planted contacts, even after a reorder', async () => {
  const { describe, plantedLimb } = await import('../src/motion.ts')
  const p = {
    initial: [3, 3, 1, 2],
    moves: [
      { limb: 1, to: 4, duration: 1 },
      { limb: 0, to: 5, duration: 1 },
      { limb: 3, to: 3, duration: 1 },
    ],
    style: 'steady',
  }
  const reversed = { ...line, ids: line.ids.slice().reverse() }
  const c = solvePlan(wall, line, p)
  assert.match(describe(c, 0, line).hint, /双手.*#3/)
  assert.match(describe(c, 2, line).hint, /右手.*#4/)
  assert.match(describe(c, 2, reversed).hint, /右手.*#5/)
  assert.match(describe(c, 3, line).hint, /左脚.*#1/)
  assert.equal(plantedLimb(c, 0), undefined)
  assert.equal(plantedLimb(c, 2), 1)
  assert.equal(plantedLimb(c, 3), 2)
  const ground = solvePlan(wall, line, { ...p, initial: [3, 3, -1, 2] })
  assert.equal(plantedLimb(ground, 3), 1)
  assert.doesNotMatch(describe(ground, 3, line).hint, /#0/)
})

test('the first reaching hand changes sides without also forcing the final top match', () => {
  for (const ids of [
    [3, 4],
    [1, 2, 3, 4, 5, 6, 7, 8],
  ]) {
    const l = { ids, start: 3, top: ids.at(-1) }
    for (const lead of [0, 1]) {
      const p = planFor(wall, l, 'steady', lead)
      assert.equal(p.lead, lead)
      assert.equal(p.moves.find((m) => m.limb < 2).limb, lead)
      const c = solvePlan(wall, l, p)
      assert.deepEqual(c.frames.at(-1).contacts.slice(0, 2), [l.top, l.top])
      assert.equal(p.moves.filter((m) => m.limb < 2 && m.to === l.top).length, 2)
    }
  }
})

test('a tip sweeping through its shoulder or hip does not flip the bend or snap on extension', () => {
  const clip = solvePlan(wall, line, plan())
  const pose = poseAt(clip, 0)
  const h = clip.body.height
  for (let k = 0; k < 4; k++) {
    const length = k < 2 ? clip.body.arm : clip.body.leg
    const origin = pose.roots[k]
    for (let j = 0; j < 12; j++) {
      const angle = (Math.PI * j) / 12
      let prior, last
      for (let n = -30; n <= 30; n++) {
        // Sweep along a straight line at 4% of limb length per sample.
        const r = (n / 25) * length
        const tip = { x: origin.x + r * Math.cos(angle), y: origin.y + r * Math.sin(angle) }
        const frame = { ...clip.frames[0], tips: clip.frames[0].tips.map((p, i) => (i === k ? tip : p)) }
        const view = poseAt({ ...clip, frames: [frame], moves: [] }, 0)
        const b = view.bend[k]
        if (last) assert.ok(dist(last, b) < h * 0.04, 'abrupt bend travel at ' + [k, j, n])
        if (prior) {
          const change = Math.hypot(b.x - 2 * last.x + prior.x, b.y - 2 * last.y + prior.y) / h
          if (Math.abs(n - 1) < 12) assert.ok(change < 0.009, 'fold reversal at ' + [k, j, n])
          if (Math.abs(n - 1) > 20) assert.ok(change < 0.029, 'extension snap at ' + [k, j, n])
        }
        if (!view.strained.includes(k)) assert.equal(dist(view.ends[k], tip), 0)
        prior = last
        last = b
      }
    }
  }
})

test('a move close-up includes the entire moving chain, its target and the pelvis', async () => {
  const { detailView, detailTime } = await import('../src/detail.ts')
  const clip = solvePlan(wall, line, plan())
  for (const [j, m] of clip.moves.entries()) {
    const step = j + 1,
      k = m.limb
    for (const [width, height] of [
      [138, 130],
      [211, 148],
      [337, 191],
    ]) {
      const v = detailView(clip, step, width, height)
      assert.ok(v.scale > 0 && Number.isFinite(v.scale))
      for (let i = 0; i <= 41; i++) {
        const t = detailTime(step, i / 41),
          p = poseAt(clip, t)
        assert.equal(Math.ceil(t), step)
        const points = [p.tips[k], p.ends[k], p.roots[k], p.bend[k], p.pelvis]
        if (k < 2) points.push(p.head)
        for (const q of points) {
          const x = v.x + q.x * v.scale,
            y = v.y + q.y * v.scale
          assert.ok(
            x >= 4 && x <= width - 4 && y >= 4 && y <= height - 4,
            JSON.stringify({ step, k, q, x, y, width, height }),
          )
        }
      }
      assert.equal(detailTime(step, 1.5), step)
      assert.equal(detailTime(step, -1), detailTime(step, 0))
    }
  }
})
