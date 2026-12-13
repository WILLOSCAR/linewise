import test from 'node:test'
import assert from 'node:assert/strict'
import { current, revise, newLine, updateLine } from '../src/editor.ts'
import { decodeArchive } from '../src/archive.ts'

function example() {
  let w = newLine({
    width: 540,
    height: 840,
    id: 'wall-a',
    holds: [],
    lines: [],
    model: 'manual',
    updated: 12222,
    image: 'data:image/jpeg;base64,/9j/AA==',
    profile: { height: 172, span: 173, wall: 420 },
  })
  for (let i = 0; i < 5; i++) w = revise(w, 'add', 0, { x: 223 + 15 * i, y: 701 - i * 110 })
  return {
    schema: 'linewise.studio.1',
    wall: updateLine(w, {
      pinned: 2,
      beta: 'test',
      attempts: [{ id: 'abc', time: 1200, outcome: 'sent' }],
    }),
  }
}
test('a restored copy keeps all recorded contacts, times and attempts and is independent of its source', () => {
  const data = example()
  const copy = decodeArchive(JSON.stringify(data))
  assert.notEqual(copy.id, data.wall.id)
  assert.equal(copy.image, data.wall.image)
  assert.equal(current(copy).beta, 'test')
  assert.deepEqual(current(copy).attempts, current(data.wall).attempts)
  assert.deepEqual(current(copy).plan, current(data.wall).plan)
})
test('reject unexpected schemas, external images, missing holds and unbounded timelines', () => {
  for (const corrupt of [
    (d) => (d.schema = 'next'),
    (d) => (d.wall.image = 'https://example.invalid/photo.jpg'),
    (d) => (d.wall.holds[0].id = 2),
    (d) => (d.wall.width = 0),
    (d) => (d.wall.profile.wall = -1),
    (d) => (current(d.wall).plan.moves[0].to = 873),
    (d) => (current(d.wall).plan.moves[0].duration = -0.4),
    (d) => (current(d.wall).plan.initial = [2, 3]),
    (d) => (current(d.wall).pinned = 300),
    (d) => (current(d.wall).attempts[0].outcome = 'inferred'),
    (d) => (current(d.wall).start = 0),
  ]) {
    const data = example()
    corrupt(data)
    assert.throws(() => decodeArchive(JSON.stringify(data)))
  }
})
test('a saved favorite is optional in v1 archives and must be boolean if present', () => {
  const a = example()
  current(a.wall).favorite = true
  assert.equal(current(decodeArchive(JSON.stringify(a))).favorite, true)
  current(a.wall).favorite = 'no'
  assert.throws(() => decodeArchive(JSON.stringify(a)))
})
