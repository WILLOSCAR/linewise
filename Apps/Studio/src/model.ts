export type XY = { x: number; y: number }
export type Color = '黄' | '橙' | '红' | '粉' | '紫' | '蓝' | '绿' | '青' | '白' | '黑' | '灰'
export const colors: Record<Color, string> = {
  黄: '#ffdc37',
  橙: '#ff7945',
  红: '#ff5157',
  粉: '#fc75ac',
  紫: '#bb8aff',
  蓝: '#5b9dff',
  青: '#40d6db',
  绿: '#78d782',
  白: '#f4f3e9',
  灰: '#afafb9',
  黑: '#46464c',
}
export interface Hold extends XY {
  id: number
  radius: number
  poly: XY[]
  color: Color
  score: number
  source: 'model' | 'user' | 'volume' | 'region'
  hue: number
  marked?: Color
  chroma?: number
  light?: number
  tagLike?: boolean
}
export const limbs = ['左手', '右手', '左脚', '右脚'] as const
export type Limb = 0 | 1 | 2 | 3
export type Contacts = [number, number, number, number] // negative IDs are explicit ground/free contacts
export type Move = { limb: Limb; to: number; duration: number; manual?: boolean; aim?: XY; cue?: string }
export type Plan = {
  initial: Contacts
  moves: Move[]
  style: 'steady' | 'reach'
  lead?: 0 | 1
  custom?: boolean
  initialManual?: boolean
  initialAim?: XY
}
export type Attempt = {
  id: string
  time: number
  outcome: 'unresolved' | 'sent' | 'not_sent'
  retracted?: boolean
}
export type Line = {
  id: string
  title: string
  color: Color
  ids: number[]
  start: number
  top: number
  match?: number
  grade: string
  beta: string
  attempts: Attempt[]
  plan?: Plan
  favorite?: boolean
  edited?: boolean
  fromTape?: boolean
  endpointsSet?: boolean
  original?: { ids: number[]; start: number; top: number }
  pinned?: number
}
export type Profile = { height: number; span: number; wall: number }
export type Wall = {
  id: string
  updated: number
  image: string
  width: number
  height: number
  sample?: number
  resolution?: number
  reflection?: number
  holds: Hold[]
  lines: Line[]
  current: string
  profile: Profile
  model: string
}
export const clamp = (x: number, min = 0, max = 1) => Math.max(min, Math.min(max, x))
export const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y)
export const mix = (a: number, b: number, k: number) => a + (b - a) * k
export const lerp = (a: XY, b: XY, k: number): XY => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) })
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(3)), (x) => x.toString(36)).join('-')
export const active = (line: Line) => line.attempts.filter((a) => !a.retracted)
export const byID = (wall: Pick<Wall, 'holds'>) => new Map(wall.holds.map((h) => [h.id, h]))
export const selected = (wall: Pick<Wall, 'holds'>, line: Line) => {
  const index = byID(wall)
  return line.ids.map((id) => index.get(id)!)
}
