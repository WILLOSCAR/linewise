import type { ComponentChildren } from 'preact'
import { useId } from 'preact/hooks'
import { useSheet } from './sheet.ts'
import { X } from 'lucide-preact'

export function IconButton({
  title,
  children,
  onClick,
  active,
  disabled = false,
  extra = '',
}: {
  title: string
  children: ComponentChildren
  onClick: () => void
  active?: boolean
  disabled?: boolean
  extra?: string
}) {
  return (
    <button
      type="button"
      class={'icon ' + extra + (active ? ' active' : '')}
      aria-label={title}
      aria-pressed={active}
      title={title}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  )
}
export function Modal({
  title,
  children,
  close,
  extra = '',
}: {
  title: string
  children: ComponentChildren
  close: () => void
  extra?: string
}) {
  const { ref, dismiss, events } = useSheet(close)
  const titleId = useId()
  return (
    <dialog
      ref={ref}
      aria-modal="true"
      aria-labelledby={titleId}
      class={extra}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        if (
          e.target === e.currentTarget &&
          (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        )
          dismiss()
      }}
    >
      <div class="modal-top" {...events}>
        <span class="sheet-grab" aria-hidden="true" />
        <h2 id={titleId} tabIndex={-1}>
          {title}
        </h2>
        <IconButton title="关闭" onClick={dismiss}>
          <X />
        </IconButton>
      </div>
      {children}
    </dialog>
  )
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span class="brand" aria-hidden={compact || undefined}>
      <svg viewBox="0 0 44 36" fill="none" aria-hidden="true">
        <path d="M3 29 16 7h7l-9 15h6l7-11 4 7-10 11H3Z" fill="currentColor" />
        <path d="m23 29 15-23h5L31 29Z" fill="currentColor" />
        <circle cx="32.2" cy="5.8" r="3.4" fill="currentColor" />
      </svg>
      <b>{compact ? '' : 'Linewise'}</b>
    </span>
  )
}
