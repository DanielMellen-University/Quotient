#!/usr/bin/env node
// QT-112 end-to-end browser smoke checks against the real production
// ui.web bundle (scripts/build-ui-web.sh output). Serves the bundle on a
// local port, opens it in headless Chrome through the DevTools protocol,
// and drives the user journey with real pointer and keyboard input.
//
// Playwright is not a dependency of this repo and GitHub Actions has no
// Playwright install step, so this runner speaks the DevTools protocol
// directly with Node's built-in WebSocket, the same way
// scripts/check-graph-perf.mjs does. tests/e2e/quotient.spec.mjs runs the
// same journey through Playwright when Playwright is installed locally.
//
// Every scenario fails on any uncaught page error, console error, or
// WebAssembly trap. Graph labels are read by recording fillText calls on
// the graph canvas; everything else is read from the DOM.
//
// Usage: node scripts/check-e2e.mjs [WEB_DIR]
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile, stat, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, extname, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { keyboardScenarios } from './check-keyboard-panel-e2e.mjs'
import { greekKeyboardScenarios } from './check-greek-keyboard-e2e.mjs'
import { basicKeyboardScenarios } from './check-basic-keyboard-e2e.mjs'
import { scientificKeypadScenarios } from './check-scientific-keypad-e2e.mjs'
import { graphRailScenarios } from './check-graph-rail-e2e.mjs'
import { graphPointScenarios } from './check-graph-points-e2e.mjs'
import { keyboardLayoutScenarios } from './check-keyboard-layout-e2e.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const webDir = resolve(process.argv[2] || join(root, 'build/ui-check/web'))

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.wgsl': 'text/plain; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

export function findChrome() {
  const candidates = [process.env.CHROME_BIN, '/usr/bin/google-chrome', 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'].filter(Boolean)
  for (const c of candidates) {
    if (c.includes('/')) {
      if (existsSync(c)) return c
      continue
    }
    const r = spawnSync('sh', ['-c', 'command -v "$1"', 'sh', c], { encoding: 'utf8' })
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim()
  }
  return null
}

// Serves the built bundle unchanged. /favicon.ico gets an empty 204 so the
// browser's automatic icon request does not log a 404 console error.
export async function serveBundle(dir) {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (path === '/favicon.ico') {
        res.writeHead(204)
        res.end()
        return
      }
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

// Records every label drawn on the canvases so tests can read painted text.
export const RECORDER = `(() => {
  if (window.__e2eTexts) return
  window.__e2eTexts = []
  const orig = CanvasRenderingContext2D.prototype.fillText
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y) {
    window.__e2eTexts.push({ canvas: this.canvas ? this.canvas.id : '', text: String(text), x: x, y: y })
    return orig.apply(this, arguments)
  }
  window.__e2eTraps = []
  window.addEventListener('error', e => {
    const msg = String(e.message || e.error || '')
    if (/RuntimeError|unreachable|trap|out of bounds/i.test(msg)) window.__e2eTraps.push(msg)
  })
  window.addEventListener('unhandledrejection', e => {
    const msg = String((e.reason && (e.reason.message || e.reason)) || '')
    if (/RuntimeError|unreachable|trap|out of bounds/i.test(msg)) window.__e2eTraps.push(msg)
  })
})()`

async function launchChrome(chromeBin, attempt) {
  let dbgPort = 0
  const profile = await mkdtemp(join(tmpdir(), 'quotient-e2e-'))
  const chrome = spawn(chromeBin, [
    '--headless=new', '--no-sandbox', '--disable-gpu-sandbox',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--user-data-dir=' + profile,
    '--remote-debugging-port=0', '--window-size=1280,900', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  let stderr = ''
  chrome.stderr.setEncoding('utf8')
  chrome.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000) })
  // DevTools startup can be slow on a loaded CI runner, so poll for up to
  // 30 seconds and let the caller relaunch if it never answers.
  const tries = 150
  for (let i = 0; i < tries; i++) {
    try {
      if (!dbgPort) {
        const active = await readFile(join(profile, 'DevToolsActivePort'), 'utf8')
        dbgPort = Number(active.split(String.fromCharCode(10))[0])
      }
      const r = await fetch('http://127.0.0.1:' + dbgPort + '/json')
      if (r.ok) {
        const targets = await r.json()
        const page = targets.find(t => t.type === 'page')
        if (page) return { chrome, page, profile }
      }
    } catch {}
    if (chrome.exitCode !== null) break
    await sleep(200)
  }
  chrome.kill('SIGKILL')
  await rm(profile, { recursive: true, force: true })
  throw new Error('Chrome DevTools endpoint never came up (attempt ' + attempt + ')' + (stderr.trim() ? ': ' + stderr.trim() : ''))
}

export async function openBrowser(chromeBin) {
  let last = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await launchChrome(chromeBin, attempt)
    } catch (err) {
      last = err
      await sleep(500)
    }
  }
  throw last
}

