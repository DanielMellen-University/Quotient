#!/usr/bin/env node
// QT-134 end-to-end and visual golden checks for the WYSIWYG structured math
// editor against the built ui.web bundle.
//
// Browser checks drive the Solve input and the Graph rail rows with real
// keyboard and pointer input, and read the typeset view from the DOM.
// Visual checks render a gallery of nested expressions (nested fractions,
// exponents inside radicals, matrices, piecewise cases, big operators, and
// placeholders) in light and dark and compare it with
// ui/web/e2e/goldens/math-editor-{light,dark}.png. Run with --update-goldens to
// rewrite the golden images.
//
// Usage: node scripts/check-math-editor-e2e.mjs [WEB_DIR] [--update-goldens]
import { writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { createServer } from 'node:http'
import { stat } from 'node:fs/promises'
import { findChrome, serveBundle, openBrowser, connect, Page } from './check-e2e.mjs'
import { closeChrome } from './chrome-launcher.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const update = args.includes('--update-goldens')
const webDir = resolve(args.find(a => !a.startsWith('--')) || join(root, 'build/ui-check/web'))
const goldenDir = join(root, 'ui/web/e2e/goldens')

const sleep = ms => new Promise(r => setTimeout(r, ms))
function assert(cond, message) { if (!cond) throw new Error(message) }

async function typeText(page, text) {
  await page.s.send('Input.insertText', { text })
  await sleep(120)
}

async function setSolve(page, text) {
  await page.evaluate("(() => { const i = document.getElementById('solve-input'); i.value = " + JSON.stringify(text) + "; i.focus(); i.setSelectionRange(i.value.length, i.value.length); i.dispatchEvent(new Event('input', { bubbles: true })); return true })()")
  await sleep(120)
}

function solveView(expr) {
  return "(() => { const v = document.getElementById('solve-input').closest('.mq-host').querySelector('.mq-view'); return " + expr + " })()"
}

const scenarios = []
const scenario = (name, fn) => scenarios.push({ name, fn })

scenario('solve input shows a typeset view and keeps its value', async page => {
  const state = await page.evaluate("(() => { const i = document.getElementById('solve-input'); const h = i.closest('.mq-host'); return { host: !!h, view: !!(h && h.querySelector('.mq-view .mq-math')), value: i.value, label: i.getAttribute('aria-label'), visible: i.getClientRects().length > 0, color: getComputedStyle(i).color } })()")
  assert(state.host && state.view, 'solve input has no typeset view: ' + JSON.stringify(state))
  assert(state.value === 'sin(x)', 'solve input value changed: ' + state.value)
  assert(state.label === 'Math input' && state.visible, 'solve input lost its label or visibility')
  assert(/rgba\(0, 0, 0, 0\)|transparent/.test(state.color), 'native glyphs are not hidden: ' + state.color)
  return 'sin(x) typeset, value and label kept'
})

scenario('typing x^2, /, sqrt(, and _ builds structure', async page => {
  await page.clickLabel('Math input')
  await page.key('a', 2)
  await page.key('Backspace')
  await sleep(100)
  for (const ch of ['x', '^', '2']) await typeText(page, ch)
  const sup = await page.evaluate(solveView("v.querySelectorAll('.mq-sup').length"))
  assert(sup === 1, 'typing x^2 did not create a superscript')
  await page.key('a', 2)
  for (const ch of ['2', '/']) await typeText(page, ch)
  const frac = await page.evaluate(solveView("({ n: v.querySelectorAll('.mq-frac').length, den: !!v.querySelector('.mq-den-slot .mq-ph'), caret: !!v.querySelector('.mq-den-slot .mq-caret') })"))
  assert(frac.n === 1 && frac.den, 'typing 2/ did not create a fraction with an empty denominator: ' + JSON.stringify(frac))
  assert(frac.caret, 'caret is not in the denominator after typing /')
  await page.key('a', 2)
  for (const ch of ['s', 'q', 'r', 't', '(']) await typeText(page, ch)
  const rad = await page.evaluate(solveView("({ n: v.querySelectorAll('.mq-sqrt svg.mq-radical').length, ph: !!v.querySelector('.mq-radicand .mq-ph') })"))
  assert(rad.n === 1 && rad.ph, 'typing sqrt( did not insert a radical with a placeholder: ' + JSON.stringify(rad))
  await page.key('a', 2)
  for (const ch of ['x', '_', '1']) await typeText(page, ch)
  const sub = await page.evaluate(solveView("v.querySelectorAll('.mq-sub').length"))
  assert(sub === 1, 'typing x_1 did not create a subscript')
  const value = await page.evaluate("document.getElementById('solve-input').value")
  assert(value === 'x_1', 'linear text changed while typing: ' + value)
  return 'superscript, fraction with caret in denominator, radical, subscript'
})

scenario('keyboard navigation uses visible fraction slots and extends selection', async page => {
  await setSolve(page, '1/2+x')
  await page.key('a', 2)
  await page.key('ArrowLeft')
  await page.key('ArrowRight')
  assert(await page.evaluate(solveView("!!v.querySelector('.mq-num-slot .mq-caret')")), 'right arrow did not enter numerator')
  await page.key('ArrowDown')
  assert(await page.evaluate(solveView("!!v.querySelector('.mq-den-slot .mq-caret')")), 'down arrow did not enter denominator')
  await page.key('ArrowRight', 8)
  assert(await page.evaluate(solveView("v.querySelectorAll('.mq-selected').length === 1")), 'Shift-arrow did not paint structural selection')
  const value = await page.evaluate("document.getElementById('solve-input').value")
  assert(value === '1/2+x', 'navigation changed the source: ' + value)
  return 'Arrows reached numerator and denominator; Shift-arrow selected a subexpression'
})

scenario('Tab and Shift+Tab visit placeholders without trapping keyboard focus', async page => {
  await setSolve(page, 'sqrt()+x^')
  await page.key('a', 2)
  await page.key('ArrowLeft')
  await page.key('Tab')
  assert(await page.evaluate(solveView("!!v.querySelector('.mq-radicand .mq-caret')")), 'Tab did not visit the radicand')
  await page.key('Tab')
  assert(await page.evaluate(solveView("!!v.querySelector('.mq-upper .mq-caret')")), 'Tab did not visit the exponent')
  await page.key('Tab', 8)
  assert(await page.evaluate(solveView("!!v.querySelector('.mq-radicand .mq-caret')")), 'Shift+Tab did not return to the radicand')
  await page.key('Tab', 8)
  assert(await page.evaluate("document.activeElement !== document.getElementById('solve-input')"), 'Shift+Tab should leave the first placeholder')
  return 'placeholder order is reversible; normal focus order resumes at the edge'
})

scenario('pointer drag selects a complete math subtree', async page => {
  await setSolve(page, '1/2+x')
  const b = await page.evaluate(solveView("(() => { const r = v.querySelector('.mq-frac').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom } })()"))
  await page.drag(b.left - 1, (b.top + b.bottom) / 2, b.right + 1, (b.top + b.bottom) / 2)
  const selected = await page.evaluate(solveView("v.querySelectorAll('.mq-selected .mq-frac').length"))
  assert(selected === 1, 'drag should select the visible fraction')
  return 'real pointer drag selected the whole fraction'
})

scenario('slash opens a slot and Backspace keeps the numerator', async page => {
  await setSolve(page, '2')
  await typeText(page, '/')
  assert(await page.evaluate(solveView("!!v.querySelector('.mq-den-slot .mq-ph')")), 'slash did not open denominator')
  await page.key('Backspace')
  assert(await page.evaluate(solveView("!v.querySelector('.mq-frac')")), 'Backspace should unwrap the empty fraction')
  assert(await page.evaluate("document.getElementById('solve-input').value === '2'"), 'Backspace dropped the numerator')
  return 'slash opened denominator and Backspace restored 2'
})

scenario('undo and redo restore a structured slot and ordinary text', async page => {
  await setSolve(page, '2')
  await typeText(page, '/')
  await typeText(page, '3')
  const value = () => page.evaluate("document.getElementById('solve-input').value")
  assert(await value() === '2/3', 'structured input value mismatch')
  await page.key('z', 2)
  assert(await value() === '2/', 'undo did not restore incomplete fraction')
  assert(await page.evaluate(solveView("!!v.querySelector('.mq-den-slot .mq-caret')")), 'undo lost the active slot')
  await page.key('z', 2)
  assert(await value() === '2', 'undo did not remove fraction')
  await page.key('z', 10)
  assert(await value() === '2/', 'redo did not restore fraction')
  await typeText(page, '4')
  await page.key('y', 2)
  assert(await value() === '2/4', 'new edit did not drop redo')
  return 'undo/redo preserved structure and cleared stale redo after typing'
})

scenario('ordinary keyboard delimiters create compound denominators and exponents', async page => {
  for (const [base, keys, expected, selector] of [
    ['2', '/sqrt(9)', '2/sqrt(9)', '.mq-den-slot .mq-sqrt'],
    ['2', '/(3+4)', '2/(3+4)', '.mq-den-slot .mq-delim-paren'],
    ['x', '^sqrt(9)', 'x^sqrt(9)', '.mq-upper .mq-sqrt'],
  ]) {
    await setSolve(page, base)
    for (const ch of keys) await typeText(page, ch)
    const value = await page.evaluate("document.getElementById('solve-input').value")
    assert(value.replace(/\s/g, '') === expected, 'compound source changed: ' + value)
    assert(await page.evaluate(solveView('!!v.querySelector(' + JSON.stringify(selector) + ')')), 'compound expression is in the wrong slot')
  }
  return 'typed radicals and grouped terms stay in their intended denominator or exponent'
})

scenario('incremental function names and constants stay one token in nested slots', async page => {
  for (const [typed, source, selector, glyph] of [
    ['/sin(3)', '2/(sin(3))', '.mq-den-slot .mq-fn', 'sin'],
    ['/ceil(3)', '2/ceil(3)', '.mq-den-slot .mq-delim-ceil', '3'],
    ['/exp(3)', '2/(exp(3))', '.mq-den-slot .mq-fn', 'exp'],
    ['/pi', '2/pi', '.mq-den-slot .mq-sym', 'π'],
  ]) {
    await setSolve(page, '2')
    for (const ch of typed) await typeText(page, ch)
    const state = await page.evaluate(solveView('({ value: document.getElementById("solve-input").value, token: v.querySelector(' + JSON.stringify(selector) + ')?.textContent, invalid: document.getElementById("solve-form").classList.contains("invalid") })'))
    assert(state.value === source && state.token === glyph && !state.invalid, 'call or constant lost its token boundary: ' + JSON.stringify(state))
  }
  return 'native input retains sin, ceil, exp and pi spelling and calculator acceptance'
})

scenario('incremental composite relations remain one operator inside a script', async page => {
  for (const [relation, glyph] of [['<=','≤'], ['>=','≥'], ['!=','≠']]) {
    await setSolve(page, 'x')
    for (const ch of '^(' + 'x' + relation + '2)') await typeText(page, ch)
    const state = await page.evaluate(solveView('({ value: document.getElementById("solve-input").value, ops: Array.from(v.querySelectorAll(".mq-upper .mq-op"), el => el.textContent) })'))
    assert(state.value === 'x^(x ' + relation + ' 2)' && state.ops.length === 1 && state.ops[0] === glyph, 'relation was split: ' + JSON.stringify(state))
  }
  return 'each relation retains its exact source and one rendered operator token'
})

scenario('native Home, End and externally moved selections reconcile with structured edits', async page => {
  const state = () => page.evaluate("(() => { const i=document.getElementById('solve-input'); return {value:i.value, at:i.selectionStart} })()")
  const nativeKey = async (key, windowsVirtualKeyCode) => {
    for (const type of ['rawKeyDown', 'keyUp']) await page.s.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode })
  }
  await setSolve(page, '2')
  await typeText(page, '/')
  await typeText(page, '3')
  let at = await state()
  assert(at.value === '2/3' && at.at === 3, 'structured caret did not mirror the current denominator offset: ' + JSON.stringify(at))
  await nativeKey('Home', 36)
  assert((await state()).at === 0, 'Home did not reach the beginning of the native field')
  await typeText(page, '4')
  assert((await state()).value === '42/3', 'Home edit was applied to the stale denominator')
  await nativeKey('End', 35)
  await typeText(page, '5')
  assert((await state()).value === '42/35', 'End edit was not applied at the end')
  await setSolve(page, 'x')
  await typeText(page, '^')
  await typeText(page, '2')
  await page.evaluate("document.getElementById('solve-input').setSelectionRange(0,0)")
  await typeText(page, 'y')
  assert((await state()).value === 'yx^2', 'externally positioned native caret was ignored')
  return 'native navigation and external selection changes move the real editing caret'
})

