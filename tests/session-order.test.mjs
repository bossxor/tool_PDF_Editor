import assert from 'node:assert/strict'
import test from 'node:test'
import { sessionPaths, moveSessionTab, trackSessionPath } from '../src/renderer/src/tabs/sessionOrder.ts'

test('sessionPaths keeps tab order and skips tabs without a path', () => {
  const tabs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
  const opened = new Map([['a', '/가.pdf'], ['c', '/다.pdf'], ['d', '']])
  assert.deepEqual(sessionPaths(tabs, opened), ['/가.pdf', '/다.pdf'])
  assert.deepEqual(sessionPaths([], opened), [])
  assert.deepEqual(sessionPaths(tabs, new Map()), [])
})

test('moveSessionTab swaps neighbors and no-ops at edges or unknown ids', () => {
  const tabs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(moveSessionTab(tabs, 'b', -1).map((t) => t.id), ['b', 'a', 'c'])
  assert.deepEqual(moveSessionTab(tabs, 'b', 1).map((t) => t.id), ['a', 'c', 'b'])
  assert.equal(moveSessionTab(tabs, 'a', -1), tabs)
  assert.equal(moveSessionTab(tabs, 'c', 1), tabs)
  assert.equal(moveSessionTab(tabs, 'missing', 1), tabs)
  const empty = []
  assert.equal(moveSessionTab(empty, 'a', 1), empty)
  const only = [{ id: 'only' }]
  assert.equal(moveSessionTab(only, 'only', 1), only)
})

test('trackSessionPath ignores null start and non-path updates', () => {
  let state = { filePath: null, zoom: 1 }
  const subscribers = new Set()
  const store = {
    getState: () => state,
    subscribe(listener) {
      subscribers.add(listener)
      return () => subscribers.delete(listener)
    },
    setState(patch) {
      const previous = state
      state = { ...state, ...patch }
      for (const listener of subscribers) listener(state, previous)
    }
  }
  const changes = []
  const stop = trackSessionPath(store, (path, previous) => changes.push([path, previous]))
  assert.deepEqual(changes, [])
  store.setState({ zoom: 2 })
  assert.deepEqual(changes, [])
  store.setState({ filePath: '/열린.pdf' })
  assert.deepEqual(changes, [['/열린.pdf', null]])
  store.setState({ filePath: '/다른.pdf' })
  assert.deepEqual(changes.at(-1), ['/다른.pdf', '/열린.pdf'])
  stop()
  store.setState({ filePath: '/무시.pdf' })
  assert.equal(changes.length, 2)
})
