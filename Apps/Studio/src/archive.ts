import { colors, uid } from './model.ts'
import type { Wall, XY } from './model.ts'

function requireValid(check: unknown): asserts check {
  if (!check) throw new Error('记录格式不完整或来自不兼容的版本。')
}
const bounded = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
const integer = (n: number, min: number, max: number) => Number.isInteger(n) && bounded(n, min, max)
const text = (value: string, max: number) => typeof value === 'string' && value.length <= max
const key = (value: string) => text(value, 80) && /^[a-z0-9-]+$/.test(value)
const coords = (p: XY) => bounded(p.x, -8192, 8192) && bounded(p.y, -8192, 8192)
const flag = (x: unknown) => x === undefined || typeof x === 'boolean'

// The only input accepted is a user-chosen, size-bounded local export.
// Validate graph edges before the solver, renderer or IndexedDB sees a record.
export function decodeArchive(source: string): Wall {
  const data = JSON.parse(source)
  requireValid(data?.schema === 'linewise.studio.1')
  const w: Wall = data.wall
  requireValid(
    key(w.id) && text(w.model, 64) && integer(w.width, 40, 2048) && integer(w.height, 40, 2048),
  )
  requireValid(
    text(w.image, 18_000_000) && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(w.image),
  )
  requireValid(w.sample == null || integer(w.sample, 0, 3))
  const p = w.profile
  requireValid(bounded(p.height, 120, 220) && bounded(p.span, 110, 245) && bounded(p.wall, 200, 800))
  requireValid(
    Array.isArray(w.holds) && w.holds.length <= 5000 && Array.isArray(w.lines) && w.lines.length <= 512,
  )
  let last = 0
  const ids = new Set<number>()
  for (const h of w.holds) {
    requireValid(
      integer(h.id, last + 1, 1_000_000) && bounded(h.x, 0, w.width) && bounded(h.y, 0, w.height),
    )
    requireValid(
      bounded(h.radius, 0.001, 4096) &&
        Object.hasOwn(colors, h.color) &&
        ['user', 'volume', 'model', 'region'].includes(h.source),
    )
    requireValid(Array.isArray(h.poly) && h.poly.length <= 20000 && h.poly.every(coords))
    last = h.id
    ids.add(h.id)
  }
  const lines = new Set<string>()
  for (const l of w.lines) {
    requireValid(
      key(l.id) && !lines.has(l.id) && text(l.title, 128) && text(l.beta, 1500) && text(l.grade, 15),
    )
    lines.add(l.id)
    requireValid(
      [l.edited, l.fromTape, l.endpointsSet, l.favorite].every(flag) && Object.hasOwn(colors, l.color),
    )
    for (const route of l.original ? [l, l.original] : [l]) {
      requireValid(
        Array.isArray(route.ids) && route.ids.length <= 500 && route.ids.every((id) => ids.has(id)),
      )
      requireValid(new Set(route.ids).size === route.ids.length)
      if (route.ids.length) {
        requireValid(route.ids.includes(route.start) && route.ids.includes(route.top))
        requireValid(route.start !== route.top || route.ids.length === 1)
      } else requireValid(!route.start && !route.top)
    }
    if (l.match != null)
      requireValid(l.ids.includes(l.match) && l.match !== l.start && l.match !== l.top)
    requireValid(Array.isArray(l.attempts) && l.attempts.length <= 20000)
    for (const a of l.attempts) {
      requireValid(key(a.id) && bounded(a.time, 0, 8.64e15) && flag(a.retracted))
      requireValid(['sent', 'not_sent', 'unresolved'].includes(a.outcome))
    }
    const plan = l.plan
    if (l.pinned != null) requireValid(plan && integer(l.pinned, 0, plan.moves.length))
    if (!plan) continue
    const tip = (id: number, k: number) =>
      l.ids.includes(id) || (k === 2 && id === -1) || (k === 3 && id === -2)
    requireValid(
      l.ids.length >= 2 &&
        ['steady', 'reach'].includes(plan.style) &&
        flag(plan.custom) &&
        (plan.lead == null || plan.lead === 0 || plan.lead === 1) &&
        flag(plan.initialManual),
    )
    requireValid(Array.isArray(plan.initial) && plan.initial.length === 4 && plan.initial.every(tip))
    requireValid(!plan.initialAim || coords(plan.initialAim))
    requireValid(Array.isArray(plan.moves) && integer(plan.moves.length, 1, 512))
    for (const m of plan.moves) {
      requireValid(
        integer(m.limb, 0, 3) && tip(m.to, m.limb) && bounded(m.duration, 0.05, 30) && flag(m.manual),
      )
      requireValid((m.cue == null || text(m.cue, 60)) && (!m.aim || coords(m.aim)))
    }
  }
  requireValid(lines.has(w.current))
  // A restore cannot overwrite a newer archive. Retain stable line IDs for
  // deliberate native journal re-imports of the same source plan.
  return { ...w, id: uid(), updated: Date.now() }
}