scenario('copy and paste preserve fabricated math without reading the real clipboard', async page => {
  await setSolve(page, '1/2')
  await page.key('a', 2)
  const nativeHighlight = await page.evaluate("getComputedStyle(document.getElementById('solve-input'), '::selection').backgroundColor")
  assert(nativeHighlight === 'rgba(0, 0, 0, 0)' || nativeHighlight === 'transparent', 'native selection paints over the typeset range: ' + nativeHighlight)
  const state = await page.evaluate(solveView(
    "(() => { const i = document.getElementById('solve-input'); const clipboardData = new DataTransfer(); " +
    "i.dispatchEvent(new ClipboardEvent('copy', {clipboardData, bubbles: true, cancelable: true})); " +
    "const plain = clipboardData.getData('text/plain'); const latex = clipboardData.getData('text/latex'); " +
    "const tree = clipboardData.getData('application/x-quotient-math+json'); " +
    "i.value = ''; i.dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles: true, cancelable: true})); " +
    "return { plain, latex, tree: JSON.parse(tree), value: i.value, frac: !!v.querySelector('.mq-frac') } })()"))
  assert(state.plain === '1/2' && state.latex === '\\frac{1}{2}' && state.tree.version === 1, 'copy formats differ: ' + JSON.stringify(state))
  assert(state.frac && state.value === '1/2', 'copied structure did not paste identically')
  const result = await page.evaluate(solveView(
    "(() => { const i = document.getElementById('solve-input'); i.value = ''; const clipboardData = new DataTransfer(); " +
    "clipboardData.setData('text/latex', '\\\\sqrt{5}'); " +
    "i.dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles:true,cancelable:true})); " +
    "return { value:i.value, root:!!v.querySelector('.mq-sqrt') } })()"))
  assert(result.root && result.value === 'sqrt(5)', 'LaTeX-only paste did not build the radical: ' + JSON.stringify(result))
  const plain = await page.evaluate(solveView(
    "(() => { const i = document.getElementById('solve-input'); i.value = ''; const clipboardData = new DataTransfer(); " +
    "clipboardData.setData('text/plain', 'x_3'); " +
    "i.dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles:true,cancelable:true})); " +
    "return i.value === 'x_3' && !!v.querySelector('.mq-sub') })()"))
  assert(plain, 'plain-text-only paste did not build the subscript')
  return 'in-memory clipboard supplied plain, LaTeX, and lossless structured math'
})

