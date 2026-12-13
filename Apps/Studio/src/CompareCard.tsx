import { ArrowRight, ChevronDown, GitCompareArrows, Plus } from 'lucide-preact'
import { styleName, contrastText } from './compare.ts'
import type { Comparison, Variant } from './compare.ts'
import type { Line } from './model.ts'
import { limbs } from './model.ts'
import { poseAt } from './motion.ts'
import type { Clip } from './motion.ts'
import type { Player } from './Player.tsx'
import { showWall, useEntrance } from './effects.ts'

export function CompareCard({
  pair,
  variants,
  select,
  base,
  line,
  player: p,
  keep,
}: {
  pair: Comparison
  variants: Variant[]
  select: (key: string) => void
  base: Clip
  line: Line
  player: Player
  keep: () => void
}) {
  const container = useEntrance<HTMLDivElement>(pair.variant.key)
  const t = pair.sync(p.position),
    b = Math.ceil(t)
  const { differences } = pair
  const next = differences.find((i) => i > p.step) ?? differences[0]
  const action = (clip: Clip, i: number, t: number) => {
    const m = clip.moves[i - 1]
    const strained = poseAt(clip, t).strained.length
    if (!m) return '起步'
    if (clip.frames[i - 1].contacts[m.limb] === m.to) return '原点移重心'
    return (
      <>
        {limbs[m.limb]} <ArrowRight />
        {m.to < 0 ? '地面' : '#' + (line.ids.indexOf(m.to) + 1)}
        {!!strained && <em>跨度大</em>}
      </>
    )
  }
  return (
    <div class="duo" ref={container}>
      <div class="paired-move">
        <b>A</b>
        <strong>{styleName(line.plan!)}</strong>
        <small>
          {p.step} / {base.moves.length}
        </small>
        <span>{action(base, p.step, p.position)}</span>
      </div>
      <div class="paired-move alt">
        <b>B</b>
        <label>
          <span>{pair.variant.title}</span>
          {variants.length > 1 && (
            <>
              <ChevronDown />
              <select
                aria-label="选择对比方案"
                value={pair.variant.key}
                onChange={(e) => select(e.currentTarget.value)}
              >
                {variants.map((v) => (
                  <option key={v.key} value={v.key}>
                    {v.title}
                  </option>
                ))}
              </select>
            </>
          )}
        </label>
        <small>
          {b} / {pair.clip.moves.length}
        </small>
        <span>{action(pair.clip, b, t)}</span>
      </div>
      <div class="duo-tools">
        {differences.length ? (
          <button
            class="text"
            onClick={() => {
              showWall()
              p.go(next)
            }}
          >
            <GitCompareArrows />
            下一处差异
          </button>
        ) : (
          <small>关键姿势相同</small>
        )}
        <button class="text" onClick={keep}>
          {pair.variant.source ? (
            <>
              打开备选
              <ArrowRight />
            </>
          ) : (
            <>
              <Plus />
              另存 B
            </>
          )}
        </button>
      </div>
      <p>{contrastText(line, base, p.position, pair.clip, t)}</p>
    </div>
  )
}
