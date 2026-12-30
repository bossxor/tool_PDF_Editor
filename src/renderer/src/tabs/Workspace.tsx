import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useTab } from './TabContext'
import { loadInfoInBundle } from './openDocument'
import Toolbar from '../panels/Toolbar'
import Sidebar from '../panels/Sidebar'
import Viewer from '../viewer/Viewer'
import SelectionToolbar from '../viewer/SelectionToolbar'
import PasswordDialog from '../dialogs/PasswordDialog'
import SearchBar from '../panels/SearchBar'
import PropertyPanel from '../panels/PropertyPanel'
import SaveOptionsDialog from '../dialogs/SaveOptionsDialog'
import PrintDialog from '../dialogs/PrintDialog'
import { IconFileText, IconSearch, IconLock } from '../ui/icons'

export default function Workspace({ onOpenNewTab, onCancelLockedTab }: { onOpenNewTab: () => void; onCancelLockedTab: () => void }): React.ReactElement {
  const tab = useTab()
  const { api, useDocStore, useAnnotStore, useToolStore } = tab

  const needsPassword = useDocStore((s) => s.needsPassword)
  const passwordError = useDocStore((s) => s.passwordError)
  const setPasswordError = useDocStore((s) => s.setPasswordError)
  const setError = useDocStore((s) => s.setError)
  const errorMessage = useDocStore((s) => s.errorMessage)
  const info = useDocStore((s) => s.info)
  const filePath = useDocStore((s) => s.filePath)
  const currentPage = useDocStore((s) => s.currentPage)
  const editMode = useDocStore((s) => s.editMode)
  const setEditMode = useDocStore((s) => s.setEditMode)
  const tool = useToolStore((s) => s.tool)
  const selectedAnnotId = useToolStore((s) => s.selectedAnnotId)
  const hasSelectedAnnot = useAnnotStore((s) => selectedAnnotId !== null &&
    Object.values(s.byPage).some((page) => page.some((item) => item.id === selectedAnnotId)))
  const hasStylePanel = editMode && (hasSelectedAnnot || (tool !== 'select' && tool !== 'pan'))
  const [compactPanel, setCompactPanel] = useState<'pages' | 'style' | null>(null)
  const pageToggle = useRef<HTMLButtonElement>(null)
  const styleToggle = useRef<HTMLButtonElement>(null)
  const pagesPanel = useRef<HTMLDivElement>(null)
  const stylesPanel = useRef<HTMLDivElement>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const closeSearch = useCallback(() => {
    setSearchOpen(false)
    searchTrigger.current?.focus({ preventScroll: true })
  }, [])
  const toggleSearch = useCallback(() => {
    if (searchOpen) closeSearch()
    else setSearchOpen(true)
  }, [searchOpen, closeSearch])
  const [saveAsOpen, setSaveAsOpen] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)

  const invalidateAll = useAnnotStore((s) => s.invalidateAll)
  const undo = useAnnotStore((s) => s.undo)
  const redo = useAnnotStore((s) => s.redo)
  const dirty = useAnnotStore((s) => s.dirty)

  const closeCompactPanel = useCallback(() => {
    if (!compactPanel || !window.matchMedia('(max-width: 760px)').matches) return
    setCompactPanel(null)
    const trigger = compactPanel === 'pages' ? pageToggle.current : styleToggle.current
    trigger?.focus({ preventScroll: true })
  }, [compactPanel])

  useEffect(() => {
    if (compactPanel === 'style' && !hasStylePanel) {
      setCompactPanel(null)
      return
    }
    const panel = compactPanel === 'pages' ? pagesPanel.current : compactPanel === 'style' ? stylesPanel.current : null
    if (panel && window.matchMedia('(max-width: 760px)').matches) {
      panel.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled])')?.focus({ preventScroll: true })
    }
  }, [compactPanel, hasStylePanel])

  const loadInfo = useCallback(() => loadInfoInBundle(tab), [tab])

  const handleSave = useCallback(async () => {
    try {
      const result = await api.save({ encryption: 'keep' })
      if (!result.ok) {
        setError('저장에 실패했습니다.')
        return
      }
      useAnnotStore.setState({ dirty: false })
    } catch {
      // e.g. the file is open/locked in another program
      setError('저장에 실패했습니다. 다른 프로그램에서 파일을 열고 있는지 확인하세요.')
    }
  }, [api, setError, useAnnotStore])

  const handleSaveAs = useCallback(
    async (encryption: 'keep' | 'none' | { userPassword: string; ownerPassword?: string }) => {
      setSaveAsOpen(false)
      try {
        const result = await api.saveAs({ encryption })
        if (!result.ok) return
        useAnnotStore.setState({ dirty: false })
        useDocStore.setState({ filePath: result.path ?? null })
      } catch {
        setError('저장에 실패했습니다. 다른 프로그램에서 파일을 열고 있는지 확인하세요.')
      }
    },
    [api, useAnnotStore, useDocStore, setError]
  )

  const handlePasswordSubmit = useCallback(
    async (pw: string) => {
      const ok = await api.authenticate(pw)
      if (!ok) {
        setPasswordError('비밀번호가 틀렸습니다.')
        return
      }
      await loadInfo()
    },
    [api, loadInfo, setPasswordError]
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        onOpenNewTab()
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (info) setSaveAsOpen(true)
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (info) void handleSave()
      }
      if (mod && e.key.toLowerCase() === 'f' && info) {
        e.preventDefault()
        toggleSearch()
      }
      if (mod && e.key.toLowerCase() === 'p' && info) {
        e.preventDefault()
        setPrintOpen(true)
      }
      const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement | null)?.tagName ?? '')
      // Inside a text field, Ctrl+Z/Y must undo the typing, not the document.
      if (mod && e.key.toLowerCase() === 'z' && info && !inField) {
        e.preventDefault()
        void undo()
      }
      if (mod && e.key.toLowerCase() === 'y' && info && !inField) {
        e.preventDefault()
        void redo()
      }
      if (e.key === 'F11') {
        e.preventDefault()
        void window.api.toggleFullscreen()
      }

      // Single-key tool shortcuts — edit mode only, and not while typing in a field.
      if (!mod && !e.altKey && info && useDocStore.getState().editMode) {
        const tag = (e.target as HTMLElement | null)?.tagName
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          const map: Record<string, string> = {
            v: 'select',
            r: 'Square',
            o: 'Circle',
            l: 'Line',
            p: 'Ink',
            x: 'FreeText',
            n: 'Text'
          }
          const t = map[e.key.toLowerCase()]
          if (t) {
            e.preventDefault()
            useToolStore.getState().setTool(t as never)
          }
          if (e.key === 'Escape') {
            useToolStore.getState().setTool('select')
          }
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleSave, info, undo, redo, onOpenNewTab, useToolStore, toggleSearch])

  return (
    <div className="app" onKeyDown={(e) => {
      if (e.key === 'Escape' && compactPanel && !e.defaultPrevented &&
          !(e.target as HTMLElement).closest('.modal-backdrop') &&
          window.matchMedia('(max-width: 760px)').matches) {
        e.preventDefault()
        e.stopPropagation()
        closeCompactPanel()
      }
    }}>
      <header className="document-header">
        <div className="document-mark"><IconFileText size={23} /></div>
        <div className="document-heading">
          <span className="eyebrow">PDF EDITOR / WORKSPACE</span>
          <h1>{filePath?.split(/[\\/]/).pop() ?? '문서 열기'}</h1>
        </div>
        <span className={`document-state ${dirty ? 'unsaved' : ''}`}>{dirty ? '저장하지 않은 변경' : '변경 사항 없음'}</span>
        {info?.encrypted && <span className="document-lock" title="암호 보호 문서"><IconLock size={16} /></span>}
        <button ref={searchTrigger} className="header-search" disabled={!info} aria-expanded={searchOpen}
          aria-controls={searchOpen ? 'pdf-document-search' : undefined} onClick={toggleSearch} title="문서 검색 (Ctrl+F)"><IconSearch size={16} /> 검색 <kbd>Ctrl F</kbd></button>
      </header>
      <Toolbar
        onOpen={onOpenNewTab}
        onSave={() => void handleSave()}
        onSaveAs={() => setSaveAsOpen(true)}
        onPrint={() => setPrintOpen(true)}
      />
      <div className="compact-workspace-actions" role="group" aria-label="작업 패널">
        <button type="button" ref={pageToggle} aria-expanded={compactPanel === 'pages'} aria-controls="workspace-pages"
          disabled={!info} onClick={() => setCompactPanel(compactPanel === 'pages' ? null : 'pages')}>페이지</button>
        <button type="button" ref={styleToggle} aria-expanded={compactPanel === 'style'} aria-controls="workspace-style"
          disabled={!hasStylePanel} onClick={() => setCompactPanel(compactPanel === 'style' ? null : 'style')}>스타일</button>
        <button type="button" aria-pressed={editMode} disabled={!info} onClick={() => {
          if (editMode) useToolStore.getState().setTool('select')
          setEditMode(!editMode)
        }}>{editMode ? '읽기' : '편집'}</button>
      </div>
      <div className="body">
        <div id="workspace-pages" className="workspace-pages" data-open={compactPanel === 'pages'} ref={pagesPanel}>
          <Sidebar
            onNavigate={closeCompactPanel}
            onPagesChanged={async () => {
              await loadInfo()
              invalidateAll()
            }}
          />
        </div>
        <div className="viewer-column">
          {searchOpen && <SearchBar onClose={closeSearch} />}
          <Viewer />
          <SelectionToolbar />
        </div>
        <div id="workspace-style" className="workspace-style" data-open={compactPanel === 'style'} ref={stylesPanel}>
          <PropertyPanel />
        </div>
      </div>
      {errorMessage && (
        <div className="toast error">
          {errorMessage}
          <button onClick={() => setError(null)}>닫기</button>
        </div>
      )}
      {needsPassword && !info && (
        <PasswordDialog error={passwordError} onSubmit={handlePasswordSubmit} onCancel={onCancelLockedTab} />
      )}
      {saveAsOpen && info && (
        <SaveOptionsDialog
          wasEncrypted={info.encrypted}
          onCancel={() => setSaveAsOpen(false)}
          onConfirm={(enc) => void handleSaveAs(enc)}
        />
      )}
      {printOpen && info && (
        <PrintDialog
          currentPage={currentPage}
          pageCount={info.pageCount}
          onClose={() => setPrintOpen(false)}
          onPrint={(opts) => {
            void api.print(opts)
              .catch((err) => setError(err instanceof Error && err.message
                ? err.message
                : '인쇄에 실패했습니다. 프린터 연결과 설정을 확인하세요.'))
              .finally(() => setPrintOpen(false))
          }}
        />
      )}
      <div className="statusbar"><span className="status-dot" /><span className="status-path" title={filePath ?? ''}>{filePath ?? '문서가 열려 있지 않습니다'}</span><span className="status-detail">{info ? `${currentPage + 1} / ${info.pageCount} 페이지` : '대기 중'}</span><span className="status-mode">{editMode ? '편집 모드' : '읽기 모드'}</span></div>
    </div>
  )
}