scenario('typed pi and relations render as symbols', async page => {
  await setSolve(page, 'pi <= x >= 2, x != 3')
  const text = await page.evaluate(solveView('v.textContent'))
  for (const glyph of ['\u03c0', '\u2264', '\u2265', '\u2260']) assert(text.includes(glyph), 'missing symbol ' + glyph + ' in ' + text)
  return text.trim()
})

scenario('example chip, Enter to solve, and clear still work', async page => {
  await page.clickLabel('x^2 - 5x + 6 = 0')
  let state = await page.evaluate(solveView("({ value: document.getElementById('solve-input').value, sup: v.querySelectorAll('.mq-sup').length })"))
  assert(state.value === 'x^2 - 5x + 6 = 0' && state.sup === 1, 'example chip did not update the typeset view: ' + JSON.stringify(state))
  await page.evaluate("document.getElementById('solve-output').replaceChildren()")
  await page.clickLabel('Math input')
  await page.key('Enter')
  await sleep(400)
  const answer = await page.evaluate("(document.querySelector('#solve-output .answer') || {}).textContent || ''")
  assert(answer.replace(/\s+/g, '') === 'x=2,x=3', 'Enter did not solve, answer ' + JSON.stringify(answer))
  await page.clickLabel('Clear input')
  state = await page.evaluate("({ value: document.getElementById('solve-input').value, html: document.getElementById('solve-input').closest('.mq-host').querySelector('.mq-view').innerHTML })")
  assert(state.value === '' && state.html === '', 'clear did not empty the editor: ' + JSON.stringify(state))
  return 'chip typeset, Enter solved x = 2, x = 3, clear emptied the view'
})

scenario('literal braces are visible for piecewise expressions, sets, and restrictions', async page => {
  const inputs = [
    '{1 if x > 0; 0 otherwise}',
    '{x < 0: -1, 1}',
    '{1, 2, 3}',
    'x^2 {x > 0}',
  ]
  for (const input of inputs) {
    await setSolve(page, input)
    const state = await page.evaluate(solveView("(() => { const braces = [...v.querySelectorAll('*')].filter(e => e.children.length === 0 && (e.textContent === '{' || e.textContent === '}')); return { text: v.textContent, value: document.getElementById('solve-input').value, braces: braces.map(e => ({ text: e.textContent, visible: e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 0 })) } })()"))
    const braces = state.braces.map(b => b.text).join('')
    assert(braces === '{}' && state.braces.every(b => b.visible), 'literal braces missing for ' + input + ': ' + JSON.stringify(state))
    assert(state.value === input, 'literal brace input changed: ' + JSON.stringify(state))
  }
  await setSolve(page, '')
  const steps = []
  for (const ch of '{1, 2}') {
    await typeText(page, ch)
    steps.push(await page.evaluate(solveView("({ value: document.getElementById('solve-input').value, text: v.textContent })")))
  }
  const typed = steps[steps.length - 1].text
  assert(typed.startsWith('{') && typed.endsWith('}'), 'typed set lost its braces: ' + JSON.stringify(steps))
  return 'piecewise, set, and restriction braces visible; source unchanged'
})

scenario('typing braces after clearing or moving the caret keeps the source', async page => {
  await setSolve(page, 'x')
  await page.clickLabel('Math input')
  await page.key('a', 2)
  await page.key('Backspace')
  for (const ch of '{1, 2}') await typeText(page, ch)
  const state = await page.evaluate(solveView("({ value: document.getElementById('solve-input').value, text: v.textContent })"))
  assert(state.value === '{1, 2}' && state.text.startsWith('{') && state.text.endsWith('}'), 'typing after clearing lost braces: ' + JSON.stringify(state))

  await setSolve(page, 'x + 1, 2')
  await page.key('End')
  await page.key('Home')
  await page.key('ArrowRight')
  await page.key('ArrowRight')
  await typeText(page, '{')
  await page.key('End')
  await typeText(page, '}')
  const middle = await page.evaluate(solveView("({ value: document.getElementById('solve-input').value, text: v.textContent })"))
  assert(middle.value.replace(/ /g, '') === 'x+{1,2}', 'inserting braces moved the caret: ' + JSON.stringify(middle))
  assert(middle.text.includes('{') && middle.text.endsWith('}'), 'inserted braces are hidden: ' + JSON.stringify(middle))
  return 'braces typed after clearing and in the middle of an expression'
})

scenario('grouping braces stay hidden around exponents, subscripts, and radicals', async page => {
  await setSolve(page, 'x^{n+1} + y_{12} + \\sqrt{z+1} + 2{x+3}')
  const state = await page.evaluate(solveView("({ text: v.textContent, sup: v.querySelectorAll('.mq-sup').length, sub: v.querySelectorAll('.mq-sub').length, sqrt: v.querySelectorAll('.mq-sqrt').length, value: document.getElementById('solve-input').value })"))
  assert(!state.text.includes('{') && !state.text.includes('}'), 'grouping braces became visible: ' + JSON.stringify(state))
  assert(state.sup === 1 && state.sub === 1 && state.sqrt === 1, 'grouping did not build math structure: ' + JSON.stringify(state))
  assert(state.value === 'x^{n+1} + y_{12} + \\sqrt{z+1} + 2{x+3}', 'grouping input changed: ' + state.value)
  await setSolve(page, '{x^{2}, y_{3}}')
  const mixed = await page.evaluate(solveView("({ text: v.textContent, sup: v.querySelectorAll('.mq-sup').length, sub: v.querySelectorAll('.mq-sub').length })"))
  assert(mixed.text.startsWith('{') && mixed.text.endsWith('}') && mixed.text.split('{').length === 2 && mixed.text.split('}').length === 2 && mixed.sup === 1 && mixed.sub === 1, 'mixed literal and grouping braces incorrect: ' + JSON.stringify(mixed))
  return 'grouping braces hidden; nested set kept its outer braces'
})

