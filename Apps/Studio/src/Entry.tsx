import { CircleDashed, Flag } from 'lucide-preact'
import { entryGrips } from './aim.ts'
import { tone } from './draw.ts'
import { HoldDetail } from './illustrations.tsx'
import type { Line, Wall, Plan } from './model.ts'
import { showWall } from './effects.ts'

export function Entry({
  line,
  wall,
  plan,
  inspect,
}: {
  line: Line
  wall: Wall
  plan: Plan
  inspect: (id: number) => void
}) {
  return (
    <div class="entry" role="group" aria-label="起步的手脚位置">
      <div class="entry-label">
        <Flag size={15} />
        起步
      </div>
      {entryGrips(plan.initial).map(({ id, name }) => {
        const grip = wall.holds.find((h) => h.id === id)
        if (!grip)
          return (
            <div key={name} class="entry-grip ground">
              <span>
                <CircleDashed size={22} />
                未标
              </span>
              <small>{name}</small>
            </div>
          )
        const n = line.ids.indexOf(grip.id) + 1
        return (
          <button
            key={name}
            class="entry-grip"
            aria-label={name + ' · 查看岩点 ' + n}
            title={name + ' · #' + n}
            onClick={() => {
              showWall()
              inspect(grip.id)
            }}
          >
            <HoldDetail wall={wall} hold={grip} color={tone(line)} />
            <small>{name}</small>
          </button>
        )
      })}
    </div>
  )
}
