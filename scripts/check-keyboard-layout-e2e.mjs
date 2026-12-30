// QT-257: keyboard actions and layout at desktop and phone widths.
import assert from 'node:assert/strict'

const J = JSON.stringify
const dock = '#solve-keyboard'
const panel = '#solve-keyboard-panel'
const bottom = panel + ' [data-keyboard-region="bottom"]'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function run(page, fn, ...args) {
  return page.evaluate('(' + fn.toString() + ')(...' + J(args) + ')')
}

async function viewport(page, width, height) {
  await page.s.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: width < 600,
  })
  await page.waitFor(() => page.evaluate('innerWidth === ' + width), 3000, 'viewport width was not applied')
}

async function setInput(page, text) {
  await run(page, value => {
    const input = document.getElementById('solve-input')
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, text)
  await sleep(50)
}

async function click(page, selector) {
  const pos = await run(page, s => {
    const el = document.querySelector(s)
    if (!el || !el.getClientRects().length) return null
    el.scrollIntoView({ block: 'nearest', inline: 'center' })
    const r = el.getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }, selector)
  assert(pos, 'visible control missing: ' + selector)
  await page.clickAt(...pos)
}

async function open(page, width, height = width < 600 ? 844 : 900) {
  await viewport(page, width, height)
  await page.evaluate('localStorage.clear()')
  await page.load()
  await page.clickLabel('Solve')
  await click(page, dock + ' .keyboard-toggle')
  await setInput(page, 'sin(x)')
}

async function actions(page, width) {
  await open(page, width)
  const chips = await run(page, () => [...document.querySelectorAll('#solve-form #action-chips button, #solve-form #see-all-btn')]
    .map(b => b.textContent.trim()))
  assert.deepEqual(chips, ['Auto', 'Simplify', 'Factor', 'Expand', 'Solve', 'See All'])
  for (const id of ['solve-keyboard', 'graph-keyboard']) {
    assert.deepEqual(await run(page, d => [...document.querySelectorAll('#' + d + ' [data-keyboard-region="bottom"] button')]
      .map(b => b.textContent.trim()), id), ['Solve for', 'Inverse', 'Tangent', 'Line'])
  }

  for (const text of ['sin(x)', '2*y + 4 = 10', 'min(x, 2)']) {
    await setInput(page, text)
    await page.waitFor(() => run(page, s => document.querySelector(s).getClientRects().length > 0, bottom),
      3000, 'action bar missing for ' + text)
    assert.equal(await run(page, s => document.querySelector(s).hidden, bottom), false)
  }
  for (const text of ['', '[[1, 2], [3, 4]]', 'row(x)', 'x^2 {x > 0}', '2 + *']) {
    await setInput(page, text)
    await page.waitFor(() => run(page, s => document.querySelector(s).getClientRects().length === 0, bottom),
      3000, 'action bar still visible for ' + J(text))
    assert.equal(await run(page, s => getComputedStyle(document.querySelector(s)).display, bottom), 'none')
  }

  await setInput(page, 'y^2 = 4')
  await click(page, bottom + ' [data-keyboard-action="algebra.solve_for"]')
  await page.waitFor(() => page.evaluate("document.querySelector('#solve-output .answer')?.dataset.answer || false"),
    10000, 'Solve for did not run')

  await click(page, '#see-all-btn')
  assert.equal(await page.evaluate("document.getElementById('see-all-menu').hidden"), false)
  await click(page, '#see-all-btn')
  assert.equal(await page.evaluate("document.getElementById('see-all-menu').hidden"), true)

  await page.clickLabel('Graph')
  await click(page, '#graph-keyboard .keyboard-toggle')
  for (const [text, hidden] of [['', true], ['x^2', false], ['[[1, 2]]', true]]) {
    await run(page, value => {
      const input = document.querySelector('#rows .row.active input.row-input') || document.querySelector('#rows input.row-input')
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, text)
    await page.waitFor(() => run(page, (h) => {
      const bar = document.querySelector('#graph-keyboard [data-keyboard-region="bottom"]')
      return bar.hidden === h && (bar.getClientRects().length === 0) === h
    }, hidden), 3000, 'Graph action bar visibility is wrong for ' + J(text))
  }
  await page.clickLabel('Solve')
  return 'single Simplify and See All controls, four keyboard actions, input-dependent visibility'
}

export const keyboardLayoutScenarios = []

for (const [name, width] of [['desktop', 1280], ['phone', 390]]) {
  keyboardLayoutScenarios.push({
    name: 'QT-257 ' + name + ' keyboard actions follow the current input',
    fn: page => actions(page, width),
  })
}
async function rows(page, width) {
  await open(page, width)
  const phone = width <= 760
  const read = () => run(page, () => {
    const p = document.getElementById('solve-keyboard-panel')
    return [...p.querySelectorAll(':scope > .keyboard-pinned, :scope > .keyboard-tabs')].map(row => {
      const style = getComputedStyle(row)
      row.scrollLeft = row.scrollWidth
      const end = row.scrollLeft
      row.scrollLeft = 0
      const buttons = [...row.querySelectorAll('button')]
      return {
        name: row.dataset.keyboardRegion || row.className,
        wrap: style.flexWrap,
        overflow: style.overflowX,
        mask: style.maskImage,
        lines: new Set(buttons.map(b => Math.round(b.getBoundingClientRect().top))).size,
        width: row.clientWidth,
        scroll: row.scrollWidth,
        end,
        max: style.maxHeight,
      }
    })
  })
  const result = await read()
  assert.deepEqual(result.map(r => r.name), ['top', 'keyboard-tabs', 'bottom'])
  if (phone) {
    for (const r of result) {
      assert.equal(r.lines, 1, r.name + ' is not one row')
      assert.equal(r.wrap, 'nowrap')
      assert.equal(r.overflow, 'auto')
      assert.match(r.mask, /linear-gradient/)
      if (r.name !== 'bottom' || width === 320) {
        assert(r.scroll > r.width, r.name + ' does not overflow')
        assert(r.end > 0, r.name + ' did not scroll')
      }
    }
  } else {
    for (const r of result) {
      assert.equal(r.wrap, 'wrap')
      assert.equal(r.overflow, 'visible')
      assert.equal(r.mask, 'none')
    }
  }

  const tabs = await run(page, () => [...document.querySelectorAll('#solve-keyboard [role=tab]')].map(t => t.getAttribute('aria-label')))
  assert.deepEqual(tabs, ['Basic', 'Lowercase Greek', 'Uppercase Greek', 'sin cos', 'Operators', 'Logic and sets', 'Calculus', 'Matrix', 'Numeric keypad'])

  await run(page, () => document.querySelector('#solve-keyboard [role=tab][aria-selected=true]').focus({ preventScroll: true }))
  for (const key of ['End', 'Home', 'ArrowLeft', 'ArrowLeft', 'ArrowRight']) {
    await page.key(key)
    await sleep(50)
    const state = await run(page, () => {
      const list = document.querySelector('#solve-keyboard .keyboard-tabs')
      const tab = list.querySelector('[aria-selected=true]')
      const a = list.getBoundingClientRect(), b = tab.getBoundingClientRect()
      return {
        label: tab.getAttribute('aria-label'),
        focused: document.activeElement === tab,
        visible: b.left >= a.left - 1 && b.right <= a.right + 1,
      }
    })
    assert(state.focused, 'selected tab lost focus after ' + key)
    assert(state.visible, state.label + ' is outside the tab row after ' + key)
  }

  for (const id of ['matrix', 'basic', 'numeric']) {
    await run(page, tab => document.getElementById('solve-keyboard-panel-tab-' + tab).click(), id)
    await sleep(50)
    assert(await run(page, () => {
      const list = document.querySelector('#solve-keyboard .keyboard-tabs')
      const a = list.getBoundingClientRect()
      const b = list.querySelector('[aria-selected=true]').getBoundingClientRect()
      return b.left >= a.left - 1 && b.right <= a.right + 1
    }), id + ' is not visible after selection')
  }

  await click(page, dock + ' .keyboard-toggle')
  await page.load()
  await sleep(150)
  assert(await run(page, () => {
    const list = document.querySelector('#solve-keyboard .keyboard-tabs')
    const tab = list.querySelector('[aria-selected=true]')
    const a = list.getBoundingClientRect(), b = tab.getBoundingClientRect()
    return tab.id.endsWith('-numeric') && b.left >= a.left - 1 && b.right <= a.right + 1
  }), 'restored tab is not visible')
  assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'page scrolls horizontally')
  return phone ? 'three sideways rows and visible selected tabs' : 'desktop wrapping layout preserved'
}

for (const [name, width] of [['desktop', 1280], ['phone', 390], ['narrow phone', 320]]) {
  keyboardLayoutScenarios.push({
    name: 'QT-257 ' + name + ' keyboard control rows and selected tabs',
    fn: page => rows(page, width),
  })
}
async function grid(page, width) {
  await open(page, width)
  const phone = width <= 760
  const ids = await run(page, () => [...document.querySelectorAll('#solve-keyboard [role=tab]')].map(t => t.id))
  let scrolled = 0
  for (const id of ids) {
    await run(page, tab => {
      document.getElementById(tab).click()
      window.scrollTo(0, 0)
    }, id)
    await sleep(50)
    const info = await run(page, tabId => {
      const tab = document.getElementById(tabId)
      const group = document.getElementById(tab.getAttribute('aria-controls'))
      const style = getComputedStyle(group)
      const visible = selector => {
        const el = document.querySelector(selector)
        const r = el.getBoundingClientRect()
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return r.top >= -0.5 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.right <= innerWidth + 0.5 &&
          Boolean(hit && (hit === el || el.contains(hit) || hit.contains(el)))
      }
      const buttons = [...group.querySelectorAll('button')]
      const before = { client: group.clientHeight, scroll: group.scrollHeight, overflow: style.overflowY, max: style.maxHeight }
      const small = [...document.querySelectorAll('#solve-keyboard-panel button')]
        .filter(b => b.getClientRects().length)
        .filter(b => {
          const r = b.getBoundingClientRect()
          return r.width < 43.9 || r.height < 43.9
        }).map(b => b.getAttribute('aria-label') || b.textContent)
      const unnamed = [...document.querySelectorAll('#solve-keyboard-panel button')]
        .filter(b => !(b.getAttribute('aria-label') || b.textContent.trim()))
        .map(b => b.outerHTML)
      const input = document.querySelector('#solve-input')
      const editor = input.closest('.input-row')
      const er = editor.getBoundingClientRect()
      const eh = document.elementFromPoint(er.x + er.width / 2, er.y + er.height / 2)
      return {
        ...before,
        shown: !group.hidden,
        keys: buttons.length,
        small,
        unnamed,
        solve: visible('#solve-btn'),
        input: er.top >= 0 && er.bottom <= innerHeight && Boolean(eh && editor.contains(eh)),
        panel: visible('#solve-keyboard-panel'),
        panelBottom: document.getElementById('solve-keyboard-panel').getBoundingClientRect().bottom,
      }
    }, id)
    assert(info.shown, id + ' panel is hidden')
    assert.equal(info.small.length === 0 || !phone, true, id + ' small keys: ' + J(info.small))
    assert.deepEqual(info.unnamed, [], id + ' has unnamed keys')
    if (phone) {
      assert(info.input, id + ': input is not visible')
      assert(info.solve, id + ': Solve is not visible')
      assert(info.panelBottom <= 844.5, id + ': keyboard extends below the viewport: ' + info.panelBottom)
      if (info.keys) {
        assert.equal(info.overflow, 'auto')
        assert(info.client <= 168, id + ' grid is too tall')
      }
    } else {
      assert.equal(info.overflow, 'visible')
      assert.equal(info.max, 'none')
    }
    if (info.keys) {
      const last = await run(page, tabId => {
        const group = document.getElementById(document.getElementById(tabId).getAttribute('aria-controls'))
        const buttons = [...group.querySelectorAll('button')]
        const button = buttons.at(-1)
        group.scrollTop = group.scrollHeight
        const a = group.getBoundingClientRect(), b = button.getBoundingClientRect()
        return { top: group.scrollTop, inGroup: b.top >= a.top - 1 && b.bottom <= a.bottom + 1 }
      }, id)
      if (phone) assert(last.inGroup, id + ': last key cannot be reached')
      if (last.top > 0) scrolled++
    }
  }
  if (phone) assert(scrolled >= 3, 'phone key grids did not scroll internally')

  // Focus the last key of a long group using the keyboard.
  await run(page, () => {
    document.getElementById('solve-keyboard-panel-tab-basic').click()
    const group = document.querySelector('#solve-keyboard [data-keyboard-group=basic]')
    group.scrollTop = 0
    const buttons = [...group.querySelectorAll('button')]
    buttons.at(-2).focus({ preventScroll: true })
  })
  await page.key('Tab')
  assert.equal(await run(page, () => {
    const group = document.querySelector('#solve-keyboard [data-keyboard-group=basic]')
    return document.activeElement === [...group.querySelectorAll('button')].at(-1)
  }), true)
  await page.key('Escape')
  assert.equal(await run(page, () => document.getElementById('solve-keyboard-panel').hidden), true)
  assert.equal(await run(page, () => document.activeElement === document.querySelector('#solve-keyboard .keyboard-toggle')), true)
  return phone ? 'all tabs keep the input and Solve visible above an internally scrolling grid' : 'desktop key grids keep their natural height'
}

for (const [name, width] of [['desktop', 1280], ['phone', 390]]) {
  keyboardLayoutScenarios.push({
    name: 'QT-257 ' + name + ' keyboard grids and accessibility',
    fn: page => grid(page, width),
  })
}

const matrixGroup = panel + ' [data-keyboard-group="matrix"]'
const matrixPicker = matrixGroup + ' [role="grid"]'

async function openMatrix(page, width = 1280) {
  await open(page, width)
  await setInput(page, '')
  await click(page, panel + '-tab-matrix')
}

function solveMatrix(page) {
  return run(page, () => {
    const input = document.querySelector('#solve-input')
    const matrix = input.closest('.mq-host').querySelector('.mq-matrix')
    return matrix ? [Number(matrix.dataset.rows), Number(matrix.dataset.cols)] : null
  })
}

async function matrixPresets(page) {
  await openMatrix(page)
  const buttons = await run(page, s => [...document.querySelectorAll(s + ' [data-matrix-template]')]
    .map(button => [button.dataset.matrixTemplate, button.textContent.split('×').map(Number)]), matrixGroup)
  assert.deepEqual(buttons.map(([, dims]) => dims), [
    [2, 2], [3, 3], [4, 4], [5, 5],
    [1, 2], [1, 3], [1, 4], [1, 5], [1, 6],
    [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1],
  ])
  for (const [id, dims] of buttons) {
    await setInput(page, '')
    await click(page, matrixGroup + ' [data-matrix-template="' + id + '"]')
    assert.deepEqual(await solveMatrix(page), dims, id)
    assert.equal(await run(page, () => document.activeElement.id), 'solve-input')
  }
  return 'all 15 controls insert the advertised dimensions and focus the editor'
}

keyboardLayoutScenarios.push({ name: 'QT-145 all fixed matrix and vector presets', fn: matrixPresets })

async function pickMatrixByKeys(page) {
  await openMatrix(page)
  await click(page, matrixGroup + ' [data-matrix-custom]')
  assert.equal(await run(page, () => document.activeElement.dataset.matrixSize), '1×1')
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowRight']) await page.key(key)
  assert.equal(await run(page, () => document.activeElement.dataset.matrixSize), '3×4')
  assert.equal(await run(page, s => document.querySelector(s + ' .matrix-picker-preview').textContent, matrixGroup), '3 × 4 matrix')
  assert.equal(await run(page, s => document.querySelectorAll(s + ' [data-matrix-highlight]').length, matrixPicker), 12)
  assert.equal(await run(page, s => document.querySelectorAll(s + ' button[tabindex="0"]').length, matrixPicker), 1)
  await page.key('Escape')
  assert.equal(await run(page, s => Boolean(document.querySelector(s)), matrixPicker), false)
  assert.equal(await run(page, () => document.activeElement.hasAttribute('data-matrix-custom')), true)
  await click(page, matrixGroup + ' [data-matrix-custom]')
  await page.key('ArrowDown')
  await page.key('End')
  assert.equal(await run(page, () => document.activeElement.dataset.matrixSize), '2×7')
  await page.key('Enter')
  assert.deepEqual(await solveMatrix(page), [2, 7])
  assert.equal(await run(page, () => document.activeElement.id), 'solve-input')
  return 'roving focus, rectangle preview, Escape, Home/End and Enter'
}

keyboardLayoutScenarios.push({ name: 'QT-145 custom matrix chooser by keyboard', fn: pickMatrixByKeys })

function matrixSource(page) {
  return run(page, () => document.getElementById('solve-input').value)
}

function solveCaretCell(page) {
  return run(page, () => document.querySelector('#solve-form .mq-caret')?.closest('.mq-cell')?.dataset.slot)
}

function pasteCells(page, plain, latex = '', structure = '') {
  return run(page, (text, tex, structured) => {
    const transfer = new DataTransfer()
    transfer.setData('text/plain', text)
    if (tex) transfer.setData('text/latex', tex)
    if (structured) transfer.setData('application/x-quotient-math+json', structured)
    const event = new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
    document.activeElement.dispatchEvent(event)
    return event.defaultPrevented
  }, plain, latex, structure)
}

async function matrixEditing(page) {
  await openMatrix(page)
  await click(page, matrixGroup + ' [data-matrix-template="matrix-2x2"]')
  const blank = await matrixSource(page)
  assert.equal(await solveCaretCell(page), 'cell:0:0')
  assert.equal(await pasteCells(page, '1\t2\r\n3\t4\r\n'), true)
  const filled = await matrixSource(page)
  assert.equal(filled.replaceAll(/\s/g, ''), '[[1,2],[3,4]]')
  assert.equal(await solveCaretCell(page), 'cell:1:1')
  await page.key('z', 2)
  assert.equal(await matrixSource(page), blank)
  await page.key('z', 2 | 8)
  assert.equal(await matrixSource(page), filled)
  assert.equal(await pasteCells(page, '8,9\n10,11'), true)
  assert.equal(await matrixSource(page), filled, 'oversized paste must not partially fill')
  await page.key('Tab', 8)
  assert.equal(await solveCaretCell(page), 'cell:1:0')
  await page.key('ArrowUp')
  assert.equal(await solveCaretCell(page), 'cell:0:0')
  await page.key('ArrowRight')
  await page.key('ArrowRight')
  assert.equal(await solveCaretCell(page), 'cell:0:1')
  await click(page, matrixGroup + ' [data-matrix-resize="row:1"]')
  assert.deepEqual(await solveMatrix(page), [3, 2])
  assert.equal(await solveCaretCell(page), 'cell:1:1')
  await click(page, matrixGroup + ' [data-matrix-resize="column:1"]')
  assert.deepEqual(await solveMatrix(page), [3, 3])
  await click(page, matrixGroup + ' [data-matrix-resize="column:-1"]')
  await click(page, matrixGroup + ' [data-matrix-resize="row:-1"]')
  assert.equal(await matrixSource(page), filled, 'add then remove must preserve all original cells')
  assert.equal(await solveCaretCell(page), 'cell:1:1', 'resize returns the caret to the nearest surviving cell')
  await page.key('Tab')
  assert.notEqual(await run(page, () => document.activeElement.id), 'solve-input')
  return 'TSV, whole-paste undo/redo, no clipping, resize and filled-cell navigation'
}

keyboardLayoutScenarios.push({ name: 'QT-145 matrix edit navigation and clipboard in Solve', fn: matrixEditing })

async function matrixGraphTarget(page) {
  await page.load()
  await viewport(page, 1280, 900)
  await page.clickLabel('Graph')
  const graphDock = '#graph-keyboard'
  const group = graphDock + ' [data-keyboard-group="matrix"]'
  await click(page, graphDock + ' .keyboard-toggle')
  await click(page, '#graph-keyboard-panel-tab-matrix')
  const capture = () => run(page, () => [...document.querySelectorAll('#rows > .row[data-type="expression"]')]
    .map(row => [row.dataset.id, row.querySelector('input').value]))
  const before = await capture()
  const solve = await matrixSource(page)
  assert.equal(before.length, 2)
  const first = '#rows [data-id="' + before[0][0] + '"]'
  await click(page, first + ' .row-input')
  await click(page, group + ' [data-matrix-custom]')
  await click(page, '#add-row')
  await click(page, '#add-item-menu [data-type="note"]')
  assert.equal(await run(page, () => document.querySelector('#rows .row.active')?.dataset.type), 'note')
  await click(page, group + ' [data-matrix-size="2×2"]')
  assert.deepEqual(await capture(), before, 'stale custom chooser cannot target a selected note')
  await click(page, group + ' [data-matrix-template="matrix-2x2"]')
  assert.deepEqual(await capture(), before, 'fixed presets must not retarget a note')
  const second = '#rows [data-id="' + before[1][0] + '"]'
  await click(page, second + ' .row-reorder')
  await page.key('Enter')
  await page.key('ArrowUp')
  await page.key('Escape')
  assert.deepEqual((await capture()).map(([id]) => id), [before[1][0], before[0][0]])
  await click(page, second + ' .row-input')
  await page.key('a', 2)
  await click(page, group + ' [data-matrix-template="row-vector-3"]')
  const result = await capture()
  assert.equal(result[0][0], before[1][0])
  assert.equal(result[0][1].replaceAll(/\s/g, ''), '[[,,]]')
  assert.equal(await run(page, s => getComputedStyle(document.querySelector(s + ' .mq-grid')).display, second), 'grid')
  assert.deepEqual(result[1], before[0])
  assert.equal(await matrixSource(page), solve, 'Graph Matrix keys never write to Solve')
  return 'stale picker and typed note are inert; a reordered expression keeps its own editor'
}

keyboardLayoutScenarios.push({ name: 'QT-145 matrix controls respect typed and reordered Graph rows', fn: matrixGraphTarget })

async function matrixTouch(page, width) {
  await openMatrix(page, width)
  await click(page, matrixGroup + ' [data-matrix-custom]')
  await run(page, () => window.scrollTo(0, 0))
  const state = await run(page, s => {
    const group = document.querySelector(s)
    const bounds = document.querySelector('#solve-btn').getBoundingClientRect()
    return {
      width: document.documentElement.scrollWidth,
      viewport: innerWidth,
      solve: bounds.top >= 0 && bounds.bottom <= innerHeight,
      height: group.clientHeight,
      buttons: [...group.querySelectorAll('[data-matrix-size]')].map(el => {
        const { width, height } = el.getBoundingClientRect()
        return [width, height]
      }),
    }
  }, matrixGroup)
  assert.equal(state.viewport, width)
  assert.equal(state.width, width, 'choosing dimensions must not scroll the page horizontally')
  assert.equal(state.solve, true, 'Solve stays in the viewport above the picker')
  assert.ok(state.height <= 168)
  assert.equal(state.buttons.length, 49)
  assert.ok(state.buttons.every(([w, h]) => w >= 44 && h >= 44), 'all grid cells meet touch target size')
  const target = await run(page, s => {
    const el = document.querySelector(s + ' [data-matrix-size="7×7"]')
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x: x + width / 2, y: y + height / 2 }
  }, matrixPicker)
  await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
  try {
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [target] })
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitFor(async () => J(await solveMatrix(page)) === '[7,7]', 3000, 'last grid cell is not reachable by touch')
  } finally {
    await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  }
  return '44px cells, reachable last size, bounded local scrolling, Solve visible'
}

