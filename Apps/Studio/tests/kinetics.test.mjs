import { test } from 'node:test'
import assert from 'node:assert/strict'
import { focusEase, settle, releaseSheet, travelSheet } from '../src/kinetics.ts'
test('focus is monotone, sheet rebounds once with a bounded overshoot', () => {
  for (const fn of [focusEase, settle]) {
    assert.equal(fn(0), 0)
    assert.equal(fn(1), 1)
    const values = Array.from({ length: 201 }, (_, i) => fn(i / 200))
    assert.ok(
      values.every(
        (v, i) =>
          Number.isFinite(v) && v >= 0 && v <= 1.026 && (!i || Math.abs(v - values[i - 1]) < 0.033),
      ),
    )
    if (fn === focusEase) assert.ok(values.every((v, i) => !i || v >= values[i - 1]))
    else assert.ok(values.some((v) => v > 1))
  }
})
test('sheet needs distance or clear momentum and upward pulls resist movement', () => {
  assert.equal(releaseSheet(54, 5, 620), false)
  assert.equal(releaseSheet(87, 0.31, 620), false)
  assert.equal(releaseSheet(90, 1, 620), true)
  assert.equal(releaseSheet(124, 0, 360), true)
  assert.equal(releaseSheet(167, 0, 720), true)
  assert.equal(travelSheet(87), 87)
  assert.ok(travelSheet(-120) > -11 && travelSheet(-220) < 0)
})