scenario('graph rail rows render typeset expressions', async page => {
  await page.clickLabel('Graph')
  await sleep(300)
  const rows = await page.evaluate("[...document.querySelectorAll('input.row-input')].map(i => { const h = i.closest('.mq-host'); return { label: i.getAttribute('aria-label'), value: i.value, host: !!h, math: !!(h && h.querySelector('.mq-view .mq-math')) } })")
  assert(rows.length >= 2, 'expected rail rows, saw ' + rows.length)
  for (const r of rows) assert(r.host && r.math && /^Math input \d+$/.test(r.label), 'rail row is not a typeset editor: ' + JSON.stringify(r))
  await page.replaceField('Math input 1', 'y = (x^2+1)/(x-1)')
  const view = await page.evaluate("(() => { const i = document.querySelector('input.row-input'); const v = i.closest('.mq-host').querySelector('.mq-view'); return { value: i.value, frac: v.querySelectorAll('.mq-frac').length, sup: v.querySelectorAll('.mq-sup').length } })()")
  assert(view.value === 'y = (x^2+1)/(x-1)', 'rail input value mismatch: ' + view.value)
  assert(view.frac === 1 && view.sup === 1, 'rail row did not typeset the fraction and square: ' + JSON.stringify(view))
  return 'rail rows typeset, row 1 shows a fraction and a square'
})

// Existing startup scenarios run before these isolated reload-and-edit cases.
// BEGIN QT149 LIVE SYNTAX
const syntaxEval = (page, fn, ...args) =>
  page.evaluate('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')

const solveSyntaxField = '#solve-input'
const graphSyntaxField = number => '#rows .row[data-number="' + number + '"] .row-input'

async function syntaxWrite(page, label, text) {
  await page.clickLabel(label)
  await page.key('a', 2)
  await page.s.send('Input.insertText', { text })
}

async function syntaxRead(page, selector) {
  return syntaxEval(page, name => {
    const input = document.querySelector(name)
    const hint = document.getElementById(input.getAttribute('aria-describedby'))
    const host = input.closest('.mq-host')
    return {
      value: input.value, focused: document.activeElement === input,
      state: hint?.dataset.validation, message: hint?.textContent,
      invalid: input.getAttribute('aria-invalid'),
      marks: [...host.querySelectorAll('.mq-syntax-error')].map(node => ({
        glyph: node.textContent, path: node.parentElement.dataset.path,
        underline: getComputedStyle(node, '::after').borderBottomStyle,
      })),
      openers: [...host.querySelectorAll('.mq-syntax-opening')].map(node => ({
        paren: node.matches('svg.mq-fence-paren'),
        visible: getComputedStyle(node).boxShadow !== 'none',
        narrow: node.getBoundingClientRect().width < node.closest('.mq-child').getBoundingClientRect().width,
      })),
    }
  }, selector)
}

async function syntaxSettled(page, selector, state) {
  await page.waitFor(async () => (await syntaxRead(page, selector)).state === state,
    3500, 'live syntax did not reach ' + state + ' for ' + selector)
  return syntaxRead(page, selector)
}

async function observeSyntaxCore(page) {
  await syntaxEval(page, async () => {
    const { instance } = await globalThis.__quotientPacks.load('core')
    const call = instance.call.bind(instance)
    globalThis.__qt149Requests = []
    instance.call = request => {
      if (request?.op === 'core.parse') globalThis.__qt149Requests.push(request)
      return call(request)
    }
  })
}

scenario('QT-149 Solve uses untrimmed v2 source and precisely underlines a Unicode-offset error', async page => {
  await page.load()
  await observeSyntaxCore(page)
  const source = '  π + * 3  '
  await syntaxWrite(page, 'Math input', source)
  const bad = await syntaxSettled(page, solveSyntaxField, 'invalid')
  assert(bad.value === source && bad.focused && bad.invalid === 'true' && bad.message, 'missing associated Solve error')
  assert(JSON.stringify(bad.marks) === JSON.stringify([{ glyph: '⋅', path: '', underline: 'dotted' }]),
    'diagnostic marked more than the unexpected operator')
  const request = (await page.evaluate('globalThis.__qt149Requests')).at(-1)
  assert(JSON.stringify(request) === JSON.stringify({ v: 2, op: 'core.parse', input: { source }, options: { steps: false } }),
    'live request was trimmed or used the wrong options')
  await syntaxWrite(page, 'Math input', 'π + 3')
  const fixed = await syntaxSettled(page, solveSyntaxField, 'valid')
  assert(fixed.invalid === null && !fixed.marks.length && fixed.focused, 'correcting the source did not clear the diagnostic')
  return 'shipped request contract, exact span, focus and accessibility'
})

scenario('QT-149 leaves incomplete fraction and matrix cells neutral without suppressing ragged matrix errors', async page => {
  await page.load()
  await observeSyntaxCore(page)
  for (const source of ['2/', '[[1,],[2,3]]']) {
    await syntaxWrite(page, 'Math input', source)
    const incomplete = await syntaxSettled(page, solveSyntaxField, 'incomplete')
    assert(incomplete.invalid === null && !incomplete.marks.length && incomplete.message === 'Fill the empty math slots.',
      'a real empty slot was painted as invalid')
  }
  const ragged = '[[1],[2,3]]'
  await syntaxWrite(page, 'Math input', ragged)
  const invalid = await syntaxSettled(page, solveSyntaxField, 'invalid')
  assert(invalid.invalid === 'true' && /same width/i.test(invalid.message), 'artificial empty padding suppressed RaggedMatrix')
  const requests = (await page.evaluate('globalThis.__qt149Requests')).map(req => req.input.source)
  assert(!requests.includes('2/') && !requests.includes('[[1,],[2,3]]') && requests.includes(ragged),
    'only the real malformed source should go to core')
  for (const [text, intent] of [['y=x^2', 'Equation'], ['int(x,x)', 'Integral'], ['[[1,2],[3,4]]', 'Matrix']]) {
    await syntaxWrite(page, 'Math input', text)
    const valid = await syntaxSettled(page, solveSyntaxField, 'valid')
    assert(valid.message === 'Detected: ' + intent && valid.invalid === null, 'incorrect parser-confirmed intent: ' + text)
  }
  return 'neutral structured placeholders, ragged matrix error, and three intents'
})

scenario('QT-149 marks visible unclosed openers only and does not underline hidden radical source', async page => {
  await page.load()
  for (const [source, visible] of [['(x+y', true], ['sqrt(3', false], ['√(3', false]]) {
    await syntaxWrite(page, 'Math input', source)
    const bad = await syntaxSettled(page, solveSyntaxField, 'invalid')
    assert(bad.invalid === 'true' && /unclosed parenthesis/i.test(bad.message) && !bad.marks.length,
      'an unclosed delimiter lacks a diagnostic or marked unrelated body content')
    assert(visible ? bad.openers.length === 1 && bad.openers[0].paren && bad.openers[0].visible && bad.openers[0].narrow :
      !bad.openers.length, 'incorrect visible opening mark: ' + source)
  }
  return 'unclosed literal fence is precise; source-only glyph stays message-only'
})

async function syntaxClick(page, selector) {
  const point = await syntaxEval(page, selected => {
    const element = document.querySelector(selected)
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const { x, y, width, height } = element.getBoundingClientRect()
    return [x + width / 2, y + height / 2]
  }, selector)
  await page.clickAt(...point)
}

