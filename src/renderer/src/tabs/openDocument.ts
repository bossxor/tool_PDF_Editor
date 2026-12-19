import type { TabBundle } from './TabContext'

// Opens `path` into `bundle`'s own doc/annot/tool stores. Deliberately NOT
// tied to any component's mount lifecycle — it's called right when a tab is
// created, so a document keeps loading even while its tab sits in the
// background (React only mounts the Workspace for the active tab).
export async function openDocumentInBundle(bundle: TabBundle, path: string): Promise<boolean> {
  const { api, useDocStore, useAnnotStore, useToolStore } = bundle
  const doc = useDocStore.getState()
  const annot = useAnnotStore.getState()

  doc.setLoading(true)
  doc.setError(null)
  try {
    const result = await api.openPath(path)
    if (!result.ok) {
      useDocStore.getState().setError(result.error ?? '파일을 열 수 없습니다.')
      return false
    }
    const details = result.needsPassword ? null : await Promise.all([api.getInfo(), api.getOutline()] as const)
    useDocStore.getState().setOpened(path, result.needsPassword)
    if (details) useDocStore.getState().setInfo(...details)
    annot.reset()
    useToolStore.getState().setTool('select')
    if (details) {
      // History is supplemental; a transient history error cannot undo a valid open.
      await useAnnotStore.getState().refreshHistory().catch(() => undefined)
    }
    return true
  } catch (error) {
    useDocStore.getState().setError(`문서를 열 수 없습니다. ${error instanceof Error ? error.message : String(error)}`)
    return false
  } finally {
    useDocStore.getState().setLoading(false)
  }
}

export async function loadInfoInBundle(bundle: TabBundle): Promise<void> {
  const { api, useDocStore, useAnnotStore } = bundle
  const [docInfo, outline] = await Promise.all([api.getInfo(), api.getOutline()])
  useDocStore.getState().setInfo(docInfo, outline)
  useAnnotStore.getState().reset()
  await useAnnotStore.getState().refreshHistory()
}