for (const width of [320, 390]) {
  keyboardLayoutScenarios.push({ name: 'QT-145 custom matrix touch at ' + width + 'px', fn: page => matrixTouch(page, width) })
}

async function matrixCsvAndMathPaste(page) {
  await openMatrix(page)
  await click(page, matrixGroup + ' [data-matrix-template="matrix-2x2"]')
  assert.equal(await pasteCells(page, 'sin(x,y),9\n"min(3,4)",7'), true)
  assert.equal((await matrixSource(page)).replaceAll(/\s/g, ''), '[[sin(x,y),9],[min(3,4),7]]')
  const before = await matrixSource(page)
  assert.equal(await pasteCells(page, '1,2\n3'), true)
  assert.equal(await matrixSource(page), before, 'reject a ragged CSV without changing any cell')
  await page.key('z', 2)
  const blank = await matrixSource(page)
  for (const csv of ['"a,b",2\n3,4', 'a,b\t2\n3\t4']) {
    assert.equal(await pasteCells(page, csv), true)
    assert.equal(await matrixSource(page), blank, 'a bare comma in a cell must not invent a column')
  }
  for (const [text, latex] of [
    ['"a;b",2\n3,4', ''], ['a;b\t2\n3\t4', ''],
    [String.raw`\(x,y\)`, ''], [String.raw`$\alpha,2$`, ''],
    ['safe plain fallback', String.raw`\alpha,2`],
  ]) {
    assert.equal(await pasteCells(page, text, latex), true)
    assert.equal(await matrixSource(page), blank, 'a clipboard format must not reshape the matrix')
  }
  assert.equal(await pasteCells(page, String.raw`\(\frac{2}{3}\)`), true)
  assert.equal(await run(page, () => document.querySelectorAll('#solve-form .mq-cell .mq-frac').length), 1)
  await page.key('z', 2)
  assert.deepEqual(await solveMatrix(page), [2, 2])
  assert.equal(await solveCaretCell(page), 'cell:0:0')
  assert.equal(await pasteCells(page, '8,9\n10,11', '\\frac{2}{3}'), true)
  assert.equal(await run(page, () => document.querySelectorAll('#solve-form .mq-cell .mq-frac').length), 1)
  assert.equal(await run(page, () => document.querySelectorAll('#solve-form .mq-cell').length), 4)
  await page.key('z', 2)
  const texCsv = String.raw`\alpha,2` + '\n3,4'
  assert.equal(await pasteCells(page, texCsv), true)
  assert.equal((await matrixSource(page)).replaceAll(/\s/g, ''), '[[alpha,2],[3,4]]')
  await page.key('z', 2)
  const texTsv = String.raw`\frac{1}{2}` + '\t2\n3\t4'
  assert.equal(await pasteCells(page, texTsv), true)
  assert.equal(await run(page, () => document.querySelectorAll('#solve-form .mq-cell .mq-frac').length), 1)
  assert.equal((await matrixSource(page)).replaceAll(/\s/g, ''), '[[1/2,2],[3,4]]')
  await page.key('z', 2)
  assert.equal(await pasteCells(page, '1,2\n3,4', '', JSON.stringify({
    version: 1, root: { type: 'row', children: [{ type: 'token', kind: 'number', value: '8' }] },
  })), true)
  assert.equal((await matrixSource(page)).replaceAll(/\s/g, ''), '[[8,],[,]]')
  return 'nested commas, ragged CSV rejection, and LaTeX precedence'
}

