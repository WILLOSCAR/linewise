import { replayCues } from './log.ts'
import { useLayoutEffect, useRef, useMemo } from 'preact/hooks'
import { ArrowRight, Repeat1, X } from 'lucide-preact'
import { memo } from 'preact/compat'
import { reducedMotion, showWall } from './effects.ts'
import { Posture } from './illustrations.tsx'
import { phaseAt } from './read.ts'
import type { Player } from './Player.tsx'
import type { Comparison, Display } from './compare.ts'
import type { Clip } from './motion.ts'
import type { Line } from './model.ts'
import { limbs } from './model.ts'

const pad = (v: number) => String(v).padStart(2, '0')
export const Strip = memo(
  function Strip({
    clip,
    player: p,
    line,
    compare,
  }: {
    clip: Clip
    player: Player
    line: Line
    compare?: Comparison
  }) {
    const hints = useMemo(() => replayCues(line), [line.beta, line.ids, line.plan])
    const rail = useRef<HTMLDivElement>(null)
    useLayoutEffect(() => {
      const box = rail.current!
      const slot = box.children[p.step] as HTMLElement
      if (!slot) return
      const start = slot.offsetLeft - box.offsetLeft
      const left = start - (box.clientWidth - slot.offsetWidth) / 2
      if (Math.abs(left - box.scrollLeft) > 2)
        box.scrollTo({ left, behavior: reducedMotion() ? 'auto' : 'smooth' })
    }, [clip, p.step])
    return (
      <div class="poses" ref={rail} role="group" aria-label="动作缩略图">
        {clip.frames.map((_, i) => {
          const mark = clip.moves[i - 1]
          const title = i ? pad(i) + ' · ' + limbs[mark.limb] : '起步'
          const diff = compare?.differences.includes(i)
          return (
            <button
              key={i}
              aria-label={
                pad(i) +
                ' ' +
                (mark ? limbs[mark.limb] : '起步') +
                (diff ? ' · 姿势不同' : '') +
                (line.pinned === i ? ' · 已钉住' : '') +
                (hints.has(i) ? ' · 有笔记' : '')
              }
              title={title + (diff ? ' · 姿势不同' : '') + (hints.has(i) ? ' · ' + hints.get(i) : '')}
              aria-current={p.step === i ? 'step' : undefined}
              class={
                (p.step === i ? 'here ' : '') +
                (diff ? 'diff ' : '') +
                (line.pinned === i ? 'pinned' : '')
              }
              onClick={() => {
                showWall()
                p.go(i)
              }}
            >
              <span>{pad(i)}</span>
              {hints.has(i) && <i class="has-note" aria-hidden="true" />}
              <Posture clip={clip} step={i} />
              <small>{mark ? limbs[mark.limb] : '起步'}</small>
            </button>
          )
        })}
      </div>
    )
  },
  (prev, next) =>
    prev.clip === next.clip &&
    prev.line === next.line &&
    prev.compare === next.compare &&
    prev.player.step === next.player.step &&
    prev.player.go === next.player.go,
)

export function LoopBar({ player: p }: { player: Player }) {
  const range = p.loop!
  const count = range.to - range.from
  return (
    <div class="loop-panel glass">
      <Repeat1 />
      <span>
        {count > 1 ? '第 ' + (range.from + 1) + '–' + range.to + ' 步' : '第 ' + range.to + ' 步'}
      </span>
      {[1, 2, 3]
        .filter((n) => range.from + n <= p.length)
        .map((n) => (
          <button key={n} aria-pressed={count === n} onClick={() => p.practice(range.from + 1, n)}>
            {n} 步
          </button>
        ))}
      <button aria-label="退出循环" onClick={p.single}>
        <X />
      </button>
    </div>
  )
}

export function Phase({ clip, position, line }: { clip: Clip; position: number; line: Line }) {
  const step = Math.ceil(position),
    m = clip.moves[step - 1]
  const tip = useMemo(() => replayCues(line), [line.beta, line.ids, line.plan]).get(step)
  const phase = phaseAt(clip, position)
  const number = m && line.ids.indexOf(m.to)
  return (
    <div class="play-caption" aria-hidden="true">
      <b>{pad(step)}</b>
      <div>
        <strong>{phase.text}</strong>
        {m && (
          <small>
            {limbs[m.limb]}
            <ArrowRight />
            {number >= 0 ? '#' + (number + 1) : '地面'}
          </small>
        )}
        {tip && <em class="phase-note">{tip}</em>}
      </div>
    </div>
  )
}

export function CompareControl({
  compare,
  display,
  view,
  position,
}: {
  compare: Comparison
  display: Display
  view: (v: Display) => void
  position: number
}) {
  return (
    <div class="compare-switch glass">
      <button aria-pressed={display === 'a'} onClick={() => view('a')}>
        A<small>{pad(Math.ceil(position))}</small>
      </button>
      <button aria-pressed={display === 'both'} onClick={() => view('both')}>
        叠加
      </button>
      <button aria-pressed={display === 'b'} onClick={() => view('b')}>
        B<small>{pad(Math.ceil(compare.sync(position)))}</small>
      </button>
    </div>
  )
}
