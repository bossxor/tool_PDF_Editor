import assert from 'node:assert/strict'
import { openDocumentInBundle } from '../src/renderer/src/tabs/openDocument.ts'
import { addRecent, removeRecent, getRecent } from '../src/renderer/src/tabs/recent.ts'

const memory = new Map()
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value)
}})
function fixture(openPath, getInfo = async () => ({ pages: 1 })) {
  const state = { path: null, loading: false, error: null,
    setLoading(v) { this.loading = v }, setError(v) { this.error = v },
    setOpened(v) { this.path = v }, setInfo() {} }
  const anno = { reset() {}, async refreshHistory() {} }
  return { state, bundle: { api: { openPath, getInfo, getOutline: async () => [] },
    useDocStore: { getState: () => state }, useAnnotStore: { getState: () => anno },
    useToolStore: { getState: () => ({ setTool() {} }) } } }
}
let ready
const slow = fixture(() => new Promise(resolve => { ready = resolve }))
const pending = openDocumentInBundle(slow.bundle, '/보고.pdf')
assert.equal(slow.state.path, null)
ready({ ok: true, needsPassword: false })
assert.equal(await pending, true)
assert.equal(slow.state.path, '/보고.pdf')
assert.equal(slow.state.loading, false)
const bad = fixture(async () => ({ ok: false }))
assert.equal(await openDocumentInBundle(bad.bundle, '/missing.pdf'), false)
assert.equal(bad.state.path, null)
const infoFailed = fixture(async () => ({ ok: true }), async () => { throw new Error('oops') })
assert.equal(await openDocumentInBundle(infoFailed.bundle, '/failed.pdf'), false)
addRecent('/보고.pdf')
addRecent('/old.pdf')
removeRecent('/old.pdf')
assert.deepEqual(getRecent(), ['/보고.pdf'])
