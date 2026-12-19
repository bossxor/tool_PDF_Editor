export function sessionPaths(tabs: ReadonlyArray<{ id: string }>, openedPaths: ReadonlyMap<string, string>): string[] {
  return tabs.flatMap(({ id }) => {
    const path = openedPaths.get(id)
    return path ? [path] : []
  })
}

export function moveSessionTab<T extends { id: string }>(tabs: T[], id: string, offset: -1 | 1): T[] {
  const from = tabs.findIndex((tab) => tab.id === id)
  const to = from + offset
  if (from < 0 || to < 0 || to >= tabs.length) return tabs
  const next = tabs.slice()
  ;[next[from], next[to]] = [next[to], next[from]]
  return next
}

type FilePathState = { filePath: string | null }

export function trackSessionPath(
  store: {
    getState: () => FilePathState
    subscribe: (listener: (state: FilePathState, previous: FilePathState) => void) => () => void
  },
  update: (path: string | null, previousPath: string | null) => void
): () => void {
  // Only called after a confirmed document open. Save As updates this store
  // after its target is written; non-path updates must not rewrite recents.
  const first = store.getState().filePath
  if (first) update(first, null)
  return store.subscribe((state, previous) => {
    if (state.filePath !== previous.filePath) {
      update(state.filePath, previous.filePath)
    }
  })
}