export class Session {
  constructor(ws) {
    this.ws = ws
    this.seq = 0
    this.pending = new Map()
    this.pageErrors = []
    this.consoleErrors = []
    this.traps = []
    ws.onmessage = ev => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)(msg)
        this.pending.delete(msg.id)
        return
      }
      this.onEvent(msg)
    }
  }

  onEvent(msg) {
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails || {}
      const text = (d.exception && (d.exception.description || d.exception.value)) || d.text || 'exception'
      this.pageErrors.push(String(text).split('\n')[0])
      if (/RuntimeError|unreachable|memory access out of bounds|trap/i.test(String(text))) this.traps.push(String(text).split('\n')[0])
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      if (msg.params.type === 'error' || msg.params.type === 'assert') {
        this.consoleErrors.push(msg.params.args.map(a => a.value ?? a.description ?? '').join(' '))
      }
    } else if (msg.method === 'Log.entryAdded') {
      const e = msg.params.entry
      if (e.level === 'error') this.consoleErrors.push(e.source + ': ' + e.text + (e.url ? ' (' + e.url + ')' : ''))
    } else if (msg.method === 'Inspector.targetCrashed') {
      this.pageErrors.push('page crashed')
    }
  }

  send(method, params = {}) {
    const id = ++this.seq
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((res, rej) => {
      const timer = setTimeout(() => { this.pending.delete(id); rej(new Error('DevTools call timed out: ' + method)) }, 20000)
      this.pending.set(id, m => { clearTimeout(timer); res(m) })
    })
  }

  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.error) throw new Error('evaluate failed: ' + JSON.stringify(r.error))
    if (r.result?.exceptionDetails) {
      const d = r.result.exceptionDetails
      throw new Error('evaluate threw: ' + ((d.exception && d.exception.description) || d.text))
    }
    return r.result?.result?.value
  }
}

export async function connect(page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  const session = new Session(ws)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  await session.send('Log.enable')
  await session.send('Inspector.enable')
  await session.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER })
  return session
}

const CONTROLS = '[...document.querySelectorAll("#surface button, #surface input")].filter(el => el.getClientRects().length > 0)'

export class Page {
  constructor(session, baseUrl) {
    this.s = session
    this.baseUrl = baseUrl
  this.state = {}
  }

  evaluate(expr) { return this.s.evaluate(expr) }

  async load() {
    await this.s.send('Page.navigate', { url: this.baseUrl + '/index.html' })
    await this.waitFor(() => this.evaluate(`document.getElementById('surface') && document.getElementById('surface').dataset.ready === 'true'`), 15000, 'app did not boot')
    await sleep(400)
  }

