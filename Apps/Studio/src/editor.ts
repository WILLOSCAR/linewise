import { uid, clamp, byID } from './model.ts'
import type { Hold, Line, Wall, XY } from './model.ts'
import { planFor } from './motion.ts'
import { makeLine } from './vision.ts'
import { contains } from './retouch.ts'

export function current(w: Wall) {
  return w.lines.find((l) => l.id === w.current)!
}
export function updateLine(wall: Wall, patch: Partial<Line>): Wall {
  return { ...wall, lines: wall.lines.map((l) => (l.id === wall.current ? { ...l, ...patch } : l)) }
}
export function prepare(wall: Wall): Wall {
  const line = current(wall)
  if (line.ids.length >= 2 && !line.plan && line.top !== line.start) {
    return updateLine(wall, { plan: planFor(wall, line, 'steady') })
  }
  return wall
}
function unusedDraft(line: Line) {
  return (
    !line.ids.length &&
    !line.original?.ids.length &&
    !line.edited &&
    !line.beta &&
    !line.grade &&
    !line.favorite &&
    !line.attempts.length &&
    /^自选线路( [0-9]+)?$/.test(line.title)
  )
}
export function newLine(wall: Wall) {
  // Reopening the picker should not create another empty card in the library.
  const draft = wall.lines.find(unusedDraft)
  if (draft) return draft.id === wall.current ? wall : { ...wall, current: draft.id }
  const names = new Set(wall.lines.map((l) => l.title))
  let title = '自选线路'
  for (let n = 2; names.has(title); n++) title = '自选线路 ' + n
  const extra = makeLine([], '黄', title)
  return { ...wall, current: extra.id, lines: [...wall.lines, extra] }
}
export function branch(wall: Wall) {
  const original = current(wall)
  const copy: Line = {
    ...original,
    id: uid(),
    title: original.title.slice(0, 122) + ' · 备选',
    favorite: false,
    attempts: [],
  }
  return { ...wall, current: copy.id, lines: [...wall.lines, copy] }
}
type Operation = 'add' | 'remove' | 'start' | 'top' | 'second' | 'move'
export function revise(w: Wall, op: Operation, id: number, at?: XY): Wall {
  const line = current(w)
  let { start, top, match } = line,
    ids = line.ids.slice(),
    holds = w.holds
  const firstGrip = op === 'add' && !at && unusedDraft(line) ? byID(w).get(id) : undefined
  if (op === 'add' || op === 'move') {
    if (at) {
      const old = op === 'move' ? byID(w).get(id) : undefined,
        x = clamp(at.x, 0, w.width),
        y = clamp(at.y, 0, w.height)
      const next: Hold = {
        id: (w.holds.at(-1)?.id ?? 0) + 1,
        source: 'user',
        x,
        y,
        score: 1,
        color: line.color,
        hue: old?.hue ?? 0,
        radius: old?.radius ?? Math.min(w.width, w.height) * 0.019,
        poly: old ? old.poly.map((p) => ({ x: p.x + x - old.x, y: p.y + y - old.y })) : [],
      }
      holds = [...holds, next]
      if (old) {
        ids = ids.map((key) => (key === id ? next.id : key))
        if (id === start) start = next.id
        if (id === top) top = next.id
        if (id === match) match = next.id
      }
      id = next.id
    }
    if (!ids.includes(id)) ids.push(id)
    const map = byID({ holds })
    ids.sort((a, b) => map.get(b)!.y - map.get(a)!.y)
  }
  // A hand-built line can be tapped in any order. Explicit start/top
  // choices take priority over the vertical fallback, including traverses.
  const endpointsSet = line.endpointsSet || op === 'start' || op === 'top'
  if (op === 'add' && !line.original?.ids.length && !endpointsSet) {
    start = ids[0]
    top = ids.at(-1)!
  }
  if (op === 'remove') ids = ids.filter((i) => i !== id)
  if (op === 'start') {
    if (id === top) top = start
    start = id
  }
  if (op === 'top') {
    if (id === start) start = top
    top = id
  }
  if (op === 'second') match = match === id ? undefined : id
  if (!ids.includes(start)) start = ids.find((i) => i !== top) ?? ids[0] ?? 0
  if (!ids.includes(top) || top === start)
    top =
      ids
        .slice()
        .reverse()
        .find((i) => i !== start) ?? start
  if (match === top || match === start || !ids.includes(match ?? -1)) match = undefined
  return prepare(
    updateLine(
      { ...w, holds },
      {
        start,
        top,
        match,
        ids,
        color: firstGrip?.source === 'model' ? firstGrip.color : line.color,
        endpointsSet,
        edited: true,
        plan: undefined,
        pinned: undefined,
      },
    ),
  )
}

