#!/usr/bin/env node
// QT-106 graph performance harness.
// 1. Runs the native Blood direct (I015) 20-curve pan/zoom benchmark and
//    requires p95 frame time <= 16.6 ms.
// 2. If a Chrome or Chromium binary is available, builds nothing itself but
//    serves the ui.web bundle in OUT_DIR (default build/ui-check/web), opens
//    it headless with ?perf=1, checks the developer HUD shows and toggles
//    with Ctrl+Shift+P, and pans and zooms the graph while recording frame
//    intervals. Without a browser it prints a skip line and still passes on
//    the native benchmark, so CI needs no extra browser binaries.
// Usage: node scripts/check-graph-perf.mjs [WEB_DIR]
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, extname, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const webDir = resolve(process.argv[2] || join(root, 'build/ui-check/web'))
const BUDGET_MS = 16.6

function runNativeBench() {
  const env = { ...process.env, BLOOD_NO_VERDICT_CACHE: '1', BLOOD_TOOLCHAIN_AUTO: '0', BLOOD_CALLS: 'off' }
  env.BLOOD_CC = join(root, 'scripts/clang-ui.py')
  const file = 'ui/perf_bench_tests.blood'
  console.log('+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output ' + file)
  const r = spawnSync('blood', ['test', '--engine', 'native', '--show-output', file], { cwd: root, env, encoding: 'utf8' })
  const log = (r.stdout || '') + (r.stderr || '')
  process.stdout.write(log)
  const declared = countDeclared(file)
  if (r.status !== 0) throw new Error('native perf benchmark failed')
  if (!/^ok listed=0 picked=(\d+) executed=\1 passed=\1 failed=0 skipped=0 refused=0\s*$/m.test(log)) {
    throw new Error('native perf benchmark did not run every test directly')
  }
  const dbg = [...log.matchAll(/^ui\/perf_bench_tests\.blood:\d+: ([0-9.]+)$/gm)].map(m => Number(m[1]))
  if (dbg.length < 2) throw new Error('native perf benchmark did not report p50 and p95')
  const [p50, p95] = dbg
  if (!(p95 <= BUDGET_MS)) throw new Error('native 20-curve p95 ' + p95 + ' ms exceeds ' + BUDGET_MS + ' ms')
  console.log('native 20-curve pan/zoom: p50 ' + p50.toFixed(3) + ' ms, p95 ' + p95.toFixed(3) + ' ms (budget ' + BUDGET_MS + ' ms)')
  return { p50, p95, declared }
}

function countDeclared(file) {
  const src = spawnSync('grep', ['-c', '^test "', join(root, file)], { encoding: 'utf8' })
  return Number(src.stdout.trim())
}

