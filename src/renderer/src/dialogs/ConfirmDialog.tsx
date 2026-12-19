import React, { useId, useLayoutEffect, useRef } from 'react'
import { IconAlert } from '../ui/icons'

export interface ConfirmButton {
  key: string
  label: string
  variant?: 'primary' | 'danger'
}

export default function ConfirmDialog({
  title,
  message,
  items,
  buttons,
  onChoose
}: {
  title: string
  message?: string
  items?: string[]
  buttons: ConfirmButton[] // left to right; initial focus and Escape use the safe first action
  onChoose: (key: string) => void
}): React.ReactElement {
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const messageId = useId()
  useLayoutEffect(() => {
    const previous = document.activeElement
    dialogRef.current?.querySelector<HTMLButtonElement>('.modal-actions button')?.focus()
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onChoose(buttons[0].key)
      return
    }
    if (e.key !== 'Tab') return
    const actions = e.currentTarget.querySelectorAll<HTMLButtonElement>('.modal-actions button')
    const first = actions[0]
    const last = actions[actions.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last?.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first?.focus()
    }
  }

  return (
    <div className="modal-backdrop" onClick={() => onChoose(buttons[0].key)}>
      <div
        ref={dialogRef}
        className="modal confirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? messageId : undefined}
        onKeyDown={onKey}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="confirm-head">
          <span className="confirm-icon">
            <IconAlert size={20} />
          </span>
          <div>
            <h3 id={titleId}>{title}</h3>
            {message && <p id={messageId} className="confirm-msg">{message}</p>}
          </div>
        </div>
        {items && items.length > 0 && (
          <ul className="confirm-items">
            {items.map((it) => (
              <li key={it}>{it}</li>
            ))}
          </ul>
        )}
        <div className="modal-actions">
          {buttons.map((b) => (
            <button type="button" key={b.key} className={b.variant ?? ''} onClick={() => onChoose(b.key)}>
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
