import type { Contacts, Limb, Plan, XY } from './model.ts'

export function contactsAt(plan: Plan, step: number) {
  const contacts: Contacts = [...plan.initial]
  for (const m of plan.moves.slice(0, step)) contacts[m.limb] = m.to
  return contacts
}

export function insertPause(plan: Plan, step: number, limb: Limb): Plan {
  const moves = plan.moves.slice()
  const aim = step > 0 ? moves[step - 1]?.aim : plan.initialAim
  moves.splice(step, 0, { limb, to: contactsAt(plan, step)[limb], duration: 1.2, manual: true, aim })
  return { ...plan, moves, custom: true }
}

export function targetContact(plan: Plan, step: number, limb: Limb, to: number) {
  if (!step) {
    const initial: Contacts = [...plan.initial]
    initial[limb] = to
    return { plan: { ...plan, initial, initialManual: true, custom: true }, step }
  }
  const moves = plan.moves.slice(),
    prior = contactsAt(plan, step - 1),
    m = moves[step - 1]
  // Changing a retained contact is an additional action. Replacing the
  // moving limb would implicitly revert its old target on this keyframe.
  if (m.limb !== limb && m.to !== prior[m.limb]) {
    moves.splice(step, 0, { limb, to, duration: 1.3, manual: true })
    step++
  } else moves[step - 1] = { ...m, limb, to, manual: true }
  return { plan: { ...plan, moves, custom: true }, step }
}

export function biasPose(plan: Plan, step: number, aim?: XY): Plan {
  if (!step) return { ...plan, initialAim: aim, initialManual: true, custom: true }
  const moves = plan.moves.slice()
  moves[step - 1] = { ...moves[step - 1], aim, manual: true }
  return { ...plan, moves, custom: true }
}

export function swapStep(plan: Plan, step: number, delta: -1 | 1): Plan {
  const i = step - 1,
    j = i + delta,
    moves = plan.moves.slice()
  if (i < 0 || i >= moves.length || j < 0 || j >= moves.length) return plan
  ;[moves[i], moves[j]] = [moves[j], moves[i]]
  return { ...plan, moves, custom: true }
}
