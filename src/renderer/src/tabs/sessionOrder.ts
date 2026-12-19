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
