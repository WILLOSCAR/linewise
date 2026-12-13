import test from 'node:test'
import assert from 'node:assert/strict'
import * as prefs from '../src/preferences.ts'

test('new personal photos can use an explicit body choice without reusing the previous wall scale', () => {
  const one = { height: 159, span: 163, wall: 350 }
  const raw = { height: 172, span: 174, wall: 420 }
  const values = new Map()
  global.localStorage = {
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, v),
    removeItem: (k) => values.delete(k),
  }
  try {
    assert.equal(prefs.bodySize(), undefined)
    assert.ok(prefs.keepSize(one))
    assert.deepEqual(prefs.bodySize(), { height: 159, span: 163 })
    assert.deepEqual(prefs.photoProfile(raw, false), { height: 159, span: 163, wall: 420 })
    assert.deepEqual(prefs.photoProfile(raw, true), raw)
    assert.deepEqual(raw, { height: 172, span: 174, wall: 420 })
    prefs.remember('size', JSON.stringify({ height: 10, span: 145, wall: 600 }))
    assert.equal(prefs.bodySize(), undefined)
    prefs.remember('size', '{')
    assert.equal(prefs.bodySize(), undefined)
    prefs.keepSize(one)
    assert.ok(prefs.keepSize())
    assert.deepEqual(prefs.photoProfile(raw, false), raw)
  } finally {
    delete global.localStorage
  }
  assert.equal(prefs.keepSize(one), false)
  assert.deepEqual(prefs.photoProfile(raw, false), raw)
})

test('the height estimate follows a crop rather than the original framing and stays archive compatible', () => {
  const source = { profile: { height: 167, span: 166, wall: 500 }, height: 1000 }
  assert.deepEqual(prefs.croppedProfile(source, { height: 1000 }), source.profile)
  assert.deepEqual(prefs.croppedProfile(source, { height: 680 }), { height: 167, span: 166, wall: 340 })
  assert.equal(
    prefs.croppedProfile(source, {
      height: 1000,
      corners: [
        { x: 10, y: 0 },
        { x: 520, y: 0 },
        { x: 520, y: 800 },
        { x: 10, y: 600 },
      ],
    }).wall,
    350,
  )
  assert.equal(prefs.croppedProfile(source, { height: 110 }).wall, 200)
  assert.equal(source.profile.wall, 500)
})
