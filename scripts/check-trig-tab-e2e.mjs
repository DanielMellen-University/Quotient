// QT-141 interaction checks run against the same app as the existing keyboard suite.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'

const ordinary = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc']
const solve = '#solve-input'
const solveDock = '#solve-keyboard'
const graphDock = '#graph-keyboard'
const graphFirst = '#rows .row:first-child .row-input'
const graphSecond = '#rows .row:nth-child(2) .row-input'
const allFunctions = [
  ...ordinary, 'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch',
  'arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc',
  'arcsinh', 'arccosh', 'arctanh', 'arccoth', 'arcsech', 'arccsch',
]
const trig = '[data-keyboard-group="trig"]'
const key = name => trig + ' [data-trig-key="' + name + '"]'

const inspect = (page, expression) => page.evaluate('(() => { ' + expression + ' })()')

async function click(page, selector, touch = false) {
  const point = await inspect(page, `
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!element || !element.getClientRects().length) return null
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const { left, top, width, height } = element.getBoundingClientRect()
    return { x: left + width / 2, y: top + height / 2 }
  `)
  assert.ok(point, 'No visible keyboard target: ' + selector)
  if (touch) {
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    return
  }
  await page.s.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point })
  await page.s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point })
}

async function showTrig(page, dock) {
  if (!await inspect(page, `return document.querySelector(${JSON.stringify(dock + ' .keyboard-toggle')}).getAttribute('aria-expanded') === 'true'`)) {
    await click(page, dock + ' .keyboard-toggle')
  }
  await click(page, dock + ' [role=tab][aria-label="sin cos"]')
}

async function prepare(page, selector, source = '') {
  await inspect(page, `
    const input = document.querySelector(${JSON.stringify(selector)})
    input.value = ${JSON.stringify(source)}
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  `)
}

async function editorState(page, selector) {
  return inspect(page, `
    const input = document.querySelector(${JSON.stringify(selector)})
    return {
      value: input.value,
      focused: document.activeElement === input,
      inside: Boolean(input.parentElement.querySelector('.mq-delim-paren .mq-caret')),
      offset: input.selectionStart,
    }
  `)
}

async function exercise(page, dock, input, names, prefix = '') {
  for (const name of names) {
    await prepare(page, input, prefix)
    await click(page, dock + ' ' + key(name))
    const state = await editorState(page, input)
    assert.deepEqual(state, { value: prefix + name + '()', focused: true, inside: true, offset: prefix.length + name.length + 1 }, name)
    await page.s.send('Input.insertText', { text: 'x' })
    assert.equal((await editorState(page, input)).value, prefix + name + '(x)', name)
  }
}

async function testOrdinary(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  await exercise(page, solveDock, solve, ordinary)
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'six direct clicks, six filled parentheses; caret starts inside'
}

async function testHyperbolic(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  await exercise(page, solveDock, solve, ['sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch'])
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'six hyperbolic names truly clicked, filled and serialized'
}

async function testInverse(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  await exercise(page, solveDock, solve, ['arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc'])
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'six inverse trig names truly clicked, filled and serialized'
}

async function testInverseHyperbolic(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  await exercise(page, solveDock, solve, ['arcsinh', 'arccosh', 'arctanh', 'arccoth', 'arcsech', 'arccsch'])
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'six inverse hyperbolic names truly clicked, filled and serialized'
}

async function testLayout(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  const groups = await inspect(page, `
    const panel = document.querySelector('#solve-keyboard [data-keyboard-group=trig]')
    const box = panel.getBoundingClientRect()
    return [...panel.querySelectorAll('[data-trig-family]')].map(family => ({
      id: family.dataset.trigFamily,
      keyCount: family.querySelectorAll('[data-trig-key]').length,
      fits: [...family.querySelectorAll('[data-trig-key]')].every(key => {
        const r = key.getBoundingClientRect()
        return r.left >= box.left && r.right <= box.right && r.height >= 34
      })
    }))
  `)
  assert.deepEqual(groups, ['trig', 'hyperbolic', 'inverse', 'inverse-hyperbolic'].map(id => ({ id, keyCount: 6, fits: true })))
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'four six-button groups fit within the panel'
}

