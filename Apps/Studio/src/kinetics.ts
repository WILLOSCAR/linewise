import { spring } from 'motion'
import { clamp } from './model.ts'

// Durations in milliseconds. Player time stays in the solved move clock.
export const rhythm = {
  press: 140,
  micro: 180,
  surface: 250,
  focus: 310,
  sheet: 330,
  release: 190,
  shared: 325,
}
function makeCurve(duration: number, bounce: number) {
  const curve = spring({ duration, bounce, keyframes: [0, 1] })
  const knots = Array.from({ length: 41 }, (_, i) => curve.next((duration * i) / 40).value)
  knots[0] = 0
  knots[40] = 1
  return (u: number) => {
    const t = clamp(u) * 40,
      i = Math.floor(t)
    return i === 40 ? 1 : knots[i] + (knots[i + 1] - knots[i]) * (t - i)
  }
}
export const settle = makeCurve(rhythm.sheet, 0.18)
export const focusEase = makeCurve(rhythm.focus, 0)
export function releaseSheet(distance: number, speed: number, height: number) {
  // A short or cancelled gesture should never lose a draft. Speed is
  // measured over a window in CSS px/ms, ignoring the last stale flick.
  return distance > Math.min(150, height * 0.3) || (distance > 58 && speed > 0.82)
}
export function travelSheet(raw: number) {
  return raw < 0 ? -Math.min(11, Math.sqrt(-raw) * 0.86) : raw
}
