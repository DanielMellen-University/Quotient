#!/usr/bin/env node
// Captures the live Quotient web app in headless Chrome for the demo
// media under docs/media. Writes full-window screenshots and the frame
// sequences for both demo GIFs, with each frame's hold time in frames.json.
//
// Usage: node scripts/capture-media.mjs [WEB_DIR] [OUT_DIR]
import { writeFile, mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findChrome, serveBundle, openBrowser, connect, Page, graphRect } from './check-e2e.mjs'
import { closeChrome } from './chrome-launcher.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const webDir = resolve(process.argv[2] || join(root, 'build/ui-web'))
const outDir = resolve(process.argv[3] || join(root, 'build/media-frames'))
const sleep = ms => new Promise(r => setTimeout(r, ms))

if (!existsSync(join(webDir, 'surface.wasm'))) {
  console.error('no ui.web bundle at ' + webDir + '; run scripts/build-ui-web.sh first')
  process.exit(1)
}
await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })
const server = await serveBundle(webDir)
const { chrome, page: target } = await openBrowser(findChrome())
const session = await connect(target)
const page = new Page(session, 'http://127.0.0.1:' + server.address().port)
const sequences = {}

async function open(width, height, scale) {
  await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
  await page.load()
}

async function settle() {
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 })
  await page.evaluate('document.activeElement && document.activeElement.blur()')
  await sleep(300)
}

async function shot(name, keep = false) {
  if (!keep) await settle()
  else await sleep(250)
  await writeFile(join(outDir, name + '.png'), await page.screenshot())
}

async function frame(seq, ms, keep = false) {
  const list = sequences[seq] || (sequences[seq] = [])
  const name = seq + '-' + String(list.length).padStart(3, '0')
  await shot(name, keep)
  list.push({ file: name + '.png', ms })
}

async function theme(dark) {
  const now = await page.evaluate('document.documentElement.dataset.theme')
  if ((now === 'dark') !== dark) await page.clickLabel(now === 'dark' ? 'Dark mode: on' : 'Dark mode: off')
}

async function slider(name, value) {
  await page.evaluate(`(() => { const r = document.querySelector('input[aria-label="Slider ${name}"]'); r.value = ${value}; r.dispatchEvent(new Event('input', { bubbles: true })) })()`)
}

async function clickOrigin() {
  const g = await graphRect(page)
  await page.clickAt(g.x + g.w / 2, g.y + g.h / 2)
}

async function addExpression(source) {
  const expressions = `[...document.querySelectorAll('#rows > [data-type="expression"]')]`
  const before = await page.evaluate(expressions + '.map(row => row.dataset.id)')
  await page.clickLabel('Add item')
  const choice = await page.evaluate(`(() => {
    const option = document.querySelector('#add-item-menu [data-type="expression"]')
    if (!option || !option.getClientRects().length) return null
    option.scrollIntoView({ block: 'nearest' })
    const rect = option.getBoundingClientRect()
    return [rect.x + rect.width / 2, rect.y + rect.height / 2]
  })()`)
  if (!choice) throw new Error('Add Item did not expose the Expression option')
  await page.clickAt(...choice)
  const created = await page.evaluate(expressions +
    '.filter(row => !' + JSON.stringify(before) + '.includes(row.dataset.id))' +
    '.map(row => row.querySelector(".row-input").getAttribute("aria-label"))')
  if (created.length !== 1) throw new Error('expected one new graph expression')
  await page.replaceField(created[0], source)
}

let completed = false
try {
  await open(1440, 900, 1)
  await page.clickLabel('x^2 - 5x + 6 = 0')
  await shot('live-solve-dark')
  await theme(false)
  await shot('live-solve-light')
  await page.clickLabel('Graph this')
  await addExpression('y = a*sin(x) + 3')
  await page.clickLabel('Add slider: a')
  await page.replaceField('Slider value-a', '1.5')
  await addExpression('r = 2*cos(3*theta)')
  await shot('live-graph-light')
  await theme(true)
  await shot('live-graph-dark')

  const A = 'demo-solve-to-graph'
  await open(1280, 800, 1)
  await page.clickLabel('Clear input')
  await frame(A, 700)
  await page.clickLabel('Math input')
  const problem = 'x^2 - 5x + 6 = 0'
  for (let i = 4; i < problem.length + 4; i += 4) {
    await session.send('Input.insertText', { text: problem.slice(i - 4, i) })
    await frame(A, 180, true)
  }
  await page.clickLabel('Solve now')
  await frame(A, 1600)
  for (const y of [220, 440, 660]) {
    await page.evaluate('document.getElementById("solve-pane").scrollTop = ' + y)
    await frame(A, 500)
  }
  await page.evaluate('document.getElementById("solve-pane").scrollTop = 0')
  await frame(A, 500)
  await page.clickLabel('Graph this')
  await frame(A, 1600)
  await page.clickLabel('Split-Screen')
  await frame(A, 1800)

  const B = 'demo-slider-implicit-derivative'
  await open(1280, 800, 1)
  await page.clickLabel('Graph')
  await page.clickLabel('Delete expression 2')
  await page.replaceField('Math input 1', 'y = a*sin(x)')
  await page.clickLabel('Add slider: a')
  await frame(B, 700)
  for (const v of [1.4, 1.8, 2.2, 2.6, 3, 2.6, 2.2, 1.8, 1.5]) {
    await slider('a', v)
    await frame(B, 140)
  }
  await addExpression('x^2 + y^2 = 9')
  await frame(B, 1300)
  await clickOrigin()
  await frame(B, 1100, true)
  await page.clickLabel('Derivative')
  await frame(B, 1600)
  for (const v of [2, 2.5, 3, 2.5, 2, 1.5]) {
    await slider('a', v)
    await frame(B, 160)
  }
  await frame(B, 900)

  await writeFile(join(outDir, 'frames.json'), JSON.stringify(sequences, null, 2))
  const errors = session.pageErrors.concat(session.consoleErrors)
  if (errors.length) throw new Error('browser errors during capture: ' + errors.join(' | '))
  console.log('wrote media frames to ' + outDir)
  completed = true
} finally {
  try { session.ws.close() } catch {}
  server.close()
  await closeChrome(chrome, { failed: !completed })
}
