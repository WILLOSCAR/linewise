import test from 'node:test'
import assert from 'node:assert/strict'
import { newLine, branch, revise, current, updateLine } from '../src/editor.ts'
const empty = () =>
  newLine({
    height: 900,
    width: 600,
    holds: [],
    lines: [],
    profile: { height: 173, span: 173, wall: 440 },
  })
test('manual route from nothing, swap start/top, undo with immutable snapshots', () => {
  let w = empty()
  for (let i = 0; i < 5; i++) w = revise(w, 'add', 0, { x: 200 + i * 20, y: 750 - i * 125 })
  const l = current(w)
  assert.ok(l.plan)
  assert.equal(l.start, 1)
  assert.equal(l.top, 5)
  const swapped = current(revise(w, 'top', 1))
  assert.equal(swapped.start, 5)
  assert.equal(swapped.top, 1)
  assert.equal(l.start, 1)
  for (let i = 1; i <= 5; i++) w = revise(w, 'remove', i)
  assert.equal(current(w).plan, undefined)
  assert.deepEqual(current(w).ids, [])
})
test('position corrections keep a shared original intact and do not copy real attempts', () => {
  let w = revise(revise(empty(), 'add', 0, { x: 40, y: 810 }), 'add', 0, { x: 310, y: 130 })
  w = updateLine(w, { attempts: [{ id: 'a', outcome: 'sent' }] })
  const alt = revise(branch(w), 'move', 1, { x: 80, y: 820 })
  assert.equal(alt.holds[0].x, 40)
  assert.equal(current(alt).start, 3)
  assert.equal(current(w).start, 1)
  assert.deepEqual(current(alt).attempts, [])
  assert.equal(alt.lines[0].attempts.length, 1)
})

import { restoreEdits } from '../src/editor.ts'
test('undoing planning never changes the diary or hides a recorded line', () => {
  let w = revise(revise(empty(), 'add', 0, { x: 110, y: 760 }), 'add', 0, { x: 230, y: 78 })
  const before = w
  w = revise(w, 'move', 1, { x: 222, y: 711 })
  w = updateLine(w, { attempts: [{ id: '1', outcome: 'sent' }], beta: 'keep' })
  w = updateLine(branch(w), { attempts: [{ id: '2', outcome: 'unresolved' }], beta: 'also keep' })
  const back = restoreEdits(before, w)
  assert.equal(back.lines.length, 2)
  assert.equal(current(back).beta, 'keep')
  assert.equal(current(back).attempts[0].outcome, 'sent')
  assert.equal(current(back).start, 1)
  assert.equal(back.lines[1].attempts[0].outcome, 'unresolved')
  assert.ok(back.holds.find((h) => h.id === back.lines[1].start))
})
test('top-down manual taps infer endpoints until explicit role edits', () => {
  let w = empty()
  for (const y of [110, 430, 270, 745]) w = revise(w, 'add', 0, { x: 230, y })
  assert.equal(current(w).start, 4)
  assert.equal(current(w).top, 1)
  w = revise(w, 'start', 3)
  w = revise(w, 'add', 0, { x: 98, y: 801 })
  assert.equal(current(w).start, 3)
})