scenario('QT-149 Graph diagnostics keep stable expression identity across a typed row and reorder', async page => {
  await page.load()
  await page.clickLabel('Graph')
  await syntaxClick(page, '#add-row')
  await syntaxClick(page, '#add-item-menu [data-type="note"]')
  await syntaxWrite(page, 'Math input 1', '1/(x + @)')
  const first = await syntaxSettled(page, graphSyntaxField(1), 'invalid')
  assert(first.focused && first.invalid === 'true' &&
    JSON.stringify(first.marks) === JSON.stringify([{ glyph: '@', path: '0.denominator/0.body', underline: 'dotted' }]),
    'Graph did not isolate the denominator token')
  const idBefore = await syntaxEval(page, () => {
    const row = document.querySelector('.row[data-number="1"]')
    globalThis.__qt149GraphField = row.querySelector('input')
    return row.dataset.id
  })
  await syntaxClick(page, '.row[data-number="1"] .row-reorder')
  for (const type of ['rawKeyDown', 'keyUp']) {
    await page.s.send('Input.dispatchKeyEvent', { type, key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, modifiers: 1 })
  }
  const after = await syntaxEval(page, () => {
    const row = document.querySelector('.row[data-number="1"]')
    return {
      id: row.dataset.id, position: [...row.parentElement.children].indexOf(row),
      same: row.querySelector('input') === globalThis.__qt149GraphField,
      noteValidation: document.querySelector('.row[data-type="note"] [aria-invalid], .row[data-type="note"] [data-validation]') !== null,
    }
  })
  assert(after.same && after.id === idBefore && after.position === 1 && !after.noteValidation, 'syntax state followed an index or typed note')
  const neighbor = await syntaxSettled(page, graphSyntaxField(2), 'valid')
  assert(neighbor.value === 'y = x^2/4 - 2' && neighbor.invalid === null && !neighbor.marks.length,
    'unrelated Graph expression received a diagnostic')
  return 'real keyboard reorder, stable editor identity, typed-row and neighbor isolation'
})

scenario('QT-149 cancels deleted Graph rows and validates only the newest burst snapshot', async page => {
  await page.load()
  await page.clickLabel('Graph')
  await observeSyntaxCore(page)
  const detached = await syntaxEval(page, () => {
    const row = document.querySelector('.row[data-number="1"]')
    const field = row.querySelector('.row-input')
    field.value = 'retired + @'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    row.querySelector('button.del').click()
    return !field.isConnected
  })
  assert(detached, 'test did not detach the expression under validation')
  await syntaxSettled(page, graphSyntaxField(2), 'valid')
  await page.clickLabel('Solve')
  const pending = await syntaxEval(page, () => {
    const field = document.querySelector('#solve-input')
    field.value = 'q + * 4'
    field.value = 'q + * 5'
    field.value = 'q + 6'
    return document.querySelector('#solve-hint').dataset.validation
  })
  assert(pending === 'pending', 'programmatic burst synchronously parsed or painted a stale error')
  await syntaxSettled(page, solveSyntaxField, 'valid')
  const requests = (await page.evaluate('globalThis.__qt149Requests')).map(req => req.input.source)
  assert(!requests.includes('retired + @') &&
    JSON.stringify(requests.filter(source => source.startsWith('q'))) === JSON.stringify(['q + 6']),
    'parser received a retired or superseded draft')
  return 'queued work canceled on delete; one final source from a rapid burst'
})

scenario('QT-149 defers IME feedback until the composed edit is committed', async page => {
  await page.load()
  await syntaxWrite(page, 'Math input', 'π + * 3')
  await syntaxSettled(page, solveSyntaxField, 'invalid')
  await observeSyntaxCore(page)
  const paused = await syntaxEval(page, () => {
    const field = document.querySelector('#solve-input')
    field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    field.value = 'ime + @'
    field.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: '@', inputType: 'insertCompositionText' }))
    return {
      state: document.querySelector('#solve-hint').dataset.validation,
      marked: !!field.closest('.mq-host').querySelector('.mq-syntax-error'),
      invalid: field.getAttribute('aria-invalid'),
    }
  })
  assert(paused.state === 'pending' && !paused.marked && paused.invalid === null, 'stale styling remained while composing')
  await new Promise(resolve => setTimeout(resolve, 350))
  assert(!(await page.evaluate('globalThis.__qt149Requests')).length, 'in-progress composition reached the parser')
  await syntaxEval(page, () => {
    const field = document.querySelector('#solve-input')
    field.value = 'π + 6'
    field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'π' }))
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const valid = await syntaxSettled(page, solveSyntaxField, 'valid')
  const requests = await page.evaluate('globalThis.__qt149Requests')
  assert(valid.value === 'π + 6' && requests.length === 1 && requests[0].input.source === valid.value,
    'committed composition should validate exactly once')
  return 'composing text never parsed; committed Unicode text validated once'
})

scenario('QT-149 keeps incompatible parser replies neutral and accepts non-plottable syntax', async page => {
  await page.load()
  await syntaxEval(page, async () => {
    const { instance } = await globalThis.__quotientPacks.load('core')
    const call = instance.call.bind(instance)
    instance.call = request => request?.op === 'core.parse' && request.input.source === 'fallbackProbe'
      ? { v: 1, ok: true, result: { kind: 'expression' } } : call(request)
  })
  await syntaxWrite(page, 'Math input', 'fallbackProbe')
  const unavailable = await syntaxSettled(page, solveSyntaxField, 'unavailable')
  assert(unavailable.invalid === null && !unavailable.marks.length && /unavailable/.test(unavailable.message),
    'legacy response made a false syntax assertion')
  await page.clickLabel('Graph')
  await syntaxWrite(page, 'Math input 1', '[[1,2],[3,4]]')
  const valid = await syntaxSettled(page, graphSyntaxField(1), 'valid')
  assert(valid.invalid === null && !valid.marks.length && valid.message.includes('Detected: Matrix'),
    'plot capability was conflated with parser validity')
  return 'legacy response is neutral; a matrix can be valid without being a curve'
})

scenario('QT-149 undo and redo validate restored editor snapshots instead of restoring stale marks', async page => {
  await page.load()
  await syntaxWrite(page, 'Math input', 'π + * 3')
  await syntaxSettled(page, solveSyntaxField, 'invalid')
  await syntaxWrite(page, 'Math input', 'π + 3')
  await syntaxSettled(page, solveSyntaxField, 'valid')
  await page.key('z', 2)
  const undone = await syntaxSettled(page, solveSyntaxField, 'invalid')
  assert(undone.value === 'π + * 3' && undone.marks.length === 1 && undone.focused, 'undo did not revalidate the restored text')
  await page.key('y', 2)
  const redone = await syntaxSettled(page, solveSyntaxField, 'valid')
  assert(redone.value === 'π + 3' && !redone.marks.length && redone.invalid === null, 'redo retained an invalid source mark')
  return 'undo restores only source and caret; redo clears the new parser result'
})