// Geometry and choreography have undo/redo. A diary entry belongs to a
// human attempt and must never disappear when restoring an older pose.
export function restoreEdits(snapshot: Wall, live: Wall): Wall {
  const latest = new Map(live.lines.map((l) => [l.id, l]))
  const lines = snapshot.lines.map((l) => {
    const newer = latest.get(l.id)
    if (!newer) return l
    latest.delete(l.id)
    return { ...l, attempts: newer.attempts, beta: newer.beta, favorite: newer.favorite }
  })
  const retained = [...latest.values()].filter((l) => l.favorite || l.beta || l.attempts.length)
  if (!retained.length) return { ...snapshot, lines }
  const needed = new Set(retained.flatMap((l) => [...l.ids, ...(l.original?.ids ?? [])]))
  const ids = byID(snapshot)
  const extra = live.holds.filter((h) => needed.has(h.id) && !ids.has(h.id))
  return { ...snapshot, lines: lines.concat(retained), holds: snapshot.holds.concat(extra) }
}

// On a manually selected route, a real climber often knows the two marked
// endpoints already. Only suggest existing model detections near that axis.
// A same-color neighbor on the other side of the wall should stay separate.
export function suggestHolds(w: Wall): Hold[] {
  const line = current(w)
  if (line.original?.ids.length || line.ids.length < 2 || line.start === line.top) return []
  const map = byID(w),
    a = map.get(line.start)!,
    b = map.get(line.top)!
  const identified = (p: Hold) => p.source === 'model' || p.source === 'region'
  if (!identified(a) || !identified(b)) return []
  const local = line.ids.map((id) => map.get(id)!).filter((h) => h.source === 'region')
  const tag = a.marked && a.marked === b.marked ? a.marked : undefined
  const neutral = (p: Hold) => ['灰', '白', '黑'].includes(p.color)
  const similar = (l: Hold, r: Hold) => {
    if (neutral(l) || neutral(r))
      return l.color === r.color && Math.abs((l.light ?? 0.5) - (r.light ?? 0.5)) < 0.28
    const hue = Math.abs(l.hue - r.hue)
    return Math.min(hue, 360 - hue) <= 15 && Math.abs((l.chroma ?? 0.5) - (r.chroma ?? 0.5)) < 0.42
  }
  // The local color comparison can fail on a chalked grip. Use only a
  // proposal which originally contained both anchors, never a manual route
  // or a line that merely acquired the two contacts during an edit.
  const common = w.lines.find(
    (l) => !l.fromTape && l.original?.ids.includes(a.id) && l.original.ids.includes(b.id),
  )
  const compatible = similar(a, b)
  if (!tag && !compatible && !common) return []
  const length = Math.hypot(b.x - a.x, b.y - a.y),
    body = (w.height * w.profile.height) / w.profile.wall
  if (length < body * 0.3) return []
  const dx = (b.x - a.x) / length,
    dy = (b.y - a.y) / length
  return w.holds
    .filter((p) => {
      if (p.source !== 'model' || line.ids.includes(p.id)) return false
      if (local.some((h) => contains(h, p) || contains(p, h))) return false
      const along = (p.x - a.x) * dx + (p.y - a.y) * dy
      const across = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx)
      // Include likely starting feet below the hands. Do not extend beyond top.
      const close = across < body * 0.46 && along >= -body * 0.57 && along <= length + body * 0.045
      if (tag) return close && p.marked === tag
      if (close && compatible && similar(p, a) && similar(p, b)) return true
      if (
        !common?.original?.ids.includes(p.id) ||
        across >= body * 0.52 ||
        along < -body * 0.61 ||
        along > length + body * 0.075
      )
        return false
      const agrees = (q: Hold) => {
        if (neutral(p) || neutral(q))
          return neutral(p) && neutral(q) && Math.abs((p.light ?? 0.5) - (q.light ?? 0.5)) < 0.24
        const delta = Math.abs(p.hue - q.hue)
        return (
          Math.min(delta, 360 - delta) < 17 && Math.abs((p.chroma ?? 0.5) - (q.chroma ?? 0.5)) < 0.46
        )
      }
      return p.color === common.color || (agrees(a) && agrees(b))
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(0, 500 - line.ids.length))
}

export function fillLine(w: Wall): Wall {
  const line = current(w),
    extra = suggestHolds(w)
  if (!extra.length) return w
  const map = byID(w)
  const a = map.get(line.start)!,
    b = map.get(line.top)!
  const marked = a.marked && a.marked === b.marked ? a.marked : undefined
  const ids = [...line.ids, ...extra.map((p) => p.id)].sort((a, b) => map.get(b)!.y - map.get(a)!.y)
  return prepare(
    updateLine(w, {
      ids,
      color: marked ?? a.color,
      fromTape: !!marked,
      endpointsSet: true,
      edited: true,
      plan: undefined,
      pinned: undefined,
    }),
  )
}
