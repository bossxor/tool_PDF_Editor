import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { TabProvider, type TabBundle } from './TabContext'
import { createDocStore } from '../store/docStore'
import { createAnnotStore } from '../store/annotStore'
import { createToolStore } from '../store/toolStore'
import { openDocumentInBundle } from './openDocument'
import { moveSessionTab, sessionPaths, trackSessionPath } from './sessionOrder'
import Workspace from './Workspace'
import TabBar from './TabBar'
import { addRecent, getOpenTabs, getRecent, removeRecent, saveOpenTabs } from './recent'
import ConfirmDialog, { type ConfirmButton } from '../dialogs/ConfirmDialog'
import { IconFileText, IconOpen, IconChevronRight, IconHighlighter, IconColumns, IconLock } from '../ui/icons'

interface Ask {
  title: string
  message?: string
  items?: string[]
  buttons: ConfirmButton[]
  resolve: (key: string) => void
}

function baseName(p: string | null): string {
  return p ? (p.split(/[\\/]/).pop() ?? p) : '(이름 없음)'
}

interface TabEntry {
  id: string
  bundle: TabBundle
}

function genId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export default function TabsManager(): React.ReactElement {
  const [tabs, setTabs] = useState<TabEntry[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const tabsRef = useRef(tabs)
  const openedPaths = useRef(new Map<string, string>())
  const pathSubscriptions = useRef(new Map<string, () => void>())
  const restoring = useRef(false)
  const createQueue = useRef<Promise<void>>(Promise.resolve())
  const [recents, setRecents] = useState(getRecent)
  const [ask, setAsk] = useState<Ask | null>(null)
  const askRef = useRef<Ask | null>(null)
  const closeOperation = useRef(false)
  const focusAfterClose = useRef(false)

  useLayoutEffect(() => {
    if (!focusAfterClose.current) return
    focusAfterClose.current = false
    document.querySelector<HTMLElement>('.tab-item.active .tab-select, .open-primary')
      ?.focus({ preventScroll: true })
  }, [tabs, activeId])

  const confirm = useCallback((opts: Omit<Ask, 'resolve'>): Promise<string> => {
    if (askRef.current) return Promise.resolve(opts.buttons[0].key)
    return new Promise((resolve) => {
      const prompt = { ...opts, resolve }
      askRef.current = prompt
      setAsk(prompt)
    })
  }, [])

  // Saves one tab in place; reports failure on that tab's toast.
  const saveTab = async (entry: TabEntry): Promise<boolean> => {
    try {
      const r = await entry.bundle.api.save({ encryption: 'keep' })
      if (r.ok) {
        entry.bundle.useAnnotStore.setState({ dirty: false })
        return true
      }
    } catch {
      /* fall through */
    }
    setActiveId(entry.id)
    entry.bundle.useDocStore.getState().setError('저장에 실패했습니다. 다른 프로그램에서 파일을 열고 있는지 확인하세요.')
    return false
  }

  useEffect(() => {
    return window.api.onCloseRequested(() => {
      if (closeOperation.current || askRef.current || document.querySelector('.modal[aria-modal="true"]')) return
      closeOperation.current = true
      void (async () => {
        try {
          const dirty: TabEntry[] = []
          for (const t of tabsRef.current) if (await t.bundle.api.isDirty()) dirty.push(t)
          if (dirty.length === 0) return void window.api.forceClose()
          const choice = await confirm({
            title: '저장하지 않은 변경 사항이 있습니다',
            message: '종료하기 전에 저장할까요?',
            items: dirty.map((t) => baseName(t.bundle.useDocStore.getState().filePath)),
            buttons: [
              { key: 'cancel', label: '취소' },
              { key: 'discard', label: '저장 안 함', variant: 'danger' },
              { key: 'save', label: '모두 저장 후 종료', variant: 'primary' }
            ]
          })
          if (choice === 'cancel') return
          if (choice === 'save') for (const t of dirty) if (!(await saveTab(t))) return
          void window.api.forceClose()
        } catch {
          tabsRef.current[0]?.bundle.useDocStore.getState().setError('문서를 닫지 못했습니다. 다시 시도해 주세요.')
        } finally {
          closeOperation.current = false
        }
      })()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Remember which files are open so the next start can reopen them.
  const persistOpenTabs = useCallback((): void => {
    if (!restoring.current) saveOpenTabs(sessionPaths(tabsRef.current, openedPaths.current))
  }, [])

  const openNewTab = useCallback(async (path?: string, options: { restoring?: boolean } = {}) => {
    const id = genId()
    let bundle!: TabBundle
    const create = createQueue.current.then(async () => {
      await window.api.createTab(id)
      const api = window.api.forTab(id)
      bundle = {
        tabId: id,
        api,
        useDocStore: createDocStore(),
        useAnnotStore: createAnnotStore(api),
        useToolStore: createToolStore()
      }
      tabsRef.current = [...tabsRef.current, { id, bundle }]
      setTabs(tabsRef.current)
      setActiveId(id)
    })
    createQueue.current = create.catch(() => undefined)
    await create
    if (path && await openDocumentInBundle(bundle, path) && tabsRef.current.some((t) => t.id === id)) {
      pathSubscriptions.current.set(id, trackSessionPath(bundle.useDocStore, (currentPath, previousPath) => {
        if (currentPath) {
          openedPaths.current.set(id, currentPath)
          if (!options.restoring || previousPath !== null) {
            addRecent(currentPath)
            setRecents(getRecent())
          }
        } else {
          openedPaths.current.delete(id)
        }
        persistOpenTabs()
      }))
    }
  }, [persistOpenTabs])

  const openFileDialog = useCallback(async () => {
    const result = await window.api.openFileDialog()
    if (result.canceled) return
    for (const p of result.paths) {
      await openNewTab(p)
    }
  }, [openNewTab])

  const closeTab = useCallback(
    async (id: string, cancelLocked = false) => {
      if (closeOperation.current || askRef.current || (!cancelLocked && document.querySelector('.modal[aria-modal="true"]'))) return
      closeOperation.current = true
      const ownedFocus = cancelLocked || document.activeElement?.closest('[data-document-tab]')?.getAttribute('data-document-tab') === id
      try {
        const entry = tabsRef.current.find((t) => t.id === id)
        if (entry) {
          if (!cancelLocked && await entry.bundle.api.isDirty()) {
            const choice = await confirm({
              title: '저장하지 않은 변경 사항이 있습니다',
              message: `"${baseName(entry.bundle.useDocStore.getState().filePath)}" 탭을 닫기 전에 저장할까요?`,
              buttons: [
                { key: 'cancel', label: '취소' },
                { key: 'discard', label: '저장 안 함', variant: 'danger' },
                { key: 'save', label: '저장 후 닫기', variant: 'primary' }
              ]
            })
            if (choice === 'cancel') return
            if (choice === 'save' && !(await saveTab(entry))) return
          }
        }
        await window.api.closeTab(id)
        pathSubscriptions.current.get(id)?.()
        pathSubscriptions.current.delete(id)
        openedPaths.current.delete(id)
        const idx = tabsRef.current.findIndex((x) => x.id === id)
        const next = tabsRef.current.filter((x) => x.id !== id)
        tabsRef.current = next
        if (ownedFocus) focusAfterClose.current = true
        setTabs(next)
        persistOpenTabs()
        setActiveId((current) => current === id
          ? (next[idx] ?? next[idx - 1] ?? next[0])?.id ?? null
          : current)
      } catch {
        tabsRef.current.find((t) => t.id === id)?.bundle.useDocStore.getState()
          .setError('탭을 닫지 못했습니다. 다시 시도해 주세요.')
      } finally {
        closeOperation.current = false
      }
    },
    [confirm, persistOpenTabs]
  )

  useEffect(() => {
    // Restore last session's tabs unless this launch was to open a specific file.
    const previous = getOpenTabs()
    restoring.current = previous.length > 0
    const restore = async () => {
      try {
        const { launchedWithFile, existing } = await window.api.startupInfo(previous)
        if (!launchedWithFile && tabsRef.current.length === 0) {
          // Tab creation is queued in saved order; document loading can overlap.
          await Promise.allSettled(existing.map((path) => openNewTab(path, { restoring: true })))
        }
      } catch {
        restoring.current = false
        return // transient startup error must not erase the last saved session
      }
      restoring.current = false
      if (tabsRef.current.length > 0) persistOpenTabs()
    }
    void restore()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    return window.api.onOpenRequested((path) => {
      void openNewTab(path)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onDragOver = (e: DragEvent): void => {
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const onDrop = (e: DragEvent): void => {
      e.preventDefault()
      const files = Array.from(e.dataTransfer?.files ?? [])
      const pdfFiles = files.filter((f) => f.name.toLowerCase().endsWith('.pdf'))
      for (const f of pdfFiles) {
        const path = window.api.getPathForFile(f)
        if (path) void openNewTab(path)
      }
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [openNewTab])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      if (askRef.current || document.querySelector('.modal[aria-modal="true"]')) {
        // Let the focused dialog field receive text and native editing commands.
        // Other application shortcuts must still never reach the workspace.
        const field = e.target instanceof HTMLElement &&
          !!e.target.closest('.modal input, .modal textarea, .modal [contenteditable="true"]')
        if (field && ((!mod && key.length === 1) || (mod && ['z', 'y'].includes(key)))) return
        if ((mod && ['o', 'w', 's', 'f', 'p', 'z', 'y', 'tab', 'arrowleft', 'arrowright'].includes(key)) ||
            key === 'f11' || (!mod && /^[a-z]$/.test(key))) {
          e.preventDefault()
          e.stopImmediatePropagation()
        }
        return
      }
      if (mod && e.key.toLowerCase() === 'o' && !activeId) {
        e.preventDefault()
        void openFileDialog()
      }
      if (mod && e.key.toLowerCase() === 'w' && activeId) {
        e.preventDefault()
        void closeTab(activeId)
      }
      if (mod && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && activeId) {
        e.preventDefault()
        const next = moveSessionTab(tabsRef.current, activeId, e.key === 'ArrowLeft' ? -1 : 1)
        tabsRef.current = next
        setTabs(next)
        persistOpenTabs()
        return
      }
      if (mod && e.key === 'Tab') {
        e.preventDefault()
        const list = tabsRef.current
        if (list.length < 2) return
        const idx = list.findIndex((t) => t.id === activeId)
        const next = e.shiftKey ? (idx - 1 + list.length) % list.length : (idx + 1) % list.length
        setActiveId(list[next].id)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [activeId, closeTab, openFileDialog, persistOpenTabs])

  const dialog = ask && (
    <ConfirmDialog
      title={ask.title}
      message={ask.message}
      items={ask.items}
      buttons={ask.buttons}
      onChoose={(k) => {
        if (askRef.current !== ask) return
        askRef.current = null
        setAsk(null)
        ask.resolve(k)
      }}
    />
  )

  if (tabs.length === 0) {
    return (
      <div className="landing">
        <header className="landing-top"><div className="brand"><span className="brand-icon"><IconFileText size={22} /></span> PDF Editor <span className="brand-tag">DESKTOP</span></div><span className="local-badge"><span className="status-dot" /> 로컬 문서 작업 공간</span></header>
        <main className="landing-main">
          <section className="landing-hero">
            <span className="eyebrow">YOUR DOCUMENT WORKSPACE</span>
            <h1>문서에 집중하는 시간.<br /><em>작업은 더 정교하게.</em></h1>
            <p className="hero-description">읽기부터 주석, 페이지 정리까지.<br />PDF 작업에 필요한 도구를 한 공간에서 만나보세요.</p>
            <button className="open-primary" onClick={() => void openFileDialog()}><IconOpen size={19} /> PDF 파일 열기 <kbd>Ctrl O</kbd><IconChevronRight size={17} /></button>
            <span className="drop-hint">이 화면에 PDF 파일을 끌어다 놓아도 됩니다</span>
            <div className="feature-list">
              <div><IconHighlighter size={19} /><strong>생각을 기록</strong><span>형광펜 · 메모 · 그리기</span></div>
              <div><IconColumns size={19} /><strong>페이지 정리</strong><span>회전 · 병합 · 추출</span></div>
              <div><IconLock size={19} /><strong>안전한 저장</strong><span>문서 암호 설정</span></div>
            </div>
          </section>
          <section className="recent-panel">
            <div className="recent-heading"><div><span className="eyebrow">PICK UP WHERE YOU LEFT OFF</span><h2>최근 문서</h2></div><span className="recent-count">{recents.length}개</span></div>
            {recents.length > 0 ? <div className="recent-list">{recents.map((p, i) => <div key={p}><button className="recent-row" title={p} onClick={() => void openNewTab(p)}><span className="recent-file-icon"><IconFileText size={23} /></span><span className="recent-file-info"><strong>{baseName(p)}</strong><small>{p}</small></span><span className="recent-index">0{i + 1}</span><IconChevronRight size={16} /></button><button type="button" aria-label={`${baseName(p)} 최근 목록에서 제거`} onClick={() => { removeRecent(p); setRecents(getRecent()) }}>목록에서 제거</button></div>)}</div> : <div className="recent-empty"><span className="empty-document"><IconFileText size={38} /></span><h3>첫 문서를 기다리고 있어요</h3><p>열었던 문서가 이곳에 표시됩니다.<br />파일을 열고 작업을 시작해보세요.</p></div>}
            <div className="recent-footer"><IconFileText size={14} /> 여러 문서를 탭으로 열고 자유롭게 전환하세요</div>
          </section>
        </main>
        <footer className="landing-footer"><span>PDF Editor <span className="footer-divider">/</span> 나만의 문서 작업 공간</span><span>열기 <kbd>Ctrl O</kbd><span className="footer-divider">·</span> 검색 <kbd>Ctrl F</kbd><span className="footer-divider">·</span> 저장 <kbd>Ctrl S</kbd></span></footer>
        {dialog}
      </div>
    )
  }

  const active = tabs.find((t) => t.id === activeId)

  return (
    <div className="tabs-root">
      <TabBar
        tabs={tabs.map((t) => ({ id: t.id, bundle: t.bundle }))}
        activeId={activeId}
        onSelect={setActiveId}
        onClose={(id) => void closeTab(id)}
        onNewTab={() => void openFileDialog()}
      />
      {active && (
        <TabProvider key={active.id} value={active.bundle}>
          <Workspace onOpenNewTab={() => void openFileDialog()} onCancelLockedTab={() => void closeTab(active.id, true)} />
        </TabProvider>
      )}
      {dialog}
    </div>
  )
}
