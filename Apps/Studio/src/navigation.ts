import { useLayoutEffect, useRef } from 'preact/hooks'

// Only temporary UI layers participate in Back. Don't put photos, route
// identifiers or diary entries in history, and leave the root entry alone.
type Layer = { priority: number; close: () => void }
const layers = new Set<Layer>()
const ordered = () => [...layers].reverse().sort((a, b) => b.priority - a.priority)
const run = Date.now().toString(36)
let depth = 0,
  traversing = false,
  native = true,
  queued = false
function sync() {
  if (queued) return
  queued = true
  queueMicrotask(() => {
    queued = false
    if (!native || traversing) return
    try {
      if (layers.size < depth) {
        // Explicit X / gesture / tab press. Remove our own matching entries.
        traversing = true
        history.go(layers.size - depth)
        return
      }
      while (depth < layers.size) {
        history.pushState({ linewise: run, depth: depth + 1 }, '')
        depth++
      }
    } catch {
      // Some embedded and sandboxed readers don't expose the History API.
      // In-app actions and Escape remain independent of it.
      native = false
    }
  })
}
window.addEventListener('popstate', (e) => {
  if (!native) return
  const next = e.state?.linewise === run ? (e.state.depth as number) : 0
  const removed = depth - next
  depth = next
  if (traversing) {
    traversing = false
    sync()
    return
  }
  if (removed > 0) {
    for (const entry of ordered().slice(0, removed)) entry.close()
  } else if (removed < 0) {
    // The user went Forward to a previously discarded transient. Don't
    // re-open a camera, a destructive confirmation or a stale edit.
    depth = 0
    history.replaceState(null, '')
  }
})
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.repeat) return
  const layer = ordered()[0]
  if (layer) {
    event.preventDefault()
    layer.close()
  }
})
export function useBackLayer(open: boolean, priority: number, close: () => void) {
  const latest = useRef(close)
  latest.current = close
  useLayoutEffect(() => {
    if (!open) return
    const layer = { priority, close: () => latest.current() }
    layers.add(layer)
    sync()
    return () => {
      layers.delete(layer)
      sync()
    }
  }, [open, priority])
}

// Dismiss only non-modal popovers. Let the same pointer or Tab reach the
// intended control. A second tap should never be needed to start playback.
export function usePopover(open: boolean, priority: number, inside: string, close: () => void) {
  const latest = useRef(close)
  latest.current = close
  useBackLayer(open, priority, close)
  useLayoutEffect(() => {
    if (!open) return
    const outside = (e: Event) => {
      if (e.target instanceof Element && !e.target.closest(inside)) latest.current()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [open, inside])
}
