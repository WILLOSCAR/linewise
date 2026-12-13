import { useEffect, useState } from 'preact/hooks'
import {
  Sparkles,
  Check,
  Flag,
  History,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
  CirclePlay,
} from 'lucide-preact'
import { selected, active, uid } from './model.ts'
import type { Wall, Line, Attempt } from './model.ts'
import { addCue, cueLabel, quickNotes, replayCues } from './log.ts'
import { IconButton } from './controls.tsx'
import { current, revise, fillLine } from './editor.ts'

export function Editor({
  wall,
  suggestions,
  focusing,
  focus,
  select,
  edit,
  undo,
  redo,
  canUndo,
  canRedo,
  finish,
  empty,
}: {
  wall: Wall
  suggestions: number
  focusing: boolean
  focus?: number
  select: (id?: number) => void
  edit: (w: Wall) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  finish: () => void
  empty: () => void
}) {
  const line = current(wall)
  const item = selected(wall, line).find((p) => p.id === focus)
  return (
    <div class="editor scroller">
      <div class="subhead">
        <b>岩点校正</b>
        <div class="row">
          <IconButton title="撤销" onClick={undo} disabled={!canUndo}>
            <RotateCcw />
          </IconButton>
          <IconButton title="重做" onClick={redo} disabled={!canRedo}>
            <RotateCw />
          </IconButton>
        </div>
      </div>
      <p>
        {!line.ids.length && wall.holds.some((p) => p.source === 'model')
          ? '先点起点和顶点，查看同线建议。长按放大，滑动对准后松手补点。'
          : wall.resolution
            ? '轻点加岩点，拖动修正。漏点可长按放大，滑动对准后松手。'
            : '点空白补点，选中后可拖动位置，或更改角色。'}
      </p>
      {suggestions > 0 && (
        <button class="text guided" onClick={() => edit(fillLine(wall))}>
          <Sparkles />
          加入虚线标出的 {suggestions} 个岩点
        </button>
      )}
      <div class="hold-grid">
        {line.ids.map((id, i) => (
          <button key={id} class={id === focus ? 'on' : ''} onClick={() => select(id)}>
            {line.start === id || line.match === id ? '起' : line.top === id ? '顶' : ''}
            {i + 1}
          </button>
        ))}
      </div>
      {item && (
        <div class="hold-panel">
          <div class="subhead">
            <b>#{line.ids.indexOf(item.id) + 1} 岩点</b>
            <small>
              {focusing
                ? '正在描边'
                : item.source === 'region'
                  ? '局部识别'
                  : item.source === 'user'
                    ? '手动修正'
                    : item.source === 'volume'
                      ? '造型候选'
                      : '模型候选'}{' '}
              · {item.color}色
            </small>
          </div>
          <div class="row wrap">
            <button
              class={'soft ' + (item.id === line.start ? 'on' : '')}
              onClick={() => edit(revise(wall, 'start', item.id))}
            >
              起点
            </button>
            <button
              class={'soft ' + (item.id === line.match ? 'on' : '')}
              disabled={item.id === line.start || item.id === line.top}
              onClick={() => edit(revise(wall, 'second', item.id))}
            >
              双起点
            </button>
            <button
              class={'soft ' + (item.id === line.top ? 'on' : '')}
              onClick={() => edit(revise(wall, 'top', item.id))}
            >
              顶点
            </button>
            <IconButton
              title="从线路移除"
              extra="danger"
              onClick={() => {
                edit(revise(wall, 'remove', item.id))
                select(undefined)
              }}
            >
              <Trash2 />
            </IconButton>
          </div>
        </div>
      )}
      <div class="row wrap">
        {(line.ids.length > 0 || !!line.original?.ids.length) && (
          <button class="soft" onClick={empty}>
            <Plus />
            自选线路
          </button>
        )}
        {line.plan && (
          <button class="primary" onClick={finish}>
            <Check />
            完成编辑
          </button>
        )}
      </div>
      {line.original && line.edited && line.original.ids.length > 0 && (
        <button
          class="subtle reset"
          onClick={() => {
            const lines = wall.lines.map((l) =>
              l.id === line.id
                ? {
                    ...l,
                    ...l.original,
                    edited: false,
                    endpointsSet: false,
                    match: undefined,
                    plan: undefined,
                    pinned: undefined,
                  }
                : l,
            )
            select(undefined)
            edit({ ...wall, lines })
          }}
        >
          恢复模型建议
        </button>
      )}
      {line.ids.length < 2 && <p>至少选两个岩点才能生成预演。</p>}
      {line.ids.length >= 2 && (
        <p class="footnote">起点和顶点根据位置与大小推测，请对照馆内标记。改线后将重新计算动作。</p>
      )}
    </div>
  )
}
export function addAttempt(line: Line): Attempt[] {
  return [...line.attempts, { id: uid(), time: Date.now(), outcome: 'unresolved' }]
}
export function Journal({
  line,
  step,
  update,
  record,
  openStep,
}: {
  line: Line
  step: number
  update: (patch: Partial<Line>) => void
  record: () => void
  openStep: (i: number) => void
}) {
  const [note, setNote] = useState(line.beta)
  useEffect(() => {
    if (note === line.beta) return
    const flush = () => update({ beta: note })
    const timer = setTimeout(flush, 450)
    window.addEventListener('pagehide', flush)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', flush)
    }
  }, [note, line.beta])
  const links = replayCues(line, note)
  const entries = active(line)
  const setResult = (id: string, patch: Partial<Attempt>) =>
    update({ attempts: line.attempts.map((a) => (a.id === id ? { ...a, ...patch } : a)) })
  return (
    <div class="journal scroller">
      <div class="subhead">
        <b>下次试试</b>
        {line.pinned != null && (
          <button class="text" onClick={() => openStep(line.pinned!)}>
            回看第 {line.pinned} 步
          </button>
        )}
      </div>
      <div class="cue-prompt">
        <span>{cueLabel(line, step) || '快捷记录'}</span>
        {quickNotes.map((action) => {
          const next = addCue(note, line, step, action)
          return (
            <button
              key={action}
              disabled={next === note}
              onClick={() => {
                setNote(next)
                update({ beta: next })
              }}
            >
              <Plus size={13} />
              {action}
            </button>
          )
        })}
      </div>
      <textarea
        aria-label="我的 Beta"
        placeholder="记下脚序、发力时机，或下次想试的解法…"
        rows={3}
        maxLength={1500}
        value={note}
        onInput={(e) => setNote(e.currentTarget.value)}
        onBlur={() => {
          if (line.beta !== note) update({ beta: note })
        }}
      />
      <div class="row between">
        <small>
          {entries.length} 次尝试 · {entries.filter((a) => a.outcome === 'sent').length} 次完攀
        </small>
        <button class="soft" onClick={() => update({ beta: note })}>
          <Check />
          保存 Beta
        </button>
      </div>
      {links.size > 0 && (
        <div class="note-links" role="group" aria-label="从提示回看动作">
          {[...links].map(([index, label]) => {
            const where = index ? '第 ' + index + ' 步' : '起步'
            return (
              <button
                key={index}
                aria-label={'回看' + where + '，' + label}
                onClick={() => openStep(index)}
              >
                <CirclePlay size={15} />
                <b>{where}</b>
                <span>{label}</span>
              </button>
            )
          })}
        </div>
      )}
      <div class="subhead recent-attempts">
        <b>
          <History />
          尝试记录
        </b>
        <button class="text" onClick={record}>
          <Plus />
          记一次
        </button>
      </div>
      {!entries.length && <p>尝试后点「记一次」，结果可以稍后补。</p>}
      {entries
        .slice()
        .reverse()
        .map((a, i) => (
          <div class="attempt" key={a.id}>
            <div class="row between">
              <strong>第 {entries.length - i} 次</strong>
              <small>
                {new Date(a.time).toLocaleString('zh-CN', {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </small>
              <IconButton title="撤销这次尝试" onClick={() => setResult(a.id, { retracted: true })}>
                <RotateCcw />
              </IconButton>
            </div>
            <div class="outcomes">
              {(['unresolved', 'not_sent', 'sent'] as const).map((outcome, k) => (
                <button
                  key={outcome}
                  onClick={() => setResult(a.id, { outcome })}
                  class={a.outcome === outcome ? 'on' : ''}
                >
                  {k === 2 && <Flag size={14} />}
                  {['待确认', '未完成', '已完攀'][k]}
                </button>
              ))}
            </div>
          </div>
        ))}
    </div>
  )
}
