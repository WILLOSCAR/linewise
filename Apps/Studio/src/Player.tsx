import { replayCues } from './log.ts'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  Play,
  Pause,
  Repeat1,
  Repeat,
  SkipBack,
  SkipForward,
  RotateCcw,
  Hand,
  Footprints,
  Flag,
  PenLine,
  Pin,
  TriangleAlert,
  MoveRight,
  Check,
  RotateCw,
  GitCompareArrows,
  Box,
  CircleHelp,
  X,
  ArrowUp,
  ArrowDown,
} from 'lucide-preact'
import { CompareCard } from './CompareCard.tsx'
import type { Variant, Comparison } from './compare.ts'
import { PhaseBar } from './PhaseBar.tsx'
import { Entry } from './Entry.tsx'
import { HoldDetail, Posture } from './illustrations.tsx'
import { useEntrance, showWall } from './effects.ts'
import { tone } from './draw.ts'
import type { Wall } from './model.ts'
import { advance, drill, phaseAt, retainedContact } from './read.ts'
import type { Interval } from './read.ts'
import { playbackRate, remember, speeds } from './preferences.ts'
import type { Clip } from './motion.ts'
import type { Limb, Plan, Line } from './model.ts'
import { clamp, limbs } from './model.ts'
import { insertPause, swapStep, biasPose } from './choreography.ts'
import { describe, poseAt, editMove } from './motion.ts'
import { IconButton } from './controls.tsx'
import { usePopover } from './navigation.ts'

export function usePlayer(clip?: Clip) {
  const [position, seek] = useState(0),
    [playing, play] = useState(false),
    [speed, setRate] = useState(playbackRate)
  const [scrubbing, scrub] = useState(false)
  const [loop, repeat] = useState<Interval | null>(null)
  const length = clip?.moves.length ?? 0
  const step = clamp(Math.ceil(position), 0, length)
  const go = useCallback(
    (time: number) => {
      play(false)
      repeat(null)
      seek(clamp(time, 0, length))
    },
    [length],
  )
  // When changing lines the old render still owns length. The incoming plan
  // defines the new bounds and must not be clamped against the outgoing one.
  const openStep = (line: Line, time: number) => {
    play(false)
    repeat(null)
    scrub(false)
    seek(clamp(time, 0, line.plan?.moves.length ?? 0))
  }
  const toggle = () => {
    if (!length) return
    if (!playing && position >= (loop?.to ?? length)) seek(loop?.from ?? 0)
    play(!playing)
  }
  const single = () => {
    if (loop != null) {
      repeat(null)
      return
    }
    practice(step, 1)
  }
  const practice = (first: number, count: number) => {
    if (!length) return
    const segment = drill(first, count, length)
    repeat(segment)
    seek(segment.from)
    play(true)
  }
  const rate = (speed: number) => {
    setRate(speed)
    remember('speed', String(speed))
  }
  const next = () => go(Math.floor(position + 0.00001) + 1),
    prev = () => go(Math.ceil(position - 0.00001) - 1)
  const value = useRef(position)
  value.current = position
  useLayoutEffect(() => {
    if (!playing || !clip) return
    let frame = 0,
      last = performance.now()
    const tick = (now: number) => {
      const t = value.current,
        dt = Math.min(0.08, (now - last) / 1000) * speed
      last = now
      const updated = advance(clip.moves, t, Math.max(0, dt), loop)
      seek(updated)
      if (!loop && updated >= length) {
        play(false)
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [clip, playing, speed, loop])
  return {
    cue: seek,
    scrubbing,
    scrub,
    openStep,
    position,
    step,
    playing,
    speed,
    loop,
    length,
    go,
    next,
    prev,
    toggle,
    rate,
    single,
    practice,
    play,
  }
}
export type Player = ReturnType<typeof usePlayer>
const pad = (v: number) => String(v).padStart(2, '0')

export function Transport({
  player: p,
  onPlay,
  clip,
  line,
}: {
  player: Player
  onPlay: () => void
  clip: Clip
  line: Line
}) {
  const [over, preview] = useState<number>()
  const start = over != null && clip.moves[over - 1]
  const x = over == null ? 0 : (over * 100) / p.length
  const action = start
    ? limbs[start.limb] + ' · ' + (start.to < 0 ? '地面' : '#' + (line.ids.indexOf(start.to) + 1))
    : '起步'
  const move = (event: PointerEvent) => {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    preview(Math.round(clamp((event.clientX - box.left) / box.width) * p.length))
  }
  const [menu, show] = useState(false)
  usePopover(menu, 110, '.speed', () => show(false))
  const percent = (100 * p.position) / (p.length || 1)
  return (
    <div class="transport">
      <div class="play-group">
        <IconButton title="上一步" disabled={p.position <= 0} onClick={p.prev}>
          <SkipBack fill="currentColor" />
        </IconButton>
        <IconButton
          title={p.playing ? '暂停' : p.position === p.length ? '重新播放' : '播放'}
          extra="play"
          disabled={!p.length}
          onClick={() => {
            onPlay()
            p.toggle()
          }}
        >
          {p.playing ? (
            <Pause fill="currentColor" />
          ) : p.position === p.length ? (
            <RotateCcw />
          ) : (
            <Play fill="currentColor" />
          )}
        </IconButton>
        <IconButton
          title="下一步"
          disabled={p.step === p.length && p.position >= p.length}
          onClick={p.next}
        >
          <SkipForward fill="currentColor" />
        </IconButton>
      </div>
      <div
        class="progress"
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => preview(undefined)}
        onPointerUp={() => preview(undefined)}
        onPointerCancel={() => preview(undefined)}
      >
        {over != null && (
          <div class="time-tip glass" style={{ left: x + '%' }} aria-hidden="true">
            <Posture clip={clip} step={over} />
            <span>
              <b>{pad(over)}</b>
              {action}
            </span>
          </div>
        )}
        <div class="bar">
          <i style={{ width: percent + '%' }} />
          {Array.from({ length: p.length + 1 }, (_, i) => (
            <span key={i} class={i <= p.position ? 'elapsed' : ''} />
          ))}
          <b style={{ left: percent + '%' }} />
        </div>
        <input
          type="range"
          aria-label="预演进度"
          max={p.length}
          step=".001"
          aria-valuetext={'第 ' + p.step + ' 步，共 ' + p.length + ' 步'}
          value={p.position}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            p.scrub(true)
          }}
          onPointerUp={() => p.scrub(false)}
          onLostPointerCapture={() => p.scrub(false)}
          onPointerCancel={() => p.scrub(false)}
          onBlur={() => p.scrub(false)}
          onInput={(e) => {
            onPlay()
            p.go(+e.currentTarget.value)
          }}
        />
      </div>
      <button
        class="step-counter"
        title="回到起步"
        aria-label={pad(p.step) + ' / ' + pad(p.length) + ' · 回到起步'}
        onClick={() => p.go(0)}
      >
        <strong>{pad(p.step)}</strong> / {pad(p.length)}
      </button>
      <div class="speed">
        <button aria-label={p.speed + '× · 播放速度'} aria-expanded={menu} onClick={() => show(!menu)}>
          {p.speed}×
        </button>
        {menu && (
          <div class="glass speed-menu">
            {speeds.map((n) => (
              <button
                key={n}
                aria-pressed={p.speed === n}
                class={p.speed === n ? 'on' : ''}
                onClick={() => {
                  p.rate(n)
                  show(false)
                }}
              >
                {n}×
              </button>
            ))}
          </div>
        )}
      </div>
      <IconButton
        title={p.loop ? '结束单步循环' : '循环当前动作'}
        onClick={() => {
          onPlay()
          p.single()
        }}
        active={!!p.loop}
      >
        {p.loop ? <Repeat1 /> : <Repeat />}
      </IconButton>
    </div>
  )
}

