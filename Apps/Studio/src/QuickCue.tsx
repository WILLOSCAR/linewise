import { useRef, useState, useLayoutEffect } from 'preact/hooks'
import { Footprints, RotateCw, ArrowLeftRight, Repeat2, Check, NotebookPen } from 'lucide-preact'
import type { Line } from './model.ts'
import { clamp } from './model.ts'
import { quickNotes, addCue, cueLabel } from './log.ts'
import { usePopover } from './navigation.ts'
import { useEntrance } from './effects.ts'

const glyphs = [Footprints, RotateCw, ArrowLeftRight, Repeat2]
type Gesture = { id: number; x: number; y: number; timer: number; active: boolean }
type Anchor = { x: number; y: number; w: number; below: boolean; step: number; key: string }

// Tap always opens the whole journal. A deliberate hold (or a pull toward
// the menu) lets a climber leave a step cue in one uninterrupted motion.
export function useQuickCue(
  line: Line | undefined,
  step: number,
  enabled: boolean,
  pause: () => void,
  commit: (n: number, tag: string) => void,
) {
  const source = useRef<HTMLButtonElement>(null)
  const press = useRef<Gesture>()
  const block = useRef(false)
  const [anchor, position] = useState<Anchor>()
  const [hot, aim] = useState(-1)
  const rail = useEntrance<HTMLDivElement>(anchor, 'peek')
  const stop = () => {
    clearTimeout(press.current?.timer)
    press.current = undefined
    aim(-1)
  }
  const cancel = () => {
    stop()
    position(undefined)
  }
  const open = !!anchor && !!line && anchor.key === line.id && enabled
  usePopover(open, 55, '.cue-trigger,.cue-rail', cancel)
  useLayoutEffect(() => {
    const interrupt = () => {
      if (press.current || anchor) cancel()
    }
    const second = (event: PointerEvent) => {
      if (press.current && event.pointerId !== press.current.id) cancel()
    }
    window.addEventListener('resize', interrupt)
    window.addEventListener('blur', interrupt)
    window.addEventListener('pointerdown', second, true)
    document.addEventListener('visibilitychange', interrupt)
    return () => {
      window.removeEventListener('resize', interrupt)
      window.removeEventListener('blur', interrupt)
      window.removeEventListener('pointerdown', second, true)
      document.removeEventListener('visibilitychange', interrupt)
    }
  }, [!!anchor])
  useLayoutEffect(() => {
    cancel()
    return () => clearTimeout(press.current?.timer)
  }, [line?.id, enabled])
  const reveal = (keyboard = false) => {
    if (!source.current || !line || !enabled) return
    const r = source.current.getBoundingClientRect()
    const w = Math.min(innerWidth - 24, 322)
    const below = r.top < 144
    position({
      w,
      x: clamp(r.x + r.width / 2 - w / 2, 12, innerWidth - w - 12),
      y: below ? r.bottom + 7 : r.top - 7,
      below,
      step,
      key: line.id,
    })
    pause()
    if (press.current) press.current.active = true
    block.current = true
    if (keyboard)
      requestAnimationFrame(() =>
        rail.current
          ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
          ?.focus({ preventScroll: true }),
      )
  }
  const start = (e: PointerEvent) => {
    block.current = false
    if (e.button !== 0 || !e.isPrimary || !enabled || open) return
    const gesture: Gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false, timer: 0 }
    press.current = gesture
    source.current?.setPointerCapture(e.pointerId)
    // Freeze which move gets the note at the first touch.
    pause()
    gesture.timer = window.setTimeout(() => {
      if (press.current === gesture) reveal()
    }, 340)
  }
  const target = (event: PointerEvent) => {
    const hit = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLButtonElement>('.cue-rail button')
    return hit && !hit.disabled ? Number(hit.dataset.index) : -1
  }
  const move = (e: PointerEvent) => {
    const g = press.current
    if (!g || g.id !== e.pointerId) return
    const distance = Math.hypot(g.x - e.clientX, g.y - e.clientY)
    if (!g.active && distance > 10) {
      clearTimeout(g.timer)
      if (g.y - e.clientY > 7) reveal()
      else {
        block.current = true
        stop()
        return
      }
    }
    if (g.active) aim(target(e))
  }
  const end = (e: PointerEvent) => {
    const g = press.current
    if (!g || e.pointerId !== g.id) return
    stop()
    if (!g.active) return
    const pick = target(e)
    if (pick >= 0 && anchor) commit(anchor.step, quickNotes[pick])
    // Releasing over the source opens an ordinary tappable menu. Dragging
    // out of the group cancels; it can never accidentally save a cue.
    if (pick >= 0 || Math.hypot(g.x - e.clientX, g.y - e.clientY) > 17) position(undefined)
  }
  const invoke = (e: MouseEvent, openJournal: () => void) => {
    if (block.current && e.detail !== 0) {
      block.current = false
      return
    }
    cancel()
    openJournal()
  }
  const trigger = {
    ref: source,
    'aria-expanded': open,
    'aria-description': '轻点打开笔记。长按或上滑，快捷记录当前动作。',
    title: '轻点打开笔记，长按滑选提示',
    onPointerDown: start,
    onPointerUp: end,
    onPointerMove: move,
    onPointerCancel: cancel,
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault()
      if (!open && !press.current) reveal(true)
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        reveal(true)
      }
    },
  }
  return {
    trigger,
    invoke,
    rail: open && (
      <div
        ref={rail}
        class={'cue-rail glass' + (anchor.below ? ' below' : '')}
        style={{ width: anchor.w, left: anchor.x, top: anchor.y }}
        role="region"
        aria-label="快捷记录这一步"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            cancel()
            source.current?.focus({ preventScroll: true })
          }
        }}
      >
        <div class="cue-head">
          <NotebookPen size={16} />
          <b>{cueLabel(line, anchor.step)}</b>
          <span aria-live="polite">{hot >= 0 ? '松开记录' : '滑选或轻点'}</span>
        </div>
        <div class="cue-options">
          {quickNotes.map((tag, i) => {
            const used = addCue(line.beta, line, anchor.step, tag) === line.beta
            const Symbol = used ? Check : glyphs[i]
            return (
              <button
                key={i}
                data-index={i}
                disabled={used}
                class={i === hot ? 'aiming' : ''}
                onClick={() => {
                  commit(anchor.step, tag)
                  cancel()
                  source.current?.focus({ preventScroll: true })
                }}
              >
                <Symbol size={19} />
                <span>{tag}</span>
              </button>
            )
          })}
        </div>
      </div>
    ),
  }
}
