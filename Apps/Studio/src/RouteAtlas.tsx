import { Check, CheckCircle2, ChevronRight, Plus, Star } from 'lucide-preact'
import { useMemo, useState } from 'preact/hooks'
import { active, byID, colors } from './model.ts'
import type { Wall, Color, Line } from './model.ts'
import { nearest, tone } from './draw.ts'
import { routesByColor } from './log.ts'
import { Modal } from './controls.tsx'
import { current } from './editor.ts'

// A single wall photograph and a vector layer in photo coordinates. The list
// and the map share the same routes, including the user's own variants.
export function RouteAtlas({
  wall,
  initial,
  pick,
  blank,
  close,
}: {
  wall: Wall
  initial?: Color
  pick: (id: string) => void
  blank: () => void
  close: () => void
}) {
  const [filter, setFilter] = useState(initial)
  const [preview, focus] = useState<string>()
  const index = useMemo(() => byID(wall), [wall.holds])
  const lines = wall.lines.filter((l) => !filter || l.color === filter)
  const selected =
    lines.find((l) => l.id === preview) ?? lines.find((l) => l.id === wall.current) ?? lines[0]
  const palette = routesByColor(wall, 11)
  const size = Math.min(wall.width, wall.height) / 140
  const group = (l: Line) => {
    const color = tone(l),
      highlight = l === selected
    return (
      <g
        key={l.id}
        data-route={l.id}
        data-current={l === current(wall) ? 'yes' : 'no'}
        class={'atlas-path' + (highlight ? ' highlighted' : '')}
        fill={color}
        stroke={color}
        stroke-width={size * (highlight ? 1.55 : 0.85)}
        stroke-linejoin="round"
        fill-opacity={highlight ? 0.53 : 0.29}
      >
        {l.ids.map((id) => {
          const h = index.get(id)!
          return h.poly.length ? (
            <polygon key={id} points={h.poly.map((p) => p.x + ',' + p.y).join(' ')} />
          ) : (
            <circle key={id} cx={h.x} cy={h.y} r={h.radius} />
          )
        })}
        {highlight &&
          [l.start, l.top].map((id, i) => {
            const h = index.get(id)
            if (!h) return null
            return (
              <g key={i} transform={'translate(' + h.x + ' ' + h.y + ') scale(' + size + ')'}>
                <circle r={6} fill="#10171a" stroke-width="1" fill-opacity="1" />
                <text
                  text-anchor="middle"
                  font-family="Arial"
                  y={2.6}
                  font-weight="bold"
                  font-size="7.8"
                  fill-opacity="1"
                  stroke="none"
                >
                  {i ? 'T' : 'S'}
                </text>
              </g>
            )
          })}
      </g>
    )
  }
  function at(event: MouseEvent) {
    // A crescent can extend beyond its centroid's hit radius. Prefer exact
    // painted geometry, expanding the hit area only for gaps around a hold.
    const painted = (event.target as Element).closest('[data-route]')?.getAttribute('data-route')
    if (painted) return lines.find((l) => l.id === painted)
    const svg = event.currentTarget as SVGSVGElement
    const transform = svg.getScreenCTM()
    if (!transform) return
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse())
    const ids = new Set(lines.flatMap((l) => l.ids))
    const h = nearest(
      wall.holds.filter((h) => ids.has(h.id)),
      p,
      { x: 0, y: 0, scale: transform.a },
    )
    return h && lines.find((l) => l.ids.includes(h.id))
  }
  function filterTo(color?: Color) {
    setFilter(color)
    focus(undefined)
  }
  return (
    <Modal title="切换线路" close={close} extra="atlas">
      <div class="atlas-map">
        <svg
          viewBox={'0 0 ' + wall.width + ' ' + wall.height}
          aria-label="点击岩点切换线路"
          role="img"
          onClick={(event) => {
            const line = at(event)
            if (line) pick(line.id)
          }}
          onPointerMove={(event) => {
            if (event.pointerType === 'mouse') focus(at(event)?.id)
          }}
          onPointerLeave={() => focus(undefined)}
        >
          <image href={wall.image} width={wall.width} height={wall.height} />
          <rect width={wall.width} height={wall.height} fill="#05090dd0" />
          {lines.filter((l) => l !== selected).map(group)}
          {selected && group(selected)}
        </svg>
        {selected && (
          <div class="atlas-key">
            <i style={{ background: colors[selected.color] }} />
            {selected.title}
          </div>
        )}
      </div>
      <div class="atlas-summary">
        <b>{wall.lines.length} 条线路</b>
        <small>
          {wall.holds.filter((h) => h.source === 'model').length} 个模型岩点 ·{' '}
          {wall.holds.filter((h) => h.source === 'volume').length} 个造型候选
        </small>
      </div>
      {palette.length > 1 && (
        <div class="atlas-filter" role="group" aria-label="按颜色筛选">
          <button aria-pressed={filter == null} onClick={() => filterTo()}>
            全部
          </button>
          {palette.map(({ line, count }) => (
            <button
              key={line.color}
              aria-pressed={line.color === filter}
              aria-label={line.color + '色 ' + count + ' 条'}
              onClick={() => filterTo(filter === line.color ? undefined : line.color)}
            >
              <i style={{ background: colors[line.color] }} />
              {count > 1 && <span>{count}</span>}
            </button>
          ))}
        </div>
      )}
      <div class="line-list atlas-lines scroller" onMouseLeave={() => focus(undefined)}>
        {lines.map((l) => {
          const sessions = active(l)
          return (
            <button
              key={l.id}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse') focus(l.id)
              }}
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) focus(l.id)
              }}
              onClick={() => pick(l.id)}
              class={l === selected ? 'peek' : ''}
              aria-current={l === current(wall) ? 'true' : undefined}
            >
              <i style={{ background: colors[l.color] }} />
              <span>{l.title}</span>
              {l.favorite && <Star class="on" size={14} fill="currentColor" />}
              {sessions.some((a) => a.outcome === 'sent') && <CheckCircle2 class="on" size={15} />}
              <small>
                {l.grade && l.grade + ' · '}
                {l.ids.length} 个点
              </small>
              {sessions.length > 0 && <small>{sessions.length} 次</small>}
              {l.id === wall.current ? <Check class="on" /> : <ChevronRight size={15} />}
            </button>
          )
        })}
      </div>
      <p>点图中的岩点选线。S 为起点，T 为顶点，请对照馆内标识核对。</p>
      <button class="soft full" onClick={blank}>
        <Plus />
        手动选一条线
      </button>
    </Modal>
  )
}
