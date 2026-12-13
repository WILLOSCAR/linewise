// After evaluate.py --browser ... --out ..., score optional two-anchor
// completion separately from automatic recognition. Route IDs are partial.
// Only the two selected detections are given to the suggestion code.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { suggestHolds } from '../src/editor.ts'
import { makeLine } from '../src/vision.ts'

function run(folder) {
  const rows = []
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    const { route_labels, route_totals, ...w } = JSON.parse(readFileSync(join(folder, file)))
    if (!route_totals) throw Error('Run evaluate.py --out before this audit')
    for (const [id, count] of Object.entries(route_totals)) {
      const hasLabel = (h) => String(route_labels[h.id]) === id
      const visible = w.holds.filter((h) => h.source === 'model' && hasLabel(h))
      if (visible.length < 3) continue
      // Approximate an informed user selecting two ends of a labeled route.
      // The dataset does not label the official start or finish.
      const { start, top } = makeLine(visible, '黄', '')
      const seed = { id: 'seed', start, top, ids: [start, top] }
      const score = (lines) => {
        const suggested = suggestHolds({ ...w, lines: [seed, ...lines], current: seed.id })
        const correct = suggested.filter(hasLabel).length
        return {
          correct,
          total: suggested.length,
          jaccard: (correct + 2) / (count + suggested.length - correct),
        }
      }
      rows.push({ file, id, possible: visible.length - 2, without: score([]), with: score(w.lines) })
    }
  }
  console.log(folder, rows.length, 'eligible')
  if (!rows.length) return
  for (const mode of ['without', 'with']) {
    const sum = (fn) => rows.reduce((s, r) => s + fn(r), 0)
    const correct = sum((r) => r[mode].correct),
      total = sum((r) => r[mode].total),
      visible = sum((r) => r.possible)
    console.log(mode, 'shared line evidence', {
      nonempty: sum((r) => +(r[mode].total > 0)),
      correct,
      total,
      visible,
      precision: (correct / Math.max(1, total)).toFixed(3),
      recall: (correct / visible).toFixed(3),
      jaccard: (sum((r) => r[mode].jaccard) / rows.length).toFixed(3),
    })
  }
}
for (const folder of process.argv.slice(2)) run(folder)
