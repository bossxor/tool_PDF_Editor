import React from 'react'
import { useId, useState } from 'react'

export default function PasswordDialog({
  error,
  onSubmit,
  onCancel
}: {
  error: string | null
  onSubmit: (pw: string) => void
  onCancel: () => void
}): React.ReactElement {
  const [pw, setPw] = useState('')

  const titleId = useId()
  const errorId = useId()

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId}
        onKeyDown={(e) => {
          // A file prompt owns its keyboard input; never trigger the workspace beneath it.
          e.stopPropagation()
          if (e.key === 'Escape') { e.preventDefault(); onCancel(); return }
          if (e.key !== 'Tab') return
          const controls = e.currentTarget.querySelectorAll<HTMLElement>('input, button')
          const first = controls[0], last = controls[controls.length - 1]
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
          if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
        }}
      >
        <h3 id={titleId}>비밀번호가 필요합니다</h3>
        <input
          type="password"
          aria-label="문서 비밀번호"
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          autoFocus
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSubmit(pw)
          }}
        />
        {error && <p className="error-text" id={errorId} role="alert">{error}</p>}
        <div className="modal-actions">
          <button onClick={onCancel}>취소</button>
          <button onClick={() => onSubmit(pw)} className="primary">
            확인
          </button>
        </div>
      </div>
    </div>
  )
}
