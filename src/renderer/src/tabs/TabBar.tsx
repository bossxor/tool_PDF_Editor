import React from 'react'
import type { TabBundle } from './TabContext'
import { IconClose, IconPlus, IconFileText, IconLock } from '../ui/icons'

function basename(p: string | null): string {
  if (!p) return '새 탭'
  const parts = p.split(/[\\/]/)
  return parts[parts.length - 1] || p
}

function DocumentTab({ bundle, selected, onSelect, onClose }: {
  bundle: TabBundle
  selected: boolean
  onSelect: () => void
  onClose: () => void
}): React.ReactElement {
  const filePath = bundle.useDocStore((s) => s.filePath)
  const name = basename(filePath)
  const loading = bundle.useDocStore((s) => s.loading)
  const encrypted = bundle.useDocStore((s) => s.info?.encrypted ?? false)
  const dirty = bundle.useAnnotStore((s) => s.dirty)
  return (
    <div
      className={`tab-item ${selected ? 'active' : ''}`}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault()
          onClose()
        }
      }}
    >
      <button className="tab-select" type="button" aria-pressed={selected} onClick={onSelect}>
        <span className="tab-icon" aria-hidden="true">{encrypted ? <IconLock size={13} /> : <IconFileText size={13} />}</span>
        <span className="tab-label" title={filePath ?? ''}>
          {loading ? '여는 중...' : name}
          {dirty ? ' •' : ''}
        </span>
      </button>
      <button
        className="tab-close"
        type="button"
        aria-label={`${name} 닫기`}
        title={`${name} 닫기`}
        onClick={onClose}
      >
        <IconClose size={12} />
      </button>
    </div>
  )
}

export default function TabBar({
  tabs,
  activeId,
  onSelect,
  onClose,
  onNewTab
}: {
  tabs: { id: string; bundle: TabBundle }[]
  activeId: string | null
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onNewTab: () => void
}): React.ReactElement {
  return (
    <div className="tab-bar" role="group" aria-label="열린 PDF 문서">
      {tabs.map((t) => (
        <DocumentTab
          key={t.id}
          bundle={t.bundle}
          selected={t.id === activeId}
          onSelect={() => onSelect(t.id)}
          onClose={() => onClose(t.id)}
        />
      ))}
      <button className="tab-new" type="button" onClick={onNewTab} aria-label="PDF 파일 열기" title="파일 열기 (Ctrl+O)">
        <IconPlus size={15} />
      </button>
    </div>
  )
}