async function testNames(page) {
  const expected = ['Trigonometric functions', 'Hyperbolic functions', 'Inverse trigonometric functions', 'Inverse hyperbolic functions']
  const descriptors = await inspect(page, `
    return ['solve-keyboard', 'graph-keyboard'].map(id =>
      [...document.getElementById(id).querySelectorAll('[data-trig-family]')].map(group => {
        const label = document.getElementById(group.getAttribute('aria-labelledby'))
        return [group.getAttribute('role'), label?.textContent, group.contains(label)]
      }))
  `)
  for (const dock of descriptors) assert.deepEqual(dock, expected.map(name => ['group', name, true]))
  return 'both workspaces have four unique, locally linked group labels'
}

async function testFocusIndicator(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  await page.key('Tab')
  assert.equal(await inspect(page, "return document.activeElement.dataset.trigKey"), 'sin')
  const outline = () => inspect(page, `
    const key = document.activeElement
    const style = getComputedStyle(key)
    return [key.matches(':focus-visible'), style.outlineStyle, style.outlineWidth]
  `)
  assert.deepEqual(await outline(), [true, 'solid', '2px'])
  await page.s.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] })
  try {
    assert.equal(await inspect(page, "return matchMedia('(forced-colors: active)').matches"), true)
    assert.deepEqual(await outline(), [true, 'solid', '2px'])
  } finally {
    await page.s.send('Emulation.setEmulatedMedia', { features: [] })
  }
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'Tab reaches the first key with visible focus in both contrast modes'
}

async function testGraph(page) {
  const untouchedSolve = (await editorState(page, solve)).value
  await page.clickLabel('Graph')
  await showTrig(page, graphDock)
  const untouchedRow = (await editorState(page, graphFirst)).value
  await exercise(page, graphDock, graphSecond, allFunctions, 'y = ')
  assert.equal((await editorState(page, graphFirst)).value, untouchedRow)
  assert.equal((await editorState(page, solve)).value, untouchedSolve)
  await click(page, graphDock + ' [role=tab][aria-label="Basic"]')
  await click(page, graphDock + ' .keyboard-toggle')
  await page.clickLabel('Solve')
  return '24 Graph clicks produce call bodies without touching Solve or the adjacent row'
}

async function testNested(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  await prepare(page, solve, '2 + ')
  await click(page, solveDock + ' ' + key('sin'))
  await click(page, solveDock + ' ' + key('arccosh'))
  assert.deepEqual(await editorState(page, solve), {
    value: '2 + sin(arccosh())', focused: true, inside: true, offset: '2 + sin(arccosh('.length,
  })
  await page.s.send('Input.insertText', { text: 'x' })
  assert.equal((await editorState(page, solve)).value, '2 + sin(arccosh(x))')
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'nested call serializes exactly and accepts input in the inner parentheses'
}

async function testSelection(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  await prepare(page, solve, 'x^2 + 3')
  await page.key('a', 2)
  await click(page, solveDock + ' ' + key('arctanh'))
  assert.equal((await editorState(page, solve)).value, 'arctanh()')
  await page.key('z', 2)
  assert.equal((await editorState(page, solve)).value, 'x^2 + 3')
  await page.key('z', 10)
  assert.deepEqual(await editorState(page, solve), { value: 'arctanh()', focused: true, inside: true, offset: 8 })
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'pointer preserves the selection; Ctrl+Z and redo restore whole edits'
}

async function testActivation(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  await inspect(page, `
    window.__qt141Submissions = 0
    document.querySelector('#solve-form').addEventListener('submit', () => window.__qt141Submissions++)
  `)
  for (const mode of ['Enter', 'Space']) {
    await prepare(page, solve)
    await click(page, solveDock + ' [role=tab][aria-label="sin cos"]')
    await page.key('Tab')
    assert.equal(await inspect(page, "return document.activeElement.dataset.trigKey"), 'sin')
    const enter = mode === 'Enter'
    const text = enter ? '\r' : ' '
    const key = enter ? 'Enter' : ' '
    const code = enter ? 'Enter' : 'Space'
    const vk = enter ? 13 : 32
    const event = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }
    await page.s.send('Input.dispatchKeyEvent', { type: 'keyDown', text, unmodifiedText: text, ...event })
    await page.s.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
    assert.deepEqual(await editorState(page, solve), { value: 'sin()', focused: true, inside: true, offset: 4 })
  }
  assert.equal(await inspect(page, 'return window.__qt141Submissions'), 0)
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'both native activation keys insert and keep the cursor, with zero submissions'
}

