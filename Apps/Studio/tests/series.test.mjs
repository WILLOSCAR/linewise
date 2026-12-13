import test from 'node:test'
import { planFor, solvePlan, poseAt } from '../src/motion.ts'
import { insertPause, biasPose, contactsAt } from '../src/choreography.ts'
import { dist } from '../src/model.ts'
import { decodeArchive } from '../src/archive.ts'
import assert from 'node:assert/strict'
// Deliberately include awkward scale, sparse, and traversing layouts. These
// check geometry and edit invariants, not successful or safe real climbs.
test('both planning styles preserve contacts and manual pauses over seeded wall layouts', (t) => {
  let state = 42729013
  const rand = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296
  let checks = 0,
    count = 0,
    steps = 0,
    matches = 0
  for (let i = 0; i < 120; i++) {
    const n = 3 + Math.floor(rand() * 13)
    const transpose = i % 3 === 0
    const width = 1050,
      height = 1400
    const points = Array.from({ length: n }, (_, k) => ({
      id: k + 1,
      radius: 4 + rand() * 38,
      x: width * (transpose ? 0.09 + (0.8 * k) / (n - 1) : 0.27 + 0.46 * rand()),
      y: height * (transpose ? 0.32 + 0.35 * rand() : 0.93 - (0.86 * k) / (n - 1)),
      source: 'user',
      poly: [],
      hue: 80,
      score: 1,
      color: '绿',
    }))
    const start = i % 2 ? 2 : 1,
      top = n
    const match = start === 2 ? 1 : undefined
    const stature = 135 + rand() * 74
    const w = {
      id: 'case',
      width,
      height,
      model: 'manual',
      image: 'data:image/jpeg;base64,/9j/AA==',
      holds: points,
      profile: { height: stature, span: stature * 0.88 + rand() * 35, wall: 250 + rand() * 440 },
      current: 'route',
    }
    const line = {
      id: 'route',
      ids: points.map((p) => p.id),
      start,
      top,
      match,
      title: 'case',
      color: '绿',
      grade: '',
      beta: '',
      attempts: [],
    }
    for (const style of ['steady', 'reach']) {
      const p = planFor(w, line, style)
      const cl = solvePlan(w, line, p)
      assert.deepEqual(cl.frames.at(-1).contacts.slice(0, 2), [top, top])
      assert.deepEqual([...p.initial.slice(0, 2)].sort(), [start, match ?? start].sort())
      for (let k = 0; k < cl.moves.length; k++) {
        const a = poseAt(cl, k),
          move = cl.moves[k]
        assert.notEqual(cl.frames[k].contacts[move.limb], move.to)
        for (let t = 1; t <= 12; t++) {
          const b = poseAt(cl, k + t / 12)
          for (let l = 0; l < 4; l++) {
            assert.ok(dist(b.roots[l], b.ends[l]) <= (l < 2 ? cl.body.arm : cl.body.leg) * 1.04501)
            assert.ok(Number.isFinite(b.bend[l].x + b.bend[l].y))
            if (l !== move.limb) {
              assert.ok(dist(a.tips[l], b.tips[l]) < 1e-6)
              checks++
            }
          }
        }
      }
      const at = Math.floor(rand() * cl.frames.length)
      const aim = biasPose(p, at, { x: width * 0.5, y: height * 0.46 })
      const paused = insertPause(aim, at, 1)
      const hold = solvePlan(w, line, paused)
      assert.ok(dist(poseAt(hold, at).pelvis, poseAt(hold, at + 0.5).pelvis) < 1e-5)
      assert.deepEqual(contactsAt(paused, at + 1), contactsAt(p, at))
      const rebuilt = decodeArchive(
        JSON.stringify({
          schema: 'linewise.studio.1',
          wall: { ...w, lines: [{ ...line, plan: paused }] },
        }),
      )
      assert.deepEqual(rebuilt.lines[0].plan, JSON.parse(JSON.stringify(paused)))
      steps += cl.moves.length
      count++
      if (match) matches++
    }
  }
  assert.equal(count, 240)
  assert.equal(matches, 120)
  t.diagnostic(`${count} plans, ${steps} moves, ${checks} stationary contact checks`)
})
