#!/usr/bin/env node
// Captures the live Quotient ui.web app in headless Chrome for the demo
// media under docs/media (QT-113). Serves the built bundle, drives the
// Solve and Graph tabs with real pointer input through the DevTools
// protocol, and writes 2x crops of the app surface to the output folder.
//
// Usage: node scripts/capture-media.mjs [WEB_DIR] [OUT_DIR]
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile, stat, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, extname, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const webDir = resolve(process.argv[2] || join(root, 'build/ui-web'))
const outDir = resolve(process.argv[3] || join(root, 'build/media-frames'))
const sleep = ms => new Promise(r => setTimeout(r, ms))

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.wgsl': 'text/plain; charset=utf-8',
}

function findChrome() {
  for (const c of [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (c && existsSync(c)) return c
  }
  throw new Error('no Chrome or Chromium binary found')
}

async function serveBundle(dir) {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (path === '/favicon.ico') { res.writeHead(204); res.end(); return }
      const file = resolve(join(dir, path === '/' ? 'index.html' : path))
      if (!file.startsWith(resolve(dir))) throw new Error('bad path')
      const info = await stat(file)
      if (!info.isFile()) throw new Error('not a file')
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
      res.end(await readFile(file))
    } catch {
      res.writeHead(404)
      res.end('not found')
    }
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return server
}

async function launchChrome(bin) {
  const port = 9400 + Math.floor(Math.random() * 400)
  const profile = await mkdtemp(join(tmpdir(), 'quotient-media-'))
  const chrome = spawn(bin, [
    '--headless=new', '--no-sandbox', '--disable-gpu-sandbox', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--user-data-dir=' + profile, '--remote-debugging-port=' + port,
    '--window-size=1280,900', 'about:blank',
  ], { stdio: 'ignore' })
  for (let i = 0; i < 150; i++) {
    try {
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json()
      const page = targets.find(t => t.type === 'page')
      if (page) return { chrome, page, profile }
    } catch {}
    if (chrome.exitCode !== null) break
    await sleep(200)
  }
  chrome.kill('SIGKILL')
  await rm(profile, { recursive: true, force: true })
  throw new Error('Chrome DevTools endpoint never came up')
}

class Session {
  constructor(ws) {
    this.ws = ws
    this.seq = 0
    this.pending = new Map()
    ws.onmessage = ev => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)(msg)
        this.pending.delete(msg.id)
      }
    }
  }
  send(method, params = {}) {
    const id = ++this.seq
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((res, rej) => {
      const timer = setTimeout(() => { this.pending.delete(id); rej(new Error('timed out: ' + method)) }, 20000)
      this.pending.set(id, m => { clearTimeout(timer); res(m) })
    })
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error('evaluate threw: ' + r.result.exceptionDetails.text)
    return r.result?.result?.value
  }
}

const CONTROLS = '[...document.querySelectorAll("#access button, #access-overlay button, #access input, #access-overlay input")]'

class Page {
  constructor(session, baseUrl) { this.s = session; this.baseUrl = baseUrl }

  async load() {
    await this.s.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 2, mobile: false })
    await this.s.send('Page.navigate', { url: this.baseUrl + '/index.html' })
    const end = Date.now() + 15000
    while (Date.now() < end) {
      if (await this.s.evaluate("document.querySelectorAll('#access button').length > 0")) break
      await sleep(100)
    }
    await sleep(600)
  }

  controls() {
    return this.s.evaluate(`(() => ${CONTROLS}.map(el => {
      const r = el.getBoundingClientRect()
      return { label: ((el.getAttribute('aria-label') || '') || (el.tagName === 'INPUT' ? '' : el.textContent) || '').trim(),
               x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }))()`)
  }

  async clickAt(x, y) {
    await this.s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await this.s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await this.s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
    await sleep(400)
  }

  async click(label) {
    const c = (await this.controls()).find(c => c.label === label)
    if (!c) throw new Error('control not found: ' + label)
    await this.clickAt(c.x, c.y)
  }

  async has(label) {
    return (await this.controls()).some(c => c.label === label)
  }

  async setDark(dark) {
    if (dark && await this.has('Dark mode: off')) await this.click('Dark mode: off')
    if (!dark && await this.has('Dark mode: on')) await this.click('Dark mode: on')
  }

  // Saves the app surface (#surface) at the emulated 2x device scale.
  async shotSurface(name) {
    const r = await this.s.evaluate("(() => { const b = document.getElementById('surface').getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height } })()")
    const shot = await this.s.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 },
      captureBeyondViewport: true,
    })
    const file = join(outDir, name + '.png')
    await writeFile(file, Buffer.from(shot.result.data, 'base64'))
    console.log('wrote ' + file)
  }
}

async function main() {
  if (!existsSync(join(webDir, 'surface.wasm'))) {
    throw new Error('no ui.web bundle at ' + webDir + '; run scripts/build-ui-web.sh first')
  }
  await mkdir(outDir, { recursive: true })
  const server = await serveBundle(webDir)
  const { chrome, page: target, profile } = await launchChrome(findChrome())
  let session = null
  try {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    session = new Session(ws)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    await session.send('Page.enable')
    await session.send('Runtime.enable')
    const page = new Page(session, 'http://127.0.0.1:' + server.address().port)

    // Solve tab, solved quadratic, dark then light.
    await page.load()
    await page.setDark(true)
    await page.click('x^2 - 5x + 6 = 0')
    await page.click('Solve now')
    await page.shotSurface('live-solve-dark')
    await page.setDark(false)
    await page.shotSurface('live-solve-light')

    // Graph tab, y = sin(x), light then dark, plus zoom steps in dark.
    await page.click('Graph')
    await page.shotSurface('live-graph-light')
    await page.setDark(true)
    await page.shotSurface('live-graph-dark')
    await page.shotSurface('live-graph-zoom-0')
    for (let i = 1; i <= 3; i++) {
      await page.click('Zoom in')
      await page.shotSurface('live-graph-zoom-' + i)
    }
    for (let i = 2; i >= 0; i--) {
      await page.click('Zoom out')
      await page.shotSurface('live-graph-zoom-back-' + i)
    }
    ws.close()
  } finally {
    chrome.kill('SIGKILL')
    server.close()
    await rm(profile, { recursive: true, force: true }).catch(() => {})
  }
}

main().catch(err => { console.error(err.message || err); process.exit(1) })