async function testTouch(page) {
  await page.s.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
  try {
    await page.waitFor(() => page.evaluate('innerWidth === 390'), 3000, 'touch viewport did not apply')
    await page.clickLabel('Graph')
    await showTrig(page, graphDock)
    const fits = await inspect(page, `
      const box = document.querySelector('#graph-keyboard .keyboard-panel').getBoundingClientRect()
      const buttons = [...document.querySelectorAll('#graph-keyboard [data-trig-key]')]
      return buttons.length === 24 && buttons.every(button => {
        const r = button.getBoundingClientRect()
        return r.left >= box.left && r.right <= box.right && r.height >= 44 && r.width >= 44
      })
    `)
    assert.equal(fits, true)
    await prepare(page, graphFirst, 'y = ')
    await click(page, graphDock + ' ' + key('arccsch'), true)
    await page.waitFor(async () => (await editorState(page, graphFirst)).value === 'y = arccsch()', 3000, 'touch did not insert')
    assert.equal((await editorState(page, graphFirst)).inside, true)
    await page.s.send('Input.insertText', { text: 'x' })
    assert.equal((await editorState(page, graphFirst)).value, 'y = arccsch(x)')
    await click(page, graphDock + ' [role=tab][aria-label="Basic"]')
    await click(page, graphDock + ' .keyboard-toggle')
  } finally {
    await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  await page.clickLabel('Solve')
  return '24 touch-sized targets and trusted touch on the last arc key'
}

async function testGraphRedraw(page) {
  await page.clickLabel('Graph')
  await showTrig(page, graphDock)
  await prepare(page, graphFirst, 'x')
  await page.key('a', 2)
  await page.key('Backspace')
  await prepare(page, graphSecond, 'discarded')
  await click(page, '#rows .row:nth-child(2) [aria-label="Delete expression 2"]')
  assert.equal((await editorState(page, graphFirst)).value, '', 'the surviving row must be empty after redraw')
  await click(page, graphDock + ' ' + key('cosh'))
  assert.deepEqual(await editorState(page, graphFirst), { value: 'cosh()', focused: true, inside: true, offset: 5 })
  await click(page, graphDock + ' [role=tab][aria-label="Basic"]')
  await click(page, graphDock + ' .keyboard-toggle')
  await page.clickLabel('Solve')
  return 'deleted row is never a target; the live graph editor takes the insertion'
}

async function testArcCaptions(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  for (const theme of ['dark', 'light']) {
    const current = await inspect(page, 'return document.documentElement.dataset.theme')
    if (current !== theme) await page.clickLabel(current === 'dark' ? 'Dark mode: on' : 'Dark mode: off')
    const labels = await inspect(page, `
      return [...document.querySelectorAll('#solve-keyboard [data-trig-key^=arc]')]
        .map(button => [button.textContent, button.getAttribute('aria-label'), !button.disabled && button.getClientRects().length > 0])
    `)
    assert.deepEqual(labels, allFunctions.slice(12).map(name => [name, 'Insert ' + name, true]))
  }
  await page.clickLabel('Dark mode: off')
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return '12 visible inverse arc names and their accessible actions in both palettes'
}

async function testArgumentExit(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  await prepare(page, solve)
  await click(page, solveDock + ' ' + key('arcsec'))
  await page.s.send('Input.insertText', { text: 'x' })
  await page.key('ArrowRight')
  assert.equal((await editorState(page, solve)).inside, false)
  await page.s.send('Input.insertText', { text: '+' })
  await click(page, solveDock + ' ' + key('sech'))
  await page.s.send('Input.insertText', { text: 'z' })
  assert.equal((await editorState(page, solve)).value, 'arcsec(x) + sech(z)')
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'ArrowRight leaves a completed argument and the following function stays outside it'
}

async function testWholeArcLabels(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  try {
    for (const [width, height, columns] of [[1280, 900, 6], [390, 844, 3]]) {
      await page.s.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width === 390 })
      await page.waitFor(() => page.evaluate('innerWidth === ' + width), 3000, 'trig viewport did not apply')
      const layout = await inspect(page, `
        const keys = [...document.querySelectorAll('#solve-keyboard [data-trig-family=inverse-hyperbolic] button')]
        const firstTop = keys[0].getBoundingClientRect().top
        return {
          columns: keys.filter(key => key.getBoundingClientRect().top === firstTop).length,
          allFit: keys.every(key => {
            const range = document.createRange()
            range.selectNodeContents(key.firstChild)
            const line = range.getBoundingClientRect()
            const button = key.getBoundingClientRect()
            return range.getClientRects().length === 1 && line.left >= button.left && line.right <= button.right
          })
        }
      `)
      assert.deepEqual(layout, { columns, allFit: true }, width + 'px')
    }
  } finally {
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'arc spellings stay on one line in balanced six- and three-column grids'
}

