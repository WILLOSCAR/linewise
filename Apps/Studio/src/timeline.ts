import { clamp } from './model.ts'
import type { Move } from './model.ts'
import type { Interval } from './read.ts'

export function timeline(moves: Pick<Move, 'duration'>[], speed: number, range?: Interval | null) {
  const from = clamp(Math.floor(range?.from ?? 0), 0, Math.max(moves.length - 1, 0))
  const to = clamp(Math.floor(range?.to ?? moves.length), Math.min(from + 1, moves.length), moves.length)
  const lead = 0.5,
    ends = [lead]
  for (const m of moves.slice(from, to)) ends.push(ends.at(-1)! + m.duration / speed)
  return {
    lead,
    from,
    to,
    duration: ends.at(-1)! + 0.85,
    at(seconds: number) {
      if (seconds <= lead) return from
      for (let i = 0; i < ends.length - 1; i++) {
        if (seconds < ends[i + 1]) return from + i + (seconds - ends[i]) / (ends[i + 1] - ends[i])
      }
      return to
    },
  }
}
