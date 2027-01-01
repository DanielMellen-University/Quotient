#!/usr/bin/env node
// QT-235: drive the shipped Graph launcher and sample real SwiftShader WebGL
// draws on the /Quotient/ project path. The software test flag does not affect
// the product or the other CI browser suites.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { connect, findChrome, openBrowser, Page } from './check-e2e.mjs'
import { closeChrome } from './chrome-launcher.mjs'
import { cameraAxes, createCamera, FIELD_OF_VIEW, projectPoint } from '../ui/web/app/graph3d-camera.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const webDir = resolve(process.argv[2] || join(root, 'build/ui-check/web'))
const prefix = '/Quotient/'
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.wasm': 'application/wasm' }
const J = JSON.stringify
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const button = '#graph3d-open'
const modal = '#graph3d-dialog'
const canvas = '#graph3d-canvas'

const unit = spawnSync(process.execPath, ['--test', join(root, 'tests/graph3d.test.mjs')], { stdio: 'inherit' })
assert.equal(unit.status, 0, 'QT-235 isolated unit tests failed')
if (process.argv.includes('--unit-only')) process.exit(0)
assert(existsSync(join(webDir, 'surface.wasm')), 'build the compiled UI before running the QT-235 browser check')
const chrome = findChrome()
assert(chrome, 'QT-235 requires Chrome or Chromium for a real WebGL browser check')
const seen = new Set()
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (path.endsWith('/favicon.ico')) { res.writeHead(204).end(); return }
    if (!path.startsWith(prefix)) throw new Error('outside project')
    const rel = path.slice(prefix.length) || 'index.html'
    const file = resolve(webDir, rel)
    if (!file.startsWith(webDir + sep)) throw new Error('outside bundle')
    const bytes = await readFile(file)
    seen.add(rel)
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(bytes)
  } catch {
    res.writeHead(404).end()
  }
})

const observer = `(() => {
  const state = window.__qt235 = { frames: [], measure: true, sample: null, block: false };
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
    if (this.id === 'graph3d-canvas' && kind === 'webgl' && state.block) return null;
    return get.call(this, kind, ...args);
  };
  const proto = WebGLRenderingContext.prototype;
  const uniform = proto.uniformMatrix4fv, draw = proto.drawArrays;
  proto.uniformMatrix4fv = function(location, transpose, matrix) {
    if (this.canvas.id === 'graph3d-canvas') state.matrix = Array.from(matrix);
    return uniform.call(this, location, transpose, matrix);
  };
  proto.drawArrays = function(mode, first, count) {
    draw.call(this, mode, first, count);
    if (this.canvas.id !== 'graph3d-canvas') return;
    state.frames.push({ matrix: state.matrix, mode, count });
    if (!state.measure) return;
    state.measure = false;
    const pixels = new Uint8Array(this.drawingBufferWidth * this.drawingBufferHeight * 4);
    this.readPixels(0, 0, this.drawingBufferWidth, this.drawingBufferHeight, this.RGBA, this.UNSIGNED_BYTE, pixels);
    const colors = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < pixels.length; i += 4) {
      const [r,g,b] = [pixels[i], pixels[i+1], pixels[i+2]];
      if (r > 110 && r > g + 34 && r > b + 34) colors.x++;
      if (g > 110 && g > r + 37 && g > b + 22) colors.y++;
      if (b > 115 && r < b * .61 && g < b * .79) colors.z++;
    }
    state.sample = { colors, error: this.getError() };
  };
})()`;

let browser, session, page
let completed = false
const q = sel => 'document.querySelector(' + J(sel) + ')'
const ev = expr => page.evaluate(expr)
const call = (fn, ...args) => ev('(' + fn.toString() + ')(...' + J(args) + ')')
const rect = sel => call(s => {
  const r = document.querySelector(s).getBoundingClientRect()
  return { x: r.x, y: r.y, width: r.width, height: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }
}, sel)
const wait = (expr, reason) => page.waitFor(() => ev(expr), 12000, reason)
const cell = async sel => {
  const box = await rect(sel)
  assert(box.width > 0 && box.height > 0, 'hidden control ' + sel)
  await page.clickAt(box.cx, box.cy)
}
const last = () => ev('window.__qt235.frames.at(-1)')
const nFrames = () => ev('window.__qt235.frames.length')
const newFrame = async count => {
  await wait('window.__qt235.frames.length > ' + count, 'no WebGL draw')
  return (await last()).matrix
}
const mouse = (type, x, y, extra = {}) => session.send('Input.dispatchMouseEvent', { type, x, y, ...extra })
const active = sel => ev('document.activeElement === ' + q(sel))
const named = name => '#graph3d-dialog [data-graph3d-view="' + name + '"]'

async function openGraph(width = 1280, height = 900, mobile = false) {
  await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile })
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 1 })
  await session.send('Page.navigate', { url: 'about:blank' })
  seen.clear()
  await page.load()
  await cell('.tab[data-view="graph"]')
  assert.equal(await ev("document.getElementById('surface').dataset.view"), 'graph')
}

