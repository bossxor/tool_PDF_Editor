import { BrowserWindow } from 'electron'
import type { EngineClient } from './engine-client'
import { parsePrintPageRange } from '../shared/printRange'
import { isPrintCancelled, printFailureMessage } from '../shared/printErrors'

export interface PrintOptions {
  pages: 'all' | 'current' | string // "1-3,5"
  includeAnnots: boolean
  currentPage: number
}

export async function printDocument(_parent: BrowserWindow, engine: EngineClient, opts: PrintOptions): Promise<void> {
  const info = await engine.getInfo()
  let indices: number[] | null
  if (opts.pages === 'all') indices = info.pages.map((_, i) => i)
  else if (opts.pages === 'current') indices = [opts.currentPage]
  else indices = parsePrintPageRange(opts.pages, info.pageCount)
  if (!indices?.length || indices.some((i) => !Number.isInteger(i) || i < 0 || i >= info.pageCount)) {
    throw new Error('인쇄할 페이지 범위를 확인하세요.')
  }

  const DPI_SCALE = 300 / 72
  const imgs: { dataUrl: string; w: number; h: number }[] = []
  for (const idx of indices) {
    const page = await engine.loadPageForPrint(idx, DPI_SCALE, opts.includeAnnots)
    imgs.push({ dataUrl: `data:image/png;base64,${page.png.toString('base64')}`, w: page.width, h: page.height })
  }

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    * { margin:0; padding:0; }
    .sheet { page-break-after: always; display:flex; align-items:center; justify-content:center; }
    .sheet:last-child { page-break-after: auto; }
    img { width:100%; height:100%; display:block; }
    @page { margin: 0; }
  </style></head><body>
    ${imgs.map((im) => `<div class="sheet"><img src="${im.dataUrl}" /></div>`).join('')}
  </body></html>`

  // Parent + show:false often blocks the OS print dialog on Windows.
  // Keep an independent window, show it inactive, then hand off to print().
  const printWin = new BrowserWindow({
    show: false,
    width: 800,
    height: 600,
    autoHideMenuBar: true,
    webPreferences: { sandbox: true }
  })
  try {
    await printWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    printWin.showInactive()
    await new Promise<void>((resolve, reject) => {
      printWin.webContents.print({ silent: false, printBackground: true }, (ok, errorType) => {
        if (ok || isPrintCancelled(errorType)) resolve()
        else reject(new Error(printFailureMessage(errorType)))
      })
    })
  } finally {
    if (!printWin.isDestroyed()) printWin.destroy()
  }
}