async function testCancelEmptyCalls(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  for (const name of allFunctions) {
    await prepare(page, solve)
    await click(page, solveDock + ' ' + key(name))
    await page.key('Backspace')
    assert.deepEqual(await editorState(page, solve), { value: '', focused: true, inside: false, offset: 0 }, name)
  }
  await prepare(page, solve, 'x + ')
  await click(page, solveDock + ' ' + key('arcsinh'))
  await page.key('Backspace')
  assert.deepEqual(await editorState(page, solve), { value: 'x + ', focused: true, inside: false, offset: 3 })
  await page.key('z', 2)
  assert.deepEqual(await editorState(page, solve), { value: 'x + arcsinh()', focused: true, inside: true, offset: 12 })
  await page.key('z', 2)
  assert.equal((await editorState(page, solve)).value, 'x + ')
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')

  await page.clickLabel('Graph')
  await showTrig(page, graphDock)
  if (!await inspect(page, `return Boolean(document.querySelector(${JSON.stringify(graphSecond)}))`)) await click(page, '#add-row')
  const neighbor = (await editorState(page, graphFirst)).value
  for (const prefix of ['', 'y = ']) {
    await prepare(page, graphSecond, prefix)
    await click(page, graphDock + ' ' + key('arccsch'))
    await page.key('Backspace')
    assert.deepEqual(await editorState(page, graphSecond), { value: prefix, focused: true, inside: false, offset: prefix.trimEnd().length })
    await page.key('z', 2)
    assert.equal((await editorState(page, graphSecond)).value, prefix + 'arccsch()')
    await page.key('z', 2)
    assert.equal((await editorState(page, graphSecond)).value, prefix)
  }
  assert.equal((await editorState(page, graphFirst)).value, neighbor)
  await click(page, graphDock + ' [role=tab][aria-label="Basic"]')
  await click(page, graphDock + ' .keyboard-toggle')
  await page.clickLabel('Solve')
  return 'all 24 untouched calls cancel atomically; Solve and Graph prefixes, neighbors and undo are preserved'
}

async function testKeepTypedAndEditedCalls(page) {
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  await prepare(page, solve)
  await page.s.send('Input.insertText', { text: 'sin()' })
  await inspect(page, "document.querySelector('#solve-input').setSelectionRange(4, 4)")
  await page.key('Backspace')
  assert.equal((await editorState(page, solve)).value, 'sin', 'a deliberately typed name must survive')
  await prepare(page, solve)
  await click(page, solveDock + ' ' + key('sin'))
  await page.s.send('Input.insertText', { text: 'x' })
  await page.key('Backspace')
  assert.equal((await editorState(page, solve)).value, 'sin()')
  await page.key('Backspace')
  assert.equal((await editorState(page, solve)).value, 'sin', 'the generated name is retained after an argument was entered')

  await prepare(page, solve, 'x + z')
  await inspect(page, "document.querySelector('#solve-input').setSelectionRange(4, 5)")
  await click(page, solveDock + ' ' + key('cos'))
  assert.equal((await editorState(page, solve)).value, 'x + cos()')
  await page.key('Backspace')
  assert.equal((await editorState(page, solve)).value, 'x + ', 'only the inserted call is canceled')
  await page.key('z', 2)
  await page.key('z', 2)
  assert.equal((await editorState(page, solve)).value, 'x + z')
  const restoredSelection = await inspect(page, `
    const input = document.querySelector('#solve-input')
    return input.value.slice(input.selectionStart, input.selectionEnd).trim()
  `)
  assert.equal(restoredSelection, 'z')
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  await page.clickLabel('Graph')
  await showTrig(page, graphDock)
  if (!await inspect(page, `return Boolean(document.querySelector(${JSON.stringify(graphSecond)}))`)) await click(page, '#add-row')
  await prepare(page, graphSecond)
  await page.s.send('Input.insertText', { text: 'sin()' })
  await inspect(page, `document.querySelector(${JSON.stringify(graphSecond)}).setSelectionRange(4, 4)`)
  await page.key('Backspace')
  assert.equal((await editorState(page, graphSecond)).value, 'sin', 'typed Graph names must also survive')
  await click(page, graphDock + ' [role=tab][aria-label="Basic"]')
  await click(page, graphDock + ' .keyboard-toggle')
  await page.clickLabel('Solve')
  return 'typed names survive in both workspaces; edited names and the original expression selection are preserved'
}

