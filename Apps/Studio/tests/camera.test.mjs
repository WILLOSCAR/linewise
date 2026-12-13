import test from 'node:test'
import assert from 'node:assert/strict'
import { followView, frameView, projected } from '../src/draw.ts'
import { planFor, solvePlan, poseAt } from '../src/motion.ts'
import { dist } from '../src/model.ts'

const wall = {
  width: 1440,
  height: 1200,
  profile: { height: 172, span: 175, wall: 510 },
  holds: [
    [562, 1082],
    [763, 1032],
    [608, 946],
    [752, 842],
    [664, 721],
    [756, 563],
    [633, 435],
    [724, 317],
    [664, 193],
  ].map(([x, y], i) => ({ x, y, id: i + 1, radius: 28 })),
}
const line = { ids: wall.holds.map((p) => p.id), start: 3, top: 9 }
const clip = solvePlan(wall, line, planFor(wall, line, 'steady'))
test('follow camera is continuous and reversible, keeping reachable contacts in view', () => {
  for (const [width, height] of [
    [355, 384],
    [930, 648],
    [540, 500],
  ]) {
    const base = frameView(wall, line, width, height)
    let last
    for (let j = 0; j <= clip.moves.length * 40; j++) {
      const t = j / 40,
        view = followView(wall, clip, t, width, height, base)
      assert.ok(view.scale >= base.scale)
      assert.ok(view.x <= 0.01 && view.y <= 0.01)
      assert.ok(
        view.x + wall.width * view.scale >= width - 0.01 &&
          view.y + wall.height * view.scale >= height - 0.01,
      )
      const pose = poseAt(clip, t)
      for (const pt of [pose.pelvis, pose.head, ...pose.ends]) {
        const a = projected(pt, view)
        assert.ok(a.x >= 0 && a.x <= width && a.y >= 0 && a.y <= height)
      }
      if (last) assert.ok(dist(last, view) < height * 0.055)
      assert.deepEqual(view, followView(wall, clip, t, width, height, base))
      last = view
    }
    assert.ok(followView(wall, clip, 1, width, height, base).scale > base.scale * 1.1)
  }
})
test('the motion spotlight follows the real gesture and remains continuous through each limb change', async () => {
  const { focusAt } = await import('../src/draw.ts')
  let last
  for (let j = 0; j <= clip.moves.length * 45; j++) {
    const t = j / 45,
      pose = poseAt(clip, t),
      f = focusAt(clip, t)
    assert.ok(dist(f, pose.pelvis) < 0.51 * clip.body.height)
    if (last) assert.ok(dist(last, f) < 0.046 * clip.body.height, 'discontinuous light cone')
    const limb = clip.moves[Math.floor(t)]?.limb
    if (limb != null && t % 1 > 0.47 && t % 1 < 0.54)
      assert.ok(dist(f, pose.ends[limb]) < 0.7 * clip.body.height)
    last = f
  }
})
test('two differently ordered betas stay visible in a shared follow camera', async () => {
  const { comparison } = await import('../src/compare.ts')
  const alt = comparison(wall, { ...line, plan: planFor(wall, line, 'steady') }, clip, {
    key: 'reach',
    style: 'reach',
    title: 'B',
  })
  for (const [w, h] of [
    [352, 350],
    [540, 500],
    [300, 476],
  ]) {
    const base = frameView(wall, line, w, h)
    for (let j = 0; j <= clip.moves.length * 12; j++) {
      const t = j / 12,
        v = followView(wall, clip, t, w, h, base, alt)
      for (const pose of [poseAt(clip, t), poseAt(alt.clip, alt.sync(t))]) {
        for (const p of [pose.head, pose.pelvis, ...pose.ends]) {
          const q = projected(p, v)
          assert.ok(q.x >= -1 && q.x < w + 1 && q.y >= -1 && q.y < h + 1)
        }
      }
    }
  }
})

// Narrow, oblique routes can leave the starting feet below the last hold.
// The same camera is used for the player, A/B comparison and poster export.
test('portrait framing includes off-route feet and projected joints during the whole beta', async () => {
  const { comparison } = await import('../src/compare.ts')
  const tall = {
    width: 1152,
    height: 2048,
    profile: { height: 172, span: 174, wall: 420 },
    holds: [
      [256, 1383, 60],
      [342, 1129, 104],
      [76, 866, 73],
      [200, 833, 58],
      [400, 678, 71],
      [218, 470, 64],
    ].map(([x, y, radius], id) => ({ x, y, radius, id: id + 1 })),
  }
  const route = { ids: [1, 2, 3, 4, 5, 6], start: 2, top: 6 }
  const plan = planFor(tall, route, 'steady')
  const a = solvePlan(tall, route, plan)
  const b = comparison(tall, { ...route, plan }, a, { key: 'reach', style: 'reach', title: 'B' })
  for (const pair of [undefined, b])
    for (const [width, height] of [
      [300, 200],
      [370, 345],
      [540, 500],
      [880, 635],
      [375, 684],
    ]) {
      const base = frameView(tall, route, width, height, false, a, pair)
      for (let step = 0; step <= a.moves.length * 32; step++) {
        const t = step / 32
        const poses = [poseAt(a, t)]
        if (pair) poses.push(poseAt(b.clip, b.sync(t)))
        for (const v of [base, followView(tall, a, t, width, height, base, pair)])
          for (const pose of poses)
            for (const joint of [pose.head, ...pose.bend, ...pose.ends]) {
              const p = projected(joint, v)
              assert.ok(
                p.x >= 3 && p.y >= 3 && p.x <= width - 3 && p.y <= height - 3,
                'joint clipped at ' + JSON.stringify({ t, p, width, height, follow: v !== base }),
              )
            }
      }
    }
})

test('a sequence next to the photo edge stays reachable without buttons covering the feet', () => {
  const small = { ...wall, holds: wall.holds.map((h) => ({ ...h, x: h.x - 520 })) }
  const short = solvePlan(small, line, planFor(small, line, 'steady'))
  const w = 390,
    h = 344,
    base = frameView(small, line, w, h, false, short, undefined, 'phone')
  for (let j = 0; j <= short.moves.length * 31; j++) {
    const t = j / 31,
      pose = poseAt(short, t)
    for (const v of [base, followView(small, short, t, w, h, base, undefined, 'phone')]) {
      for (const item of [pose.pelvis, pose.head, ...pose.ends, ...pose.bend]) {
        const a = projected(item, v)
        const covered =
          (a.y < 53 && (a.x < 120 || a.x > w - 125)) ||
          (a.y > h - 95 && a.x > w - 56) ||
          (a.x < 94 && a.y > h - 54)
        assert.ok(!covered, JSON.stringify({ t, a }))
      }
    }
  }
})
