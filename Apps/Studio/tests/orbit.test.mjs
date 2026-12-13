import test from 'node:test'
import assert from 'node:assert/strict'
import { solvePlan, planFor, poseAt } from '../src/motion.ts'
import { lift, spatialPoint, gripZ, orbitFrame, cameraPoint } from '../src/space.ts'
const wall = {
  width: 1200,
  height: 1700,
  profile: { height: 172, span: 175, wall: 490 },
  holds: [
    [360, 1520],
    [637, 1460],
    [512, 1290],
    [670, 1140],
    [475, 1000],
    [711, 828],
    [541, 664],
    [433, 470],
    [644, 300],
  ].map(([x, y], id) => ({ x, y, id: id + 1, radius: 38, poly: [] })),
}
const line = { ids: wall.holds.map((h) => h.id), start: 3, top: 9 }
const clip = solvePlan(wall, line, planFor(wall, line, 'steady'))
test('side view preserves all planted contacts and has no hidden foot or wrist drift', () => {
  for (let j = 0; j <= clip.moves.length * 36; j++) {
    const t = j / 36,
      f = lift(wall, clip, t),
      p = poseAt(clip, t)
    const i = Math.floor(t)
    for (const [k, { a, b, c }] of f.limbs.entries()) {
      assert.ok([...a, ...b, ...c].every(Number.isFinite))
      assert.ok(b.z >= 0.02 && c.z >= gripZ - 0.0001)
      assert.ok(c.distance(spatialPoint(wall, clip, p.ends[k], c.z)) < 1e-8)
      if (
        !p.strained.includes(k) &&
        clip.frames[i].contacts[k] > 0 &&
        (i === t || clip.moves[i]?.limb !== k)
      ) {
        assert.ok(c.distance(spatialPoint(wall, clip, clip.frames[i].tips[k], gripZ)) < 1e-8)
      }
      const L = (k < 2 ? clip.body.arm : clip.body.leg) / clip.body.height
      assert.ok(Math.abs(a.distance(b) + b.distance(c) - L) < 0.033)
    }
  }
})
test('stationary rotations leave the target in frame and replay is time reversible', () => {
  const t = clip.moves.length * 0.53
  const f = lift(wall, clip, t)
  for (const [w, h] of [
    [318, 318],
    [360, 480],
    [570, 520],
  ])
    for (const yaw of [-70, -32, 0, 33, 70]) {
      const view = orbitFrame(clip, f, w, h, yaw, 9, 1)
      for (const joint of [f.head, f.hip, ...f.limbs.flatMap((l) => [l.a, l.b, l.c])]) {
        const p = cameraPoint(view, joint)
        assert.ok(p.x > 6 && p.y > 6 && p.x < w - 6 && p.y < h - 6)
      }
    }
  assert.deepEqual(f, lift(wall, clip, t))
})

test('a deeply folded wrist or knee keeps its swivel direction through the crossing', () => {
  let previous
  let maximum = 0
  for (let j = 0; j <= clip.moves.length * 48; j++) {
    const pose = lift(wall, clip, j / 48)
    for (let i = 0; i < 4; i++) {
      if (previous) maximum = Math.max(maximum, pose.limbs[i].b.distance(previous.limbs[i].b))
    }
    previous = pose
  }
  assert.ok(maximum < 0.045, 'bend jump ' + maximum)
})

test('a shared low start clears the torso while reaching across the body', () => {
  const w = {
    width: 2048,
    height: 1363,
    profile: { height: 172, span: 174, wall: 420 },
    holds: [
      [996, 1346, 14],
      [748, 1257, 38],
      [974, 1141, 25],
      [914, 1039, 26],
      [743, 979, 23],
      [1170, 872, 24],
      [870, 829, 28],
      [1060, 774, 31],
      [908, 673, 29],
      [854, 573, 22],
      [1007, 528, 29],
      [1031, 326, 30],
      [982, 182, 30],
    ].map(([x, y, radius], i) => ({ x, y, radius, id: i + 1, poly: [] })),
  }
  const l = { ids: w.holds.map((p) => p.id), start: 4, top: 13 }
  const q = solvePlan(w, l, {
    initial: [4, 4, 2, 3],
    moves: [
      [1, 6],
      [0, 8],
      [0, 9],
      [2, 4],
      [1, 11],
      [3, 6],
      [2, 7],
      [0, 12],
      [1, 12],
      [3, 8],
      [0, 13],
      [1, 13],
    ].map(([limb, to]) => ({ limb, to, duration: 1.4 })),
    style: 'steady',
  })
  let min = Infinity
  for (let j = 0; j <= 48; j++) {
    const p = lift(w, q, j / 48)
    const axis = p.neck.clone().sub(p.hip)
    const { a, b, c } = p.limbs[0]
    for (const [start, finish] of [
      [a, b],
      [b, c],
    ]) {
      for (let i = 0; i <= 8; i++) {
        const point = start.clone().lerp(finish, i / 8)
        const t = Math.max(0, Math.min(1, point.clone().sub(p.hip).dot(axis) / axis.dot(axis)))
        min = Math.min(min, point.distance(p.hip.clone().lerp(p.neck, t)))
      }
    }
  }
  assert.ok(min > 0.068, 'left arm to body axis: ' + min)
})