async function testCrossTabSelection(page) {
  const startingSource = '(a+b)/(c+d) + z'
  for (const [view, dock, input] of [['Solve', solveDock, solve], ['Graph', graphDock, graphSecond]]) {
    await page.clickLabel(view)
    await showTrig(page, dock)
    if (view === 'Graph' && !await inspect(page, `return Boolean(document.querySelector(${JSON.stringify(input)}))`)) await click(page, '#add-row')
    const other = graphFirst
    const before = (await editorState(page, other)).value
    await prepare(page, input, startingSource)
    const selectedFractions = () => inspect(page, `
      const field = document.querySelector(${JSON.stringify(input)})
      return field.closest('.mq-host').querySelectorAll('.mq-selected .mq-frac').length
    `)
    await inspect(page, `
      const field = document.querySelector(${JSON.stringify(input)})
      field.setSelectionRange(2, 9)
      field.dispatchEvent(new Event('select', { bubbles: true }))
    `)
    assert.equal(await selectedFractions(), 1)
    await click(page, dock + ' ' + key('arctan'))
    assert.equal((await editorState(page, input)).value, 'arctan() + z')
    await page.key('Backspace')
    assert.match((await editorState(page, input)).value, /^\+\s*z$/)
    await page.key('z', 2)
    assert.equal((await editorState(page, input)).value, 'arctan() + z')
    await page.key('z', 2)
    assert.equal((await editorState(page, input)).value, startingSource)
    assert.equal(await selectedFractions(), 1)
    assert.equal((await editorState(page, other)).value, before)
    await click(page, dock + ' [role=tab][aria-label="Basic"]')
    await click(page, dock + ' .keyboard-toggle')
  }
  await page.clickLabel('Solve')
  return 'the merged selection envelope, generated-call cancellation, history and neighboring row all remain intact'
}

function trigGoldenDetails(sources) {
  return Promise.all(sources.map(async src => {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    return { width: image.width, height: image.height, data: ctx.getImageData(0, 0, image.width, image.height).data }
  })).then(([a, b]) => {
    const bands = []
    if (a.width === b.width && a.height === b.height) {
      for (let top = 0; top < a.height; top += 50) {
        let sum = 0
        const bottom = Math.min(a.height, top + 50)
        for (let n = top * a.width * 4; n < bottom * a.width * 4; n += 4) {
          for (let k = 0; k < 3; k++) sum += Math.abs(a.data[n + k] - b.data[n + k])
        }
        bands.push(top + ':' + (sum / ((bottom - top) * a.width * 3)).toFixed(2))
      }
    }
    return JSON.stringify({
      bands,
      active: document.activeElement?.outerHTML.slice(0, 160),
      hover: [...document.querySelectorAll('#solve-keyboard :hover')].map(e => e.className),
      theme: document.documentElement.dataset.theme,
    })
  })
}

async function trigGoldenDifference(page, actual, golden) {
  const sources = [actual, golden].map(image => 'data:image/png;base64,' + image.toString('base64'))
  return page.evaluate('(' + trigGoldenDetails.toString() + ')(' + JSON.stringify(sources) + ')')
}

