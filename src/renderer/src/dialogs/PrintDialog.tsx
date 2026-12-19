import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { parsePrintPageRange } from '../../../shared/printRange'

export default function PrintDialog({
  currentPage,
  pageCount,
  onClose,
  onPrint
}: {
  currentPage: number
  pageCount: number
  onClose: () => void
  onPrint: (opts: { pages: string; includeAnnots: boolean; currentPage: number }) => void
}): React.ReactElement {
  const [mode, setMode] = useState<'all' | 'current' | 'range'>('all')
  const [range, setRange] = useState(`1-${pageCount}`)
  const [includeAnnots, setIncludeAnnots] = useState(true)
  const [printing, setPrinting] = useState(false)
  const [rangeError, setRangeError] = useState(false)
  const dialog = useRef<HTMLDivElement>(null)
  const rangeInput = useRef<HTMLInputElement>(null)
  const submitted = useRef(false)
  const titleId = useId()
  const radioName = useId()
  const errorId = useId()

  useLayoutEffect(() => {
    const previous = document.activeElement
    dialog.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus()
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  useLayoutEffect(() => {
    // Printing disables every form control; keep keyboard ownership in the dialog.
    if (printing) dialog.current?.focus({ preventScroll: true })
  }, [printing])

  const submit = (): void => {
    if (submitted.current) return
    if (mode === 'range' && !parsePrintPageRange(range, pageCount)) {
      setRangeError(true)
      rangeInput.current?.focus()
      return
    }
    submitted.current = true
    setPrinting(true)
    const pages = mode === 'all' ? 'all' : mode === 'current' ? 'current' : range.trim()
    onPrint({ pages, includeAnnots, currentPage })
  }

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      if (!submitted.current) onClose()
      return
    }
    if (e.key !== 'Tab') return
    if (submitted.current) { e.preventDefault(); return }
    const controls = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled)'))
      .filter((el) => !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked))
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last?.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first?.focus()
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal" ref={dialog} tabIndex={-1} aria-busy={printing} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKey}>
        <h3 id={titleId}>인쇄</h3>
        <div className="radio-group">
          <label>
            <input type="radio" name={radioName} disabled={printing} checked={mode === 'all'} onChange={() => { setMode('all'); setRangeError(false) }} /> 전체 ({pageCount}페이지)
          </label>
          <label>
            <input type="radio" name={radioName} disabled={printing} checked={mode === 'current'} onChange={() => { setMode('current'); setRangeError(false) }} /> 현재 페이지 (
            {currentPage + 1})
          </label>
          <label>
            <input type="radio" name={radioName} disabled={printing} checked={mode === 'range'} onChange={() => setMode('range')} /> 범위
          </label>
          {mode === 'range' && (
            <input ref={rangeInput} type="text" disabled={printing} value={range}
              aria-label="인쇄 페이지 범위" aria-invalid={rangeError} aria-describedby={rangeError ? errorId : undefined}
              onChange={(e) => { setRange(e.target.value); setRangeError(false) }} placeholder="예: 1-3,5" />
          )}
          {mode === 'range' && rangeError && (
            <p className="error-text" id={errorId} role="alert">1부터 {pageCount}까지 올바른 페이지 범위를 입력하세요.</p>
          )}
          <label>
            <input type="checkbox" disabled={printing} checked={includeAnnots} onChange={(e) => setIncludeAnnots(e.target.checked)} />{' '}
            주석 포함
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" disabled={printing} onClick={onClose}>취소</button>
          <button type="button" className="primary" disabled={printing} onClick={submit}>
            {printing ? '준비 중...' : '인쇄'}
          </button>
        </div>
      </div>
    </div>
  )
}
