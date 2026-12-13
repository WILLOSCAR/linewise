// Uses live app exports, with a denser and offset sampling grid than the camera.
// Check contact centers and articulated joints in CSS pixels, before floating UI.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { solvePlan, poseAt } from '../src/motion.ts'
import { comparisonMenu } from '../src/compare.ts'
import { frameView, followView, projected } from '../src/draw.ts'
const root = process.argv[2],
  images = process.argv[3]
if (!root) throw Error('Usage: node vision/audit-framing.mjs <wall-json-dir> [image-dir]')
// Five draw surfaces. The 540px one is the export without controls.
const sizes = [
  [320, 202],
  [390, 344],
  [540, 500],
  [880, 635],
  [375, 684],
]
const kind = (w) => (w === 540 ? undefined : w > 600 ? 'desktop' : 'phone')
const mobileControls = (x, y, w, h, pair) =>
  w !== 540 &&
  w < 600 &&
  ((y < 53 && (x < 120 || x > w - 125)) ||
    (y > h - 95 && x > w - 56) ||
    (pair ? x < 58 && y > h - 130 : x < 94 && y > h - 54))
const originals = new Map()
if (images)
  for (const f of readdirSync(images).filter((n) => /\.(jpe?g|png)$/i.test(n)))
    originals.set(f.replace(/\.[^.]+$/, '.json'), f)
const results = {},
  seen = new Set()
let skipped = 0,
  photos = 0
for (const name of readdirSync(root)
  .filter((x) => x.endsWith('.json'))
  .sort()) {
  if (images) {
    const hash = createHash('sha256')
      .update(readFileSync(join(images, originals.get(name))))
      .digest('hex')
    if (seen.has(hash)) continue
    seen.add(hash)
  }
  const wall = JSON.parse(readFileSync(join(root, name)))
  const line = wall.lines.find((l) => l.id === wall.current) ?? wall.lines[0]
  if (!line?.plan) {
    skipped++
    continue
  }
  wall.profile ??= { height: 172, span: 174, wall: 420 }
  photos++
  const clip = solvePlan(wall, line, line.plan)
  const menu = comparisonMenu(wall, line, clip)
  const other = menu.generated.get(menu.variants[0].key)
  for (const pair of [undefined, other]) {
    const views = sizes.map(([w, h]) => frameView(wall, line, w, h, false, clip, pair, kind(w)))
    for (const follows of [false, true]) {
      const key = (pair ? 'pair' : 'solo') + (follows ? 'Follow' : 'Static')
      const r = (results[key] ??= {
        offscreen: 0,
        nearEdge: 0,
        maxClip: 0,
        cases: 0,
        errors: [],
        obscured: [0, 0, 0, 0, 0],
        coverFrames: 0,
        testFrames: 0,
      })
      let margin = Infinity
      const obscured = new Set()
      for (let j = 0; j <= clip.moves.length * 31; j++) {
        const t = j / 31
        const poses = [poseAt(clip, t)]
        if (pair) poses.push(poseAt(pair.clip, pair.sync(t)))
        for (const [k, [w, h]] of sizes.entries()) {
          const v = follows ? followView(wall, clip, t, w, h, views[k], pair, kind(w)) : views[k]
          let under = false
          for (const pose of poses)
            for (const joint of [pose.head, pose.pelvis, ...pose.bend, ...pose.roots, ...pose.ends]) {
              const p = projected(joint, v)
              margin = Math.min(margin, p.x, w - p.x, p.y, h - p.y)
              if (mobileControls(p.x, p.y, w, h, !!pair)) {
                obscured.add(k)
                under = true
              }
            }
          if (w !== 540 && w < 600) {
            r.testFrames++
            if (under) r.coverFrames++
          }
        }
      }
      r.cases++
      for (const k of obscured) r.obscured[k]++
      if (margin < 3) r.nearEdge++
      if (margin < 0) {
        r.offscreen++
        r.maxClip = Math.max(r.maxClip, Math.ceil(-margin))
        r.errors.push([name, Number(margin.toFixed(1))])
      }
    }
  }
}
console.log(
  JSON.stringify(
    { photos, skipped, results },
    (k, v) => (k === 'errors' && !process.env.DETAIL ? undefined : v),
    2,
  ),
)
