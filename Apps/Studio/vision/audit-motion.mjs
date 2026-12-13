// Feed this the folder produced by tests/read_images.py. Use the opening
// plan that actually came out of the app. No re-ranking on exported walls.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { armClearance, planFor, poseAt, solvePlan } from '../src/motion.ts'
import { dist } from '../src/model.ts'
import { contains } from '../src/retouch.ts'
import { comparisonMenu } from '../src/compare.ts'

const folder = process.argv[2]
const index = process.argv.indexOf('--unique-images')
const imageFolder = index >= 0 ? process.argv[index + 1] : undefined
if (!folder || (index >= 0 && !imageFolder))
  throw Error(
    'Usage: node vision/audit-motion.mjs <browser-results> [--unique-images <images-dir>] [--per-image] [--all-lines] [--compare]',
  )
// Use the same filename order and original image SHA-256 as evaluate.py.
// Identical photos can have different filenames and annotations.
const images = new Map()
if (imageFolder) {
  for (const name of readdirSync(imageFolder).filter((f) => /\.(jpe?g|png)$/i.test(f))) {
    const key = name.replace(/\.[^.]+$/, '.json')
    if (images.has(key)) throw Error('Ambiguous source for ' + key)
    images.set(key, join(imageFolder, name))
  }
}
const seen = new Set()
const results = []
const candidates = []
const compared = []
for (const file of readdirSync(folder)
  .filter((f) => f.endsWith('.json'))
  .sort()) {
  if (imageFolder) {
    const source = images.get(file)
    if (!source) throw Error('Missing image for ' + file)
    const digest = createHash('sha256').update(readFileSync(source)).digest('hex')
    if (seen.has(digest)) continue
    seen.add(digest)
  }
  const wall = JSON.parse(readFileSync(join(folder, file), 'utf8'))
  wall.profile ??= { height: 172, span: 174, wall: 420 }
  const line = wall.lines.find((l) => l.id === wall.current) ?? wall.lines[0]
  const plan = line.plan
  if (!plan) {
    results.push({ file, missing: true })
    continue
  }
  const opening = inspect(wall, line, plan, file)
  results.push(opening)
  if (process.argv.includes('--compare')) {
    const base = solvePlan(wall, line, plan)
    const menu = comparisonMenu(wall, line, base)
    const wide = menu.generated.get('reach')
    const pair = menu.generated.get(menu.variants[0].key)
    if (!pair || !wide) throw Error('Supply unedited automatic browser results')
    const b = inspect(wall, line, pair.plan, file)
    const last = pair.clip.frames.at(-1).contacts
    if (last[0] !== line.top || last[1] !== line.top || b.changed || b.duplicate)
      throw Error('Invalid B contacts')
    const twin = !wide.differences.length
    const clean = !opening.over && !opening.overInMotion && !b.over && !b.overInMotion
    const lead = pair.variant.lead != null
    compared.push({
      twin,
      lead,
      restored: twin && lead,
      changed: !!pair.differences.length,
      cleanPair: !!pair.differences.length && clean,
    })
  }
  // Optional diagnostic for the other detections. Match the app's default
  // style on first selection. Never count these as new photos or real routes.
  if (process.argv.includes('--all-lines')) {
    for (const candidate of wall.lines) {
      if (candidate.ids.length < 2 || candidate.top === candidate.start) continue
      const score =
        candidate.id === line.id
          ? opening
          : inspect(wall, candidate, planFor(wall, candidate, 'steady'), file)
      candidates.push({ ...score, size: candidate.ids.length, initial: candidate.id === line.id })
    }
  }
}

