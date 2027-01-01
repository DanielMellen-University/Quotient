#!/usr/bin/env node
// QT-138: pinned bottom actions in the built app, using the shipped WASM packs.
// Usage: node scripts/check-keyboard-actions-e2e.mjs [WEB_DIR]
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, extname, resolve, dirname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findChrome, openBrowser, connect, Page } from './check-e2e.mjs'
import { closeChrome } from './chrome-launcher.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const webDir = resolve(process.argv[2] || join(root, 'build/ui-check/web'))
const PREFIX = '/Quotient/'
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm', '.css': 'text/css; charset=utf-8',
}
const J = JSON.stringify
const action = (id, dock = 'solve-keyboard') => '#' + dock + ' [data-keyboard-action="' + id + '"]'

let session
let page
const requests = []
const missing = new Set()
const hold = new Set()
const held = []

async function serve() {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (path.endsWith('/favicon.ico')) { res.writeHead(204); res.end(); return }
      const rel = path.slice(PREFIX.length) || 'index.html'
      requests.push(rel)
      const file = resolve(webDir, rel)
      if (!path.startsWith(PREFIX) || !file.startsWith(webDir + sep) || missing.has(rel)) throw new Error('not found')
      if (hold.has(rel)) await new Promise(r => held.push(r))
      const data = await readFile(file)
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
      res.end(data)
    } catch {
      res.writeHead(404)
      res.end('not found')
    }
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return server
}

const ev = expression => page.evaluate(expression)
const q = selector => 'document.querySelector(' + J(selector) + ')'
function call(fn, ...args) {
  return ev('(' + fn.toString() + ')(...' + J(args) + ')')
}
async function wait(expression, message) {
  try {
    await page.waitFor(() => ev(expression), 10000, message)
  } catch (error) {
    const detail = await ev("document.getElementById('solve-output')?.innerHTML + document.getElementById('error')?.textContent")
    throw new Error(message + ': ' + detail)
  }
}

async function click(selector) {
  const pos = await call(s => {
    const el = document.querySelector(s)
    if (!el) return null
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const r = el.getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }, selector)
  assert(pos, 'missing element ' + selector)
  await page.clickAt(...pos)
}

async function focused(selector) {
  if (await ev('document.activeElement === ' + q(selector))) return
  assert.fail('expected focus on ' + selector + ', got ' + await ev('document.activeElement.outerHTML.slice(0, 200)'))
}

async function open(width = 1280, height = 900) {
  await session.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: width < 600,
  })
  await session.send('Page.navigate', { url: 'about:blank' })
  requests.length = 0
  await session.send('Page.navigate', { url: page.baseUrl + 'index.html' })
  await wait("document.getElementById('surface')?.dataset.ready === 'true'", 'app did not boot')
  await click('.tab[data-view="solve"]')
  if (await ev("document.getElementById('solve-keyboard-panel').hidden")) await click('#solve-keyboard .keyboard-toggle')
}

async function input(text) {
  await call(value => {
    const i = document.getElementById('solve-input')
    i.value = value
    i.dispatchEvent(new Event('input', { bubbles: true }))
    document.getElementById('solve-output').replaceChildren()
  }, text)
}

async function result(id) {
  await wait('Boolean(' + q('#solve-output [data-keyboard-result="' + id + '"]') + ')', 'no result for ' + id)
  return call(() => {
    const o = document.getElementById('solve-output')
    const a = o.querySelector('.answer')
    return { answer: a ? a.dataset.answer : null, error: Boolean(o.querySelector('.error-card')), text: o.textContent }
  })
}

async function answer(id, expected) {
  const r = await result(id)
  assert.equal(r.error, false, r.text)
  assert.equal(r.answer, expected)
}

async function failure(id, pattern) {
  const r = await result(id)
  assert.equal(r.error, true, 'expected an error, got ' + J(r))
  assert.equal(r.answer, null, 'an error still showed an answer')
  assert.match(r.text, pattern)
}

async function prompt() {
  await wait("Boolean(document.querySelector('.keyboard-action-dialog[open]'))", 'dialog did not open')
}

