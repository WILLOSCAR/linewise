import { active, limbs } from './model.ts'
import type { Line, Wall, Color } from './model.ts'
import { current } from './editor.ts'

export type ShelfFilter = 'all' | 'project' | 'sent' | 'star'
export function shelf(walls: Wall[], filter: ShelfFilter) {
  const groups: { wall: Wall; line: Line; other: Line[] }[] = []
  for (const wall of walls) {
    const primary = current(wall)
    const order = [primary, ...wall.lines.filter((l) => l !== primary)]
    const hits = order.filter((l) => {
      if (filter === 'star') return !!l.favorite
      const entries = active(l)
      if (filter === 'all')
        return (
          l === primary ||
          l.beta ||
          l.favorite ||
          l.pinned != null ||
          l.edited ||
          l.plan?.custom ||
          entries.length
        )
      const done = entries.some((a) => a.outcome === 'sent')
      return filter === 'sent' ? done : !done && entries.length > 0
    })
    const [line, ...other] = hits
    if (line) groups.push({ wall, line, other })
  }
  return groups
}
export function cueLabel(line: Line, step: number) {
  if (!line.plan) return ''
  const m = line.plan.moves[step - 1]
  if (!m) return '起步'
  const target = m.to < 0 ? '地面' : '#' + (line.ids.indexOf(m.to) + 1)
  return '第 ' + step + ' 步 · ' + limbs[m.limb] + ' → ' + target
}
export function addCue(note: string, line: Line, step: number, action: string) {
  const label = cueLabel(line, step)
  const text = [label, action].filter(Boolean).join('，')
  if (!text || note.split('\n').includes(text)) return note
  const expanded = note + (note && !note.endsWith('\n') ? '\n' : '') + text
  return expanded.length <= 1500 ? expanded : note
}
export const quickNotes = ['先稳脚', '转髋', '换脚', '再试一次'] as const

// The note remains ordinary editable text. Play back only the fixed shortcut
// vocabulary, and only while its step, limb and visible target still agree.
export function replayCues(line: Line, note = line.beta) {
  const result = new Map<number, string>()
  if (!note || !line.plan) return result
  const tags = new Map<number, Set<string>>()
  for (const row of note.split('\n')) {
    const [label, text, rest] = row.trim().split('，')
    if (rest !== undefined || !quickNotes.some((x) => x === text)) continue
    const step = label === '起步' ? 0 : Number(/^第 (\d+) 步/.exec(label)?.[1])
    if (!Number.isInteger(step) || step > line.plan.moves.length || label !== cueLabel(line, step))
      continue
    const options = tags.get(step) ?? new Set<string>()
    options.add(text)
    tags.set(step, options)
  }
  for (const step of [...tags.keys()].sort((a, b) => a - b))
    result.set(step, [...tags.get(step)!].join(' · '))
  return result
}

export function routesByColor(wall: Wall, limit = 6) {
  const tones = new Map<Color, { line: Line; count: number }>()
  for (const line of wall.lines) {
    const entry = tones.get(line.color)
    if (!entry) tones.set(line.color, { line, count: 1 })
    else {
      if (line.id === wall.current) entry.line = line
      entry.count++
    }
  }
  const result = [...tones.values()]
  const index = result.findIndex((t) => t.line.id === wall.current)
  if (index >= limit && limit > 0) result[limit - 1] = result[index]
  return result.slice(0, limit)
}