scenario('QT-149 keeps Graph plot classification separate from parser-confirmed intent', async page => {
  await page.load()
  await page.clickLabel('Graph')
  const badges = () => syntaxEval(page, () => {
    const row = document.querySelector('.row[data-number="1"] .row-sub')
    return {
      classes: [...row.querySelectorAll('.tag')].map(tag => tag.textContent),
      intent: row.querySelector('.validation-intent')?.textContent,
    }
  })
  await syntaxWrite(page, 'Math input 1', 'r = 2*cos(3*theta)')
  await syntaxSettled(page, graphSyntaxField(1), 'valid')
  const polar = await badges()
  assert(JSON.stringify(polar.classes) === '["polar"]' && polar.intent === 'Detected: Equation',
    'polar plot kind and equation syntax intent must coexist as separate badges')
  await syntaxWrite(page, 'Math input 1', 'y=x^2')
  await syntaxSettled(page, graphSyntaxField(1), 'valid')
  const explicit = await badges()
  assert(!explicit.classes.length && explicit.intent === 'Detected: Equation',
    'replacing a polar row with an explicit equation must clear only the plot tag')
  return 'plot tag preserved independently of validated equation intent'
})

function graphPairStatus(page) {
  return syntaxEval(page, () => {
    const hint = document.querySelector('.row[data-number="1"] .row-sub')
    return {
      tags: [...hint.querySelectorAll('.tag')].map(tag => tag.textContent),
      intent: hint.querySelector('.validation-intent')?.textContent || null,
      error: hint.querySelector('.err')?.textContent || null,
    }
  })
}

scenario('QT-149 accepts a Graph point without treating it as a Solve expression', async page => {
  await page.load()
  await page.clickLabel('Graph')
  const point = ' (2, 3) '
  await syntaxWrite(page, 'Math input 1', point)
  const good = await syntaxSettled(page, graphSyntaxField(1), 'valid')
  const status = await graphPairStatus(page)
  assert(good.value === point && good.invalid === null && !good.marks.length && !good.openers.length,
    'Graph point received a false syntax diagnostic: ' + JSON.stringify(good))
  assert(JSON.stringify(status.tags) === '["point"]' && !status.intent && !status.error,
    'Graph point must keep its point tag without a redundant intent: ' + JSON.stringify(status))
  await page.clickLabel('Solve')
  await syntaxWrite(page, 'Math input', point)
  const solve = await syntaxSettled(page, solveSyntaxField, 'invalid')
  assert(solve.value === point && solve.invalid === 'true' && solve.marks.some(mark => mark.glyph === ','),
    'Graph-only syntax must not change the Solve parser result: ' + JSON.stringify(solve))
  return 'Graph point stays valid and tagged; Solve keeps its comma error'
})

scenario('QT-149 accepts a Graph parametric curve and preserves domain syntax failures', async page => {
  await page.load()
  await page.clickLabel('Graph')
  for (const source of ['(cos(t), sin(t))', '(cos(t), sin(t)){t > 0}']) {
    await syntaxWrite(page, 'Math input 1', source)
    const good = await syntaxSettled(page, graphSyntaxField(1), 'valid')
    const status = await graphPairStatus(page)
    assert(good.value === source && good.invalid === null && !good.marks.length && !good.openers.length,
      'valid parametric curve received a false syntax diagnostic: ' + JSON.stringify(good))
    assert(JSON.stringify(status.tags) === '["parametric"]' && !status.intent,
      'Graph curve must keep its parametric tag: ' + JSON.stringify(status))
  }
  const source = '(cos(t), sin(t)){t > }'
  await syntaxWrite(page, 'Math input 1', source)
  const bad = await syntaxSettled(page, graphSyntaxField(1), 'invalid')
  const status = await graphPairStatus(page)
  assert(bad.value === source && bad.invalid === 'true' && bad.marks.length && status.error && !status.tags.length,
    'malformed restriction must retain a syntax error, not a parametric tag: ' + JSON.stringify({ bad, status }))
  return 'plain and restricted parametric curves keep their tag; malformed restriction remains invalid'
})

scenario('QT-149 keeps malformed coordinate pairs invalid and preserves plot failures', async page => {
  await page.load()
  await page.clickLabel('Graph')
  const malformed = '(2,,3)'
  await syntaxWrite(page, 'Math input 1', malformed)
  const bad = await syntaxSettled(page, graphSyntaxField(1), 'invalid')
  const invalid = await graphPairStatus(page)
  assert(bad.value === malformed && bad.invalid === 'true' && bad.marks.length &&
    invalid.error && !invalid.tags.length, 'malformed pair lost its syntax error: ' + JSON.stringify({ bad, invalid }))

  const unplottable = '(sqrt(-1), 3)'
  await syntaxWrite(page, 'Math input 1', unplottable)
  const parsed = await syntaxSettled(page, graphSyntaxField(1), 'valid')
  await page.waitFor(async () => (await graphPairStatus(page)).error === 'Nothing to plot here', 3500,
    'valid pair with non-finite coordinates lost its plot failure')
  const status = await graphPairStatus(page)
  assert(parsed.value === unplottable && parsed.invalid === null && !parsed.marks.length &&
    JSON.stringify(status.tags) === '["point"]' && !status.intent,
  'unplottable point must be a plotting failure, not a syntax failure: ' + JSON.stringify({ parsed, status }))
  return 'malformed pair stays invalid; valid non-finite pair keeps its separate plot error'
})

scenario('QT-149 delayed Solve feedback keeps the example shortcut stable', async page => {
  await page.load()
  const before = await syntaxEval(page, () => {
    const input = document.getElementById('solve-input')
    input.value = 'pi <= x >= 2, x != 3'
    input.focus()
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const button = [...document.querySelectorAll('#example-chips button')].find(el => el.textContent === 'x^2 - 5x + 6 = 0')
    const { x, y, width, height } = button.getBoundingClientRect()
    return { state: document.getElementById('solve-hint').dataset.validation, point: [x + width / 2, y + height / 2] }
  })
  assert(before.state === 'pending', 'test must acquire the real example target before parser feedback')
  await page.waitFor(() => page.evaluate("document.getElementById('solve-hint').dataset.validation !== 'pending'"),
    3500, 'Solve feedback did not settle')
  const stillTarget = await syntaxEval(page, ([x, y]) =>
    document.elementFromPoint(x, y)?.closest('#example-chips button')?.textContent, before.point)
  assert(stillTarget === 'x^2 - 5x + 6 = 0', 'the parser response moved the example out from under the pointer')
  await page.clickAt(...before.point)
  assert(await page.evaluate("document.getElementById('solve-input').value") === 'x^2 - 5x + 6 = 0',
    'the real example click must update the editor after diagnostics settle')
  return 'the Solve action bar keeps the example shortcut in place'
})

