import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const root = process.cwd()
const publicRoot = resolve(root, 'out/renderer')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.otf': 'font/otf' }
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname
  const file = resolve(publicRoot, '.' + (pathname === '/' ? '/index.html' : pathname))
  if (!file.startsWith(publicRoot + sep)) return res.writeHead(404).end()
  try {
    const type = types[extname(file)]
    if (type) res.setHeader('Content-Type', type)
    res.end(await readFile(file))
  } catch { res.writeHead(404).end() }
})
const browser = await chromium.launch(process.env.CHROMIUM_BIN
  ? { executablePath: process.env.CHROMIUM_BIN, args: ['--no-sandbox','--disable-dev-shm-usage'] }
  : {})
try {
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
  const url = 'http://127.0.0.1:' + server.address().port
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await context.route('**/*', route => route.request().url().startsWith(url + '/') ? route.continue() : route.abort())
  let bridge = (await readFile(join(root, 'scripts/ui-smoke-preload.cjs'), 'utf8'))
    .replace("const { contextBridge } = require('electron')", "const contextBridge={exposeInMainWorld:(key,value)=>window[key]=value}; window.Buffer={from:s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))}")
    .replace("startupInfo: async () => ({ launchedWithFile: false, existing: [] })", "startupInfo: async () => ({ launchedWithFile: false, existing: ['/synthetic.pdf'] })")
    .replace("const tab = {", "window.printCalls = []; const tab = { print: async options => { window.printCalls.push(options); await new Promise(r => window.finishPrint = r) },")
  await page.addInitScript({ content: bridge })
  await page.goto(url + '/')
  await page.locator('.page img').first().waitFor()
  const open = page.locator('.toolbar button[title^="인쇄"]')
  await open.click()
  let dialog = page.locator('.modal')
  await dialog.getByRole('radio', {name:'범위'}).check()
  const range = dialog.getByPlaceholder('예: 1-3,5')
  const submit = dialog.getByRole('button', {name:'인쇄',exact:true})
  for (const invalid of ['1-2,abc','0','41','4-2','1,41',' ']) {
    await range.fill(invalid)
    await submit.click()
    assert.equal(await page.evaluate(() => window.printCalls.length), 0, 'invalid range must never call print, even if a subset could be parsed')
    await dialog.getByRole('alert').waitFor()
    assert(await range.evaluate(el => document.activeElement === el), 'invalid range focus should stay in the field')
  }
  await page.keyboard.press('Escape')
  assert.equal(await dialog.count(), 0)
  assert(await open.evaluate(el => document.activeElement === el), 'Escape restores print toolbar focus')
  await open.click()
  dialog = page.getByRole('dialog',{name:'인쇄'})
  await dialog.getByRole('radio',{name:'범위'}).check()
  await dialog.getByPlaceholder('예: 1-3,5').fill('2 - 4, 7, 4')
  await dialog.getByRole('checkbox',{name:'주석 포함'}).uncheck()
  await dialog.getByRole('button',{name:'인쇄',exact:true}).click()
  await page.waitForFunction(() => window.printCalls.length === 1)
  assert.deepEqual(await page.evaluate(() => window.printCalls[0]), {pages:'2 - 4, 7, 4',includeAnnots:false,currentPage:0})
  for (const key of ['Tab','Shift+Tab','Enter','Escape']) {
    await page.keyboard.press(key)
    assert(await dialog.evaluate(el => el.contains(document.activeElement)), 'pending print owns keyboard focus')
  }
  assert.equal(await page.evaluate(() => window.printCalls.length), 1)
  await page.evaluate(() => window.finishPrint())
  await dialog.waitFor({state:'hidden'})
  assert(await open.evaluate(el => document.activeElement === el))
  console.log('PASS: Chromium malformed ranges blocked without printer calls; dialog focus safe; valid range and unchecked annotations forwarded once to mock')

} finally {
  await browser.close()
  server.close()
}
