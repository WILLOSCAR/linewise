import { useState, useMemo, useRef, useLayoutEffect } from 'preact/hooks'
import { shelf } from './log.ts'
import type { ShelfFilter } from './log.ts'
import { lastStep } from './preferences.ts'
import { traceOrder } from './read.ts'
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Star,
  Play,
  ChevronRight,
  Download,
  Flag,
  Plus,
  Trash2,
  Upload,
} from 'lucide-preact'
import { active, colors, selected } from './model.ts'
import type { Line, Wall } from './model.ts'
import { tone } from './draw.ts'
import { download } from './store.ts'
import { IconButton } from './controls.tsx'

function Thumbnail({ wall, line }: { wall: Wall; line: Line }) {
  const color = tone(line)
  const holds = selected(wall, line)
  const width = Math.max(2, Math.min(wall.width, wall.height) * 0.007)
  const track = traceOrder(line)
    .map((id) => holds.find((h) => h.id === id))
    .filter(Boolean)
  return (
    <svg
      class="thumbnail"
      viewBox={'0 0 ' + wall.width + ' ' + wall.height}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <image href={wall.image} width={wall.width} height={wall.height} />
      <rect width={wall.width} height={wall.height} fill="#09102050" />
      <polyline
        fill="none"
        stroke={color}
        stroke-width={width * 0.86}
        stroke-dasharray={width * 2 + ' ' + width}
        stroke-linecap="round"
        stroke-linejoin="round"
        points={track.map((p) => p!.x + ',' + p!.y).join(' ')}
      />
      <g fill={color} fill-opacity=".38" stroke={color} stroke-width={width} stroke-linejoin="round">
        {holds.map((p) =>
          p.poly.length ? (
            <polygon key={p.id} points={p.poly.map((q) => q.x + ',' + q.y).join(' ')} />
          ) : (
            <circle key={p.id} cx={p.x} cy={p.y} r={p.radius} />
          ),
        )}
      </g>
    </svg>
  )
}