  async waitFor(fn, timeout, message) {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      if (await fn()) return
      await sleep(100)
    }
    throw new Error(message)
  }

  // Lists accessibility mirror controls with labels and viewport centers.
  controls() {
    return this.evaluate(`(() => ${CONTROLS}.map(el => {
      const r = el.getBoundingClientRect()
      return {
        tag: el.tagName,
        label: ((el.getAttribute('aria-label') || '') || (el.tagName === 'INPUT' ? '' : el.textContent) || '').trim(),
        value: el.tagName === 'INPUT' ? el.value : null,
        pressed: el.getAttribute('aria-pressed'),
        checked: el.getAttribute('aria-checked'),
        role: el.getAttribute('role'),
        x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height,
        left: r.left, top: r.top,
      }
    }))()`)
  }

  async find(label, nth = 0) {
    const all = await this.controls()
    const hits = all.filter(c => c.label === label)
    return hits[nth] || null
  }

  async labels() {
    return (await this.controls()).map(c => c.label)
  }

  async clickAt(x, y) {
    await this.s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await this.s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await this.s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
    await sleep(350)
  }

  async clickLabel(label, nth = 0) {
    const c = await this.find(label, nth)
    if (!c) throw new Error('control not found: ' + label)
    await this.clickAt(c.x, c.y)
    return c
  }

  async drag(x1, y1, x2, y2, steps = 12) {
    await this.s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1 })
    await this.s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1 })
    for (let i = 1; i <= steps; i++) {
      await this.s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1 + (x2 - x1) * i / steps, y: y1 + (y2 - y1) * i / steps, button: 'left' })
      await sleep(16)
    }
    await this.s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1 })
    await sleep(350)
  }

  async key(key, modifiers = 0) {
    const named = {
      Enter: ['Enter', 13], Escape: ['Escape', 27], Tab: ['Tab', 9], Backspace: ['Backspace', 8],
      ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39],
      Home: ["Home", 36], End: ["End", 35],
    }
    const [code, vk] = named[key] || ['Key' + key.toUpperCase(), key.toUpperCase().charCodeAt(0)]
    const text = key.length === 1 && !(modifiers & 2) && !(modifiers & 1) ? key : undefined
    await this.s.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers, text })
    await this.s.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers })
    await sleep(80)
  }

  // Replaces the focused field contents: select all, then insert text.
  async replaceField(label, text) {
    await this.clickLabel(label)
    await this.key('a', 2)
    await this.s.send('Input.insertText', { text })
    await sleep(250)
    await this.key('Enter')
    await sleep(350)
  }

  // Text painted since the last reset, in paint order.
  paintedTexts() {
    return this.evaluate('window.__e2eTexts.map(t => t.text)')
  }

  resetPainted() {
    return this.evaluate('window.__e2eTexts.length = 0')
  }

  // Text from the most recent frame only: the tail after the last repeat
  // of the first label of a frame is not reliable, so callers compare the
  // full list or use paintedSince.
  async paintedSince(mark) {
    const all = await this.paintedTexts()
    return all.slice(mark)
  }

  paintedCount() {
    return this.evaluate('window.__e2eTexts.length')
  }

  errorBanner() {
    return this.evaluate(`(() => { const e = document.getElementById('error'); return e && !e.hidden ? e.textContent : '' })()`)
  }

  canvasInfo() {
    return this.evaluate(`[...document.querySelectorAll('canvas')].map(c => ({ id: c.id, w: c.width, h: c.height }))`)
  }

  // Samples pixels of the composited page inside a rectangle.
  async screenshot() {
    const r = await this.s.send('Page.captureScreenshot', { format: 'png' })
    return Buffer.from(r.result.data, 'base64')
  }

  recordedTraps() {
    return this.evaluate('window.__e2eTraps || []')
  }
}

// Reads pixels of the graph canvas inside a viewport rectangle.
// Returns a signature hash plus average luminance.
export async function regionSignature(page, rect) {
  return page.evaluate(`(() => {
    const c = document.getElementById('graph-canvas')
    const box = c.getBoundingClientRect()
    const rect = ${JSON.stringify(rect)}
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round(rect.w))
    out.height = Math.max(1, Math.round(rect.h))
    const ctx = out.getContext('2d')
    const sx = c.width / box.width
    const sy = c.height / box.height
    ctx.drawImage(c, (rect.x - box.left) * sx, (rect.y - box.top) * sy, rect.w * sx, rect.h * sy, 0, 0, out.width, out.height)
    const d = ctx.getImageData(0, 0, out.width, out.height).data
    let sum = 0, hash = 2166136261, colored = 0
    for (let i = 0; i < d.length; i += 4) {
      sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
      if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 60) colored++
      for (let k = 0; k < 3; k++) { hash ^= d[i + k]; hash = Math.imul(hash, 16777619) }
    }
    return { luminance: sum / (d.length / 4), hash: hash >>> 0, colored }
  })()`)
}

export async function graphRect(page) {
  const r = await page.evaluate(`(() => { const c = document.getElementById('graph-canvas'); if (!c) return null; const b = c.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } })()`)
  if (!r || r.w < 300 || r.h < 200) throw new Error('graph canvas not visible')
  return r
}

function assert(cond, message) {
  if (!cond) throw new Error(message)
}

// Collects error counts and fails the scenario if anything new appeared.
async function checkClean(page, before, name) {
  const s = page.s
  const banner = await page.errorBanner()
  const traps = await page.recordedTraps()
  const problems = []
  if (s.pageErrors.length > before.page) problems.push('page errors: ' + s.pageErrors.slice(before.page).join(' | '))
  if (s.consoleErrors.length > before.console) problems.push('console errors: ' + s.consoleErrors.slice(before.console).join(' | '))
  if (s.traps.length + traps.length > before.traps) problems.push('WASM traps: ' + s.traps.concat(traps).join(' | '))
  if (banner) problems.push('error banner: ' + banner)
  if (problems.length) throw new Error(name + ' saw ' + problems.join('; '))
}

