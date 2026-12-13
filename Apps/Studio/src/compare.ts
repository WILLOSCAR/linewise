import type { Wall, Line, Plan } from './model.ts'
import { dist } from './model.ts'
import { alignPlans, alternateLines } from './read.ts'
import { solvePlan, planFor, poseAt } from './motion.ts'
import type { Clip } from './motion.ts'
export type Variant = { key: string; title: string; source?: Line; lead?: 0 | 1; style?: Plan['style'] }
export type Comparison = {
  variant: Variant
  clip: Clip
  plan: Plan
  sync: (position: number) => number
  differences: number[]
}
export type Display = 'both' | 'a' | 'b'
export const styleName = (p: Plan) =>
  p.custom
    ? '已调整'
    : p.lead != null
      ? p.lead
        ? '右手先行'
        : '左手先行'
      : p.style === 'steady'
        ? '稳步'
        : '大跨'

export function optionsFor(wall: Wall, line: Line) {
  const result: Variant[] = alternateLines(wall, line).map((source) => ({
    key: 'saved-' + source.id,
    title: source.title,
    source,
  }))
  const styles: Plan['style'][] =
    line.plan?.style === 'steady' ? ['reach', 'steady'] : ['steady', 'reach']
  for (const style of styles) {
    if (line.plan?.style !== style || line.plan.custom || line.plan.lead != null)
      result.push({ key: style, style, title: style === 'steady' ? '稳步' : '大跨' })
  }
  return result
}
export function comparison(wall: Wall, line: Line, base: Clip, variant: Variant): Comparison {
  const plan = variant.source?.plan ?? planFor(wall, line, variant.style!, variant.lead)
  const clip = solvePlan(wall, line, plan)
  const sync = alignPlans(line.plan!, plan)
  const differences: number[] = []
  // At an integer A pose B may still be between holds. Compare the solved
  // points rather than rounding B to its next destination.
  for (let i = 0; i < base.frames.length; i++) {
    const a = poseAt(base, i),
      b = poseAt(clip, sync(i))
    const delta = base.body.height * 0.005
    if (a.tips.some((p, j) => dist(p, b.tips[j]) > delta) || dist(a.pelvis, b.pelvis) > delta)
      differences.push(i)
  }
  return { variant, clip, plan, sync, differences }
}

import { limbs } from './model.ts'
export function contrastText(line: Line, a: Clip, t: number, b: Clip, u: number) {
  const left = poseAt(a, t),
    right = poseAt(b, u)
  const hold = (id: number) => (id < 0 ? '地面' : '#' + (line.ids.indexOf(id) + 1))
  const endpoint = (clip: Clip, time: number, k: number) => {
    const i = Math.ceil(time),
      portion = time - i + 1
    const shifted = i > 0 && clip.frames[i - 1].contacts[k] !== clip.frames[i].contacts[k]
    if (!shifted || portion >= 0.88) return hold(clip.frames[i].contacts[k])
    if (portion <= 0.16) return hold(clip.frames[i - 1].contacts[k])
    return '正移向 ' + hold(clip.frames[i].contacts[k])
  }
  const rank = left.tips.map((p, k) => ({ k, d: dist(p, right.tips[k]) })).sort((x, y) => y.d - x.d)
  for (const { k, d } of rank) {
    if (d <= a.body.height * 0.005) break
    const x = endpoint(a, t, k),
      y = endpoint(b, u, k)
    if (x !== y) return limbs[k] + '不同，A ' + x + '，B ' + y
  }
  const delta = dist(left.pelvis, right.pelvis)
  if (delta > a.body.height * 0.005) {
    const x = right.pelvis.x - left.pelvis.x,
      y = right.pelvis.y - left.pelvis.y
    const dir = Math.abs(x) > Math.abs(y) ? (x > 0 ? '右' : '左') : y > 0 ? '低' : '高'
    return '支点相近，B 的髋部更' + dir
  }
  return rank[0].d > a.body.height * 0.005 ? '两个方案的换点节奏不同' : '这一刻的支点和髋位相同'
}

// Compare the visible motion, not the title, notes or which visits the
// user logged. A saved copy with no edits cannot obscure a useful alternative.
function signature(plan: Plan) {
  return JSON.stringify([plan.initial, plan.initialAim, plan.moves.map((m) => [m.limb, m.to, m.aim])])
}

function continuous(clip: Clip) {
  for (let i = 0; i <= clip.moves.length * 40; i++)
    if (poseAt(clip, i / 40).strained.length) return false
  return true
}

// Only invoked when the user opens comparison. Avoid a second round of
// planning while scanning, playing, or looking at the ordinary cue card.
export function comparisonMenu(wall: Wall, line: Line, base: Clip) {
  const current = line.plan!
  const seen = new Set([signature(current)])
  const generated = new Map<string, Comparison>()
  const variants: Variant[] = [],
    warnings: Variant[] = []
  const options = optionsFor(wall, line)
  const first = current.moves.find((m) => m.limb < 2)
  if (first) {
    const lead = first.limb === 0 ? 1 : 0
    options.push({ key: 'lead-' + lead, style: 'steady', lead, title: lead ? '右手先行' : '左手先行' })
  }
  for (const v of options) {
    if (v.source?.plan) {
      const id = signature(v.source.plan)
      if (!seen.has(id)) {
        seen.add(id)
        variants.push(v)
      }
      continue
    }
    const pair = comparison(wall, line, base, v)
    const id = signature(pair.plan)
    generated.set(v.key, pair)
    if (seen.has(id) || !pair.differences.length) continue
    const ok = continuous(pair.clip)
    if (v.lead != null) {
      const start = pair.plan.initial
      const final = pair.clip.frames.at(-1)!.contacts
      if (
        !ok ||
        pair.plan.moves.find((m) => m.limb < 2)?.limb !== v.lead ||
        start.filter((k) => k < 0).length > current.initial.filter((k) => k < 0).length ||
        final[0] !== line.top ||
        final[1] !== line.top
      )
        continue
    }
    seen.add(id)
    ;(ok ? variants : warnings).push(v)
  }
  variants.push(...warnings)
  // A very sparse or impossible line may have no genuine alternative.
  // Keep the standard comparison accessible with an explicit same-pose state.
  if (!variants.length) variants.push(options.find((o) => o.style != null && o.lead == null)!)
  return { variants, generated }
}
