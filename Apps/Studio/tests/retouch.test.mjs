import test from 'node:test'
import assert from 'node:assert/strict'
import { contains, underFinger, tapWindow, candidateAtTap, refineTap } from '../src/retouch.ts'
import { newLine, revise, current, branch } from '../src/editor.ts'

const rect = (id, x, y, w, h, source = 'model') => ({
  id,
  x: x + w / 2,
  y: y + h / 2,
  radius: Math.sqrt((w * h) / Math.PI),
  score: 0.92,
  color: '黄',
  source,
  poly: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ],
})
test('the exact outline wins over a closer centre or a volume behind it', () => {
  const beam = rect(1, 10, 10, 136, 10),
    near = rect(2, 19, 21, 8, 7),
    block = rect(3, 0, 0, 170, 70, 'volume')
  assert.ok(contains(beam, { x: 18, y: 12 }))
  assert.equal(underFinger([near], [beam, block], { x: 18, y: 12 }, 0.34).id, 1)
  assert.equal(underFinger([block], [beam, near], { x: 21, y: 25 }, 1).id, 2)
  assert.equal(underFinger([beam, near], [], { x: 160, y: 67 }, 1), undefined)
  assert.equal(underFinger([], [near], { x: 26, y: 31 }, 1).id, 2)
})
test('tap windows stay inside the actual photo at borders, in portrait and on a narrow crop', () => {
  for (const [w, h] of [
    [2000, 1400],
    [1024, 2030],
    [45, 1300],
    [201, 258],
  ]) {
    for (const x of [0, w / 2, w])
      for (const y of [0, h / 2, h]) {
        const r = tapWindow(w, h, { x, y })
        assert.ok(r.x >= 0 && r.y >= 0 && r.width === r.height && r.width > 0)
        assert.ok(r.x + r.width <= w && r.y + r.height <= h)
        assert.ok(r.x <= x && r.x + r.width >= x && r.y <= y && r.y + r.height >= y)
      }
  }
})
test('recovery requires the model to enclose the exact tap. It cannot hijack a neighbor, volume or clipped mask', () => {
  const box = { x: 80, y: 70, width: 200, height: 200 }
  const a = rect(2, 180, 180, 40, 40)
  const tip = { x: 179, y: 165 }
  const result = candidateAtTap(tip, box, 400, [a])
  assert.equal(result.source, 'region')
  assert.deepEqual(result.poly[0], { x: 170, y: 160 })
  const expanded = candidateAtTap({ ...tip, source: 'user', score: 1, color: '蓝', id: 5 }, box, 400, [
    a,
  ])
  assert.equal(expanded.color, a.color)
  assert.equal(expanded.score, a.score)
  assert.equal(result.x, tip.x)
  assert.equal(result.y, tip.y)
  assert.equal(result.radius, a.radius / 2)
  assert.equal(candidateAtTap({ x: 195, y: 165 }, box, 400, [a]), undefined)
  assert.equal(candidateAtTap(tip, box, 400, [{ ...a, source: 'volume' }]), undefined)
  assert.equal(candidateAtTap(tip, box, 400, [rect(1, 180, 0, 40, 225)]), undefined)
})
test('a late mask cannot resurrect an undone tap, change a different line or retarget an edited hold', () => {
  const initial = newLine({
    id: 'wall',
    width: 800,
    height: 1000,
    holds: [],
    lines: [],
    profile: { height: 172, span: 173, wall: 400 },
  })
  const tip = { x: 321, y: 441 }
  const w = revise(initial, 'add', 0, tip),
    mark = w.holds[0]
  const mask = rect(4, 305, 420, 32, 42, 'region')
  const refined = refineTap(w, w.current, mark, mask)
  assert.equal(refined.holds[0].source, 'region')
  assert.equal(refined.holds[0].id, mark.id)
  assert.deepEqual(current(refined).ids, current(w).ids)
  for (const stale of [
    initial,
    branch(w),
    revise(w, 'move', mark.id, { x: 280, y: 320 }),
    revise(w, 'remove', mark.id),
    revise(initial, 'add', 0, tip),
  ]) {
    assert.equal(refineTap(stale, w.current, mark, mask), stale)
  }
})

test('retry with a tighter local view once and skip identical windows on tiny images', async () => {
  const { tapWindows } = await import('../src/retouch.ts')
  const tip = { x: 1960, y: 96 }
  const windows = tapWindows(2000, 1500, tip)
  assert.equal(windows.length, 2)
  assert.deepEqual(windows[0], tapWindow(2000, 1500, tip))
  assert.ok(windows[0].width > windows[1].width)
  for (const { width, x, y } of windows) {
    assert.ok(x <= tip.x && x + width >= tip.x && y <= tip.y && y + width >= tip.y)
    assert.ok(x >= 0 && x + width <= 2000 && y >= 0 && y + width <= 1500)
  }
  assert.equal(tapWindows(45, 1200, { x: 30, y: 320 }).length, 1)
})
