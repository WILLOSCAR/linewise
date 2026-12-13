import test from 'node:test'
import assert from 'node:assert/strict'
import { branch, current, restoreEdits } from '../src/editor.ts'
import { shelf, addCue, cueLabel, routesByColor } from '../src/log.ts'

const blue = {
  id: 'one',
  title: '蓝线',
  ids: [51, 42, 33],
  favorite: true,
  color: '蓝',
  attempts: [],
  plan: {
    moves: [
      { to: 42, limb: 0 },
      { to: -2, limb: 3 },
    ],
  },
}
const amber = { id: 'two', title: '橙线', ids: [11, 55], color: '橙', attempts: [{ outcome: 'sent' }] }
const other = {
  ...blue,
  id: 'three',
  favorite: false,
  attempts: [{ outcome: 'sent', retracted: true }, { outcome: 'not_sent' }],
}
const wall = { current: 'two', holds: [], lines: [blue, amber, other] }

test('selecting a shelf groups by photo, surfaces matching secondary lines, and never counts a retraction', () => {
  assert.deepEqual(
    shelf([wall], 'all').map((g) => [g.line.id, g.other.map((l) => l.id)]),
    [['two', ['one', 'three']]],
  )
  assert.deepEqual(
    shelf([wall], 'star').map((g) => g.line.id),
    ['one'],
  )
  assert.deepEqual(
    shelf([wall], 'sent').map((g) => g.line.id),
    ['two'],
  )
  assert.deepEqual(
    shelf([wall], 'project').map((g) => g.line.id),
    ['three'],
  )
  assert.equal(wall.current, 'two')
})
test('a star survives undo but never propagates to another beta', () => {
  const a = { ...wall, current: 'one' }
  const b = { ...a, lines: [{ ...blue, favorite: false }, amber, other] }
  assert.equal(current(restoreEdits(b, a)).favorite, true)
  assert.equal(current(restoreEdits(a, b)).favorite, false)
  assert.equal(!!current(branch(a)).favorite, false)
})
test('one-tap cues use the correct limb and visible hold index, respect existing text and never truncate it', () => {
  assert.equal(cueLabel(blue, 1), '第 1 步 · 左手 → #2')
  assert.equal(cueLabel(blue, 2), '第 2 步 · 右脚 → 地面')
  assert.equal(cueLabel(amber, 0), '')
  const tip = addCue('  已记\n', blue, 1, '先稳脚')
  assert.equal(tip, '  已记\n第 1 步 · 左手 → #2，先稳脚')
  assert.equal(addCue(tip, blue, 1, '先稳脚'), tip)
  assert.equal(addCue('长'.repeat(1499), blue, 1, '转髋'), '长'.repeat(1499))
  assert.equal(addCue('', amber, 0, '转髋'), '转髋')
})
test('the colour switcher represents the actual active branch, including late colours', () => {
  const late = { id: 'other', color: '绿', ids: [] }
  const tones = routesByColor({ ...wall, current: 'three' })
  assert.deepEqual(
    tones.map((t) => [t.line.id, t.count]),
    [
      ['three', 2],
      ['two', 1],
    ],
  )
  const capped = routesByColor({ ...wall, current: 'other', lines: [blue, amber, other, late] }, 2)
  assert.deepEqual(
    capped.map((t) => t.line.id),
    ['one', 'other'],
  )
})

test('reopening two routes on one photo remembers separate steps without saving any image or note', async () => {
  const prefs = await import('../src/preferences.ts')
  const storage = new Map()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => storage.get(k) ?? null,
      removeItem: (k) => storage.delete(k),
      setItem: (k, v) => storage.set(k, v),
    },
  })
  try {
    const w = {
      ...wall,
      id: 'photo77',
      current: 'one',
      image: 'data:image/not-for-preferences',
      lines: [{ ...blue, beta: 'private-note' }, other],
    }
    const b = { ...w, current: 'three' }
    prefs.rememberWall(w, 1.9)
    prefs.rememberWall(b, 0.95)
    assert.equal(prefs.lastStep(w), 2)
    assert.equal(prefs.lastStep(b), 1)
    assert.equal(prefs.lastPosition(w), 1.9)
    assert.equal(prefs.lastPosition(b), 0.95)
    prefs.rememberWall(b, 0.04281)
    assert.equal(prefs.lastPosition(b), 0.043)
    assert.equal(prefs.lastStep(b), 1)
    assert.equal(prefs.lastPosition(w), 1.9)
    assert.equal(prefs.preference('last'), w.id)
    prefs.rememberWall({ ...w, sample: 0, id: 'example' }, 1)
    assert.equal(prefs.preference('last'), w.id)
    assert.doesNotMatch(JSON.stringify([...storage]), /data:image|private-note/)
    prefs.forgetWall('photo77')
    assert.equal(prefs.preference('last'), null)
    assert.equal(prefs.lastStep(w), 0)
    prefs.remember('step.photo77', 'one@2')
    assert.equal(prefs.lastStep(w), 2)
    prefs.remember('step.photo77', 'bad-format')
    assert.equal(prefs.lastStep(w), 0)
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  }
})

test('only exact shortcuts for a matching move are linked back from the notebook', async () => {
  const { replayCues } = await import('../src/log.ts')
  const note = [
    addCue('', blue, 1, '先稳脚'),
    addCue('', blue, 1, '转髋'),
    addCue('', blue, 1, '先稳脚'),
    addCue('', blue, 2, '换脚'),
    addCue('', blue, 0, '再试一次'),
    addCue('', blue, 1, '手写内容仅保留在笔记里'),
    '第 2 步 · 右手 → 地面，转髋',
    '第 8 步 · 左手 → #2，换脚',
    '这一句没有自动生成',
  ].join('\n')
  assert.deepEqual(
    [...replayCues({ ...blue, beta: note })],
    [
      [0, '再试一次'],
      [1, '先稳脚 · 转髋'],
      [2, '换脚'],
    ],
  )
  const revised = { ...blue, plan: { moves: [{ to: 33, limb: 0 }] }, beta: note }
  assert.deepEqual([...replayCues(revised)], [[0, '再试一次']])
  assert.deepEqual([...replayCues({ ...blue, beta: note }, '')], [])
  assert.deepEqual([...replayCues({ ...amber, beta: note })], [])
})
