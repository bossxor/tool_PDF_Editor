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
    .replace("startupInfo: async () => ({ launchedWithFile: false, existing: [] })", "startupInfo: async () => ({ launchedWithFile: false, existing: ['/가.pdf','/나.pdf'] })")
    .replace("const tab = {", "window.pendingSearches = {}; const tab = { search: query => new Promise((resolve,reject) => { window.pendingSearches[query] = {resolve,reject} }),")
  await page.addInitScript({ content: bridge })
  await page.goto(url + '/')
  await page.locator('.tab-select[aria-pressed=true]').filter({ hasText:'나.pdf' }).waitFor()
  await page.locator('.page img').first().waitFor()
  const header = page.locator('.header-search')
  const input = page.locator('.search-bar input')
  const count = page.locator('.search-count')
  const request = async query => {
    await input.fill(query)
    await input.press('Enter')
    await page.waitForFunction(value => !!window.pendingSearches[value], query)
  }
  const finish = async (query, hits) => page.evaluate(({query,hits}) => {
    window.pendingSearches[query].resolve(Array.from({length:hits},(_,i)=>({
      page: 0,
      quads: [[10, 20 + i*20, 100, 20 + i*20, 10, 30 + i*20, 100, 30 + i*20]]
    })))
  }, {query,hits})
  await header.click()
  await request('old')
  await request('new')
  await finish('new', 2)
  await page.getByText('1 / 2건', {exact:true}).waitFor()
  await finish('old', 1)
  await page.waitForTimeout(80)
  assert.equal((await count.innerText()).trim(), '1 / 2건', 'late older matches must not replace current matches')
  await request('cleared')
  await input.fill('')
  await finish('cleared', 1)
  await page.waitForTimeout(80)
  assert.equal((await count.innerText()).trim(), '', 'cleared input must invalidate pending matches')
  assert.equal(await page.locator('.search-hit').count(), 0)
  await request('closed')
  await header.click()
  await finish('closed', 1)
  await page.waitForTimeout(80)
  assert.equal(await input.count(), 0)
  assert.equal(await page.locator('.search-hit').count(), 0, 'late result after header close must not leave hidden highlights')
  await header.click()
  await request('owner-na')
  await page.locator('.tab-select').filter({hasText:'가.pdf'}).click()
  await finish('owner-na', 1)
  await page.waitForTimeout(80)
  assert.equal(await page.locator('.search-hit').count(), 0, 'another document must not inherit search matches')
  await page.locator('.tab-select').filter({hasText:'나.pdf'}).click()
  assert.equal(await page.locator('.search-hit').count(), 0, 'switching back must not display stale closed-panel results')
  await header.click()
  await request('failure')
  await page.evaluate(() => window.pendingSearches.failure.reject(new Error('synthetic IPC error')))
  await page.getByText('검색하지 못했습니다.', {exact:true}).waitFor()
  await request('empty')
  await finish('empty', 0)
  await page.getByText('검색 결과 없음', {exact:true}).waitFor()
  await request('retry')
  await finish('retry', 1)
  await page.getByText('1 / 1건', {exact:true}).waitFor()
  await page.locator('.search-bar button[title="다음 결과"]').focus()
  await page.keyboard.press('Escape')
  assert.equal(await input.count(), 0)
  assert(await header.evaluate(el => document.activeElement === el), 'Escape from search controls restores the header trigger')
  console.log('PASS: Chromium per-document search lifecycle, stale/cleared/closed response rejection, retry, and Escape focus')
} finally {
  await browser.close()
  server.close()
}