export async function testCombinedTrigGoldens(page, visualDifference) {
  await page.load()
  await page.clickLabel('Solve')
  await showTrig(page, solveDock)
  assert.equal(await inspect(page, "return document.querySelectorAll('#solve-keyboard [data-keyboard-template]').length"), 11)
  assert.equal(await inspect(page, "return document.querySelectorAll('#solve-keyboard [data-basic-template]').length"), 22)
  try {
    // A taller mobile capture keeps the whole panel below the navigation.
    for (const [viewport, width, height] of [['desktop', 1280, 900], ['mobile', 390, 1200]]) {
      await page.s.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: viewport === 'mobile' })
      await page.waitFor(() => page.evaluate('innerWidth === ' + width), 3000, 'combined keyboard viewport did not apply')
      const snapshots = []
      for (const theme of ['dark', 'light']) {
        const current = await page.evaluate('document.documentElement.dataset.theme')
        if (current !== theme) await page.clickLabel(current === 'dark' ? 'Dark mode: on' : 'Dark mode: off')
        await page.s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
        await page.evaluate('(async () => { await document.fonts.ready; for (const a of document.getAnimations()) { if (a.effect?.getTiming().iterations !== Infinity) a.finish() } await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) })()')
        const clip = await inspect(page, `
          const panel = document.querySelector('#solve-keyboard .keyboard-panel')
          panel.scrollIntoView({ block: 'end', inline: 'nearest' })
          const r = panel.getBoundingClientRect()
          const x = Math.floor(r.left + scrollX)
          const y = Math.floor(r.top + scrollY)
          return { x, y, width: Math.ceil(r.right + scrollX) - x, height: Math.ceil(r.bottom + scrollY) - y, scale: 1 }
        `)
        const shot = await page.s.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true })
        const png = Buffer.from(shot.result.data, 'base64')
        const path = new URL('../ui/web/e2e/goldens/trig-keyboard-' + viewport + '-' + theme + '.png', import.meta.url)
        if (process.env.QUOTIENT_UPDATE_TRIG_GOLDENS === '1') {
          await writeFile(path, png)
        } else {
          const score = await visualDifference(page, png, await readFile(path))
          let detail = ''
          if (score === null || score > 6) {
            detail = await trigGoldenDifference(page, png, await readFile(path))
          }
          assert.ok(score !== null && score <= 6, viewport + ' ' + theme + ' trig keyboard golden changed: ' + score + (detail ? ' ' + detail : ''))
        }
        snapshots.push(png)
      }
      const contrast = await visualDifference(page, ...snapshots)
      assert.ok(contrast !== null && contrast >= 90, viewport + ' dark and light keyboard captures must be distinct')
    }
  } finally {
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  await page.clickLabel('Dark mode: off')
  await click(page, solveDock + ' [role=tab][aria-label="Basic"]')
  await click(page, solveDock + ' .keyboard-toggle')
  return 'combined pinned and trig keyboard matches desktop/mobile PNGs in both themes'
}

async function nativeArgumentRoundTrip(page, input, expected) {
  await page.key('Home')
  await page.key('End')
  await page.key('ArrowLeft')
  const state = await editorState(page, input)
  assert.equal(state.value, expected, 'navigation must leave the source unchanged')
  assert.ok(state.focused && state.inside, 'ArrowLeft must reenter the empty call')
}

async function testCancelAfterNativeNavigation(page) {
  for (const [view, dock, input, prefix] of [
    ['Solve', solveDock, solve, 'x + '],
    ['Graph', graphDock, graphSecond, 'y = '],
  ]) {
    await page.clickLabel(view)
    await showTrig(page, dock)
    if (view === 'Graph' && !await inspect(page, `return Boolean(document.querySelector(${JSON.stringify(input)}))`)) await click(page, '#add-row')
    for (const [tab, selector] of [['Basic', '[data-basic-template="sin"]'], ['sin cos', key('sin')]]) {
      await click(page, dock + ' [role=tab][aria-label="' + tab + '"]')
      for (const initial of ['', prefix]) {
        await prepare(page, input, initial)
        await click(page, dock + ' ' + selector)
        await nativeArgumentRoundTrip(page, input, initial + 'sin()')
        await page.key('Backspace')
        const after = await editorState(page, input)
        assert.equal(after.value, initial, view + ' / ' + tab)
        assert.ok(after.focused && !after.inside)
        await page.key('z', 2)
        assert.equal((await editorState(page, input)).value, initial + 'sin()', view + ' / ' + tab + ' undo')
        await nativeArgumentRoundTrip(page, input, initial + 'sin()')
        await page.key('Backspace')
        assert.equal((await editorState(page, input)).value, initial, 'undo restores call provenance')
      }
    }
    await click(page, dock + ' [role=tab][aria-label="Basic"]')
    await click(page, dock + ' .keyboard-toggle')
  }
  await page.clickLabel('Solve')
  return 'Home, End, ArrowLeft, Backspace, and undo work for both aliases in both workspaces'
}