async function open3D() {
  await cell(button)
  await wait(q(modal) + ".open && " + q(modal) + ".dataset.state === 'ready'", '3D dialog did not open with WebGL')
  await newFrame(0)
}

async function gesture(dx, dy, observeRelease = false) {
  const { cx, cy } = await rect(canvas)
  // Record at the actual release before allowing a busy CI runner to delay
  // the test client. In particular, don't insert a CDP query between the last
  // movement and release: a paused pointer intentionally does not coast.
  if (observeRelease) await call(() => {
    delete window.__qt235.releaseIndex
    document.getElementById('graph3d-canvas').addEventListener('pointerup', () => {
      window.__qt235.releaseIndex = window.__qt235.frames.length
    }, { once: true })
  })
  const before = await nFrames()
  await mouse('mousePressed', cx, cy, { button: 'left', buttons: 1, clickCount: 1 })
  await mouse('mouseMoved', cx + dx / 2, cy + dy / 2, { button: 'left', buttons: 1 })
  await sleep(24)
  await mouse('mouseMoved', cx + dx, cy + dy, { button: 'left', buttons: 1 })
  await mouse('mouseReleased', cx + dx, cy + dy, { button: 'left', buttons: 0, clickCount: 1 })
  return newFrame(before)
}

async function shot(name) {
  const out = process.env.QUOTIENT_BROWSER_OUTPUT
  if (!out) return
  const png = await page.screenshot()
  const file = join(out, name + '.png')
  await writeFile(file, png)
  console.log(name + ' screenshot sha256 ' + createHash('sha256').update(png).digest('hex'))
}

let passed = 0
async function check(name, fn) {
  await fn()
  passed++
  console.log('PASS QT-235 ' + name)
}

