#!/usr/bin/env node
// QT-009 browser measurements over the Chrome DevTools Protocol.
// Usage: CHROME_BIN=/path/to/chrome node scripts/measure-ui-web.mjs URL OUT_DIR
// Serves nothing itself; point URL at a served build/ui-web directory.
// Prints one JSON object: frame p95 during pan and zoom, keystroke to
// paint latency, accessibility control names, focus traversal order, and
// screenshot paths at 1x and 2x device pixel ratio.
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const url = process.argv[2]
const outDir = process.argv[3] || 'build/ui-measure'
const chromeBin = process.env.CHROME_BIN
if (!url || !chromeBin) {
  console.error('usage: CHROME_BIN=/path/to/chrome node scripts/measure-ui-web.mjs URL OUT_DIR')
  process.exit(2)
}
await mkdir(outDir, { recursive: true })
const port = 9333
const chrome = spawn(chromeBin, [
  '--headless=new', '--no-sandbox', '--disable-gpu-sandbox',
  // No WebGPU flags: SwiftShader WebGPU loses the device in headless
  // Chromium, while the Canvas 2D fallback is stable and measurable.
  `--remote-debugging-port=${port}`,
  '--window-size=960,760', 'about:blank',
], { stdio: 'ignore' })

const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitJson(path, opts) {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}${path}`, opts)
      if (r.ok) return await r.json()
    } catch {}
    await sleep(200)
  }
  throw new Error(`Chrome DevTools endpoint ${path} never came up`)
}

let ws, seq = 0
const pending = new Map()
function cdp(method, params = {}) {
  const id = ++seq
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500))
  return r.result.value
}
async function shot(name) {
  const r = await cdp('Page.captureScreenshot', { format: 'png' })
  const path = join(outDir, name)
  await writeFile(path, Buffer.from(r.data, 'base64'))
  return path
}
const p95 = xs => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * 0.95))]

try {
  const target = await waitJson(`/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  ws = new WebSocket(target.webSocketDebuggerUrl)
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
    }
  }
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  await cdp('Page.enable')
  await cdp('Runtime.enable')
  await cdp('Page.navigate', { url })
  await sleep(1000)
  await evaluate(`new Promise(r => {
    const t = setInterval(() => {
      const names = [...document.querySelectorAll('#access button, #access-overlay button')].map(b => b.textContent || b.getAttribute('aria-label'))
      if (names.includes('Solve') && names.includes('Graph')) { clearInterval(t); r(names) }
    }, 100)
    setTimeout(() => { clearInterval(t); r([]) }, 15000)
  })`)
  await sleep(500)

  const controls = await evaluate(`[...document.querySelectorAll('#access button, #access input, #access-overlay button, #access-overlay input')].map(el => ({
    tag: el.tagName.toLowerCase(),
    name: el.getAttribute('aria-label') || el.textContent || '',
    value: el.value || '',
    role: el.getAttribute('role') || '',
    selected: el.getAttribute('aria-selected') || '',
  }))`)

  // Keyboard focus traversal from the top of the page.
  await evaluate(`document.body.focus(); document.activeElement.blur()`)
  const focusOrder = []
  for (let i = 0; i < 8; i++) {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
    await sleep(120)
    focusOrder.push(await evaluate(`(() => { const el = document.activeElement; return el ? (el.getAttribute('aria-label') || el.textContent || el.tagName) : '' })()`))
  }

  // Keystroke to paint: insert text in the math input, wait two frames.
  const inputLatency = await evaluate(`(async () => {
    const input = document.querySelector('#access input, #access-overlay input')
    if (!input) return []
    input.focus()
    const samples = []
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now()
      document.execCommand('insertText', false, 'x')
      await new Promise(r => requestAnimationFrame(r))
      samples.push(performance.now() - t0)
      document.execCommand('delete', false)
      await new Promise(r => requestAnimationFrame(r))
    }
    return samples
  })()`)

  // Editing behavior: type, arrow left, backspace, select all.
  const editing = await evaluate(`(async () => {
    const input = document.querySelector('#access input, #access-overlay input')
    if (!input) return {}
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    document.execCommand('insertText', false, '+1')
    await new Promise(r => requestAnimationFrame(r))
    const afterType = input.value
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    const caretAfterArrow = input.selectionStart
    document.execCommand('delete', false)
    await new Promise(r => requestAnimationFrame(r))
    const afterBackspace = input.value
    input.select()
    const selection = [input.selectionStart, input.selectionEnd]
    return { afterType, caretAfterArrow, afterBackspace, selection }
  })()`)
  await evaluate(`window.__longtasks = 0; new PerformanceObserver(list => { window.__longtasks += list.getEntries().length }).observe({ entryTypes: ['longtask'] })`)

  const shots = []
  shots.push(await shot('solve-1x.png'))

  // Switch to Graph and measure pan frame times.
  await evaluate(`[...document.querySelectorAll('#access button, #access-overlay button')].find(b => (b.textContent || b.getAttribute('aria-label')) === 'Graph')?.click()`)
  await sleep(600)
  shots.push(await shot('graph-1x.png'))
  const panFrames = await evaluate(`(async () => {
    const surface = document.getElementById('surface')
    const r = surface.getBoundingClientRect()
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    const send = (type, x, y) => surface.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true, buttons: type === 'pointerup' ? 0 : 1 }))
    send('pointerdown', cx, cy)
    const deltas = []
    let last = performance.now()
    for (let i = 1; i <= 120; i++) {
      send('pointermove', cx + Math.sin(i / 8) * 160, cy + Math.cos(i / 11) * 60)
      await new Promise(r2 => requestAnimationFrame(r2))
      const now = performance.now()
      deltas.push(now - last)
      last = now
    }
    send('pointerup', cx, cy)
    return deltas.slice(5)
  })()`)
  const zoomFrames = await evaluate(`(async () => {
    const surface = document.getElementById('surface')
    const r = surface.getBoundingClientRect()
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    const deltas = []
    let last = performance.now()
    for (let i = 1; i <= 90; i++) {
      surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, deltaY: i % 2 ? -40 : 40 }))
      await new Promise(r2 => requestAnimationFrame(r2))
      const now = performance.now()
      deltas.push(now - last)
      last = now
    }
    return deltas.slice(5)
  })()`)
  shots.push(await shot('graph-panned-1x.png'))

  // Light mode, then 2x DPR solve shot for glyph crispness.
  await evaluate(`[...document.querySelectorAll('#access button, #access-overlay button')].find(b => (b.getAttribute('aria-label') || b.textContent || '').includes('Dark'))?.click()`)
  await sleep(500)
  shots.push(await shot('graph-light-1x.png'))
  await evaluate(`[...document.querySelectorAll('#access button, #access-overlay button')].find(b => (b.textContent || b.getAttribute('aria-label')) === 'Solve')?.click()`)
  await sleep(500)
  await cdp('Emulation.setDeviceMetricsOverride', { width: 960, height: 760, deviceScaleFactor: 2, mobile: false })
  await sleep(700)
  shots.push(await shot('solve-2x.png'))

  console.log(JSON.stringify({
    controls,
    focusOrder,
    inputLatencyMs: { samples: inputLatency.length, p95: p95(inputLatency), max: Math.max(...inputLatency) },
    panFrameMs: { samples: panFrames.length, p95: p95(panFrames), max: Math.max(...panFrames) },
    zoomFrameMs: { samples: zoomFrames.length, p95: p95(zoomFrames), max: Math.max(...zoomFrames) },
    editing,
    longtasksDuringGraph: await evaluate(`window.__longtasks || 0`),
    screenshots: shots,
  }, null, 2))
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM')
}
