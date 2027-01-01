#!/usr/bin/env node
// QT-120 end-to-end checks for the web pack loader against the built ui.web
// bundle. Serves the bundle under a /Quotient/ prefix, like GitHub Pages,
// opens it in headless Chrome, and records every request.
//
// Serves the real compiled domain packs, with per-pack transport controls for
// loading, retry, and request ordering scenarios.
//
// Usage: node scripts/check-pack-loader-e2e.mjs [WEB_DIR]
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, extname, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findChrome, openBrowser, connect, graphRect, Page } from './check-e2e.mjs'
import { closeChrome } from './chrome-launcher.mjs'
import { loadBudgets } from './size-budget.mjs'
import { measureFirstPaint } from './first-paint.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const webDir = resolve(process.argv[2] || join(root, 'build/ui-check/web'))
const PREFIX = '/Quotient/'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8',
}

const sleep = ms => new Promise(r => setTimeout(r, ms))
function assert(cond, message) { if (!cond) throw new Error(message) }

// mode: 'ok' | '404' | 'drop' | 'hold' | 'hold-404'
const controllable = new Set(['algebra', 'calculus', 'linalg'].map(id => 'packs/quotient_' + id + '.wasm'))

async function serve(dir) {
  const state = { requests: [], failures: [], modes: {}, held: [] }
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (path === '/favicon.ico' || path === PREFIX + 'favicon.ico') { res.writeHead(204); res.end(); return }
    state.requests.push(path)
    if (!path.startsWith(PREFIX)) { res.writeHead(404); res.end('outside prefix'); return }
    const rel = path.slice(PREFIX.length) || 'index.html'
    const mode = state.modes[rel] || 'ok'
    if (controllable.has(rel)) {
      if (mode === 'hold' || mode === 'hold-404') await new Promise(r => state.held.push(r))
      if (mode === '404' || mode === 'hold-404') { state.failures.push({ path, code: '404' }); res.writeHead(404); res.end('not found'); return }
      if (mode === 'drop') { state.failures.push({ path, code: 'ERR_' }); req.socket.destroy(); return }
    }
    try {
      const file = resolve(join(dir, rel))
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
  state.server = server
  state.base = 'http://127.0.0.1:' + server.address().port + PREFIX
  state.release = () => { state.modes = {}; for (const r of state.held.splice(0)) r() }
  state.packRequests = name => state.requests.filter(p => p.endsWith('/packs/' + name)).length
  state.domainRequests = () => state.requests.filter(p => /\/packs\/quotient_(?!core)/.test(p))
  state.rootRequests = () => state.requests.filter(p => !p.startsWith(PREFIX))
  return state
}

async function open(site, query) {
  site.requests.length = 0
  site.failures.length = 0
  const page = new Page(site.session, site.base)
  await site.session.send('Page.navigate', { url: site.base + 'index.html' + query })
  await page.waitFor(() => page.evaluate("document.getElementById('surface') && document.getElementById('surface').dataset.ready === 'true'"), 15000, 'app did not boot at ' + query)
  await sleep(300)
  return page
}

async function solveText(page, text) {
  await page.replaceField('Math input', text)
}

async function clickOperation(page, id) {
  await page.clickLabel('See All')
  const position = await page.evaluate(`(() => {
    const b = [...document.querySelectorAll('#see-all-menu [data-op]')].find(node => node.dataset.op === ${JSON.stringify(id)})
    b.scrollIntoView({ block: 'nearest' })
    const r = b.getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  })()`)
  await page.clickAt(...position)
}

const output = page => page.evaluate("(() => { const o = document.getElementById('solve-output'); return { loading: !!o.querySelector('.pack-loading'), loadingText: (o.querySelector('.pack-loading') || {}).textContent || '', error: !!o.querySelector('.pack-error'), errorText: (o.querySelector('.pack-error') || {}).textContent || '', answer: ((o.querySelector('.answer') || {}).textContent || '').replace(/\\s+/g, ''), retry: !!o.querySelector('[data-act=retry-pack]') } })()")

const scenarios = []
const scenario = (name, fn) => scenarios.push({ name, fn })

scenario('first paint downloads the core pack and no domain pack', async site => {
  const page = await open(site, '')
  assert(site.requests.includes(PREFIX + 'packs/quotient_core.wasm'), 'core pack was not loaded at startup, saw ' + JSON.stringify(site.requests))
  assert(site.requests.includes(PREFIX + 'surface.wasm'), 'surface.wasm was not loaded')
  assert(site.domainRequests().length === 0, 'first paint downloaded domain packs: ' + site.domainRequests())
  assert(site.rootRequests().length === 0, 'requests went to the site root: ' + site.rootRequests())
  const firstPaint = measureFirstPaint(webDir, loadBudgets())
  const requested = [...new Set(site.requests.map(p => p.slice(PREFIX.length) || 'index.html'))].sort()
  const measured = firstPaint.files.map(f => f.path).sort()
  assert(JSON.stringify(requested) === JSON.stringify(measured),
    'first-paint report does not match browser requests: browser ' + JSON.stringify(requested) + ', report ' + JSON.stringify(measured))
  assert(firstPaint.errors.length === 0, firstPaint.errors.join('; '))
  console.log('Browser first paint: ' + requested.length + ' files, ' + firstPaint.gzip + ' gzip bytes (budget ' + firstPaint.budget + ')')
  await solveText(page, 'x^2 - 5x + 6 = 0')
  await sleep(300)
  const out = await output(page)
  assert(out.answer === 'x=2,x=3', 'solve without split packs did not answer, saw ' + JSON.stringify(out))
  assert(site.packRequests('quotient_algebra.wasm') === 1, 'a solve did not fetch the algebra pack once: ' + site.domainRequests())
  assert(site.packRequests('quotient_calculus.wasm') === 0, 'a solve fetched the calculus pack')
  await solveText(page, 'diff(x^3 - 2x, x)')
  await page.waitFor(async () => (await output(page)).answer.length > 0, 5000, 'calculus solve did not answer')
  assert(site.packRequests('quotient_calculus.wasm') === 1, 'a calculus solve did not fetch the calculus pack once: ' + site.domainRequests())
  assert(site.packRequests('quotient_algebra.wasm') === 1, 'a calculus solve fetched the algebra pack again: ' + site.domainRequests())
  assert(site.rootRequests().length === 0, 'requests went to the site root: ' + site.rootRequests())
  return site.requests.length + ' requests, 0 domain packs'
})

scenario('a domain operation fetches its pack once, shares concurrent loads, and caches it', async site => {
  site.modes['packs/quotient_algebra.wasm'] = 'hold'
  const page = await open(site, '?packs=algebra')
  assert(site.domainRequests().length === 0, 'first paint downloaded domain packs: ' + site.domainRequests())
  await page.clickLabel('Math input')
  await page.key('a', 2)
  await site.session.send('Input.insertText', { text: 'x^2 - 5x + 6 = 0' })
  await page.key('Enter')
  await page.waitFor(async () => (await output(page)).loading, 5000, 'loading indicator did not appear')
  const loading = await output(page)
  assert(/Loading the algebra pack/.test(loading.loadingText), 'unexpected loading text ' + loading.loadingText)
  // Two more solves and two direct loader calls while the first load is held.
  await page.key('Enter')
  await page.evaluate("document.getElementById('solve-form').requestSubmit()")
  const concurrent = page.evaluate("Promise.all([window.__quotientPacks.load('algebra'), window.__quotientPacks.prefetch('algebra')]).then(rs => rs.map(r => r.status).join(','))")
  await sleep(400)
  assert(site.packRequests('quotient_algebra.wasm') === 1, 'concurrent requests fetched the algebra pack ' + site.packRequests('quotient_algebra.wasm') + ' times')
  site.release()
  assert(await concurrent === 'ready,ready', 'concurrent loader calls did not resolve ready')
  await page.waitFor(async () => (await output(page)).answer === 'x=2,x=3', 5000, 'answer did not appear after the pack loaded')
  await solveText(page, 'factor(x^3 - 8)')
  await sleep(300)
  const again = await output(page)
  assert(again.answer.length > 0 && !again.loading, 'cached solve did not answer: ' + JSON.stringify(again))
  assert(site.packRequests('quotient_algebra.wasm') === 1, 'cached pack was fetched again')
  assert(site.packRequests('quotient_calculus.wasm') === 0, 'calculus pack was fetched')
  const loaded = await page.evaluate("window.__quotientPacks.loaded().join(',')")
  assert(loaded.split(',').includes('algebra'), 'algebra pack not cached, loaded: ' + loaded)
  return 'algebra fetched once, answer ' + again.answer
})

scenario('a 404 pack load shows an error, keeps the app working, and retries', async site => {
  site.modes['packs/quotient_algebra.wasm'] = '404'
  const page = await open(site, '?packs=algebra')
  await solveText(page, 'x^2 - 5x + 6 = 0')
  await page.waitFor(async () => (await output(page)).error, 5000, 'pack error was not shown')
  const err = await output(page)
  assert(/Could not load the algebra pack because the server answered HTTP 404/.test(err.errorText), 'unclear error: ' + err.errorText)
  assert(err.retry, 'retry button missing')
  assert(site.packRequests('quotient_algebra.wasm') === 1, 'expected one failed fetch')
  // The rest of the app keeps working: graph view plots.
  await page.clickLabel('Graph')
  await sleep(400)
  const canvas = await page.evaluate("(() => { const c = document.getElementById('graph-canvas'); return c && c.width > 0 && c.height > 0 })()")
  assert(canvas, 'graph canvas missing after pack failure')
  await page.clickLabel('Solve')
  site.modes['packs/quotient_algebra.wasm'] = 'ok'
  await page.clickLabel('Try again')
  await page.waitFor(async () => (await output(page)).answer === 'x=2,x=3', 5000, 'retry did not recover')
  assert(site.packRequests('quotient_algebra.wasm') === 2, 'retry did not fetch again, count ' + site.packRequests('quotient_algebra.wasm'))
  return '404 shown, graph still works, retry recovered'
})

scenario('a network error on one pack leaves other packs and solves working', async site => {
  site.modes['packs/quotient_calculus.wasm'] = 'drop'
  const page = await open(site, '?packs=algebra,calculus')
  await solveText(page, 'diff(x^3 - 2x, x)')
  await page.waitFor(async () => (await output(page)).error, 5000, 'network error was not shown')
  const err = await output(page)
  assert(/Could not load the calculus pack because the download failed/.test(err.errorText), 'unclear error: ' + err.errorText)
  await solveText(page, 'x^2 - 5x + 6 = 0')
  await page.waitFor(async () => (await output(page)).answer === 'x=2,x=3', 5000, 'algebra solve failed after calculus pack network error')
  assert(site.packRequests('quotient_algebra.wasm') === 1, 'algebra pack fetch count ' + site.packRequests('quotient_algebra.wasm'))
  site.modes['packs/quotient_calculus.wasm'] = 'ok'
  await solveText(page, 'diff(x^3 - 2x, x)')
  await page.waitFor(async () => !(await output(page)).error && !(await output(page)).loading && (await output(page)).answer.length > 0, 5000, 'calculus retry did not recover')
  const fetches = await page.evaluate("window.__quotientPacks.fetchCount('calculus')")
  assert(fetches === 2, 'calculus retry fetch count ' + fetches)
  return 'network error contained, retry recovered'
})

scenario('QT266 shows the real lazy linalg answer instead of the legacy Solve failure', async site => {
  const page = await open(site, '')
  assert(site.packRequests('quotient_linalg.wasm') === 0, 'linalg was fetched before Solve')
  await solveText(page, '[[2,0],[0,4]]^-1')
  const readAnswer = () => page.evaluate("document.querySelector('#solve-output .answer')?.dataset.answer || ''")
  await page.waitFor(async () => (await readAnswer()) === '[[1 / 2, 0], [0, 1 / 4]]', 10000, 'the matrix inverse is missing from the Solve card')
  assert(site.packRequests('quotient_linalg.wasm') === 1, 'expected one real linalg fetch')
  assert(!(await output(page)).error, 'the successful inverse displayed a failure')
  assert(!await page.evaluate("!!document.querySelector('#solve-output [data-act=graph]')"), 'a matrix result offered Graph this')
  return 'exact matrix inverse displayed after one real WASM request'
})

scenario('QT266 Derivative uses the real lazy calculus answer, not an Auto simplification', async site => {
  const page = await open(site, '')
  await page.clickLabel('Math input')
  await page.key('a', 2)
  await site.session.send('Input.insertText', { text: 'x^2' })
  await clickOperation(page, 'calculus.derivative')
  const readAnswer = () => page.evaluate("document.querySelector('#solve-output .answer')?.dataset.answer || ''")
  await page.waitFor(async () => (await readAnswer()) === '2 * x', 10000, 'the requested derivative was not shown')
  assert(site.packRequests('quotient_calculus.wasm') === 1, 'expected one real calculus fetch')
  assert(site.packRequests('quotient_algebra.wasm') === 0, 'Derivative loaded an unrelated pack')
  return 'Derivative of x^2 is 2 * x, not the old x^2'
})

scenario('QT266 explains a singular matrix without pretending the pack download failed', async site => {
  const page = await open(site, '')
  await solveText(page, '[[1,2],[2,4]]^-1')
  const readFailure = () => page.evaluate("document.querySelector('#solve-output .error-card')?.textContent || ''")
  await page.waitFor(async () => /Cannot invert a singular 2x2 matrix/.test(await readFailure()), 10000, 'the real singular-matrix error was replaced')
  const failed = await output(page)
  assert(!failed.error && !failed.retry && !failed.answer, 'a computation error offered a pack retry or stale answer')
  await solveText(page, '[[2,0],[0,4]]^-1')
  await page.waitFor(async () => (await output(page)).answer === '[[1/2,0],[0,1/4]]', 10000, 'a valid matrix did not recover')
  assert(site.packRequests('quotient_linalg.wasm') === 1, 'computation failure poisoned the loaded pack')
  return 'specific domain error and the next input solved without redownloading'
})

scenario('QT266 an Auto integral renders the current calculus pack answer and keeps Graph this', async site => {
  const page = await open(site, '')
  await solveText(page, 'int(x^2, x)')
  const readAnswer = () => page.evaluate("document.querySelector('#solve-output .answer')?.dataset.answer || ''")
  await page.waitFor(async () => (await readAnswer()) === 'x^3 / 3 + C', 10000, 'the card used the legacy integral format')
  assert(await page.find('Graph this'), 'the valid graph handoff disappeared')
  assert(site.packRequests('quotient_calculus.wasm') === 1, 'Auto integral did not load exactly one calculus pack')
  return 'fresh pack result differs from legacy formatting, with graph handoff'
})

scenario('QT266 editing while linalg loads abandons the old result and the spinner', async site => {
  site.modes['packs/quotient_linalg.wasm'] = 'hold'
  const page = await open(site, '')
  await solveText(page, '[[2,0],[0,4]]^-1')
  await page.waitFor(async () => (await output(page)).loading, 5000, 'the held pack did not show loading')
  await page.clickLabel('Math input')
  await page.key('a', 2)
  await site.session.send('Input.insertText', { text: 'x + 9' })
  assert(!(await output(page)).loading, 'the obsolete spinner survived editing')
  site.release()
  await page.waitFor(() => page.evaluate("window.__quotientPacks.isLoaded('linalg')"), 5000, 'the released pack did not finish')
  assert(!(await output(page)).answer, 'an obsolete matrix response replaced the edited problem')
  assert(site.packRequests('quotient_linalg.wasm') === 1, 'editing reloaded the existing pack')
  return 'completed lazy load cannot update a changed, unsubmitted input'
})

scenario('QT266 the latest chip owns a shared lazy download', async site => {
  site.modes['packs/quotient_algebra.wasm'] = 'hold'
  const page = await open(site, '')
  await solveText(page, '(x+1)^2')
  await page.waitFor(async () => (await output(page)).loading, 5000, 'the first Solve did not start the held pack')
  await page.clickLabel('Expand')
  assert(site.packRequests('quotient_algebra.wasm') === 1, 'changing chips redownloaded the shared pack')
  site.release()
  const readAnswer = () => page.evaluate("document.querySelector('#solve-output .answer')?.dataset.answer || ''")
  await page.waitFor(async () => (await readAnswer()) === 'x^2 + 2 * x + 1', 10000, 'the previous Auto intent won after switching to Expand')
  assert(site.packRequests('quotient_algebra.wasm') === 1, 'the final solve used a different download')
  return 'a single response is applied only to the last chip'
})

scenario('QT266 a newer operation validation card survives the older download', async site => {
  site.modes['packs/quotient_algebra.wasm'] = 'hold'
  const page = await open(site, '')
  await solveText(page, 'x^2')
  await page.waitFor(async () => (await output(page)).loading, 5000, 'the original Solve did not wait')
  await clickOperation(page, 'calculus.definite_integral')
  const validation = () => page.evaluate("document.querySelector('#solve-output .error-card')?.textContent || ''")
  await page.waitFor(async () => /Definite integral/.test(await validation()), 5000, 'the newer validation card did not appear')
  const message = await validation()
  site.release()
  await page.waitFor(() => page.evaluate("window.__quotientPacks.isLoaded('algebra')"), 5000, 'the released pack did not finish')
  assert(await validation() === message, 'the older pack replaced newer operation validation')
  assert(site.packRequests('quotient_calculus.wasm') === 0, 'incomplete input loaded another pack')
  return 'incomplete operation stays visible after the earlier request finishes'
})

scenario('QT266 Graph-to-Solve owns the card after a held Solve', async site => {
  site.modes['packs/quotient_linalg.wasm'] = 'hold'
  const page = await open(site, '')
  await solveText(page, '[[2,0],[0,4]]^-1')
  await page.waitFor(async () => (await output(page)).loading, 5000, 'the older Solve did not wait')
  await page.clickLabel('Split-Screen')
  const rect = await graphRect(page)
  await page.clickAt(rect.x + rect.w / 2, rect.y + rect.h / 2)
  await page.clickLabel('Roots')
  const readCard = () => page.evaluate("document.getElementById('solve-output').textContent")
  await page.waitFor(async () => /roots/i.test(await readCard()), 5000, 'the graph result did not enter Solve')
  const graphAnswer = await readCard()
  site.release()
  await page.waitFor(() => page.evaluate("window.__quotientPacks.isLoaded('linalg')"), 5000, 'the released pack did not finish')
  assert(await readCard() === graphAnswer, 'older linalg replaced the latest graph result')
  return 'the visible roots result survives completion of a prior matrix request'
})

scenario('QT266 named Indefinite integral invokes its real pack operation', async site => {
  const page = await open(site, '')
  await page.clickLabel('Math input')
  await page.key('a', 2)
  await site.session.send('Input.insertText', { text: 'x^2' })
  await clickOperation(page, 'calculus.integral')
  const readAnswer = () => page.evaluate("document.querySelector('#solve-output .answer')?.dataset.answer || ''")
  await page.waitFor(async () => (await readAnswer()) === 'x^3 / 3 + C', 10000, 'the named integral was replaced by a simplification')
  assert(site.packRequests('quotient_calculus.wasm') === 1, 'the named operation did not use one calculus download')
  return 'the named Integral acts on plain x^2 instead of echoing it'
})

scenario('QT266 named calculus honors the active degree mode and its symbolic boundary', async site => {
  const page = await open(site, '')
  const angle = mode => page.evaluate(`import('./keyboard-panel.js').then(k => k.chooseAngleMode(${JSON.stringify(mode)}))`)
  const input = async text => {
    await page.clickLabel('Math input')
    await page.key('a', 2)
    await site.session.send('Input.insertText', { text })
  }
  try {
    await angle('deg')
    await input('x^2')
    await clickOperation(page, 'calculus.derivative')
    await page.waitFor(async () => (await output(page)).answer === '2x', 10000, 'angle-independent Derivative incorrectly took the degree fallback')
    await input('sin(x)')
    await clickOperation(page, 'calculus.derivative')
    await page.waitFor(() => page.evaluate("/Switch to radians/.test(document.getElementById('solve-output').textContent)"), 5000, 'degree trigonometry was silently interpreted as radians')
    assert(!(await output(page)).answer, 'unsupported symbolic degree derivative presented an answer')
    assert(site.packRequests('quotient_calculus.wasm') === 1, 'degree mode redownloaded the calculus pack')
    return 'ordinary derivative works; degree symbolic trig has a specific error'
  } finally { await angle('rad') }
})

scenario('QT266 angle changes replay the displayed matrix through its cached pack', async site => {
  const page = await open(site, '')
  const readAnswer = () => page.evaluate("document.querySelector('#solve-output .answer')?.dataset.answer || ''")
  const angle = mode => page.evaluate(`import('./keyboard-panel.js').then(k => k.chooseAngleMode(${JSON.stringify(mode)}))`)
  const want = '[[1 / 2, 0], [0, 1 / 4]]'
  try {
    await solveText(page, '[[2,0],[0,4]]^-1')
    await page.waitFor(async () => (await readAnswer()) === want, 10000, 'the matrix answer did not reach the card')
    for (const mode of ['deg', 'rad']) {
      await angle(mode)
      await page.waitFor(async () => (await readAnswer()) === want, 5000, 'angle change restored the old matrix error')
      assert(site.packRequests('quotient_linalg.wasm') === 1, 'angle change redownloaded linalg')
    }
    return 'cached matrix inverse remains correct across both angle settings'
  } finally { await angle('rad') }
})

scenario('QT266 Clear retires the pending Solve, then uses the ready pack on a new request', async site => {
  site.modes['packs/quotient_linalg.wasm'] = 'hold'
  const page = await open(site, '')
  await solveText(page, '[[2,0],[0,4]]^-1')
  await page.waitFor(async () => (await output(page)).loading, 5000, 'the pack was not held')
  await page.clickLabel('Clear input')
  assert(!(await output(page)).loading, 'Clear left a spinner behind')
  site.release()
  await page.waitFor(() => page.evaluate("window.__quotientPacks.isLoaded('linalg')"), 5000, 'the released pack did not finish')
  assert(!(await output(page)).answer, 'Clear was undone by an old response')
  await solveText(page, '[[4,0],[0,8]]^-1')
  await page.waitFor(async () => (await output(page)).answer === '[[1/4,0],[0,1/8]]', 5000, 'the cached pack could not solve a new matrix')
  assert(site.packRequests('quotient_linalg.wasm') === 1, 'Clear forced a second download')
  return 'old response canceled; next request reuses the warmed pack'
})

scenario('QT266 a delayed older download failure cannot replace a newer answer', async site => {
  site.modes['packs/quotient_linalg.wasm'] = 'hold-404'
  const page = await open(site, '')
  await solveText(page, '[[2,0],[0,4]]^-1')
  await page.waitFor(async () => (await output(page)).loading, 5000, 'the failing request was not held')
  await solveText(page, 'x + 1 = 4')
  await page.waitFor(async () => (await output(page)).answer === 'x=3', 10000, 'the new algebra answer did not render')
  site.release()
  await page.waitFor(() => page.evaluate("Boolean(window.__quotientPacks.failure('linalg'))"), 5000, 'the older request did not register a transport failure')
  const out = await output(page)
  assert(out.answer === 'x=3' && !out.error && !out.retry, 'the obsolete error replaced the newer answer')
  return 'older HTTP failure settles silently after the newer algebra solve'
})

scenario('QT266 a fresh linalg retry shows the real inverse after an HTTP failure', async site => {
  site.modes['packs/quotient_linalg.wasm'] = '404'
  const page = await open(site, '')
  await solveText(page, '[[2,0],[0,4]]^-1')
  await page.waitFor(async () => (await output(page)).error, 5000, 'the matrix download failure never reached the card')
  const failed = await output(page)
  assert(failed.retry && !failed.answer && /linear algebra pack.*HTTP 404/.test(failed.errorText), 'matrix download did not offer an accurate retry')
  site.modes['packs/quotient_linalg.wasm'] = 'ok'
  await page.clickLabel('Try again')
  await page.waitFor(async () => (await output(page)).answer === '[[1/2,0],[0,1/4]]', 10000, 'retry fell back to the stale Solve failure')
  assert(site.packRequests('quotient_linalg.wasm') === 2, 'expected exactly one failed request plus its successful retry')
  assert(!(await output(page)).retry, 'retry remained after a valid result')
  return 'one failed download, one successful retry, and the inverse is visible'
})

scenario('QT266 changing the problem retires an unrelated pack retry', async site => {
  site.modes['packs/quotient_linalg.wasm'] = '404'
  const page = await open(site, '')
  await solveText(page, '[[2,0],[0,4]]^-1')
  await page.waitFor(async () => (await output(page)).retry, 5000, 'no retry was shown for the failed matrix download')
  await page.clickLabel('Math input')
  await page.key('a', 2)
  await site.session.send('Input.insertText', { text: 'x = 4' })
  const afterEdit = await output(page)
  assert(!afterEdit.retry && !afterEdit.error && !afterEdit.answer, 'an unrelated matrix retry survived editing')
  assert(site.packRequests('quotient_algebra.wasm') === 0, 'editing implicitly sent another solve')
  await page.key('Enter')
  await page.waitFor(async () => (await output(page)).answer === 'x=4', 10000, 'the new problem could not be solved')
  assert(site.packRequests('quotient_linalg.wasm') === 1, 'the abandoned matrix download was retried')
  return 'the old retry disappears; only explicit submit fetches the new domain'
})

scenario('QT266 a real scalar zero survives linalg result adaptation', async site => {
  const page = await open(site, '')
  await solveText(page, '[[0,2],[3,4]][1;1]')
  await page.waitFor(async () => (await output(page)).answer === '0', 10000, 'the scalar zero was lost or treated as empty')
  const snapshot = await page.evaluate(`(() => {
    const answer = document.querySelector('#solve-output .answer'), card = answer.closest('.result')
    return { exact: answer.dataset.answer, copy: !!card.querySelector('[data-act=copy]'),
      graph: !!card.querySelector('[data-act=graph]'), verified: !!card.querySelector('.tag.ok') }
  })()`)
  assert(snapshot.exact === '0' && snapshot.copy && !snapshot.graph && !snapshot.verified, 'the card did not preserve the unverified, exact scalar result without graphing')
  assert(site.packRequests('quotient_linalg.wasm') === 1, 'the scalar matrix indexing request did not use the real linalg pack')
  return 'computed zero is visible and copyable, with no fabricated verification'
})

scenario('QT266 Graph-to-Solve retires the previous pack retry ownership', async site => {
  site.modes['packs/quotient_linalg.wasm'] = '404'
  const page = await open(site, '')
  await solveText(page, '[[2,0],[0,4]]^-1')
  await page.waitFor(async () => (await output(page)).retry, 5000, 'the matrix retry did not appear')
  await page.clickLabel('Split-Screen')
  const rect = await graphRect(page)
  await page.clickAt(rect.x + rect.w / 2, rect.y + rect.h / 2)
  await page.clickLabel('Roots')
  await page.waitFor(async () => Boolean((await output(page)).answer), 5000, 'the newer graph result did not reach Solve')
  const graphAnswer = (await output(page)).answer
  await page.clickLabel('Math input')
  await page.key('a', 2)
  await site.session.send('Input.insertText', { text: 'x = 3' })
  const edited = await output(page)
  assert(edited.answer === graphAnswer && !edited.retry, 'editing retired a result that did not own the old retry')
  return 'an old download failure does not clear newer graph work upon editing'
})

scenario('QT266 existing named Algebra answers preserve exact formatting, workings, and Graph this', async site => {
  const page = await open(site, '')
  const enter = async source => {
    await page.clickLabel('Math input')
    await page.key('a', 2)
    await site.session.send('Input.insertText', { text: source })
  }
  const card = () => page.evaluate(`(() => { const root = document.getElementById('solve-output'); return {
    answer: root.querySelector('.answer')?.dataset.answer,
    steps: root.querySelectorAll('.step').length,
    graph: !!root.querySelector('[data-act=graph]'),
  } })()`)
  await enter('abs(x)=2')
  await clickOperation(page, 'algebra.absolute_value')
  await page.waitFor(async () => (await card()).answer === 'x = -2.0, x = 2.0', 10000, 'the named absolute value computation lost the existing exact display')
  const absolute = await card()
  assert(absolute.steps === 4 && absolute.graph, 'the named absolute value computation lost its workings or graph handoff')
  await enter('log(x, 2)')
  await clickOperation(page, 'algebra.log_properties')
  await page.waitFor(async () => (await card()).answer === 'log(x, 2)', 10000, 'the named logarithm calculation did not settle')
  assert((await card()).graph, 'named logarithm properties lost its Graph this control')
  return 'existing named Algebra routes retain the accurate signs, four steps and graph affordance'
})

scenario('QT266 named matrix operations never display the unchanged operand as their result', async site => {
  const page = await open(site, '')
  await page.clickLabel('Math input')
  await page.key('a', 2)
  await site.session.send('Input.insertText', { text: '[[2,0],[1,4]]' })
  await page.evaluate(`(() => {
    window.__qt266Writes = 0
    new MutationObserver(() => window.__qt266Writes++)
      .observe(document.getElementById('solve-output'), { childList: true, subtree: true })
  })()`)
  for (const id of ['linalg.inverse', 'linalg.determinant', 'linalg.transpose', 'linalg.rank', 'linalg.rref']) {
    const previous = await page.evaluate('window.__qt266Writes')
    await clickOperation(page, id)
    await page.waitFor(() => page.evaluate(`window.__qt266Writes > ${previous} && !!document.querySelector('#solve-output .answer, #solve-output .error-card')`),
      7000, 'a named operation did not settle: ' + id)
    assert(!(await output(page)).answer, 'the uncomputed operand was presented as ' + id)
  }
  await page.clickLabel('Auto')
  await solveText(page, 'det([[1,2],[3,4]])')
  await page.waitFor(() => page.evaluate("!!document.querySelector('#solve-output .error-card')"), 5000, 'a symbolic determinant echo was presented as an answer')
  assert(!(await output(page)).answer, 'determinant was not actually evaluated')
  assert(site.packRequests('quotient_linalg.wasm') === 1, 'switching operations redownloaded the pack')
  return 'no invented result for five unsupported named operations or a typed symbolic echo'
})

scenario('QT266 an explicitly typed integral retains working radian fallback and the degree boundary', async site => {
  const page = await open(site, '')
  const angle = mode => page.evaluate(`import('./keyboard-panel.js').then(k => k.chooseAngleMode(${JSON.stringify(mode)}))`)
  const enter = async text => {
    await page.clickLabel('Math input')
    await page.key('a', 2)
    await site.session.send('Input.insertText', { text })
  }
  const readCard = () => page.evaluate("document.getElementById('solve-output').textContent")
  try {
    await enter('1/(1+x^2)')
    await clickOperation(page, 'calculus.integral')
    await page.waitFor(async () => /integrand/.test(await readCard()), 7000, 'an unsupported plain integrand was replaced with an unrelated answer')
    assert(!(await output(page)).answer, 'simplifying the plain integrand was presented as integrating it')
    await angle('deg')
    await enter('int(1/(1+x^2), x)')
    await clickOperation(page, 'calculus.integral')
    await page.waitFor(async () => /Switch to radians/.test(await readCard()), 7000, 'the explicit integral lost the degree-mode symbolic guard')
    assert(!(await output(page)).answer, 'generated inverse trigonometry was visible in degree mode')
    await angle('rad')
    await page.waitFor(async () => (await output(page)).answer === 'atan(x)+C', 7000, 'radian replay did not preserve the working integral')
    assert(await page.find('Graph this'), 'the valid existing graph handoff was lost')
    const steps = await page.evaluate("document.querySelectorAll('#solve-output .step').length")
    assert(steps >= 2, 'the existing integration explanation was dropped')
    assert(site.packRequests('quotient_calculus.wasm') === 1, 'the mode change redownloaded the compact pack')
    return 'unsupported compact integral uses only the equivalent bridge operation, with radians, steps and graph semantics intact'
  } finally { await angle('rad') }
})

scenario('QT266 nested and parenthesized matrix calls do not become symbolic success echoes', async site => {
  const page = await open(site, '')
  for (const source of ['(det([[2,0],[1,4]]))', '1+det([[2,0],[1,4]])', '(inv([[2,0],[1,4]]))']) {
    await page.clickLabel('Clear input')
    await solveText(page, source)
    await page.waitFor(() => page.evaluate("!!document.querySelector('#solve-output .answer, #solve-output .error-card')"),
      7000, 'the real pack did not settle ' + source)
    assert(!(await output(page)).answer, 'uncomputed symbolic expression was presented as success: ' + source)
  }
  await page.clickLabel('Clear input')
  await solveText(page, '[[0,2],[3,4]][1;1]')
  await page.waitFor(async () => (await output(page)).answer === '0', 5000, 'the lexical guard hid a computed scalar')
  assert(site.packRequests('quotient_linalg.wasm') === 1, 'the shared real linalg pack was fetched more than once')
  return 'three symbolic echoes are refused and the genuine scalar remains visible'
})

async function main() {
  if (!existsSync(join(webDir, 'index.html')) || !existsSync(join(webDir, 'packs/quotient_core.wasm'))) {
    console.error('no ui.web bundle with packs at ' + webDir + '; run scripts/build-ui-web.sh first')
    return 1
  }
  const chromeBin = findChrome()
  if (!chromeBin) { console.error('no Chrome or Chromium binary found'); return 1 }
  const site = await serve(webDir)
  const { chrome, page: target } = await openBrowser(chromeBin)
  let failed = 0
  let completed = false
  try {
    site.session = await connect(target)
    for (const sc of scenarios) {
      const before = { page: site.session.pageErrors.length, console: site.session.consoleErrors.length, traps: site.session.traps.length }
      const started = Date.now()
      site.modes = {}
      site.release()
      try {
        const detail = await sc.fn(site)
        // Failed pack requests log a resource error in the console; only
        // those expected failures are allowed, and only in failure scenarios.
        const newConsole = site.session.consoleErrors.slice(before.console)
        const unexpected = newConsole.filter(e => !site.failures.some(({ path, code }) => e.includes(path) && e.includes(code)))
        const newPage = site.session.pageErrors.slice(before.page)
        const traps = site.session.traps.slice(before.traps)
        if (unexpected.length || newPage.length || traps.length) throw new Error('errors: ' + newPage.concat(unexpected, traps).join(' | '))
        console.log('PASS ' + sc.name + (detail ? ' (' + detail + ')' : '') + ' [' + (Date.now() - started) + ' ms]')
      } catch (err) {
        failed++
        console.log('FAIL ' + sc.name + ': ' + err.message)
      }
    }
    console.log('totals: page errors ' + site.session.pageErrors.length + ', console errors ' + site.session.consoleErrors.length + ', WASM traps ' + site.session.traps.length)
    for (const e of site.session.pageErrors) console.log('  page error: ' + e)
    for (const e of site.session.consoleErrors) console.log('  console error: ' + e)
    console.log('pack loader e2e: ' + (scenarios.length - failed) + '/' + scenarios.length + ' scenarios passed')
    completed = true
  } finally {
    try { site.session?.ws.close() } catch {}
    site.server.close()
    await closeChrome(chrome, { failed: !completed || failed !== 0 })
  }
  return failed ? 1 : 0
}

process.exit(await main())
