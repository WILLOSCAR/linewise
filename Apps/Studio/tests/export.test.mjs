import test from 'node:test'
import assert from 'node:assert/strict'
import { timeline } from '../src/timeline.ts'

test('export plays from start through every edited duration, then holds the finish', () => {
  const t = timeline([{ duration: 1.5 }, { duration: 0.5 }, { duration: 3 }], 2)
  assert.equal(t.at(0), 0)
  assert.equal(t.at(t.lead + 0.75), 1)
  assert.equal(t.at(t.lead + 0.875), 1.5)
  assert.equal(t.at(t.lead + 1.75), 2.5)
  assert.equal(t.at(t.duration), 3)
  assert.equal(t.at(t.duration + 1), 3)
})

test('a drill exports only the chosen interval at original step numbers, including the planted lead pose', () => {
  const t = timeline([{ duration: 6 }, { duration: 2 }, { duration: 0.5 }, { duration: 12 }], 0.5, {
    from: 1,
    to: 3,
  })
  assert.equal(t.at(0), 1)
  assert.equal(t.at(t.lead + 2), 1.5)
  assert.equal(t.at(t.lead + 4), 2)
  assert.equal(t.at(t.lead + 4.5), 2.5)
  assert.equal(t.duration, t.lead + 5 + 0.85)
  assert.equal(t.at(t.duration), 3)
  assert.equal(t.at(t.duration + 3), 3)
})
test('a short custom plan clamps an older interval without reading a missing move', () => {
  const t = timeline([{ duration: 0.4 }], 1, { from: 1, to: 5 })
  assert.equal(t.at(0), 0)
  assert.equal(t.at(2), 1)
  const empty = timeline([], 1, { from: 0, to: 3 })
  assert.equal(empty.at(2), 0)
})
