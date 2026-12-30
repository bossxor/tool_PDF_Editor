import assert from 'node:assert/strict'
import test from 'node:test'
import { addRecent, removeRecent, getRecent, saveOpenTabs, getOpenTabs } from '../src/renderer/src/tabs/recent.ts'

const memory = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => { memory.set(key, value) },
    removeItem: (key) => { memory.delete(key) }
  },
  configurable: true
})

test.beforeEach(() => {
  memory.clear()
})

test('addRecent moves duplicates to the front and caps at 6', () => {
  for (const path of ['/a.pdf', '/b.pdf', '/c.pdf', '/d.pdf', '/e.pdf', '/f.pdf', '/g.pdf']) {
    addRecent(path)
  }
  assert.deepEqual(getRecent(), ['/g.pdf', '/f.pdf', '/e.pdf', '/d.pdf', '/c.pdf', '/b.pdf'])
  addRecent('/c.pdf')
  assert.deepEqual(getRecent(), ['/c.pdf', '/g.pdf', '/f.pdf', '/e.pdf', '/d.pdf', '/b.pdf'])
})

test('empty or whitespace paths never enter recent or open-tabs lists', () => {
  addRecent('')
  addRecent('   ')
  addRecent('/ok.pdf')
  assert.deepEqual(getRecent(), ['/ok.pdf'])
  saveOpenTabs(['', '  ', '/open.pdf'])
  assert.deepEqual(getOpenTabs(), ['/open.pdf'])
})

test('corrupt or non-array storage reads as empty lists', () => {
  memory.set('pdf-editor:recent', '{')
  memory.set('pdf-editor:open-tabs', '{"not":"array"}')
  assert.deepEqual(getRecent(), [])
  assert.deepEqual(getOpenTabs(), [])
  memory.set('pdf-editor:recent', JSON.stringify(['/a.pdf', 3, null, '', '  ', '/b.pdf']))
  assert.deepEqual(getRecent(), ['/a.pdf', '/b.pdf'])
})

test('removeRecent ignores missing paths and leaves others', () => {
  addRecent('/a.pdf')
  addRecent('/b.pdf')
  removeRecent('/missing.pdf')
  assert.deepEqual(getRecent(), ['/b.pdf', '/a.pdf'])
  removeRecent('/a.pdf')
  assert.deepEqual(getRecent(), ['/b.pdf'])
})

test('storage write failures leave existing lists unchanged', () => {
  addRecent('/kept.pdf')
  const broken = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: () => { throw new Error('quota') }
  }
  Object.defineProperty(globalThis, 'localStorage', { value: broken, configurable: true })
  addRecent('/new.pdf')
  removeRecent('/kept.pdf')
  saveOpenTabs(['/x.pdf'])
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => { memory.set(key, value) }
    },
    configurable: true
  })
  assert.deepEqual(getRecent(), ['/kept.pdf'])
  assert.deepEqual(getOpenTabs(), [])
})
