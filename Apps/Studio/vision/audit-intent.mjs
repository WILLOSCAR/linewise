// Measure *routing*, not whether an actual user succeeded. One probe
// per labelled grip from the reference polygons, including detector misses.
// This is never imported by the application or included in the release.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { wantedRoute, fitPhoto } from '../src/aim.ts'

const mean = (values) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length)
const rounded = (x) => Number(x.toFixed(3))
const offsets = [
  [0, 0],
  ...Array.from({ length: 8 }, (_, i) => [
    6 * Math.cos((i * Math.PI) / 4),
    6 * Math.sin((i * Math.PI) / 4),
  ]),
]

function evaluate(folder) {
  const results = []
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    const { route_totals, route_labels, route_probes, ...wall } = JSON.parse(
      readFileSync(join(folder, file)),
    )
    if (!route_probes) throw Error('Run evaluate.py --out to generate target probes')
    const { width: w, height: h } = wall
    const { scale } = fitPhoto(w, h, 390, w > h ? 432 : 537)
    const width = w * scale
    for (const [key, total] of Object.entries(route_totals)) {
      if (total < 2) continue
      const targets = route_probes.filter((p) => String(p.label) === key)
      if (!targets.length || targets.length !== total) throw Error('Invalid probe count ' + key)
      const correct = (line) => line?.ids.filter((id) => String(route_labels[id]) === key).length ?? 0
      const score = (line) => {
        const count = correct(line)
        return count / (total + (line?.ids.length ?? 0) - count)
      }
      const current = wall.lines.find((l) => l.id === wall.current)
      const best = Math.max(0, ...wall.lines.map(score))
      const pick = (p, [dx, dy]) =>
        wantedRoute(wall, { width, x: p.x + dx / width, y: p.y + dy / (h * scale) })?.line
      const taps = targets.map((p) => pick(p, offsets[0]))
      const spread = targets.flatMap((p) => offsets.slice(1).map((offset) => score(pick(p, offset))))
      const hits = taps.filter(Boolean)
      results.push({
        file,
        key,
        total,
        handled: hits.length,
        same: hits.filter((line) => correct(line) > 0).length,
        best,
        default: score(current),
        tap: mean(taps.map(score)),
        shifted: mean(spread),
        proposed: taps.map((l) => l?.title ?? '-'),
      })
    }
  }
  if (process.env.SHOW_LINES)
    for (const row of results) {
      console.log(
        row.file,
        row.key,
        row.total,
        'oracle',
        rounded(row.best),
        'tap',
        rounded(row.tap),
        'routes',
        Object.fromEntries(
          [...new Set(row.proposed)].map((t) => [t, row.proposed.filter((x) => x === t).length]),
        ),
      )
    }
  const out = { folder, lines: results.length, probes: 0, handled: 0, same: 0 }
  for (const metric of ['probes', 'handled', 'same'])
    out[metric] = results.reduce((n, r) => n + r[metric === 'probes' ? 'total' : metric], 0)
  for (const metric of ['default', 'tap', 'shifted', 'best'])
    out[metric] = rounded(mean(results.map((r) => r[metric])))
  console.log(JSON.stringify(out))
}
for (const folder of process.argv.slice(2)) evaluate(folder)