async function errorMark(page) {
  return { page: page.s.pageErrors.length, console: page.s.consoleErrors.length, traps: page.s.traps.length + (await page.recordedTraps()).length }
}

export const scenarios = []
function scenario(name, fn) { scenarios.push({ name, fn }) }

scenario('boot the production web app', async page => {
  const canvases = await page.canvasInfo()
  assert(canvases.some(c => c.id === 'graph-canvas'), 'expected the graph canvas, got ' + JSON.stringify(canvases))
  for (const c of canvases) assert(c.w > 0 && c.h > 0, 'canvas ' + c.id + ' has no size')
  const labels = await page.labels()
  for (const want of ['Solve', 'Graph', 'Split-Screen', 'Dark mode: on', 'Settings', 'Solve now']) {
    assert(labels.includes(want), 'boot is missing control ' + want + ', saw ' + JSON.stringify(labels))
  }
  const input = await page.find('Math input')
  assert(input && input.value === 'sin(x)', 'math input did not start with sin(x)')
  const shell = await page.evaluate(`(() => { const r = document.getElementById('surface').getBoundingClientRect(); return { brand: document.querySelector('.brand-name').textContent, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight } })()`)
  assert(shell.brand === 'Quotient', 'wordmark missing')
  assert(Math.abs(shell.w - shell.vw) < 2 && Math.abs(shell.h - shell.vh) < 2, 'app does not fill the viewport: ' + JSON.stringify(shell))
  return canvases.length + ' canvas, ' + labels.length + ' controls'
})

scenario('solve x^2 - 5x + 6 = 0 with step-by-step output', async page => {
  await page.clickLabel('x^2 - 5x + 6 = 0')
  const input = await page.find('Math input')
  assert(input && input.value === 'x^2 - 5x + 6 = 0', 'example did not fill the input')
  await page.evaluate(`document.getElementById('solve-output').replaceChildren()`)
  await page.clickLabel('Solve now')
  await sleep(300)
  const out = await page.evaluate(`(() => {
    const o = document.getElementById('solve-output')
    const a = o.querySelector('.answer')
    return {
      head: (o.querySelector('.result .eyebrow') || {}).textContent || '',
      answer: a ? a.textContent : '',
      meta: (o.querySelector('.meta') || {}).textContent || '',
      stepsHead: (o.querySelector('.steps-head h2') || {}).textContent || '',
      numbers: [...o.querySelectorAll('.step-n')].map(n => n.textContent),
      text: o.textContent,
    }
  })()`)
  assert(out.head === 'Answer', 'answer card was not shown')
  assert(out.answer.replace(/\s+/g, '') === 'x=2,x=3', 'engine answer x = 2, x = 3 not shown, saw ' + JSON.stringify(out.answer))
  const steps = out.meta.match(/(\d+) steps recorded/)
  assert(steps && Number(steps[1]) > 0, 'step count was not shown')
  assert(out.stepsHead === 'Steps', 'step-by-step list was not shown')
  assert(out.numbers.length >= 3 && out.numbers.every((n, i) => n === String(i + 1)), 'expected numbered solution steps, saw ' + JSON.stringify(out.numbers))
  assert(out.text.includes('factored form'), 'factored-form step missing from the step list')
  assert(await page.find('Graph this'), 'Graph this button missing after solving')
  return 'answer x = 2, x = 3, ' + steps[1] + ' steps recorded, ' + out.numbers.length + ' steps listed'
})

scenario('Graph this pins the roots on the Graph tab', async page => {
  await page.resetPainted()
  await page.clickLabel('Graph this')
  await sleep(300)
  const graph = await page.find('Graph')
  assert(graph && graph.pressed === 'true', 'Graph this did not switch to the Graph tab')
  const rows = (await page.controls()).filter(c => c.tag === 'INPUT' && /^Math input \d+$/.test(c.label)).map(c => c.value)
  assert(rows.some(v => v.includes('x^2') && v.includes('5')), 'solved equation was not added to the expression rail: ' + JSON.stringify(rows))
  const painted = await page.paintedTexts()
  assert(painted.includes('(2, 0)') && painted.includes('(3, 0)'), 'root pins (2, 0) and (3, 0) were not painted on the graph')
  const sig = await regionSignature(page, await graphRect(page))
  assert(sig.colored > 500, 'no curve was drawn on the graph')
  return 'rail rows ' + JSON.stringify(rows) + ', pins (2, 0) and (3, 0)'
})

