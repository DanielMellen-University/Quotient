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