export function Moves({
  space,
  clip,
  player: p,
  line,
  change,
  adjust,
  setAdjust,
  pin,
  undo,
  redo,
  canUndo,
  canRedo,
  ground,
  wall,
  inspect,
  compare,
  pair,
  alternatives,
  keepOther,
}: {
  wall: Wall
  space: () => void
  inspect: (id: number) => void
  compare: (key?: string) => void
  pair?: Comparison
  alternatives: Variant[]
  keepOther: () => void
  clip: Clip
  player: Player
  line: Line
  change: (plan: Plan | Plan['style']) => void
  ground: (limb: Limb, to?: number) => void
  adjust?: Limb
  setAdjust: (k?: Limb) => void
  pin: (step?: number) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
}) {
  const list = useRef<HTMLDivElement>(null)
  const plan = line.plan!,
    step = p.step
  const pose = poseAt(clip, p.position),
    m = clip.moves[step - 1]
  const items = useMemo(
    () =>
      clip.frames.map((_, i) => ({
        ...describe(clip, i, line),
        warning: poseAt(clip, i).strained.length,
      })),
    [clip, line.ids],
  )
  const reminders = useMemo(() => replayCues(line), [line.beta, line.ids, line.plan])
  const tip = reminders.get(step)
  const personal = tip && <em class="saved-cue">{tip}</em>
  const current = m?.cue ? { ...items[step], hint: m.cue } : items[step]
  const contacts = clip.frames[step].contacts
  const previous = clip.frames[Math.max(0, step - 1)].contacts
  const contact = (id: number) => (id < 0 ? '地面' : '#' + (line.ids.indexOf(id) + 1))
  const shift = (delta: -1 | 1) => {
    const next = swapStep(plan, step, delta)
    change(next)
    p.go(step + delta)
  }
  const [expanded, expand] = useState(false)
  const card = useEntrance<HTMLDivElement>(step)
  const phase = phaseAt(clip, p.position)
  const retained = retainedContact(clip, p.position, p.playing)
  const target = wall.holds.find((a) => a.id === (retained?.id ?? m?.to ?? line.start))
  const macro = target && (
    <button
      class={retained ? 'macro retained' : 'macro'}
      aria-label={'查看岩点 ' + (line.ids.indexOf(target.id) + 1)}
      onClick={() => {
        showWall()
        inspect(target.id)
      }}
    >
      <HoldDetail hold={target} wall={wall} color={retained ? '#6ceaff' : tone(line)} />
      <span>
        {retained ? '留 ' : ''}
        {contact(target.id)}
      </span>
    </button>
  )
  const entry =
    step === 0 && !pose.strained.length && !personal ? (
      <Entry wall={wall} line={line} plan={plan} inspect={inspect} />
    ) : null
  const phases =
    step > 0 && m && previous[m.limb] !== m.to ? (
      <PhaseBar key={step} player={p} phase={phase} hand={m.limb < 2} />
    ) : null
  useLayoutEffect(() => {
    const box = list.current,
      item = box?.children[step] as HTMLElement
    if (!item || !box) return
    const scroll = () => {
      const y = item.offsetTop
      if (y < box.scrollTop || y + item.offsetHeight > box.scrollTop + box.clientHeight) {
        box.scrollTop = Math.max(0, y - Math.max(0, (box.clientHeight - item.offsetHeight) * 0.52))
      }
    }
    scroll()
    const observer = new ResizeObserver(scroll)
    observer.observe(box)
    return () => observer.disconnect()
  }, [step, adjust, plan])
  const edit = (k: Limb) => {
    showWall()
    p.go(step)
    setAdjust(k)
  }
  if (adjust != null)
    return (
      <div class="move-edit">
        <div class="subhead">
          <b>{step ? '修改第 ' + step + ' 步' : '调整起步姿势'}</b>
          <button class="text" onClick={() => setAdjust()}>
            <Check />
            完成
          </button>
        </div>
        <div class="limbs">
          {limbs.map((s, i) => (
            <button key={i} class={i === adjust ? 'on' : ''} onClick={() => edit(i as Limb)}>
              {s}
            </button>
          ))}
        </div>
        <div class="contacts">
          {contacts.map((id, i) => (
            <span key={i}>
              {limbs[i]}{' '}
              <b class={id !== previous[i] ? 'on' : ''}>
                {id !== previous[i] ? contact(previous[i]) + ' → ' : ''}
                {contact(id)}
              </b>
            </span>
          ))}
        </div>
        <p>拖动手脚，或点编号为{limbs[adjust]}换点。拖绿点可以移髋。更换另一个支点会自动加一步。</p>
        {!!pose.strained.length && (
          <div class="warning">
            {pose.strained.map((i) => limbs[i]).join('、')}距离过远，可换点或调墙高。
          </div>
        )}
        <div class="row wrap">
          {adjust > 1 && (
            <button class="text" onClick={() => ground(adjust, adjust === 2 ? -1 : -2)}>
              脚落地
            </button>
          )}
          {!!(step ? m?.aim : plan.initialAim) && (
            <button class="text" onClick={() => change(biasPose(plan, step))}>
              恢复自动髋位
            </button>
          )}
        </div>
        {m && (
          <label class="tempo">
            动作时长{' '}
            <input
              type="range"
              min=".5"
              max="3"
              step=".1"
              value={m.duration}
              onChange={(e) => {
                change(editMove(plan, step - 1, { ...m, duration: +e.currentTarget.value }))
              }}
            />
            {m.duration.toFixed(1)} s
          </label>
        )}
        <div class="row wrap">
          <button
            class="soft"
            onClick={() => {
              change(insertPause(plan, step, adjust))
              p.cue(step + 1)
            }}
          >
            插入一步
          </button>
          <button
            class="soft"
            disabled={!m || p.length < 2}
            onClick={() => {
              const moves = plan.moves.slice()
              moves.splice(step - 1, 1)
              change({ ...plan, moves, custom: true })
              p.go(step - 1)
            }}
          >
            删去这步
          </button>
          <IconButton title="动作前移" disabled={step < 2} onClick={() => shift(-1)}>
            <ArrowUp />
          </IconButton>
          <IconButton title="动作后移" disabled={!step || step === p.length} onClick={() => shift(1)}>
            <ArrowDown />
          </IconButton>
        </div>
        <div class="row">
          <IconButton title="撤销" onClick={undo} disabled={!canUndo}>
            <RotateCcw />
          </IconButton>
          <IconButton title="重做" onClick={redo} disabled={!canRedo}>
            <RotateCw />
          </IconButton>
          {m && (
            <input
              key={step}
              aria-label="这一步的提示"
              class="cue-input"
              maxLength={60}
              placeholder="给自己的动作提示…"
              value={m.cue ?? ''}
              onChange={(e) =>
                change(editMove(plan, step - 1, { ...m, cue: e.currentTarget.value.trim() }))
              }
            />
          )}
        </div>
      </div>
    )
  return (
    <>
      <div class="plan-tools">
        <div class="variant">
          <button
            class={plan.style === 'steady' && plan.lead == null ? 'on' : ''}
            onClick={() => change('steady')}
          >
            稳步
          </button>
          {plan.lead != null && <span class="lead-title">{plan.lead ? '右手先' : '左手先'}</span>}
          <button class={plan.style === 'reach' ? 'on' : ''} onClick={() => change('reach')}>
            大跨
          </button>
        </div>
        <button
          class="subtle more-plan"
          aria-label="方案说明"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <CircleHelp size={16} />
        </button>
        {!pair && (
          <button
            class="study-button"
            aria-label="3D 空间预演"
            title="打开可旋转的 3D 预演"
            onClick={space}
          >
            <Box />
            <b>3D</b>
          </button>
        )}
        <button
          class="compare-button"
          aria-pressed={!!pair}
          onClick={() => compare(pair ? undefined : 'auto')}
        >
          {pair ? <X /> : <GitCompareArrows />}
          {pair ? '结束对比' : '对比 Beta'}
        </button>
      </div>
      {expanded && (
        <div class="explain">
          稳步多用中间点，大跨尝试减少换点。点「移重心」看蓝圈里的保留点，在三个动作按钮上左右拖动可慢看这一步。预演按照片和身材估算，缺少墙角和抓握方向。橙色虚线表示跨度偏大，请核对实际支点。
        </div>
      )}
      {pair && (
        <CompareCard
          pair={pair}
          variants={alternatives}
          select={compare}
          base={clip}
          line={line}
          player={p}
          keep={keepOther}
        />
      )}
      <div class="moves scroller" ref={list}>
        {clip.frames.map((frame, i) => {
          const k = clip.moves[i - 1]?.limb,
            active = i === step,
            { title, hint } = active ? current : items[i]
          const Icon = i === 0 ? Flag : k < 2 ? Hand : Footprints
          const warning = active ? pose.strained.length : items[i].warning
          return (
            <div class={'move' + (active ? ' selected' : '')} key={i}>
              <button
                class="move-summary"
                onClick={() => {
                  showWall()
                  p.go(i)
                }}
              >
                <span class="idx">{pad(i)}</span>
                <span class={'limb-icon ' + (k % 2 === 0 ? 'left' : '')}>
                  <Icon size={17} />
                </span>
                <strong>{title}</strong>
                {line.pinned === i && <Pin size={14} />}
                {!!warning && <TriangleAlert size={15} class="warn" />}
                <span class="target">
                  {i > 0 ? (
                    <>
                      {contact(clip.frames[i - 1].contacts[k])}
                      <MoveRight />
                      {contact(frame.contacts[k])}
                    </>
                  ) : (
                    'START'
                  )}
                </span>
              </button>
              {active && (
                <div class="move-body">
                  <div class="cue-content">
                    {entry ?? (
                      <>
                        {macro}
                        <div>
                          <p>
                            {personal}
                            {hint}
                          </p>
                          {phases}
                        </div>
                      </>
                    )}
                  </div>
                  {!!warning && <div class="warning">跨度偏大，建议核对支点或墙高。</div>}
                  <div class="move-actions">
                    <button onClick={() => edit(m?.limb ?? 0)}>
                      <PenLine />
                      调动作
                    </button>
                    <button
                      class={line.pinned === i ? 'on' : ''}
                      onClick={() => pin(line.pinned === i ? undefined : i)}
                    >
                      <Pin />
                      {line.pinned === i ? '已钉住' : '钉住'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {!pair && (
        <div class="mobile-cue" ref={card}>
          {entry ?? (
            <>
              {macro}
              <div class="cue-copy">
                <b>{current.title}</b>
                <p>
                  {!pose.strained.length && personal}
                  {pose.strained.length ? '跨度偏大，请核对支点或墙高。' : current.hint}
                </p>
                {phases}
              </div>
            </>
          )}
          <div class="quick-tools">
            <IconButton title="调动作" onClick={() => edit(m?.limb ?? 0)}>
              <PenLine />
            </IconButton>
            <IconButton
              title={line.pinned === step ? '取消钉住' : '钉住这一步'}
              active={line.pinned === step}
              onClick={() => pin(line.pinned === step ? undefined : step)}
            >
              <Pin />
            </IconButton>
          </div>
        </div>
      )}
    </>
  )
}