function inspect(wall, line, plan, file) {
  const clip = solvePlan(wall, line, plan)
  const plain = { ...clip, shifts: [] }
  const holds = new Map(wall.holds.map((h) => [h.id, h]))
  // A distance proxy for projection clutter. It cannot establish physical
  // collisions or line-of-sight, or account for every rendering scale.
  const nearHead = (pose) =>
    pose.ends.slice(0, 2).some((p) => dist(p, pose.head) < 0.074 * clip.body.height)
  let over = 0,
    contact = 0,
    contactTests = 0,
    outsideHold = 0,
    changed = 0,
    duplicate = 0,
    overInMotion = 0,
    handNearHead = 0,
    armNearHead = 0,
    samples = 0,
    handNearHeadWithoutShift = 0,
    addedStrain = 0,
    maxDelta = 0,
    visibleShifts = 0
  for (let i = 0; i < clip.frames.length; i++) {
    const a = poseAt(clip, i)
    // Score target placement against the app's predicted outline, including
    // the final matching hands. Free feet and floor contacts have no outline.
    for (const [k, id] of clip.frames[i].contacts.entries()) {
      if (id < 0) continue
      const hold = holds.get(id)
      if (!hold) throw Error('Unresolved grip ' + id + ' in ' + file)
      contactTests++
      if (!contains(hold, a.tips[k])) outsideHold++
    }
    if (a.strained.length) over++
    if (i + 1 === clip.frames.length) continue
    const move = clip.moves[i]
    if (move.to === clip.frames[i].contacts[move.limb]) duplicate++
    let last = a
    for (let j = 1; j <= 40; j++) {
      const b = poseAt(clip, i + j / 40)
      const original = clip.shifts[i] ? poseAt(plain, i + j / 40) : b
      if (nearHead(b)) handNearHead++
      samples++
      if (Math.min(armClearance(b, 0), armClearance(b, 1)) < 0.05 * clip.body.height) armNearHead++
      if (nearHead(original)) handNearHeadWithoutShift++
      if (!original.strained.length && b.strained.length) addedStrain++
      if (b.strained.length) overInMotion++
      for (let k = 0; k < 4; k++) {
        if (k !== move.limb) {
          contact++
          if (dist(b.tips[k], a.tips[k]) > 0.001) changed++
          // Visible endpoints are clipped to anatomical reach. Audit
          // separately from the user's intended contact on the wall.
          if (dist(b.ends[k], a.ends[k]) > 0.001) visibleShifts++
        }
        maxDelta = Math.max(maxDelta, dist(b.bend[k], last.bend[k]) / clip.body.height)
      }
      last = b
    }
  }
  return {
    file,
    n: clip.frames.length,
    over,
    duplicate,
    changed,
    contact,
    contactTests,
    outsideHold,
    visibleShifts,
    handNearHead,
    armNearHead,
    samples,
    handNearHeadWithoutShift,
    addedStrain,
    maxDelta,
    overInMotion,
  }
}
const total = (k) => results.reduce((s, item) => s + (item[k] ?? 0), 0)
console.log({
  photos: results.length,
  withPlan: results.filter((p) => !p.missing).length,
  allKeyframesInReach: results.filter((p) => p.over === 0).length,
  allSamplesInReach: results.filter((p) => p.over === 0 && p.overInMotion === 0).length,
  ...Object.fromEntries(
    [
      'n',
      'over',
      'duplicate',
      'changed',
      'contact',
      'contactTests',
      'outsideHold',
      'visibleShifts',
      'overInMotion',
      'handNearHead',
      'armNearHead',
      'samples',
      'handNearHeadWithoutShift',
      'addedStrain',
    ].map((k) => [k, total(k)]),
  ),
  maxBendDelta: Math.max(...results.map((p) => p.maxDelta ?? 0)),
})
if (compared.length) {
  console.log('A/B on opening line', {
    n: compared.length,
    ...Object.fromEntries(Object.keys(compared[0]).map((k) => [k, compared.filter((x) => x[k]).length])),
  })
}
if (candidates.length) {
  function summary(name, rows) {
    return {
      group: name,
      candidates: rows.length,
      keyframesInReach: rows.filter((p) => !p.over).length,
      samplesInReach: rows.filter((p) => !p.over && !p.overInMotion).length,
      contactTests: rows.reduce((n, p) => n + p.contactTests, 0),
      outsideHold: rows.reduce((n, p) => n + p.outsideHold, 0),
      shiftedTargets: rows.reduce((n, p) => n + p.changed, 0),
      duplicateMoves: rows.reduce((n, p) => n + p.duplicate, 0),
    }
  }
  console.table([
    summary('all', candidates),
    summary(
      'other than opening',
      candidates.filter((c) => !c.initial),
    ),
    summary(
      '2–4 holds',
      candidates.filter((c) => c.size < 5),
    ),
    summary(
      '5+ holds',
      candidates.filter((c) => c.size >= 5),
    ),
  ])
  if (candidates.some((c) => c.changed || c.duplicate)) process.exitCode = 1
}
if (process.argv.includes('--per-image')) console.table(results)
if (!results.length || total('changed') || total('duplicate')) process.exitCode = 1