import { suggestHolds, fillLine } from '../src/editor.ts'
function seededWall() {
  const holds = [
    [222, 690],
    [219, 110],
    [221, 220],
    [250, 460],
    [140, 810],
    [480, 420],
    [217, 350],
    [262, 265],
  ].map(([x, y], i) => ({
    id: i + 1,
    x,
    y,
    poly: [],
    hue: i === 6 ? 140 : 209,
    color: i === 6 ? '绿' : '蓝',
    radius: 16,
    light: 0.54,
    chroma: 0.71,
    source: i === 7 ? 'volume' : 'model',
    score: 0.98,
  }))
  const wall = { ...empty(), holds }
  return revise(revise(wall, 'add', 2), 'add', 1)
}
test('two selected endpoints can recover matching grips and feet while excluding neighboring lines', () => {
  const wall = seededWall(),
    ids = suggestHolds(wall).map((p) => p.id)
  assert.deepEqual(ids.sort(), [3, 4, 5])
  const line = current(fillLine(wall))
  assert.equal(line.color, '蓝')
  assert.deepEqual(line.ids, [5, 1, 4, 3, 2])
  assert.equal(line.start, 1)
  assert.equal(line.top, 2)
  assert.ok(line.plan)
  assert.deepEqual(current(wall).ids, [1, 2])
  assert.deepEqual(suggestHolds(fillLine(wall)), [])
})
test('guided completion respects tape, rejects conflicting colors and never auto-adds fabricated points', () => {
  const wall = seededWall()
  wall.holds[0].hue = 45
  wall.holds[0].color = '黄'
  assert.deepEqual(suggestHolds(wall), [])
  for (const i of [0, 1, 6]) wall.holds[i].marked = '红'
  assert.deepEqual(
    suggestHolds(wall).map((h) => h.id),
    [7],
  )
  const single = revise(wall, 'remove', 1)
  assert.deepEqual(suggestHolds(single), [])
  const manual = revise(single, 'add', 0, { x: 200, y: 780 })
  assert.deepEqual(suggestHolds(manual), [])
})

test('two anchors keep evidence from a common automatic proposal through chalk shifts', () => {
  const w = seededWall()
  w.holds[0].hue = 225.5
  assert.equal(suggestHolds(w).length, 0)
  const proposal = {
    id: 'evidence',
    color: '蓝',
    ids: [1, 2, 3, 6, 7],
    original: { ids: [1, 2, 3, 6, 7], start: 1, top: 2 },
  }
  const assembled = { ...w, lines: [...w.lines, proposal] }
  assert.deepEqual(
    suggestHolds(assembled).map((h) => h.id),
    [3],
  )
  assert.deepEqual(current(fillLine(assembled)).ids, [1, 3, 2])
  assert.deepEqual(suggestHolds({ ...w, lines: [...w.lines, { ...proposal, original: undefined }] }), [])
})
test('a locally segmented anchor can guide a line without re-adding a detection it covered', () => {
  const w = seededWall()
  w.holds[0].source = 'region'
  w.holds[0].poly = [
    { x: 190, y: 670 },
    { x: 240, y: 670 },
    { x: 240, y: 704 },
    { x: 190, y: 704 },
  ]
  w.holds.push({ ...w.holds[2], x: 220, y: 693, id: 9 })
  assert.deepEqual(
    suggestHolds(w)
      .map((h) => h.id)
      .sort(),
    [3, 4, 5],
  )
})

test('an unused manual line is reused and numbered independently of AI proposals', () => {
  const seed = seededWall()
  const automatic = {
    ...seed,
    lines: seed.lines.map((l) => ({
      ...l,
      title: '蓝色线路',
      original: { start: l.start, top: l.top, ids: l.ids },
    })),
  }
  const first = newLine(automatic)
  assert.equal(current(first).title, '自选线路')
  assert.equal(newLine(first), first)
  const again = newLine({ ...first, current: automatic.current })
  assert.equal(current(again).id, first.current)
  assert.equal(again.lines.length, 2)
  for (const patch of [
    { beta: '锚点' },
    { grade: 'V4' },
    { title: '自己的名字' },
    { favorite: true },
    { edited: true },
    { attempts: [{ id: 'a' }] },
  ]) {
    const next = newLine(updateLine(first, patch))
    assert.equal(next.lines.length, 3)
    assert.notEqual(next.current, first.current)
  }
  const started = revise(first, 'add', 1)
  assert.equal(current(newLine(started)).title, '自选线路 2')
})

test('the first model grip gives a fresh manual line its color without overriding an explicit choice', () => {
  const seed = seededWall()
  const w = newLine(seed)
  assert.equal(current(revise(w, 'add', 1)).color, '蓝')
  assert.equal(current(revise(updateLine(w, { color: '粉', edited: true }), 'add', 1)).color, '粉')
  assert.equal(current(revise(w, 'add', 0, { x: 95, y: 113 })).color, '黄')
})
