import { computePosition, flip, shift, offset } from '@floating-ui/dom'
import { useLayoutEffect } from 'preact/hooks'
import { Plus, PenLine, X, ArrowUpRight, Trash2 } from 'lucide-preact'
import { HoldDetail } from './illustrations.tsx'
import { IconButton } from './controls.tsx'
import type { Hold, Wall, XY, Line } from './model.ts'
import { limbs, colors } from './model.ts'
import { arrivals } from './read.ts'
import { seekArrival } from './aim.ts'
import { tone } from './draw.ts'
import type { Clip } from './motion.ts'
import { MoveDetail } from './MoveDetail.tsx'
import { useEntrance } from './effects.ts'

export type InspectCommand = 'start' | 'top' | 'remove' | 'add' | 'correct'
export function Inspector({
  point,
  size,
  hold: h,
  clip,
  image,
  position,
  wall,
  line,
  close,
  seek,
  act,
  pick,
}: {
  point: XY
  size: string
  hold: Hold
  clip?: Clip
  image: HTMLImageElement
  position: number
  wall: Wall
  line: Line
  close: () => void
  seek: (step: number) => void
  act: (command: InspectCommand) => void
  pick: (id: string) => void
}) {
  const panel = useEntrance<HTMLDivElement>(h.id, 'peek')
  const index = line.ids.indexOf(h.id)
  const entries = index >= 0 && line.plan ? arrivals(line.plan, h.id) : []
  const step = clip && line.plan && index >= 0 ? seekArrival(line.plan, h.id, position)?.step : undefined
  const others = wall.lines.filter((l) => l.id !== line.id && l.ids.includes(h.id))
  const role =
    h.id === line.start
      ? '起点'
      : h.id === line.match
        ? '双起点'
        : h.id === line.top
          ? '顶点'
          : index >= 0
            ? '途经点'
            : '未加入'
  useLayoutEffect(() => {
    const element = panel.current
    if (!element) return
    const bounds = element.parentElement!
    let active = true
    const anchor = {
      contextElement: bounds,
      getBoundingClientRect: () => {
        const r = bounds.getBoundingClientRect()
        return new DOMRect(r.left + point.x - 14, r.top + point.y - 14, 28, 28)
      },
    }
    // Leave the trigger and its halo visible. The card is side by side
    // only when both the film and controls fit beside the selected hold.
    const room = Math.floor(Math.max(point.x, bounds.clientWidth - point.x)) - 32
    const landscape = bounds.clientHeight < 355 && room >= 328
    const width = Math.max(138, Math.min(landscape ? 388 : 232, room))
    element.style.width = width + 'px'
    element.classList.toggle('snug', width < 209)
    element.classList.toggle('mini', width < 178)
    element.classList.toggle('side-by-side', landscape)
    const fit = { boundary: bounds, padding: 8 }
    void computePosition(anchor, element, {
      placement: point.x < bounds.clientWidth * 0.5 ? 'right' : 'left',
      middleware: [
        offset(8),
        flip({
          ...fit,
          fallbackAxisSideDirection: point.y < bounds.clientHeight * 0.5 ? 'end' : 'start',
        }),
        shift({ ...fit, crossAxis: true }),
      ],
    }).then(({ x, y }) => {
      if (active) {
        element.style.left = x + 'px'
        element.style.top = y + 'px'
        element.style.visibility = 'visible'
      }
    })
    return () => {
      active = false
    }
  }, [point.x, point.y, h.id, line.id, step, size])
  return (
    <div
      class={'grip-card glass' + (step ? ' has-film' : '')}
      role="region"
      aria-label="岩点详情"
      ref={panel}
    >
      <div class="row">
        <HoldDetail hold={h} wall={wall} color={colors[h.color]} />
        <div class="grip-info">
          <b>
            {index >= 0 ? '#' + (index + 1) + ' · ' : ''}
            {role}
          </b>
          <small>
            {h.color}色{h.source === 'volume' ? '造型' : '岩点'} ·{' '}
            {h.source === 'region'
              ? '局部识别'
              : h.source === 'user'
                ? '已校正'
                : h.marked
                  ? h.marked + '色标记'
                  : '模型建议'}
          </small>
        </div>
        <IconButton title="关闭岩点详情" onClick={close}>
          <X />
        </IconButton>
      </div>
      {!!step && clip && (
        <MoveDetail key={step} step={step} hold={h} clip={clip} image={image} tint={tone(line)} />
      )}
      {index >= 0 ? (
        <div class="arrivals">
          {entries.length ? (
            entries.map(({ step, limb }) => (
              <button key={step + '-' + limb} onClick={() => seek(step)}>
                {step ? '第 ' + step + ' 步' : '起步'} · {limbs[limb]}
                <ArrowUpRight />
              </button>
            ))
          ) : (
            <p>当前方案暂未用到这个点</p>
          )}
        </div>
      ) : null}
      {others.length > 0 && (
        <div class="siblings">
          {others.map((l) => (
            <button key={l.id} onClick={() => pick(l.id)}>
              <i style={{ background: colors[l.color] }} />
              切换到 {l.title}
              <ArrowUpRight />
            </button>
          ))}
        </div>
      )}
      {index >= 0 ? (
        <div class="grip-actions">
          <button disabled={h.id === line.start} onClick={() => act('start')}>
            设起点
          </button>
          <button disabled={h.id === line.top} onClick={() => act('top')}>
            设顶点
          </button>
          <IconButton title="编辑这个点" onClick={() => act('correct')}>
            <PenLine />
          </IconButton>
          <IconButton title="移出当前线路" extra="danger" onClick={() => act('remove')}>
            <Trash2 />
          </IconButton>
        </div>
      ) : (
        <button class="text full" onClick={() => act('add')}>
          <Plus />
          加入当前线路
        </button>
      )}
    </div>
  )
}
