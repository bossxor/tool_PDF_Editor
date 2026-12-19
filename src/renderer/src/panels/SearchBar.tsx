import React, { useLayoutEffect, useRef, useState } from 'react'
import { useTab } from '../tabs/TabContext'
import type { SearchHit } from '../../../shared/types'
import { IconSearch, IconChevronUp, IconChevronDown, IconClose } from '../ui/icons'

export default function SearchBar({ onClose }: { onClose: () => void }): React.ReactElement {
  const { api, useDocStore } = useTab()
  const info = useDocStore((s) => s.info)
  const search = useDocStore((s) => s.search)
  const twoPage = useDocStore((s) => s.twoPage)
  const setSearch = useDocStore((s) => s.setSearch)
  const [query, setQuery] = useState('')
  const [phase, setPhase] = useState<'idle' | 'searching' | 'none' | 'ready' | 'failed'>('idle')
  const latest = useRef(0)
  const lastQuery = useRef('')
  useLayoutEffect(() => () => {
    // Tab switches and header/shortcut-close also unmount this search.
    latest.current++
    setSearch(null)
  }, [setSearch])
  const hits = search?.hits ?? []
  const index = search?.index ?? 0

  // Pages are virtualized, so the target may not be mounted: derive the
  // scroll position from page sizes instead of looking the element up.
  const goTo = (hit: SearchHit): void => {
    const viewer = document.querySelector('.viewer') as HTMLElement | null
    const content = document.querySelector('.viewer-content') as HTMLElement | null
    const anyPage = content?.querySelector('.page') as HTMLElement | null
    if (!viewer || !content || !anyPage || !info) return
    const scale = anyPage.getBoundingClientRect().width / info.pages[Number(anyPage.dataset.page)].width
    let y = content.getBoundingClientRect().top - viewer.getBoundingClientRect().top + viewer.scrollTop
    const step = twoPage ? 2 : 1
    for (let i = 0; i < hit.page - (hit.page % step); i += step) {
      y += Math.max(...info.pages.slice(i, i + step).map((p) => p.height)) * scale + 12
    }
    const top = Math.min(...hit.quads.flatMap((q) => [q[1], q[3], q[5], q[7]]))
    viewer.scrollTop = y + top * scale - viewer.clientHeight / 3
  }

  const changeQuery = (text: string): void => {
    latest.current++
    lastQuery.current = ''
    setQuery(text)
    setSearch(null)
    setPhase('idle')
  }

  const runSearch = async (): Promise<void> => {
    const term = query.trim()
    const request = ++latest.current
    lastQuery.current = term
    setSearch(null)
    setPhase(term ? 'searching' : 'idle')
    if (!term) return
    try {
      const result = await api.search(term)
      if (request !== latest.current) return
      setSearch(result.length ? { hits: result, index: 0 } : null)
      setPhase(result.length ? 'ready' : 'none')
      if (result.length > 0) goTo(result[0])
    } catch {
      if (request === latest.current) setPhase('failed')
    }
  }

  const next = (dir: 1 | -1): void => {
    if (hits.length === 0) return
    const n = (index + dir + hits.length) % hits.length
    setSearch({ hits, index: n })
    goTo(hits[n])
  }

  const close = (): void => {
    latest.current++
    setSearch(null)
    onClose()
  }

  return (
    <div id="pdf-document-search" className="search-bar" role="search" aria-label="문서 내 검색"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      <IconSearch size={15} className="tab-icon" />
      <input
        autoFocus
        type="search"
        aria-label="검색어"
        value={query}
        placeholder="검색어 입력"
        onChange={(e) => changeQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          if (e.shiftKey) next(-1)
          else if (hits.length && query.trim() === lastQuery.current) next(1)
          else void runSearch()
        }}
      />
      <button className="wide" onClick={runSearch}>
        검색
      </button>
      <span className="search-count" role="status">
        {hits.length > 0 ? `${index + 1} / ${hits.length}건`
          : phase === 'searching' ? '검색 중…'
          : phase === 'none' ? '검색 결과 없음'
          : phase === 'failed' ? '검색하지 못했습니다.' : ''}
      </span>
      <button onClick={() => next(-1)} disabled={hits.length === 0} title="이전 결과">
        <IconChevronUp size={15} />
      </button>
      <button onClick={() => next(1)} disabled={hits.length === 0} title="다음 결과">
        <IconChevronDown size={15} />
      </button>
      <button onClick={close} title="닫기 (Esc)">
        <IconClose size={14} />
      </button>
    </div>
  )
}