scenario('plot the polar curve r = 2*cos(3*theta)', async page => {
  await page.clickLabel('Reset view')
  const rect = await graphRect(page)
  const before = await regionSignature(page, rect)
  await page.replaceField('Math input 1', 'r = 2*cos(3*theta)')
  const input = await page.find('Math input 1')
  assert(input && input.value === 'r = 2*cos(3*theta)', 'rail input did not take the polar expression')
  await sleep(300)
  const after = await regionSignature(page, rect)
  assert(after.hash !== before.hash, 'graph pixels did not change after entering the polar curve')
  const kind = await page.evaluate(`(document.querySelector('.row .tag') || {}).textContent || ''`)
  assert(kind === 'polar', 'rail did not classify the row as polar: ' + kind)
  // A three-petal rose reaches left of the y axis, where the parabola did not.
  const left = await regionSignature(page, { x: rect.x + rect.w * 0.3, y: rect.y + rect.h * 0.3, w: rect.w * 0.18, h: rect.h * 0.4 })
  assert(left.colored > 50, 'polar curve did not reach left of the y axis')
  return 'polar curve drawn with ' + after.colored + ' curve pixels'
})

scenario('scrub a parameter slider', async page => {
  await page.replaceField('Math input 1', 'a*sin(x)')
  await sleep(200)
  assert(await page.find('Add slider: a'), 'no slider offer appeared for a*sin(x)')
  await page.clickLabel('Add slider: a')
  const value = await page.find('Slider value-a')
  assert(value && value.value === '1', 'slider for a did not appear at 1')
  const track = await page.find('Slider a')
  assert(track && track.w > 100, 'slider track not found')
  const rect = await graphRect(page)
  const before = await regionSignature(page, rect)
  const thumb = track.left + track.w * 0.55
  await page.drag(thumb, track.y, track.left + track.w * 0.85, track.y)
  await sleep(300)
  const after = await page.find('Slider value-a')
  assert(after && Number(after.value) > 4, 'scrubbing the slider did not raise its value (' + (after && after.value) + ')')
  const afterSig = await regionSignature(page, rect)
  assert(afterSig.hash !== before.hash, 'scrubbing the slider did not redraw the curve')
  return 'a: ' + value.value + ' -> ' + after.value + ', curve redrawn'
})

scenario('click a curve and choose Derivative', async page => {
  assert(!(await page.find('Derivative')), 'Derivative action shown before any curve click')
  const g = await graphRect(page)
  // a*sin(x) passes through the origin, which sits at the center of the reset view.
  await page.clickAt(g.x + g.w * 0.5, g.y + g.h * 0.5)
  assert(await page.find('Derivative'), 'clicking the curve did not show the Derivative action')
  await page.clickLabel('Derivative')
  await sleep(300)
  const rows = (await page.controls()).filter(c => c.tag === 'INPUT' && /^Math input \d+$/.test(c.label)).map(c => c.value)
  assert(rows.includes('a * cos(x)'), 'Derivative did not add the derivative curve, rows ' + JSON.stringify(rows))
  const toast = await page.evaluate(`(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent })()`)
  assert(toast.includes('d/dx'), 'derivative result text was not shown')
  return 'derivative rows ' + JSON.stringify(rows)
})

scenario('toggle dark mode', async page => {
  const before = await page.find('Dark mode: on')
  assert(before && before.checked === 'true', 'dark mode toggle is not on')
  const g = await graphRect(page)
  const probe = { x: g.x + 8, y: g.y + 8, w: 40, h: 20 }
  const dark = await regionSignature(page, probe)
  const bar = () => page.evaluate(`getComputedStyle(document.querySelector('.topbar')).backgroundColor`)
  const darkBar = await bar()
  await page.clickLabel('Dark mode: on')
  const off = await page.find('Dark mode: off')
  assert(off, 'toggle did not switch to Dark mode: off')
  assert(off.checked === 'false', 'switch state did not update')
  const light = await regionSignature(page, probe)
  assert(light.luminance > dark.luminance + 40, 'graph did not get lighter: ' + dark.luminance.toFixed(1) + ' -> ' + light.luminance.toFixed(1))
  assert((await bar()) !== darkBar, 'top bar did not change theme')
  await page.clickLabel('Dark mode: off')
  assert(await page.find('Dark mode: on'), 'toggle did not switch back to dark')
  return 'dark ' + dark.luminance.toFixed(1) + ' -> light ' + light.luminance.toFixed(1) + ' -> dark'
})