async function activate(space = false) {
  const event = space
    ? { key: ' ', code: 'Space', windowsVirtualKeyCode: 32 }
    : { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
  const text = space ? ' ' : '\r'
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', text, unmodifiedText: text, ...event })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
  await new Promise(r => setTimeout(r, 80))
}

async function field(name, text) {
  await ev('(() => { const i = ' + q('.keyboard-action-dialog input[name="' + name + '"]') + '; i.focus(); i.select() })()')
  await page.key('Backspace')
  if (text) await session.send('Input.insertText', { text })
}

async function tangent(text, x, y) {
  await input(text)
  await click(action('calculus.tangent'))
  await prompt()
  await field('x', x)
  if (y !== undefined) await field('y', y)
  await activate()
}

const scenarios = []
const scenario = (name, fn) => scenarios.push({ name, fn })

scenario('Simplify and See All remain under the input box', async () => {
  await open()
  assert.equal(requests.some(p => /quotient_(algebra|calculus)\.wasm/.test(p)), false, 'opening the keyboard loaded a domain pack')
  assert(requests.includes('keyboard-actions.js'))
  const ids = await ev("[...document.querySelectorAll('#solve-keyboard [data-keyboard-region=bottom] button')].map(b => b.dataset.keyboardAction)")
  assert.deepEqual(ids, ['algebra.solve_for', 'functions.inverse', 'calculus.tangent', 'precalc.line'])
  const chip = '#action-chips [data-i="1"]'
  assert.equal(await ev(q(chip) + '.textContent'), 'Simplify')
  assert.equal(await ev("document.querySelectorAll('#solve-form #see-all-btn').length"), 1)
  await input('2*x + 3*x')
  await click(chip)
  assert.equal(await ev(q(chip) + '.getAttribute("aria-pressed")'), 'true')
  await click('#solve-btn')
  await wait("document.querySelector('#solve-output .answer')?.dataset.answer === '5 * x'", 'Simplify under the input did not produce an answer')
})

scenario('Solve for asks which variable to use', async () => {
  await open()
  const id = 'algebra.solve_for'
  await input('2*y + 4 = 10')
  await click(action(id))
  await answer(id, 'y = 3')
  assert.equal(await ev('document.querySelectorAll(".keyboard-action-dialog").length'), 0)

  await input('a*x + b = 0')
  await click(action(id))
  await prompt()
  assert.deepEqual(await ev("[...document.querySelectorAll('.keyboard-action-dialog [data-variable]')].map(b => b.dataset.variable)"), ['a', 'x', 'b'])
  await focused('.keyboard-action-dialog [data-variable="a"]')
  await click('.keyboard-action-dialog [data-variable="a"]')
  await answer(id, 'a = -b / x')
  await focused(action(id))

  await input('2*θ + x = 6')
  await click(action(id))
  await prompt()
  await click('.keyboard-action-dialog [data-variable="θ"]')
  await answer(id, 'θ = (6 + -x) / 2')

  await input('x + y = 4')
  await click(action(id))
  await prompt()
  await page.key('Escape')
  assert.equal(await ev('document.querySelectorAll(".keyboard-action-dialog").length'), 0)
  await focused(action(id))
  assert.equal(await ev("document.getElementById('solve-keyboard-panel').hidden"), false)
  assert.equal(await ev("document.getElementById('solve-output').textContent"), '')
})

scenario('Tangent shows only valid tangent lines', async () => {
  await open()
  const id = 'calculus.tangent'
  await tangent('y = x^2', '3')
  await answer(id, 'y = 6*x - 9')
  assert(requests.includes('packs/quotient_calculus.wasm'))
  await focused(action(id))

  await tangent('x^2 + y^2 = 25', '3', '4')
  await answer(id, 'y = -0.75*x + 6.25')

  await tangent('x^2 + y^2 = 25', '3', '3')
  await failure(id, /does not lie on the curve/)
  assert.equal(await ev("Boolean(document.querySelector('#solve-output [data-act=retry-pack]'))"), false)
  await tangent('y^2 = x^3', '0', '0')
  await failure(id, /singular point/)

  await tangent('1/x', '0')
  await failure(id, /undefined at this point/)
  await tangent('abs(x)', '0')
  await failure(id, /Tangent does not support/)

  for (const text of ['(1, 2)', '[1, 2]', 'y^2', 'x + y', 'x > 2']) {
    await input(text)
    const tangentButton = q(action(id))
    await wait(tangentButton + '.getAttribute("aria-disabled") === "true"', 'Tangent was not disabled for ' + text)
    assert.match(await ev(tangentButton + '.title'), /Tangent|single equation/)
    await click(action(id))
    assert.equal(await ev('document.getElementById("solve-output").textContent'), '')
    assert.equal(await ev('document.querySelectorAll(".keyboard-action-dialog").length'), 0)
  }
  await input('π × x')
  await wait(q(action(id)) + '.getAttribute("aria-disabled") === "false"', 'Tangent stayed disabled for a supported function')
  await input('(1, 2)')
  await click('#see-all-btn')
  await click('#see-all-menu [data-op="calculus.tangent"]')
  await failure(id, /Tangent/)

  await input('x^3')
  await click(action(id))
  await prompt()
  await focused('.keyboard-action-dialog input[name="x"]')
  await field('x', '1, 2')
  await activate()
  await wait("!document.querySelector('.keyboard-action-error').hidden", 'invalid coordinate was accepted')
  assert.match(await ev("document.querySelector('.keyboard-action-error').textContent"), /single number/)
  await field('x', '2')
  await click('.keyboard-action-submit')
  await answer(id, 'y = 12*x - 16')
})

scenario('Unavailable actions stay disabled and explain why', async () => {
  await open()
  await input('x^2')
  for (const id of ['functions.inverse', 'precalc.line']) {
    const info = await call(s => {
      const b = document.querySelector(s)
      return { disabled: b.getAttribute('aria-disabled'), title: b.title, description: document.getElementById(b.getAttribute('aria-describedby'))?.textContent }
    }, action(id))
    assert.equal(info.disabled, 'true')
    assert.match(info.title, /not available yet/)
    assert.equal(info.description, info.title)
    await click(action(id))
    await focused(action(id))
    await ev(q(action(id)) + '.blur()')
    await ev(q(action(id === 'functions.inverse' ? 'algebra.solve_for' : 'calculus.tangent')) + '.focus()')
    await page.key('ArrowRight')
    await focused(action(id))
    assert.equal(await ev("document.querySelector('#solve-keyboard .keyboard-action-notice').hidden"), false)
    assert.equal(await ev("document.querySelector('#solve-keyboard .keyboard-action-notice').textContent"), info.title)
    await activate()
    assert.equal(await ev("document.getElementById('solve-output').textContent"), '')
  }
  assert.equal(requests.some(p => /quotient_(algebra|calculus)\.wasm/.test(p)), false)
})

scenario('See All opens the operations menu and closes', async () => {
  await open()
  const hidden = () => ev("document.getElementById('see-all-menu').hidden")
  await click('#see-all-btn')
  assert.equal(await hidden(), false)
  assert.equal(await ev(q('#see-all-btn') + '.getAttribute("aria-expanded")'), 'true')
  await focused('#see-all-search')
  await click('#see-all-btn')
  assert.equal(await hidden(), true)
  assert.equal(await ev(q('#see-all-btn') + '.getAttribute("aria-expanded")'), 'false')

  await ev(q('#see-all-btn') + '.focus()')
  await activate()
  assert.equal(await hidden(), false)
  await click('#solve-input')
  assert.equal(await hidden(), true)
})

scenario('Operations menu prompts for the same Solve for and Tangent inputs', async () => {
  await open()
  await input('x + 2*y = 5')
  await click('#see-all-btn')
  await click('#see-all-menu [data-op="algebra.solve_for"]')
  await prompt()
  await click('.keyboard-action-dialog [data-variable="x"]')
  await answer('algebra.solve_for', 'x = 5 + -(2 * y)')
  await focused('#see-all-btn')

  await input('x^2')
  await click('#see-all-btn')
  await click('#see-all-menu [data-op="calculus.tangent"]')
  await prompt()
  await field('x', '1')
  await activate()
  await answer('calculus.tangent', 'y = 2*x - 1')
  await focused('#see-all-btn')
})

scenario('Arrow keys, Tab, and Enter operate the action bar', async () => {
  await open()
  await input('2*x = 6')
  await ev(q(action('algebra.solve_for')) + '.focus()')
  const steps = [
    ['ArrowRight', 'functions.inverse'], ['ArrowRight', 'calculus.tangent'],
    ['End', 'precalc.line'], ['ArrowRight', 'algebra.solve_for'],
    ['ArrowLeft', 'precalc.line'], ['Home', 'algebra.solve_for'],
    ['Tab', 'functions.inverse'],
  ]
  for (const [key, id] of steps) {
    await page.key(key)
    await focused(action(id))
  }
  await page.key('Tab', 8)
  await focused(action('algebra.solve_for'))
  await activate()
  await answer('algebra.solve_for', 'x = 3')
  await focused(action('algebra.solve_for'))

  await input('x + y = 3')
  await ev(q(action('algebra.solve_for')) + '.focus()')
  await activate()
  await prompt()
  await page.key('Tab')
  await focused('.keyboard-action-dialog [data-variable="y"]')
  await activate(true)
  await answer('algebra.solve_for', 'y = 3 + -x')
  await focused(action('algebra.solve_for'))

  await click('#solve-keyboard [role=tab][aria-label="Calculus"]')
  assert.equal(await ev(q(action('algebra.solve_for')) + '.getClientRects().length > 0'), true)
  await ev(q(action('algebra.solve_for')) + '.focus()')
  await page.key('Escape')
  await focused('#solve-keyboard .keyboard-toggle')
  await click('#solve-keyboard .keyboard-toggle')
  await click('#solve-keyboard [role=tab][aria-label="Basic"]')
})

scenario('Graph keyboard acts on the active graph row', async () => {
  await open()
  await click('.tab[data-view="graph"]')
  if (await ev("document.getElementById('graph-keyboard-panel').hidden")) await click('#graph-keyboard .keyboard-toggle')
  await call(() => {
    const i = document.querySelector('#rows .row.active input.row-input') || document.querySelector('#rows input.row-input')
    i.focus()
    i.value = 'x + 4*x = 10'
    i.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(action('functions.inverse', 'graph-keyboard'))
  assert.equal(await ev("document.getElementById('surface').dataset.view"), 'graph')
  await click(action('algebra.solve_for', 'graph-keyboard'))
  await answer('algebra.solve_for', 'x = 2')
  assert.equal(await ev("document.getElementById('surface').dataset.view"), 'solve')

  await click('.tab[data-view="graph"]')
  assert.deepEqual(await ev("[...document.querySelectorAll('#graph-keyboard [data-keyboard-region=bottom] button')].map(b => b.dataset.keyboardAction)"),
    ['algebra.solve_for', 'functions.inverse', 'calculus.tangent', 'precalc.line'])
  await click('#graph-keyboard .keyboard-toggle')
  await click('.tab[data-view="solve"]')
})

scenario('Changing the input discards an unfinished action', async () => {
  await open()
  hold.add('packs/quotient_algebra.wasm')
  try {
    await input('x + x = 4')
    await click(action('algebra.solve_for'))
    await wait("Boolean(document.querySelector('#solve-output .pack-loading'))", 'action did not start loading')
    await input('3*x')
    hold.clear()
    for (const release of held.splice(0)) release()
    await wait("window.__quotientPacks.isLoaded('algebra')", 'algebra pack did not finish loading')
    await new Promise(r => setTimeout(r, 150))
    assert.equal(await ev("document.querySelector('#solve-output .answer')?.dataset.answer || null"), null)
    assert.equal(await ev("Boolean(document.querySelector('#solve-output .pack-loading'))"), false)
  } finally {
    hold.clear()
    for (const release of held.splice(0)) release()
  }

  await input('x + y = 2')
  await click(action('algebra.solve_for'))
  await prompt()
  await input('x + y = 8')
  assert.equal(await ev("document.querySelectorAll('.keyboard-action-dialog').length"), 0)
  await click(action('algebra.solve_for'))
  await prompt()
  await click('.keyboard-action-dialog [data-variable="x"]')
  await answer('algebra.solve_for', 'x = 8 + -y')
})

async function fromMenu(id) {
  await wait("document.querySelector('#solve-keyboard [data-keyboard-region=bottom]').hidden", 'keyboard action bar did not hide')
  await click('#see-all-btn')
  await click('#see-all-menu [data-op="' + id + '"]')
}

scenario('Domain restrictions are not dropped by pinned actions', async () => {
  await open()
  for (const id of ['algebra.solve_for', 'calculus.tangent']) {
    await input('x^2 {x > 0}')
    if (id === 'calculus.tangent') {
      await wait(q(action(id)) + '.getAttribute("aria-disabled") === "true"', 'Tangent was not disabled for a restricted domain')
      assert.match(await ev(q(action(id)) + '.title'), /domain restrictions/)
    }
    await fromMenu(id)
    await failure(id, /domain restrictions/)
  }
})

scenario('Matrix inputs and literal braces do not produce misleading results', async () => {
  await open()
  for (const text of ['[[1, 2], [3, 4]]', '[[x + x]]', 'row(x)', 'column(x)', 'A[1, 2]']) {
    await input(text)
    await wait(q(action('calculus.tangent')) + '.getAttribute("aria-disabled") === "true"', 'Tangent was not disabled for ' + text)
    assert.match(await ev(q(action('calculus.tangent')) + '.title'), /matrices are not supported/)
    await ev(q(action('calculus.tangent')) + '.click()')
    assert.equal(await ev("document.getElementById('solve-output').textContent"), '')
    await fromMenu('algebra.solve_for')
    await failure('algebra.solve_for', /.+\S/)
  }

  for (const [text, ids] of [
    ['x^2 {x > 0}', ['algebra.solve_for', 'calculus.tangent']],
    ['{x if x < 0; 2 otherwise}', ['algebra.solve_for', 'calculus.tangent']],
  ]) {
    await input('')
    await call(() => document.getElementById('solve-input').focus())
    for (const ch of text) {
      if (ch === '{' || ch === '}') {
        const code = ch === '{' ? 'BracketLeft' : 'BracketRight'
        await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, code, text: ch, unmodifiedText: ch, modifiers: 8 })
        await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code, modifiers: 8 })
      } else {
        await session.send('Input.insertText', { text: ch })
      }
    }
    assert.equal(await ev("document.getElementById('solve-input').value"), text)
    const shown = await ev("[document.querySelector('#solve-input').parentElement.textContent]")
    assert(shown[0].includes('{') && shown[0].includes('}'), 'literal braces are not visible: ' + J(shown))
    for (const id of ids) {
      await ev("document.getElementById('solve-output').replaceChildren()")
      if (id === 'calculus.tangent') {
        await ev(q(action(id)) + '.click()')
        await wait(q(action(id)) + '.getAttribute("aria-disabled") === "true"', 'Tangent was not disabled for literal braces')
        assert.equal(await ev("document.getElementById('solve-output').textContent"), '')
      } else {
        await fromMenu(id)
        await failure(id, /domain restrictions/)
      }
    }
  }

  await input('x + 2*x = 9')
  await click(action('algebra.solve_for'))
  await answer('algebra.solve_for', 'x = 3')
})

