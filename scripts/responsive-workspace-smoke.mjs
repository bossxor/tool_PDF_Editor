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
    .replaceAll('pageCount: 40','pageCount: 400').replaceAll('length: 40','length: 400')
    .replace("startupInfo: async () => ({ launchedWithFile: false, existing: [] })", "startupInfo: async () => ({ launchedWithFile: false, existing: Array.from({length:10},(_,i)=>'/가나다가나다가나다 긴 문서 '+(i+1)+'.pdf') })")
    .replace("isDirty: async () => false", "isDirty: async () => !!window.testIsDirty, save: async () => { window.testSaveCalls=(window.testSaveCalls||0)+1; return {ok:true} }")
  await cdp('Page.enable')
  await cdp('Page.bringToFront')
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: bridge })
  const url='http://127.0.0.1:' + server.address().port + '/'
  const send = async (key, code, windowsVirtualKeyCode, text, modifiers=0) => {
    const base = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers }
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(text ? { text, unmodifiedText: text } : {}) })
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }
  const matrix = [[320,650,1],[390,844,1],[195,422,2],[1440,900,1]]
  for (const [width,height,deviceScaleFactor] of matrix) {
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false})
    await cdp('Page.navigate',{url})
    await wait("document.querySelectorAll('.tab-item').length === 10 && document.querySelector('.status-detail')?.textContent.includes('400') && !!document.querySelector('.page img')")
    const readMetrics = () => js(`(() => {
      const r = q => { const el=document.querySelector(q); if(!el)return null; const b=el.getBoundingClientRect(); return [b.left,b.right,b.top,b.bottom,b.width].map(n=>Math.round(n)); };
      return { viewport:[innerWidth,innerHeight], htmlWidth:document.documentElement.scrollWidth,
        viewer:r('.viewer'), sidebar:r('.sidebar'), pane:r('.property-panel'), tab:r('.tab-item.active'), tabbar:r('.tab-bar'),
        print:r('.toolbar button[title^="인쇄"]'), edit:r('.toolbar button[title="편집 모드로 전환"]'),
        controls:r('.modal-actions'), dialog:r('.modal.confirm'),
        buttons:[...document.querySelectorAll('.modal-actions button')].map(b=>{const x=b.getBoundingClientRect();return [Math.round(x.left),Math.round(x.right),Math.round(x.top),Math.round(x.bottom)]}),
        scrollbar:document.querySelector('.tab-bar').scrollLeft, active:document.activeElement?.textContent?.trim()?.slice(0,30)
      };
    })()`)
    const read = await readMetrics()
    if (width <= 760) {
      await js(`[...document.querySelectorAll('.compact-workspace-actions button')].find(b=>b.textContent==='편집')?.focus()`)
      await send('Enter','Enter',13,'\r')
    } else {
      await js(`document.querySelector('.toolbar button[title="편집 모드로 전환"]').click()`)
    }
    await wait(`!!document.querySelector('.toolbar button[title="사각형 (R)"]')`)
    await js(`document.querySelector('.toolbar button[title="사각형 (R)"]').focus()`)
    await send('Enter','Enter',13,'\r')
    await wait("!!document.querySelector('.property-panel')")
    const edit = await readMetrics()
    if (width <= 760) {
      assert.equal(read.viewer[4],width,'reading canvas must use full compact width')
      assert.equal(edit.viewer[4],width,'editing canvas must use full compact width')
      assert.equal(edit.pane[4],0,'styles should start collapsed at compact width')
      await js("document.querySelector('[aria-controls=workspace-style]').focus()")
      await send('Enter','Enter',13,'\r')
      await wait("document.querySelector('#workspace-style').dataset.open==='true'")
      assert((await readMetrics()).pane[4]>0,'annotation style drawer still opens')
      assert.equal((await readMetrics()).viewer[4],width,'overlay must not resize canvas')
      await send('Escape','Escape',27)
      await wait("document.querySelector('#workspace-style').dataset.open==='false'")
      assert.equal(await js("document.activeElement.getAttribute('aria-controls')"),'workspace-style')
      await js("document.querySelector('[aria-controls=workspace-pages]').focus()")
      await send('Enter','Enter',13,'\r')
      await wait("document.querySelector('#workspace-pages').dataset.open==='true'")
      assert((await readMetrics()).sidebar[4]>0,'page drawer still opens')
      await send('Escape','Escape',27)
      await wait("document.querySelector('#workspace-pages').dataset.open==='false'")
      assert.equal(await js("document.activeElement.getAttribute('aria-controls')"),'workspace-pages')
      await send('Enter','Enter',13,'\r')
      await wait("document.querySelector('#workspace-pages').dataset.open==='true'")
      await js("document.querySelectorAll('#workspace-pages .thumb')[1].click()")
      await wait("document.querySelector('#workspace-pages').dataset.open==='false' && document.querySelector('.status-detail').textContent.includes('2 / 400')")
    } else {
      assert.equal(read.sidebar[4],214,'wide reading sidebar stays visible')
      assert.equal(edit.pane[4],242,'wide edit style panel stays visible')
      assert.equal(edit.viewer[4],984,'1440 desktop drawing layout is unchanged')
    }
    for (const snapshot of [read,edit]) {
      assert(snapshot.htmlWidth<=width,'document must not spill horizontally')
      assert(snapshot.tab[0]>=snapshot.tabbar[0]-1 && snapshot.tab[1]<=snapshot.tabbar[1]+1,'selected tab remains visible in the strip')
    }
    await js("window.testIsDirty=true; document.querySelector('.tab-item.active .tab-close').focus()")
    await send('Enter','Enter',13,'\r')
    await wait("!!document.querySelector('.modal.confirm')")
    await delay(180)
    const dialog = await readMetrics()
    assert(dialog.dialog[0]>=0 && dialog.dialog[1]<=width && dialog.dialog[2]>=0 && dialog.dialog[3]<=height,'dialog fits the viewport')
    assert(dialog.buttons.every(b=>b[0]>=0&&b[1]<=width&&b[2]>=0&&b[3]<=height),'all confirmation actions are fully visible')
    if(width<=300) assert(dialog.buttons[0][2]<dialog.buttons[1][2]&&dialog.buttons[1][2]<dialog.buttons[2][2],'actions stack in reading order at 200% geometry')
    const shot = await cdp('Page.captureScreenshot',{format:'png'})
    if (process.env.PDF_EDITOR_SHOT_DIR) {
      const { writeFile } = await import('node:fs/promises')
      await writeFile(join(process.env.PDF_EDITOR_SHOT_DIR, `pdf-${width}.png`), Buffer.from(shot.data,'base64'))
    }
    await send('Escape','Escape',27)
    await wait("!document.querySelector('.modal.confirm')")
    assert.equal(await js("window.testSaveCalls||0"),0,'Escape does not save or close the tab')
    assert.equal(await js("document.activeElement.getAttribute('aria-label')"),'가나다가나다가나다 긴 문서 10.pdf 닫기')
    assert.equal(await js("document.querySelectorAll('.tab-item').length"),10)
    console.log(JSON.stringify({width,height,deviceScaleFactor,readCanvas:read.viewer[4],editCanvas:edit.viewer[4],dialog:dialog.dialog,buttons:dialog.buttons,selectedTab:read.tab}))
  }
} finally {
  ws?.close()
  browser.kill()
  server.close()
  if (browser.exitCode === null) await new Promise(resolveExit => browser.once('exit', resolveExit))
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