export type LibraryPosition = { filter: ShelfFilter; offset: number }
export function LibraryView({
  position,
  walls,
  back,
  open,
  add,
  restore,
  star,
  remove,
}: {
  position: LibraryPosition
  walls: Wall[]
  back: () => void
  open: (w: Wall, hero: HTMLElement | null) => void
  add: () => void
  star: (w: Wall, l: Line) => void
  restore: () => void
  remove: (w: Wall) => void
}) {
  const [filter, setFilter] = useState<ShelfFilter>(position.filter)
  const root = useRef<HTMLDivElement>(null)
  const choose = (next: ShelfFilter) => {
    position.filter = next
    position.offset = 0
    root.current!.scrollTop = 0
    setFilter(next)
  }
  useLayoutEffect(() => {
    const el = root.current!
    el.scrollTop = position.offset
    return () => {
      position.offset = el.scrollTop
    }
  }, [])
  const groups = useMemo(() => shelf(walls, filter), [walls, filter])
  const titles = { all: '全部', project: '在攻', sent: '已完攀', star: '收藏' }
  return (
    <div
      ref={root}
      role="main"
      aria-label="线路库"
      class="library scroller"
      onScroll={(e) => (position.offset = e.currentTarget.scrollTop)}
    >
      <div class="lib-header">
        <div>
          <small>LOCAL COLLECTION</small>
          <h1>线路库</h1>
        </div>
        <div class="row">
          <IconButton title="导入记录" onClick={restore}>
            <Upload />
          </IconButton>
          <button class="soft" onClick={back}>
            <ArrowLeft />
            回到读线
          </button>
        </div>
      </div>
      {!!walls.length && (
        <div class="shelf-filters">
          {(Object.keys(titles) as ShelfFilter[]).map((key) => (
            <button key={key} aria-pressed={filter === key} onClick={() => choose(key)}>
              {key === 'star' && <Star size={14} />}
              {titles[key]}
            </button>
          ))}
          <small>{groups.length} 面岩墙</small>
        </div>
      )}
      {!walls.length ? (
        <div class="empty">
          <Bookmark size={36} />
          <h2>还没有保存的岩墙</h2>
          <p>新拍的岩墙识别后可自动保存，示例需要手动保存。</p>
          <button class="primary" onClick={add}>
            <Plus />
            添加岩墙
          </button>
          <button class="text" onClick={restore}>
            从备份恢复
          </button>
        </div>
      ) : !groups.length ? (
        <div class="empty">
          {filter === 'star' ? <Star /> : <Flag />}
          <h2>
            {filter === 'star'
              ? '还没有收藏的线路'
              : filter === 'sent'
                ? '还没有完攀记录'
                : '还没有在攻的线路'}
          </h2>
          <p>
            {filter === 'star'
              ? '点星标，就能在这里快速找到它。'
              : filter === 'project'
                ? '记下尝试后，未完攀的线会出现在这里。'
                : '完成后，点「这次完攀」留下一笔。'}
          </p>
          <button class="soft" onClick={() => choose('all')}>
            查看全部岩墙
          </button>
        </div>
      ) : (
        <div class="shelf">
          {groups.map(({ wall: w, line, other }, index) => {
            const entries = active(line),
              done = entries.some((a) => a.outcome === 'sent')
            const openWall = { ...w, current: line.id }
            const resume = line.pinned ?? lastStep(openWall)
            return (
              <article key={w.id} style={{ '--order': Math.min(index, 5) }}>
                <button
                  class="tile"
                  onClick={(event) => open(openWall, event.currentTarget.querySelector('.card-hero'))}
                >
                  <span class="card-hero">
                    <Thumbnail wall={w} line={line} />
                    <span class="card-code">
                      <b>{line.grade || line.ids.length + ''}</b>
                      {line.grade ? '' : ' 个岩点'}
                    </span>
                    <span class="card-state">
                      {done ? (
                        <>
                          <Flag size={14} />
                          已完攀
                        </>
                      ) : entries.length ? (
                        '在攻'
                      ) : (
                        '未记录'
                      )}
                    </span>
                    {line.plan && (
                      <span class="resume">
                        <Play size={13} fill="currentColor" />
                        {resume ? '第 ' + resume + ' 步' : '预演'}
                      </span>
                    )}
                  </span>
                  <div>
                    <strong>
                      <i style={{ background: colors[line.color] }} />
                      {line.title}
                    </strong>
                    <ArrowUpRight size={18} />
                  </div>
                  <small>
                    {line.grade && line.grade + ' · '}
                    {entries.length} 次尝试 · {w.lines.length} 条线路 ·{' '}
                    {new Date(w.updated).toLocaleDateString('zh-CN')}
                  </small>
                  <p>
                    {line.beta ||
                      (line.pinned != null ? '回看第 ' + line.pinned + ' 步' : '还没有 Beta 笔记')}
                  </p>
                </button>
                <button
                  class="favorite"
                  title={line.favorite ? '取消收藏' : '收藏这条线路'}
                  aria-label={line.favorite ? '取消收藏' : '收藏这条线路'}
                  aria-pressed={!!line.favorite}
                  onClick={() => star(w, line)}
                >
                  <Star fill={line.favorite ? 'currentColor' : 'none'} size={18} />
                </button>
                {other.map((l) => (
                  <button
                    key={l.id}
                    class="other-route"
                    onClick={(event) =>
                      open(
                        { ...w, current: l.id },
                        event.currentTarget.closest('article')?.querySelector('.card-hero') ?? null,
                      )
                    }
                  >
                    <i style={{ background: colors[l.color] }} />
                    <span>{l.title}</span>
                    {l.favorite && <Star size={14} fill="currentColor" class="on" />}
                    {active(l).some((a) => a.outcome === 'sent') && <Flag size={14} class="on" />}
                    <small>{active(l).length} 次</small>
                    <ChevronRight size={14} />
                  </button>
                ))}
                <div class="row">
                  <button class="text" onClick={() => download(w)}>
                    <Download />
                    导出
                  </button>
                  <IconButton title="删除岩墙" onClick={() => remove(w)}>
                    <Trash2 />
                  </IconButton>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