scenario('A failed pack download can be retried', async () => {
  await open()
  missing.add('packs/quotient_algebra.wasm')
  try {
    await input('3*x + x = 8')
    await click(action('algebra.solve_for'))
    await failure('algebra.solve_for', /Could not load the algebra pack/)
  } finally {
    missing.clear()
  }
  await click('#solve-output [data-act="retry-pack"]')
  await answer('algebra.solve_for', 'x = 2')
})

for (const width of [320, 390]) {
  for (const theme of ['light', 'dark']) {
    scenario('Action bar fits ' + width + ' px in ' + theme + ' mode', async () => {
      await open(width, 780)
      if (await ev('document.documentElement.dataset.theme') !== theme) await click('#theme-btn')
      assert.equal(await ev('document.documentElement.dataset.theme'), theme)

      const layout = selector => call(s => [...document.querySelectorAll(s)].map(el => {
        const r = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return {
          left: r.left, right: r.right, top: r.top, bottom: r.bottom,
          width: r.width, height: r.height, color: style.color,
          background: style.backgroundColor, visibility: style.visibility,
        }
      }), selector)
      function within(boxes, name) {
        assert(boxes.length > 0, 'no elements for ' + name)
        for (const b of boxes) {
          assert(b.width > 0 && b.height > 0 && b.visibility === 'visible', name + ' is not visible: ' + J(b))
          assert(b.left >= -0.5 && b.right <= width + 0.5, name + ' overflows: ' + J(b))
        }
      }
      const lum = color => {
        const c = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => {
          v /= 255
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
      }
      const contrast = b => {
        const a = lum(b.color), c = lum(b.background)
        return (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05)
      }

      const bar = await layout('#solve-keyboard [data-keyboard-region="bottom"] button')
      assert.equal(bar.length, 4)
      for (const b of bar) {
        assert(b.width >= 44 && b.height >= 44 && b.visibility === 'visible', 'action button is not visible: ' + J(b))
        assert(Math.abs(b.top - bar[0].top) < 1, 'action buttons are not in one row')
      }
      for (const b of bar) assert(contrast(b) >= 4.5, 'low contrast in ' + theme + ': ' + J(b))
      for (let i = 0; i < bar.length; i++) for (let j = i + 1; j < bar.length; j++) {
        const a = bar[i], b = bar[j]
        assert(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5, 'action buttons overlap')
      }
      assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'), true, 'page scrolls horizontally')

      await input('x^2 + y^2 = 25')
      await click(action('calculus.tangent'))
      await prompt()
      const dialogs = await layout('.keyboard-action-dialog')
      within(dialogs, 'tangent dialog')
      within(await layout('.keyboard-action-dialog input, .keyboard-action-dialog button'), 'dialog control')
      assert(contrast(dialogs[0]) >= 4.5)
      assert(contrast((await layout('.keyboard-action-submit'))[0]) >= 4.5)
      await field('x', '3')
      await field('y', '4')
      await click('.keyboard-action-submit')
      await answer('calculus.tangent', 'y = -0.75*x + 6.25')

      await input('x + y = 2')
      await click(action('algebra.solve_for'))
      await prompt()
      within(await layout('.keyboard-action-dialog [data-variable]'), 'variable choice')
      await click('.keyboard-action-dialog [data-variable="x"]')
      await answer('algebra.solve_for', 'x = 2 + -y')

      await click('#see-all-btn')
      const menu = await layout('#see-all-menu')
      within(menu, 'operations menu')
      assert(menu[0].top >= 0 && menu[0].bottom <= 780.5, 'operations menu is outside the viewport: ' + J(menu))
      assert.equal(await call(() => {
        const r = document.getElementById('see-all-search').getBoundingClientRect()
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.id
      }), 'see-all-search')
      await page.key('Escape')

      await click('.tab[data-view="graph"]')
      if (await ev("document.getElementById('graph-keyboard-panel').hidden")) await click('#graph-keyboard .keyboard-toggle')
      await call(() => {
        const i = document.querySelector('#rows .row.active input.row-input') || document.querySelector('#rows input.row-input')
        i.value = 'x^2'
        i.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await ev("document.querySelector('#graph-keyboard [data-keyboard-region=bottom] button:last-of-type').scrollIntoView({block: 'nearest', inline: 'end'})")
      const graphBar = await layout('#graph-keyboard [data-keyboard-region="bottom"]')
      assert.equal(graphBar.length, 1)
      await ev("new Promise(r => setTimeout(r, 50))")
      const graphButtons = await layout('#graph-keyboard [data-keyboard-region="bottom"] button')
      assert.equal(graphButtons.length, 4)
      for (const b of graphButtons) {
        assert(b.width >= 44 && b.height >= 44 && b.visibility === 'visible')
        assert(Math.abs(b.top - graphButtons[0].top) < 1)
      }
      within(graphBar, 'graph action bar')
      await click('#graph-keyboard .keyboard-toggle')
      await click('.tab[data-view="solve"]')
      if (theme === 'light') await click('#theme-btn')
    })
  }
}

async function main() {
  for (const file of ['index.html', 'packs/quotient_core.wasm', 'packs/quotient_algebra.wasm', 'packs/quotient_calculus.wasm']) {
    if (!existsSync(join(webDir, file))) {
      console.error('no ui.web bundle with ' + file + ' at ' + webDir)
      return 1
    }
  }
  const chromeBin = findChrome()
  if (!chromeBin) { console.error('no Chrome or Chromium binary found'); return 1 }
  const server = await serve()
  const { chrome, page: target } = await openBrowser(chromeBin)
  let failed = 0
  let completed = false
  try {
    session = await connect(target)
    page = new Page(session, 'http://127.0.0.1:' + server.address().port + PREFIX)
    for (const sc of scenarios) {
      const errorsBefore = session.pageErrors.length
      const consoleBefore = session.consoleErrors.length
      try {
        await sc.fn()
        const errors = session.pageErrors.slice(errorsBefore)
        const logs = session.consoleErrors.slice(consoleBefore).filter(e => !(sc.name.startsWith('A failed pack') && /404|ERR_/.test(e)))
        if (errors.length || logs.length) throw new Error('browser errors: ' + errors.concat(logs).join(' | '))
        console.log('PASS ' + sc.name)
      } catch (error) {
        failed++
        console.log('FAIL ' + sc.name + ': ' + error.message)
      }
    }
    console.log('keyboard actions e2e: ' + (scenarios.length - failed) + '/' + scenarios.length + ' scenarios passed')
    completed = true
  } finally {
    try { session?.ws.close() } catch {}
    server.closeAllConnections()
    server.close()
    await closeChrome(chrome, { failed: !completed || failed !== 0 })
  }
  return failed ? 1 : 0
}

process.exit(await main())
