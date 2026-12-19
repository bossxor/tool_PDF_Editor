import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'

const chromium = process.env.PDF_EDITOR_CHROMIUM_PATH
assert(chromium, 'Set PDF_EDITOR_CHROMIUM_PATH to a locally vetted Chromium executable')
const root = process.cwd()
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.otf': 'font/otf' }
const publicRoot = resolve(root, 'out/renderer')
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  const file = resolve(publicRoot, '.' + (path === '/' ? '/index.html' : path))
  if (file !== publicRoot && !file.startsWith(publicRoot + sep)) { res.writeHead(404).end(); return }
  try {
    const type = types[extname(file)]
    if (type) res.setHeader('Content-Type', type)
    res.end(await readFile(file))
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
const profile = await mkdtemp(join(tmpdir(), 'pdf-tab-keyboard-'))
const browser = spawn(chromium, ['--headless', '--no-sandbox', '--disable-gpu', '--disable-background-networking', '--disable-dev-shm-usage', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' })
let ws
const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms))
try {
  let port
  for (let i = 0; i < 100 && !port; i++) {
    try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0] }
    catch { await delay(40) }
  }
  assert(port, 'Chromium did not start the disposable CDP session')
  const [tab] = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((onOpen, reject) => {
    ws.addEventListener('open', onOpen, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  const calls = new Map()
  let count = 0
  ws.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    if (!calls.has(id)) return
    const [resolveCall, reject] = calls.get(id)
    calls.delete(id)
    if (error) reject(error)
    else resolveCall(result)
  }
  const cdp = (method, params = {}) => new Promise((resolveCall, reject) => {
    const id = ++count
    calls.set(id, [resolveCall, reject])
    ws.send(JSON.stringify({ id, method, params }))
  })
  const js = async expression => {
    const response = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text)
    return response.result.value
  }
  const wait = async expression => {
    for (let index = 0; index < 100; index++) {
      if (await js(expression)) return
      await delay(30)
    }
    assert.fail('Timed out: ' + expression)
  }
  let bridge = (await readFile(join(root, 'scripts/ui-smoke-preload.cjs'), 'utf8'))
    .replace("const { contextBridge } = require('electron')", "const contextBridge={exposeInMainWorld:(key,value)=>window[key]=value}; window.Buffer={from:s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))}")
    .replace("startupInfo: async () => ({ launchedWithFile: false, existing: [] })", "startupInfo: async () => ({ launchedWithFile: false, existing: ['/가.pdf','/나.pdf'] })")
    .replace("isDirty: async () => false", "isDirty: async () => !!window.testIsDirty, save: async () => { window.testSaveCalls=(window.testSaveCalls||0)+1; return {ok:true} }")
  bridge = bridge.replace("needsPassword: false", "needsPassword: !!window.testLocked")
  bridge = bridge.replace('listAnnots: async () => []', "listAnnots: async page => page === 0 ? [{ id:'qa-square',type:'Square',rect:[10,20,90,100], style:{stroke:[1,0,0],width:1,opacity:1} }] : [], deleteAnnot: async () => { window.deletedAnnots = (window.deletedAnnots || 0) + 1 }")
  await cdp('Page.enable')
  await cdp('Page.bringToFront')
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: bridge })
  await cdp('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' })
  await wait("document.querySelectorAll('.tab-item').length === 2 && document.querySelector('.status-path')?.textContent === '/나.pdf'")
  const tabsReachable = await js("[...document.querySelectorAll('.tab-item')].map(item => [item.querySelector('.tab-select')?.tagName || item.tagName,item.querySelector('.tab-select')?.tabIndex ?? item.tabIndex])")
  assert.deepEqual(tabsReachable, [['BUTTON',0],['BUTTON',0]], 'both document tabs must be native keyboard controls')
  await js("document.querySelector('.tab-select').focus()")
  assert.equal(await js("document.activeElement.textContent.trim()"), '가.pdf')
  const send = async (key, code, windowsVirtualKeyCode, text, modifiers=0) => {
    const base = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers }
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(text ? { text, unmodifiedText: text } : {}) })
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }
  await js("document.querySelector('.toolbar button[title=\"편집 모드로 전환\"]').click()")
  await wait("!!document.querySelector('svg rect[stroke=transparent]')")
  await js("Element.prototype.setPointerCapture=()=>{}; document.querySelector('svg rect[stroke=transparent]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); document.querySelector('svg rect[stroke=transparent]').dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))")
  await wait("!!document.querySelector('svg rect[stroke-dasharray]')")
  await send('S','KeyS',83,undefined,10)
  await wait("!!document.querySelector('.modal')")
  await js("document.querySelector('.modal button').focus()")
  await send('Delete','Delete',46)
  assert.equal(await js("window.deletedAnnots || 0"), 0, 'a focused save dialog must not delete the selected annotation')
  await js("document.querySelector('.modal button').click()")
  await send('Delete','Delete',46)
  assert.equal(await js("window.deletedAnnots || 0"), 1, 'Delete still works after closing the dialog')
  await js("document.querySelector('.toolbar button[title=\"뷰어로 돌아가기\"]').click()")
  await js("window.testIsDirty=true; document.querySelector('.tab-close').focus()")
  await send('Enter', 'Enter', 13, '\r')
  await wait("document.querySelector('.modal.confirm')?.textContent.includes('가.pdf')")
  await send('w', 'KeyW', 87, undefined, 2)
  await delay(120)
  assert.equal(await js("document.querySelector('.modal.confirm')?.textContent.includes('가.pdf')"), true, 'Ctrl+W must not replace the inactive tab confirmation with another document')
  assert.equal(await js("document.querySelectorAll('.tab-item').length"), 2)
  await send('s', 'KeyS', 83, undefined, 2)
  assert.equal(await js("window.testSaveCalls||0"), 0, 'background save shortcut is suppressed while confirming')
  await send('Escape', 'Escape', 27)
  await wait("!document.querySelector('.modal.confirm')")
  assert.equal(await js("document.activeElement.getAttribute('aria-label')"), '가.pdf 닫기')
  await js("window.testIsDirty=false; document.querySelector('.tab-select').focus()")
  await send('Enter', 'Enter', 13, '\r')
  await wait("document.querySelector('.status-path')?.textContent === '/가.pdf'")
  assert.equal(await js("document.activeElement.getAttribute('aria-pressed')"), 'true')
  await send('Tab', 'Tab', 9)
  assert.equal(await js("document.activeElement.getAttribute('aria-label')"), '가.pdf 닫기')
  await send('Enter', 'Enter', 13, '\r')
  await wait("document.querySelectorAll('.tab-item').length === 1 && document.querySelector('.status-path')?.textContent === '/나.pdf'")
  assert.equal(await js("document.querySelector('.tab-select').getAttribute('aria-pressed')"), 'true')
  assert.equal(await js("document.activeElement === document.querySelector('.tab-select')"), true, 'closing a focused clean tab restores focus to the surviving tab')
  await js("window.testIsDirty=true; document.querySelector('.tab-close').focus()")
  await send('Enter', 'Enter', 13, '\r')
  await wait("!!document.querySelector('.modal.confirm')")
  assert.equal(await js("document.activeElement.textContent"), '취소', 'dirty confirmation defaults to the safe action')
  assert.equal(await js("document.activeElement.closest('.modal').getAttribute('aria-modal')"), 'true')
  await send('Enter', 'Enter', 13, '\r')
  await wait("!document.querySelector('.modal.confirm')")
  assert.equal(await js("window.testSaveCalls || 0"), 0, 'Enter on Cancel must not invoke Save')
  assert.equal(await js("document.querySelectorAll('.tab-item').length"), 1, 'Enter on Cancel must keep the document open')
  assert.equal(await js("document.activeElement.getAttribute('aria-label')"), '나.pdf 닫기', 'cancel restores focus to tab close')
  await send('Enter', 'Enter', 13, '\r')
  await wait("!!document.querySelector('.modal.confirm')")
  await send('Tab', 'Tab', 9)
  assert.equal(await js("document.activeElement.textContent"), '저장 안 함')
  await send('Tab', 'Tab', 9)
  assert.equal(await js("document.activeElement.textContent"), '저장 후 닫기')
  await send('Tab', 'Tab', 9)
  assert.equal(await js("document.activeElement.textContent"), '취소', 'Tab wraps within the dialog')
  await send('Escape', 'Escape', 27)
  await wait("!document.querySelector('.modal.confirm')")
  assert.equal(await js("window.testSaveCalls || 0"), 0, 'Escape must not save')
  await send('Enter', 'Enter', 13, '\r')
  await wait("!!document.querySelector('.modal.confirm')")
  await send('Tab', 'Tab', 9)
  await send('Tab', 'Tab', 9)
  await send('Enter', 'Enter', 13, '\r')
  await wait("!!document.querySelector('.open-primary')")
  assert.equal(await js("document.activeElement === document.querySelector('.open-primary')"), true, 'closing the last focus-owned tab focuses the landing Open control')
  assert.equal(await js("window.testSaveCalls"), 1, 'explicitly focused Save still saves exactly once')
  await js("window.testLocked=true; document.querySelector('.open-primary').click()")
  await wait("document.activeElement?.type === 'password'")
  // Real key events (not fill/insertText) traverse the global capture guard.
  for (const [key, code, vk] of [['a','KeyA',65], ['Z','KeyZ',90], ['7','Digit7',55]]) {
    await send(key, code, vk, key)
  }
  assert.equal(await js("document.activeElement.value"), 'aZ7', 'document dialog must preserve mixed-case typing')
  await send('s','KeyS',83,undefined,2)
  assert.equal(await js("window.testSaveCalls"), 1, 'Ctrl+S must still not reach the workspace')
  await send('Tab', 'Tab', 9, undefined, 8)
  assert.equal(await js("document.activeElement.textContent"), '확인', 'backward Tab stays inside the file prompt')
  await send('Tab', 'Tab', 9)
  assert.equal(await js("document.activeElement.type"), 'password', 'forward Tab returns to the field')
  await send('Tab', 'Tab', 9)
  await send('Escape', 'Escape', 27)
  await wait("!document.querySelector('input[type=password]') && document.activeElement === document.querySelector('.open-primary')")
  console.log('PASS: Chromium tab selection/close focus, cross-document modal guard, Cancel/Escape safe, explicit Save works once')
} finally {
  ws?.close()
  browser.kill()
  server.close()
  if (browser.exitCode === null) await new Promise(resolveExit => browser.once('exit', resolveExit))
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
