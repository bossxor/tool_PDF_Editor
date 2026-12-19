import assert from 'node:assert/strict'
import { openDocumentInBundle } from '../src/renderer/src/tabs/openDocument.ts'
import { addRecent, removeRecent, getRecent, saveOpenTabs, getOpenTabs } from '../src/renderer/src/tabs/recent.ts'

import { sessionPaths, moveSessionTab, trackSessionPath } from '../src/renderer/src/tabs/sessionOrder.ts'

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
infoFailed.state.path = '/already-open.pdf'
assert.equal(await openDocumentInBundle(infoFailed.bundle, '/failed.pdf'), false)
assert.equal(infoFailed.state.path, '/already-open.pdf', 'metadata failure must not overwrite document state')
addRecent('/보고.pdf')
addRecent('/old.pdf')
removeRecent('/old.pdf')
assert.deepEqual(getRecent(), ['/보고.pdf'])

const pendingById = new Map()
let tabs = [{id:'first'}, {id:'second'}, {id:'failure'}]
const openedPaths = new Map()
const openAndPersist = async (id, path) => {
  const item = fixture(() => new Promise(resolve => pendingById.set(id, resolve)))
  if (await openDocumentInBundle(item.bundle, path) && tabs.some(t => t.id === id)) {
    openedPaths.set(id, path)
    saveOpenTabs(sessionPaths(tabs, openedPaths))
  }
}
const first = openAndPersist('first', '/가.pdf')
const second = openAndPersist('second', '/나.pdf')
const failure = openAndPersist('failure', '/failed.pdf')
pendingById.get('second')({ ok: true, needsPassword: false })
await second
assert.deepEqual(getOpenTabs(), ['/나.pdf'])
pendingById.get('failure')({ ok: false })
await failure
assert.deepEqual(getOpenTabs(), ['/나.pdf'])
pendingById.get('first')({ ok: true, needsPassword: false })
await first
assert.deepEqual(getOpenTabs(), ['/가.pdf', '/나.pdf'])
tabs = moveSessionTab(tabs, 'second', -1)
saveOpenTabs(sessionPaths(tabs, openedPaths))
const restart = getOpenTabs()
assert.deepEqual(restart, ['/나.pdf', '/가.pdf'])
tabs = tabs.filter(t => t.id !== 'second')
openedPaths.delete('second')
saveOpenTabs(sessionPaths(tabs, openedPaths))
assert.deepEqual(getOpenTabs(), ['/가.pdf'])
assert.deepEqual(restart, ['/나.pdf', '/가.pdf'])

let fileState = { filePath: '/원본.pdf', loading: false }
const subscribers = new Set()
const fileStore = {
  getState: () => fileState,
  subscribe(listener) { subscribers.add(listener); return () => subscribers.delete(listener) },
  setState(patch) {
    const previous = fileState
    fileState = { ...fileState, ...patch }
    for (const listener of subscribers) listener(fileState, previous)
  }
}
const changes = []
let newLaunch = [{id:'saving'}]
const persisted = new Map()
const untrack = trackSessionPath(fileStore, (path, previousPath) => {
  changes.push([path, previousPath])
  if (path) persisted.set('saving', path)
  else persisted.delete('saving')
  saveOpenTabs(sessionPaths(newLaunch, persisted))
})
fileStore.setState({ loading: true })
assert.deepEqual(changes, [['/원본.pdf', null]])
fileStore.setState({ filePath: '/복사본.pdf' })
assert.deepEqual(getOpenTabs(), ['/복사본.pdf'])
assert.deepEqual(changes.at(-1), ['/복사본.pdf', '/원본.pdf'])
fileStore.setState({ filePath: null })
assert.deepEqual(getOpenTabs(), [], 'cancel/reset must clear registered paths')
untrack()
newLaunch = []
persisted.clear()
saveOpenTabs(sessionPaths(newLaunch, persisted))
fileStore.setState({ filePath: '/closed-tab-should-not-return.pdf' })
assert.deepEqual(getOpenTabs(), [])