async function testRetainAuthoredAfterNativeNavigation(page) {
  for (const [view, dock, input] of [['Solve', solveDock, solve], ['Graph', graphDock, graphSecond]]) {
    await page.clickLabel(view)
    await showTrig(page, dock)
    if (view === 'Graph' && !await inspect(page, `return Boolean(document.querySelector(${JSON.stringify(input)}))`)) await click(page, '#add-row')
    await prepare(page, input)
    await page.s.send('Input.insertText', { text: 'sin()' })
    await nativeArgumentRoundTrip(page, input, 'sin()')
    await page.key('Backspace')
    assert.equal((await editorState(page, input)).value, 'sin', view + ' deliberately typed call')

    await prepare(page, input)
    await click(page, dock + ' ' + key('sin'))
    await page.key('a', 2)
    await page.s.send('Input.insertText', { text: 'sin()' })
    await nativeArgumentRoundTrip(page, input, 'sin()')
    await page.key('Backspace')
    assert.equal((await editorState(page, input)).value, 'sin', view + ' identical authored replacement')

    await prepare(page, input)
    await click(page, dock + ' ' + key('sin'))
    await page.s.send('Input.insertText', { text: 'x' })
    await page.key('Backspace')
    await nativeArgumentRoundTrip(page, input, 'sin()')
    await page.key('Backspace')
    assert.equal((await editorState(page, input)).value, 'sin', view + ' previously edited argument')

    await prepare(page, input)
    await page.s.send('Input.insertText', { text: 'sin() + ' })
    await page.key('End')
    await click(page, dock + ' ' + key('sin'))
    await nativeArgumentRoundTrip(page, input, 'sin() + sin()')
    await page.key('Backspace')
    assert.equal((await editorState(page, input)).value, 'sin() + ', 'an identical authored neighbor remains unchanged')
    await click(page, dock + ' [role=tab][aria-label="Basic"]')
    await click(page, dock + ' .keyboard-toggle')
  }
  await page.clickLabel('Solve')
  return 'authored replacements, edited calls and identical neighboring names never acquire generated-call provenance'
}

export const trigScenarios = [
  { name: 'QT-141 direct trigonometric keys insert in Solve', fn: testOrdinary },
  { name: 'QT-141 hyperbolic keys insert in Solve', fn: testHyperbolic },
  { name: 'QT-141 inverse trig keys insert in Solve', fn: testInverse },
  { name: 'QT-141 inverse hyperbolic keys insert in Solve', fn: testInverseHyperbolic },
  { name: 'QT-141 fits four separate function groups inside the Solve keyboard', fn: testLayout },
  { name: 'QT-141 links every visible family heading to its group in both docks', fn: testNames },
  { name: 'QT-141 keeps a real keyboard focus ring including forced colors', fn: testFocusIndicator },
  { name: 'QT-141 all 24 real keys target the active Graph expression only', fn: testGraph },
  { name: 'QT-141 preserves the argument slot when nesting one arc function in another', fn: testNested },
  { name: 'QT-141 replaces an editor selection in one history step', fn: testSelection },
  { name: 'QT-141 Enter and Space insert instead of submitting the Solve form', fn: testActivation },
  { name: 'QT-141 390px touch Graph keys stay reachable and insert within parentheses', fn: testTouch },
  { name: 'QT-141 uses the surviving graph input after a row was removed', fn: testGraphRedraw },
  { name: 'QT-141 shows exact arc names and available inverse keys in both themes', fn: testArcCaptions },
  { name: 'QT-141 continues an expression after leaving a completed argument', fn: testArgumentExit },
  { name: 'QT-141 long arc captions remain whole on desktop and mobile', fn: testWholeArcLabels },
  { name: 'QT-141 Backspace cancels untouched generated calls', fn: testCancelEmptyCalls },
  { name: 'QT-141 Backspace preserves typed names and preserves selection history', fn: testKeepTypedAndEditedCalls },
  { name: 'QT-141 shared selection replacement and cancellation work together', fn: testCrossTabSelection },
  { name: 'QT-141 native navigation retains the generated call cancellation and undo', fn: testCancelAfterNativeNavigation },
  { name: 'QT-141 native navigation does not mark authored or edited calls', fn: testRetainAuthoredAfterNativeNavigation },
]