keyboardLayoutScenarios.push({ name: 'QT-145 nested CSV and structured paste precedence', fn: matrixCsvAndMathPaste })

async function matrixColumnAlignment(page) {
  await openMatrix(page)
  await click(page, matrixGroup + ' [data-matrix-template="matrix-2x2"]')
  assert.equal(await pasteCells(page, '10001,2\n3,40004'), true)
  const geometry = () => run(page, () => {
    const matrix = document.querySelector('#solve-form .mq-matrix')
    const grid = matrix.querySelector('.mq-grid')
    const cells = [...matrix.querySelectorAll('.mq-cell')].map(el => {
      const { x, width } = el.getBoundingClientRect()
      return x + width / 2
    })
    return {
      cells, display: getComputedStyle(grid).display,
      grid: grid.getBoundingClientRect().height,
      left: parseFloat(getComputedStyle(matrix, '::before').height),
      right: parseFloat(getComputedStyle(matrix, '::after').height),
      svg: getComputedStyle(matrix.querySelector('svg')).display,
    }
  })
  const aligned = await geometry()
  const [a, b, c, d] = aligned.cells
  assert.equal(aligned.display, 'grid')
  assert.ok(Math.abs(a - c) <= 1 && Math.abs(b - d) <= 1,
    'unequal cell content must stay in aligned editing columns')
  assert.equal(aligned.svg, 'none')
  assert.ok(aligned.left >= aligned.grid - 1 && aligned.right >= aligned.grid - 1,
    'both editing brackets must fence every row')

  const selection = () => run(page, () => {
    const input = document.getElementById('solve-input')
    return [input.value, input.selectionStart, input.selectionEnd, document.activeElement.id]
  })
  await run(page, () => {
    const input = document.getElementById('solve-input')
    const from = input.value.indexOf('40004')
    input.setSelectionRange(from, from + 5)
    input.dispatchEvent(new Event('select'))
  })
  const selected = await selection()
  assert.equal(selected[0].slice(selected[1], selected[2]), '40004')
  await click(page, panel + '-tab-basic')
  await run(page, () => document.getElementById('solve-input').focus())
  const ordinary = await geometry()
  assert.equal(ordinary.display, 'flex')
  assert.notEqual(ordinary.svg, 'none', 'other tabs keep the regular matrix renderer')
  assert.deepEqual(await selection(), selected, 'switching from Matrix preserves source, range, and restored focus')

  await click(page, panel + '-tab-matrix')
  await run(page, () => document.getElementById('solve-input').focus())
  assert.equal((await geometry()).display, 'grid')
  assert.deepEqual(await selection(), selected, 'switching back to Matrix preserves the native selection')
  await run(page, () => document.getElementById('solve-input').blur())
  const unfocused = await geometry()
  assert.equal(unfocused.display, 'flex')
  assert.notEqual(unfocused.svg, 'none', 'a non-edited matrix keeps its default renderer')

  await setInput(page, '[[[[1,2],[3,4]],5],[6,7]]')
  await run(page, () => {
    const input = document.getElementById('solve-input')
    const offset = input.value.indexOf('1')
    input.focus()
    input.setSelectionRange(offset, offset)
    input.dispatchEvent(new Event('select'))
  })
  assert.deepEqual(await run(page, () => [...document.querySelectorAll('#solve-form .mq-matrix')]
    .map(matrix => getComputedStyle(matrix.querySelector(':scope > .mq-grid')).display)), ['flex', 'grid'],
  'only the innermost matrix being edited is aligned')
  return 'shared column widths and full-height matrix brackets'
}

keyboardLayoutScenarios.push({ name: 'QT-145 matrix columns and brackets line up', fn: matrixColumnAlignment })