scenario('QT-149 delayed Graph feedback does not move a pinned keyboard hit target', async page => {
  await page.load()
  await page.clickLabel('Graph')
  if (await page.evaluate("document.querySelector('#graph-keyboard .keyboard-panel').hidden")) {
    await syntaxClick(page, '#graph-keyboard .keyboard-toggle')
  }
  const before = await syntaxEval(page, () => {
    const input = document.querySelector('.row[data-number="2"] .row-input')
    input.value = 'cos[sin(x)]!'
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const button = document.querySelector('#graph-keyboard [data-keyboard-template="power"]')
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const { x, y, width, height } = button.getBoundingClientRect()
    const hint = document.getElementById(input.getAttribute('aria-describedby'))
    return { state: hint.dataset.validation, point: [x + width / 2, y + height / 2] }
  })
  assert(before.state === 'pending', 'test must acquire the actual target before parser feedback')
  await syntaxSettled(page, graphSyntaxField(2), 'valid')
  const stillTarget = await syntaxEval(page, ([x, y]) =>
    document.elementFromPoint(x, y)?.closest('[data-keyboard-template]')?.dataset.keyboardTemplate,
  before.point)
  assert(stillTarget === 'power', 'the parser response moved the target out from under the pointer')
  await page.clickAt(...before.point)
  const value = await syntaxEval(page, () => {
    const input = document.querySelector('.row[data-number="2"] .row-input')
    return { source: input.value, focused: document.activeElement === input }
  })
  assert(value.source === '(cos[sin(x)]!)^' && value.focused, 'the actual pinned power click must preserve Graph source and focus')
  return 'a real pending-to-valid response keeps the same pointer target and source edit'
})

// END QT149 LIVE SYNTAX

const GALLERY = [
  ['Nested fractions', '(1+(x^2)/(1+1/x))/(sqrt(x^2+1)+pi)'],
  ['Exponent inside radical', 'sqrt(x^2+y^2) + nthroot(3, x^2-1)'],
  ['Matrix', '[[1/2, x^2], [sqrt(2), pi]]'],
  ['Placeholders', '2/, x^, sqrt(), x_, [[1, ], [ , 4]]'],
  ['Scripts and symbols', 'x_1^2 + a_(n+1) <= pi, theta != 0'],
  ['Delimiters', '(x+1)/(x-1) + |x-1| + floor(x/2) + ceil(x)'],
  ['Big operators', 'int(x^2, x, 0, 1) + sum(k^2, k, 1, n) + limit(sin(x)/x, x, 0) + diff(x^3, x)'],
]

const GALLERY_SCRIPT = `(async () => {
  const render = await import('./math-render.js')
  const typing = await import('./math-typing.js')
  const doc = await import('./math-doc.js')
  document.body.innerHTML = ''
  const fontStyle = document.createElement('style')
  fontStyle.textContent = ".mq-gallery-label,.mq-case-if{font-family:'Gallery Serif',serif!important}@font-face{font-family:'Gallery Serif';src:url('./fonts/LiberationSerif-Regular.ttf') format('truetype');font-style:normal}@font-face{font-family:'Gallery Serif';src:url('./fonts/LiberationSerif-Italic.ttf') format('truetype');font-style:italic}"
  document.head.appendChild(fontStyle)
  await Promise.all([document.fonts.load("26px 'Gallery Serif'"), document.fonts.load("italic 26px 'Gallery Serif'")])
  document.body.style.overflow = 'hidden'
  const panel = document.createElement('div')
  panel.id = 'mq-gallery'
  panel.style.cssText = '--math:"Gallery Serif",serif;font-family:"Gallery Serif",serif;position:fixed;left:0;top:0;width:760px;padding:20px 24px;background:var(--bg);color:var(--ink);display:grid;grid-template-columns:190px 1fr;gap:14px 18px;align-items:center;font-size:26px;grid-auto-rows:150px;height:1320px;'
  const items = ${JSON.stringify(GALLERY)}
  for (const [label, text] of items) {
    const tag = document.createElement('div')
    tag.className = 'mq-gallery-label'
    tag.textContent = label
    tag.style.cssText = 'font:14px "Gallery Serif",serif;color:var(--muted);'
    const cell = document.createElement('div')
    cell.style.cssText = 'padding:6px 10px;border:1px solid var(--line);border-radius:10px;background:var(--surface);overflow:hidden;height:150px;display:flex;align-items:center;'
    cell.innerHTML = render.renderMath(typing.documentFromTyping(text))
    panel.append(tag, cell)
  }
  const tag = document.createElement('div')
    tag.className = 'mq-gallery-label'
  tag.textContent = 'Piecewise and font sizes'
  tag.style.cssText = 'font:14px "Gallery Serif",serif;color:var(--muted);'
  const cell = document.createElement('div')
  cell.style.cssText = 'padding:6px 10px;border:1px solid var(--line);border-radius:10px;background:var(--surface);display:flex;gap:24px;align-items:center;height:150px;'
  const id = n => doc.token(n, 'identifier')
  const num = n => doc.token(String(n), 'number')
  const op = n => doc.token(n, 'operator')
  const pw = doc.piecewise([
    { value: [id('x')], condition: [id('x'), op('>'), num(0)] },
    { value: [doc.frac([num(1)], [id('x')])], condition: [id('x'), op('<'), num(0)] },
  ], doc.emptyRow())
  const small = document.createElement('span')
  small.style.fontSize = '16px'
  small.innerHTML = render.renderMath(doc.createDocument([pw]))
  const big = document.createElement('span')
  big.style.fontSize = '34px'
  big.innerHTML = render.renderMath(doc.createDocument([doc.frac([doc.sqrt([id('x')])], [doc.sup([id('y')], [num(2)])])]))
  cell.append(small, big)
  panel.append(tag, cell)
  document.body.appendChild(panel)
  await document.fonts.ready
  return true
})()`

async function galleryShot(page, baseUrl, theme) {
  await page.s.send('Page.navigate', { url: baseUrl + '/index.html?theme=' + theme })
  await page.waitFor(() => page.evaluate("document.getElementById('surface') && document.getElementById('surface').dataset.ready === 'true'"), 15000, 'app did not boot')
  await page.evaluate(GALLERY_SCRIPT)
  await sleep(300)
  const rect = await page.evaluate("(() => { const r = document.getElementById('mq-gallery').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height } })()")
  const shot = await page.s.send('Page.captureScreenshot', { format: 'png', clip: { ...rect, scale: 1 }, captureBeyondViewport: true })
  return Buffer.from(shot.result.data, 'base64')
}

// Minimal PNG reader (8-bit RGB or RGBA, no interlace) using node:zlib, so
// the golden check does not depend on Python imaging libraries.
function decodePng(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10]
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) throw new Error('not a PNG')
  let pos = 8
  let width = 0, height = 0, depth = 0, color = 0, interlace = 0
  const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('latin1', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      depth = data[8]
      color = data[9]
      interlace = data[12]
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    pos += 12 + len
  }
  if (depth !== 8 || (color !== 2 && color !== 6) || interlace !== 0) throw new Error('unsupported PNG format')
  const bpp = color === 6 ? 4 : 3
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const out = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0
      const b = y > 0 ? out[(y - 1) * stride + x] : 0
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0
      let v = line[x]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      out[y * stride + x] = v & 0xff
    }
  }
  return { width, height, bpp, data: out }
}

function luminance(img) {
  const out = new Float32Array(img.width * img.height)
  for (let i = 0; i < out.length; i++) {
    const k = i * img.bpp
    out[i] = (img.data[k] * 299 + img.data[k + 1] * 587 + img.data[k + 2] * 114) / 1000
  }
  return out
}

const RADIUS = 2
const INK_DELTA = 55
const TILE = 12
const TILE_LIMIT = 0.04

function backgroundLevel(l) {
  const hist = new Map()
  for (let i = 0; i < l.length; i++) {
    const k = Math.round(l[i])
    hist.set(k, (hist.get(k) || 0) + 1)
  }
  let best = 0
  let seen = 0
  for (const [k, c] of hist) {
    if (c > seen) { seen = c; best = k }
  }
  return best
}