function findChrome() {
  const candidates = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'].filter(Boolean)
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

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.wgsl': 'text/plain' }

async function serve(dir) {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      const file = join(dir, path === '/' ? 'index.html' : path)
      if (!file.startsWith(dir)) throw new Error('bad path')
      await stat(file)
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' })
      res.end(await readFile(file))
    } catch {
      res.writeHead(404)
      res.end('not found')
    }
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return server
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function runBrowser(chromeBin) {
  const server = await serve(webDir)
  const port = server.address().port
  const dbgPort = 9400 + Math.floor(Math.random() * 400)
  const chrome = spawn(chromeBin, [
    '--headless=new', '--no-sandbox', '--disable-gpu-sandbox',
    '--remote-debugging-port=' + dbgPort, '--window-size=960,760', 'about:blank',
  ], { stdio: 'ignore' })
  try {
    let targets = null
    for (let i = 0; i < 60 && !targets; i++) {
      try {
        const r = await fetch('http://127.0.0.1:' + dbgPort + '/json')
        if (r.ok) targets = await r.json()
      } catch {}
      if (!targets) await sleep(200)
    }
    if (!targets) throw new Error('Chrome DevTools endpoint never came up')
    const page = targets.find(t => t.type === 'page')
    const ws = new WebSocket(page.webSocketDebuggerUrl)
    let seq = 0
    const pending = new Map()
    ws.onmessage = ev => {
      const msg = JSON.parse(ev.data)
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id).resolve(msg)
        pending.delete(msg.id)
      }
    }
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    const cdp = (method, params = {}) => {
      const id = ++seq
      ws.send(JSON.stringify({ id, method, params }))
      return new Promise(resolve => pending.set(id, { resolve }))
    }
    const evaluate = async expression => {
      const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400))
      return r.result?.result?.value
    }
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Page.navigate', { url: 'http://127.0.0.1:' + port + '/index.html?perf=1' })
    await sleep(1500)
    const shown = await evaluate("(() => { const h = document.getElementById('perf-hud'); return !!h && !h.hidden && h.textContent.includes('p95') })()")
    if (!shown) throw new Error('?perf=1 did not show the perf HUD')
    const key = async () => {
      const base = { key: 'P', code: 'KeyP', windowsVirtualKeyCode: 80, modifiers: 2 | 8 }
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...base })
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
    }
    await evaluate('document.activeElement && document.activeElement.blur()')
    await key()
    await sleep(100)
    const hiddenAfter = await evaluate("document.getElementById('perf-hud').hidden")
    if (!hiddenAfter) throw new Error('Ctrl+Shift+P did not hide the perf HUD')
    await key()
    await sleep(100)
    const shownAgain = await evaluate("!document.getElementById('perf-hud').hidden")
    if (!shownAgain) throw new Error('Ctrl+Shift+P did not show the perf HUD again')

    // Switch to the Graph tab, then pan and zoom with pointer and wheel events.
    await evaluate("(() => { const b = [...document.querySelectorAll('#access button, #access-overlay button')].find(b => (b.textContent || '').trim() === 'Graph'); if (b) b.click(); return !!b })()")
    await sleep(300)
    const rect = await evaluate("(() => { const r = document.getElementById('surface').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } })()")
    const cx = rect.x + rect.w / 2
    const cy = rect.y + rect.h / 2 + 20
    await evaluate('window.__perfFrames = []; window.__perfLast = 0; window.__perfRec = true; requestAnimationFrame(function f(t) { if (window.__perfLast) window.__perfFrames.push(t - window.__perfLast); window.__perfLast = t; if (window.__perfRec) requestAnimationFrame(f) })')
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 })
    for (let i = 1; i <= 60; i++) {
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx + i * 3, y: cy + (i % 2 ? 4 : -4), button: 'left' })
      if (i % 15 === 0) await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: i % 30 === 0 ? 120 : -120 })
      await sleep(16)
    }
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx + 180, y: cy, button: 'left', clickCount: 1 })
    await sleep(300)
    const frames = await evaluate('window.__perfRec = false; window.__perfFrames')
    const hudText = await evaluate("document.getElementById('perf-hud').textContent")
    const pct = (xs, p) => {
      const s = xs.slice().sort((a, b) => a - b)
      return s.length ? s[Math.max(0, Math.ceil(p / 100 * s.length) - 1)] : 0
    }
    const p50 = pct(frames || [], 50)
    const p95 = pct(frames || [], 95)
    console.log('browser pan/zoom frame interval: p50 ' + p50.toFixed(3) + ' ms, p95 ' + p95.toFixed(3) + ' ms over ' + (frames || []).length + ' frames')
    console.log('browser HUD: ' + JSON.stringify(hudText))
    ws.close()
    return { p50, p95 }
  } finally {
    chrome.kill('SIGKILL')
    server.close()
  }
}

const native = runNativeBench()
if (native.declared < 2) throw new Error('expected at least 2 native perf tests')
const chrome = findChrome()
if (!chrome) {
  console.log('browser perf harness skipped: no Chrome or Chromium binary found')
} else if (!existsSync(join(webDir, 'index.html'))) {
  console.log('browser perf harness skipped: no ui.web bundle at ' + webDir)
} else {
  console.log('browser perf harness using ' + chrome)
  await runBrowser(chrome)
}
console.log('graph perf checks ok')
