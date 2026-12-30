const KEY = 'pdf-editor:recent'
const MAX = 6
const OPEN_KEY = 'pdf-editor:open-tabs'

function readPathList(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim() !== '') : []
  } catch {
    return []
  }
}

export function getRecent(): string[] {
  return readPathList(KEY)
}

export function addRecent(path: string): void {
  if (!path.trim()) return
  try {
    const next = [path, ...getRecent().filter((p) => p !== path)].slice(0, MAX)
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* storage unavailable: recent list just stays empty */
  }
}

export function removeRecent(path: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(getRecent().filter((item) => item !== path)))
  } catch {
    /* keep the existing list if storage is unavailable */
  }
}

export function getOpenTabs(): string[] {
  return readPathList(OPEN_KEY)
}

export function saveOpenTabs(paths: string[]): void {
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify(paths.filter((p) => typeof p === 'string' && p.trim() !== '')))
  } catch {
    /* storage unavailable: nothing to restore next time */
  }
}