scenarios.push(...keyboardScenarios, ...graphRailScenarios, ...graphPointScenarios, ...keyboardLayoutScenarios)

export async function runSuite(webDirPath, chromeBin, selected = scenarios) {
  const server = await serveBundle(webDirPath)
  const baseUrl = 'http://127.0.0.1:' + server.address().port
  const { chrome, page: target, profile } = await openBrowser(chromeBin)
  const results = []
  let session = null
  try {
    session = await connect(target)
    const page = new Page(session, baseUrl)
    await page.load()
    for (const sc of selected) {
      const before = await errorMark(page)
      const started = Date.now()
      try {
        const detail = await sc.fn(page)
        await sleep(150)
        await checkClean(page, before, sc.name)
        results.push({ name: sc.name, ok: true, detail: detail || '' })
        console.log('PASS ' + sc.name + (detail ? ' (' + detail + ')' : '') + ' [' + (Date.now() - started) + ' ms]')
      } catch (err) {
        let clean = ''
        try { await checkClean(page, before, sc.name) } catch (e) { clean = '; ' + e.message }
        results.push({ name: sc.name, ok: false, detail: err.message + clean })
        console.log('FAIL ' + sc.name + ': ' + err.message + clean)
      }
    }
    const traps = (await page.recordedTraps()).concat(session.traps)
    console.log('totals: page errors ' + session.pageErrors.length + ', console errors ' + session.consoleErrors.length + ', WASM traps ' + traps.length)
    for (const e of session.pageErrors) console.log('  page error: ' + e)
    for (const e of session.consoleErrors) console.log('  console error: ' + e)
    for (const e of traps) console.log('  wasm trap: ' + e)
    const failed = results.filter(r => !r.ok).length
    const dirty = session.pageErrors.length + session.consoleErrors.length + traps.length
    console.log('e2e browser smoke: ' + (results.length - failed) + '/' + results.length + ' scenarios passed')
    return failed === 0 && dirty === 0
  } finally {
    try { session?.ws.close() } catch {}
    chrome.kill('SIGKILL')
    server.close()
    await rm(profile, { recursive: true, force: true }).catch(() => {})
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  if (!existsSync(join(webDir, 'index.html')) || !existsSync(join(webDir, 'surface.wasm'))) {
    console.error('no ui.web bundle at ' + webDir + '; run scripts/build-ui-web.sh first')
    process.exit(1)
  }
  const chromeBin = findChrome()
  if (!chromeBin) {
    console.error('no Chrome or Chromium binary found for the e2e browser smoke checks')
    process.exit(1)
  }
  console.log('e2e browser smoke using ' + chromeBin + ' against ' + webDir)
  const part = process.argv[3]
  let selected = scenarios
  if (part !== undefined) {
    const entries = [
      ['main-and-pinned', 0],
      ['basic-and-trig', scenarios.indexOf(basicKeyboardScenarios[0])],
      ['greek-basic', scenarios.indexOf(greekKeyboardScenarios[0])],
      ['greek-advanced', scenarios.findIndex(sc => sc.name === 'QT-140 the Split-Screen Solve dock does not write into a focused Graph row')],
      ['scientific', scenarios.indexOf(scientificKeypadScenarios[0])],
      ['graph-rail', scenarios.indexOf(graphRailScenarios[0])],
      ['keyboard-layout', scenarios.indexOf(keyboardLayoutScenarios[0])],
    ]
    for (let i = 1; i < entries.length; i++) {
      if (entries[i][1] <= entries[i - 1][1]) throw new Error('invalid browser partition ' + entries[i][0])
    }
    const parts = Object.fromEntries(entries.map(([name, start], i) =>
      [name, scenarios.slice(start, i + 1 < entries.length ? entries[i + 1][1] : scenarios.length)]))
    if (part === '--list-parts') {
      console.log(JSON.stringify({ total: scenarios.length, parts: Object.fromEntries(Object.entries(parts).map(([name, list]) => [name, list.length])) }))
      process.exit(0)
    }
    const name = part.startsWith('--part=') ? part.slice('--part='.length) : ''
    if (!Object.hasOwn(parts, name)) {
      console.error('unknown browser partition: ' + part)
      process.exit(1)
    }
    selected = parts[name]
  }
  const ok = await runSuite(webDir, chromeBin, selected)
  process.exit(ok ? 0 : 1)
}