try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  browser = await openBrowser(chrome, ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
  session = await connect(browser.page)
  await session.send('Page.addScriptToEvaluateOnNewDocument', { source: observer })
  page = new Page(session, 'http://127.0.0.1:' + server.address().port + '/Quotient')

  let home, savedGraph
  await check('lazy Graph entry and genuine colored WebGL pixels', async () => {
    await openGraph()
    assert(seen.has('graph3d-entry.js'))
    assert.deepEqual([...seen].filter(x => x.startsWith('graph3d') && x !== 'graph3d-entry.js'), [])
    savedGraph = await ev("document.getElementById('rows').innerHTML")
    await open3D()
    for (const name of ['graph3d-ui.js', 'graph3d-render.js', 'graph3d-camera.js', 'graph3d-scene.js', 'graph3d-labels.js', 'graph3d.css']) {
      assert(seen.has(name), 'not served from built project directory: ' + name)
    }
    const frame = await last()
    assert.equal(frame.mode, 1, 'GL.LINES')
    assert.equal(frame.count, 86)
    assert(frame.matrix.every(Number.isFinite))
    home = frame.matrix
    const { colors, error } = await ev('window.__qt235.sample')
    assert.equal(error, 0)
    for (const axis of ['x', 'y', 'z']) assert(colors[axis] > 10, axis + ' axis not rasterized: ' + J(colors))
    assert.equal(await ev("document.querySelectorAll('[data-graph3d-labels] span:not([hidden])').length"), 3)
    await shot('qt235-desktop')
  })

  await check('XY orientation and default reset', async () => {
    let mark = await nFrames()
    await cell(named('xy'))
    const xy = await newFrame(mark)
    assert.notDeepEqual(xy, home)
    const { width, height } = await rect(canvas)
    const origin = projectPoint(xy, [0, 0, 0], width, height)
    const px = projectPoint(xy, [1, 0, 0], width, height)
    const py = projectPoint(xy, [0, 1, 0], width, height)
    assert(px.x > origin.x && Math.abs(px.y - origin.y) < 1e-6)
    assert(py.y < origin.y && Math.abs(py.x - origin.x) < 1e-6)
    assert.equal(await ev(q('[data-graph3d-labels] [data-graph3d-axis="z"]') + '.hidden'), true)
    mark = await nFrames()
    await cell(named('home'))
    assert.deepEqual(await newFrame(mark), home)
  })

  await check('captured drag orbits and coasts after release', async () => {
    await gesture(104, 43, true)
    await wait('Number.isInteger(__qt235.releaseIndex) && new Set(__qt235.frames.slice(__qt235.releaseIndex).map(f => JSON.stringify(f.matrix))).size >= 2', 'camera stopped at pointer release')
    assert.notDeepEqual((await last()).matrix.slice(0, 12), home.slice(0, 12))
    assert.equal(await ev(q(canvas) + ".hasAttribute('data-dragging')"), false)
  })

  await check('reduced-motion drag stops at release', async () => {
    await session.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    try {
      await cell(named('home'))
      await gesture(97, 27, true)
      await wait('Number.isInteger(__qt235.releaseIndex)', 'pointer release was not observed')
      const settled = (await last()).matrix
      await sleep(240)
      assert.deepEqual((await last()).matrix, settled)
      const count = await ev('new Set(__qt235.frames.slice(__qt235.releaseIndex).map(f => JSON.stringify(f.matrix))).size')
      assert(count <= 1, 'camera coasted despite reduced motion')
      assert.notDeepEqual(settled.slice(0, 12), home.slice(0, 12))
    } finally {
      await session.send('Emulation.setEmulatedMedia', { features: [] })
    }
  })

  await check('pan tool translates without rotating', async () => {
    await cell(named('home'))
    await cell('[data-graph3d-pan]')
    assert.equal(await ev(q('[data-graph3d-pan]') + ".getAttribute('aria-pressed')"), 'true')
    const panned = await gesture(70, 25)
    assert.deepEqual(panned.slice(0, 12), home.slice(0, 12))
    assert.notDeepEqual(panned.slice(12), home.slice(12))
    await cell('[data-graph3d-pan]')
  })

  await check('wheel anchor and keyboard orbit and zoom', async () => {
    await cell(named('home'))
    const box = await rect(canvas)
    const x = 100, y = -55
    const initial = createCamera()
    const { right, up } = cameraAxes(initial)
    const scale = 2 * initial.distance * Math.tan(FIELD_OF_VIEW / 2) / box.height
    const world = right.map((value, i) => (x * value - y * up[i]) * scale)
    let mark = await nFrames()
    await mouse('mouseWheel', box.cx + x, box.cy + y, { deltaX: 0, deltaY: -140 })
    const zoomed = await newFrame(mark)
    const anchor = projectPoint(zoomed, world, box.width, box.height)
    assert(Math.abs(anchor.x - box.width / 2 - x) < 0.02)
    assert(Math.abs(anchor.y - box.height / 2 - y) < 0.02)
    await cell(canvas)
    assert(await active(canvas))
    mark = await nFrames()
    await page.key('ArrowRight')
    const orbit = await newFrame(mark)
    assert.notDeepEqual(orbit.slice(0, 12), zoomed.slice(0, 12))
    mark = await nFrames()
    await page.key('=')
    const closer = await newFrame(mark)
    assert(closer[15] < orbit[15])
  })

  await check('Escape restores launcher focus without changing 2D expressions', async () => {
    await page.key('Escape')
    await wait('!' + q(modal) + '.open', 'Escape did not close the dialog')
    await wait('document.activeElement === ' + q(button), 'launcher focus was not restored')
    assert.equal(await ev("document.getElementById('rows').innerHTML"), savedGraph)
    assert.equal(await ev("document.getElementById('surface').dataset.view"), 'graph')
  })

  await check('missing WebGL leaves a usable 2D Graph fallback', async () => {
    await ev('window.__qt235.block = true')
    await cell(button)
    await wait(q(modal) + ".dataset.state === 'unavailable'", 'fallback did not appear')
    assert.match(await ev(q('[data-graph3d-status]') + '.textContent'), /2D graph is still available/)
    assert.equal(await ev(q('[data-graph3d-controls]') + '.hidden'), true)
    await cell('[data-graph3d-close]')
    assert(await active(button))
    await ev('window.__qt235.block = false')
  })

  await check('WebGL context loss and recovery keep the dialog usable', async () => {
    await open3D()
    await call(() => {
      const gl = document.getElementById('graph3d-canvas').getContext('webgl')
      window.__qt235.lose = gl.getExtension('WEBGL_lose_context')
      if (!window.__qt235.lose) throw new Error('missing context loss test extension')
      window.__qt235.lose.loseContext()
    })
    await wait(q(modal) + ".dataset.state === 'lost'", 'context loss was not presented')
    const frames = await nFrames()
    await ev('window.__qt235.lose.restoreContext()')
    await wait(q(modal) + ".dataset.state === 'ready'", 'context did not recover')
    assert.deepEqual(await newFrame(frames), home)
  })

  await check('phone layout fits, zoom targets are touch-sized, and touch orbits', async () => {
    await openGraph(390, 844, true)
    await open3D()
    const panel = await rect(modal)
    assert(panel.x >= 0 && panel.x + panel.width <= 390)
    for (const direction of ['in', 'out']) {
      const control = await rect('[data-graph3d-zoom="' + direction + '"]')
      assert(control.width >= 44 && control.height >= 44)
    }
    const initial = (await last()).matrix
    await shot('qt235-phone')
    const box = await rect(canvas)
    const count = await nFrames()
    const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
    await touch('touchStart', [{ x: box.cx, y: box.cy }])
    await touch('touchMove', [{ x: box.cx + 52, y: box.cy + 24 }])
    await touch('touchEnd', [])
    const moved = await newFrame(count)
    assert.notDeepEqual(moved.slice(0, 12), initial.slice(0, 12))
  })

  const traps = [...session.traps, ...await page.recordedTraps()]
  assert.deepEqual(session.pageErrors, [], 'uncaught page errors')
  assert.deepEqual(session.consoleErrors, [], 'console errors')
  assert.deepEqual(traps, [], 'WASM traps')
  completed = true
  console.log('QT-235 browser: ' + passed + ' passed with requested SwiftShader WebGL; no hardware performance claim')
} finally {
  session?.ws.close()
  server.close()
  await closeChrome(browser?.chrome, { failed: !completed })
}