function inkMask(l) {
  const bg = backgroundLevel(l)
  const mask = new Uint8Array(l.length)
  for (let i = 0; i < l.length; i++) mask[i] = Math.abs(l[i] - bg) > INK_DELTA ? 1 : 0
  return mask
}

function dilate(mask, width, height, radius) {
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let hit = 0
      for (let dy = -radius; dy <= radius && !hit; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= height) continue
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= width) continue
          if (mask[yy * width + xx]) { hit = 1; break }
        }
      }
      out[y * width + x] = hit
    }
  }
  return out
}

function tileMax(a, b, width, height, T) {
  const cols = Math.ceil(width / T)
  const rows = Math.ceil(height / T)
  const counts = new Array(cols * rows).fill(0)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (a[y * width + x] && !b[y * width + x]) counts[Math.floor(y / T) * cols + Math.floor(x / T)]++
    }
  }
  const worst = Math.max(...counts)
  return { ratio: worst / (T * T), index: counts.indexOf(worst), cols }
}


// Coarse ASCII map of a region around a tile, for diagnosing golden drift.
function describeRegion(l, width, tx, ty) {
  const height = l.length / width
  const rows = []
  for (let y = Math.max(0, ty - 12); y < Math.min(height, ty + TILE + 12); y += 2) {
    let line = ''
    for (let x = Math.max(0, tx - 24); x < Math.min(width, tx + TILE + 24); x += 2) {
      const v = l[y * width + x]
      line += v < 96 ? '#' : v < 200 ? '+' : '.'
    }
    rows.push(line)
  }
  return '[' + rows.join('/') + ']'
}

function comparePng(actualPath, goldenPath) {
  try {
    const a = decodePng(readFileSync(actualPath))
    const g = decodePng(readFileSync(goldenPath))
    if (a.width !== g.width || a.height !== g.height) {
      return { ok: false, detail: 'size ' + a.width + 'x' + a.height + ' vs golden ' + g.width + 'x' + g.height }
    }
    const la = luminance(a)
    const lg = luminance(g)
    // Compare ink masks rather than raw luminance. Chrome builds rasterize the
    // same Liberation Serif glyphs with slightly different stroke weight and
    // edge gray, which moves luminance without removing ink. A missing fraction
    // bar or matrix still leaves ink in one image and not the other.
    const ia = inkMask(la)
    const ig = inkMask(lg)
    const ta = tileMax(ia, dilate(ig, a.width, a.height, RADIUS), a.width, a.height, TILE)
    const tg = tileMax(ig, dilate(ia, a.width, a.height, RADIUS), a.width, a.height, TILE)
    const top = ta.ratio >= tg.ratio ? ta : tg
    const tx = (top.index % top.cols) * TILE
    const ty = Math.floor(top.index / top.cols) * TILE
    return { ok: top.ratio <= TILE_LIMIT, detail: 'worst tile unmatched ' + (top.ratio * 100).toFixed(4) + '% at x ' + tx + ' y ' + ty + ', actual ' + describeRegion(la, a.width, tx, ty) + ', golden ' + describeRegion(lg, a.width, tx, ty) }
  } catch (err) {
    return { ok: false, detail: String(err.message || err) }
  }
}


// Serves the built bundle plus the test-only fonts in ui/web/e2e/fonts under
// /fonts/, so the golden gallery uses one known font on every machine while
// the shipped bundle stays free of test fonts.
async function serveWithFonts(dir) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf' }
  const fontDir = join(root, 'ui/web/e2e/fonts')
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (path === '/favicon.ico') { res.writeHead(204); res.end(); return }
      let file
      if (path.startsWith('/fonts/')) {
        file = resolve(join(fontDir, path.slice('/fonts/'.length)))
        if (!file.startsWith(resolve(fontDir))) throw new Error('bad path')
      } else {
        file = resolve(join(dir, path === '/' ? 'index.html' : path))
        if (!file.startsWith(resolve(dir))) throw new Error('bad path')
      }
      const info = await stat(file)
      if (!info.isFile()) throw new Error('not a file')
      const ext = file.slice(file.lastIndexOf('.'))
      res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': 'no-store' })
      res.end(await readFile(file))
    } catch {
      res.writeHead(404)
      res.end('not found')
    }
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return server
}

async function main() {
  if (!existsSync(join(webDir, 'index.html'))) {
    console.error('no ui.web bundle at ' + webDir + '; run scripts/build-ui-web.sh first')
    return false
  }
  const chromeBin = findChrome()
  if (!chromeBin) {
    console.error('no Chrome or Chromium binary found for the math editor e2e checks')
    return false
  }
  const server = await serveWithFonts(webDir)
  const baseUrl = 'http://127.0.0.1:' + server.address().port
  const { chrome, page: target } = await openBrowser(chromeBin)
  let failed = 0
  let completed = false
  let session = null
  try {
    session = await connect(target)
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
    const page = new Page(session, baseUrl)
    await page.load()
    for (const sc of scenarios) {
      try {
        const detail = await sc.fn(page)
        console.log('PASS ' + sc.name + (detail ? ' (' + detail + ')' : ''))
      } catch (err) {
        failed++
        console.log('FAIL ' + sc.name + ': ' + err.message)
      }
    }
    await mkdir(goldenDir, { recursive: true })
    const outDir = process.env.QUOTIENT_BROWSER_OUTPUT || join(root, 'build', 'math-editor-goldens')
    await mkdir(outDir, { recursive: true })
    for (const theme of ['light', 'dark']) {
      const png = await galleryShot(page, baseUrl, theme)
      const golden = join(goldenDir, 'math-editor-' + theme + '.png')
      const actual = join(outDir, 'math-editor-' + theme + '.png')
      await writeFile(actual, png)
      if (update) {
        await writeFile(golden, png)
        console.log('WROTE ' + golden)
        continue
      }
      if (!existsSync(golden)) {
        failed++
        console.log('FAIL ' + theme + ' golden missing: ' + golden)
        continue
      }
      const cmp = comparePng(actual, golden)
      if (cmp.ok) console.log('PASS ' + theme + ' golden matches (' + cmp.detail + ')')
      else {
        failed++
        console.log('FAIL ' + theme + ' golden differs: ' + cmp.detail + ' (actual ' + actual + ')')
      }
    }
    const errors = session.pageErrors.length + session.consoleErrors.length + session.traps.length
    console.log('totals: page errors ' + session.pageErrors.length + ', console errors ' + session.consoleErrors.length + ', WASM traps ' + session.traps.length)
    for (const e of session.pageErrors) console.log('  page error: ' + e)
    for (const e of session.consoleErrors) console.log('  console error: ' + e)
    const total = scenarios.length + 2
    console.log('math editor e2e: ' + (total - failed) + '/' + total + ' checks passed')
    completed = failed === 0 && errors === 0
    return completed
  } finally {
    try { session?.ws.close() } catch {}
    server.close()
    await closeChrome(chrome, { failed: !completed })
  }
}

main().then(ok => process.exit(ok ? 0 : 1), err => { console.error(err); process.exit(1) })
