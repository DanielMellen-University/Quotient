// QT-144: drive the production keyboard through real pointer and key events.
import assert from 'node:assert/strict'

const solve = { view: 'Solve', dock: '#solve-keyboard', input: '#solve-input' }
const graph = { view: 'Graph', dock: '#graph-keyboard', input: '#rows input.row-input' }

async function position(page, selector) {
  const point = await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el?.getClientRects().length) return null
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }
  })()`)
  assert.ok(point, 'visible control missing: ' + selector)
  return point
}

async function click(page, selector) {
  const point = await position(page, selector)
  await page.clickAt(point.x, point.y)
}

function panel(page, surface, tab) {
  return click(page, surface.dock + ' [aria-controls$="-group-' + tab + '"]')
}

function press(page, surface, id) {
  return click(page, surface.dock + ' [data-calculus-key="' + id + '"]')
}

async function open(page, surface) {
  await page.clickLabel(surface.view)
  const hidden = await page.evaluate(`document.querySelector(${JSON.stringify(surface.dock + ' .keyboard-panel')}).hidden`)
  if (hidden) await click(page, surface.dock + ' .keyboard-toggle')
  await panel(page, surface, 'calculus')
}

async function close(page, surface) {
  await panel(page, surface, 'basic')
  await click(page, surface.dock + ' .keyboard-toggle')
}

async function source(page, surface, value, start = value.length, end = start) {
  await page.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(surface.input)})
    input.value = ${JSON.stringify(value)}
    input.focus()
    input.setSelectionRange(${start}, ${end}, 'forward')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('select'))
  })()`)
}

function state(page, surface) {
  return page.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(surface.input)})
    const host = input.closest('.mq-host')
    return {
      source: input.value,
      focused: input === document.activeElement,
      slot: host.querySelector('.mq-caret')?.closest('.mq-row').dataset.path ?? null,
      integrals: host.querySelectorAll('.mq-bigop-integral').length,
    }
  })()`)
}

async function singleIntegrals(page) {
  await open(page, solve)
  const original = (await state(page, solve)).source
  try {
    await source(page, solve, '')
    await press(page, solve, 'calculus-integral')
    assert.deepEqual(await state(page, solve), { source: 'int(, x)', focused: true, slot: '0.body', integrals: 1 })
    await page.key('x')
    assert.equal((await state(page, solve)).source, 'int(x, x)')

    await source(page, solve, 'x+1', 0, 3)
    await press(page, solve, 'calculus-definite-integral')
    assert.deepEqual(await state(page, solve), {
      source: 'int(x + 1, x, , )', focused: true, slot: '0.lower', integrals: 1,
    })
    await page.key('0')
    await page.key('Tab')
    assert.equal((await state(page, solve)).slot, '0.upper')
    await page.key('2')
    assert.equal((await state(page, solve)).source, 'int(x + 1, x, 0, 2)')
  } finally {
    await source(page, solve, original)
    await close(page, solve)
  }
  return 'indefinite and definite insertion, selected integrand and bound traversal'
}

async function doubleIntegrals(page) {
  await open(page, solve)
  const original = (await state(page, solve)).source
  try {
    await source(page, solve, '')
    await press(page, solve, 'double-integral')
    assert.deepEqual(await state(page, solve), {
      source: 'int(int(, y), x)', focused: true, slot: '0.body/0.body', integrals: 2,
    })
    await page.key('x')
    assert.equal((await state(page, solve)).source, 'int(int(x, y), x)')

    await source(page, solve, '')
    await press(page, solve, 'bounded-double-integral')
    assert.equal((await state(page, solve)).slot, '0.lower')
    for (const [value, next] of [
      ['0', '0.upper'], ['1', '0.body/0.lower'], ['0', '0.body/0.upper'], ['2', '0.body/0.body'],
    ]) {
      await page.key(value)
      await page.key('Tab')
      assert.equal((await state(page, solve)).slot, next)
    }
    await page.key('x')
    assert.equal((await state(page, solve)).source, 'int(int(x, y, 0, 2), x, 0, 1)')
  } finally {
    await source(page, solve, original)
    await close(page, solve)
  }
  return 'inner body focus, four distinct bounds, nested double-integral wire order'
}

async function tripleIntegrals(page) {
  await open(page, solve)
  const original = (await state(page, solve)).source
  try {
    await source(page, solve, '')
    await press(page, solve, 'triple-integral')
    assert.deepEqual(await state(page, solve), {
      source: 'int(int(int(, z), y), x)', focused: true, slot: '0.body/0.body/0.body', integrals: 3,
    })
    await page.key('x')
    assert.equal((await state(page, solve)).source, 'int(int(int(x, z), y), x)')

    await source(page, solve, '')
    await press(page, solve, 'bounded-triple-integral')
    assert.equal((await state(page, solve)).integrals, 3)
    for (const [value, next] of [
      ['0', '0.upper'], ['1', '0.body/0.lower'], ['0', '0.body/0.upper'],
      ['2', '0.body/0.body/0.lower'], ['0', '0.body/0.body/0.upper'], ['3', '0.body/0.body/0.body'],
    ]) {
      await page.key(value)
      await page.key('Tab')
      assert.equal((await state(page, solve)).slot, next)
    }
    await page.key('1')
    assert.equal((await state(page, solve)).source, 'int(int(int(1, z, 0, 3), y, 0, 2), x, 0, 1)')
  } finally {
    await source(page, solve, original)
    await close(page, solve)
  }
  return 'inner-to-outer differentials and six reachable bound slots'
}

const fill = (...values) => values.flatMap((value, i) => i ? ['Tab', value] : [value])
const insertionCases = [
  ['calculus-integral', 'int(x, x)'],
  ['calculus-definite-integral', 'int(x, x, 0, 1)', fill('0', '1')],
  ['double-integral', 'int(int(x, y), x)'],
  ['bounded-double-integral', 'int(int(x, y, 0, 2), x, 0, 1)', fill('0', '1', '0', '2')],
  ['triple-integral', 'int(int(int(x, z), y), x)'],
  ['bounded-triple-integral', 'int(int(int(x, z, 0, 3), y, 0, 2), x, 0, 1)', fill('0', '1', '0', '2', '0', '3')],
  ['calculus-sum', 'sum(x, k, 1, 4)', fill('1', '4')],
  ['product', 'product(x, k, 1, 4)', fill('1', '4')],
  ['calculus-limit', 'limit(x, x, 2)', ['2']],
  ['calculus-limit-infinity', 'limit(x, x, inf)'],
  ['calculus-limit-right', 'limit(x, x -> 0+)'],
  ['calculus-limit-left', 'limit(x, x -> 0-)'],
  ['calculus-ddx', 'diff(x, x)'],
  ['second-derivative', 'diff(x, x, 2)'],
  ['prime', 'x′'],
  ['double-prime', 'x″'],
  ['calculus-partial', 'partial(x, y)', ['y']],
]

function compiledCall(page, packId, op, source) {
  return page.evaluate(`(async () => {
    const { createPackLoader } = await import('./pack-loader.js')
    window.__qt144Packs ??= createPackLoader()
    const result = await window.__qt144Packs.load(${JSON.stringify(packId)})
    if (result.status !== 'ready') return { ok: false, error: result }
    return result.instance.call({ v: 2, op: ${JSON.stringify(op)}, input: { source: ${JSON.stringify(source)} } })
  })()`)
}

async function everyKey(page, surface) {
  await open(page, surface)
  const original = (await state(page, surface)).source
  const other = surface === solve ? graph : solve
  const readOther = () => page.evaluate(`document.querySelector(${JSON.stringify(other.input)})?.value ?? null`)
  const unaffected = await readOther()
  try {
    const mounted = await page.evaluate(`[...document.querySelectorAll(${JSON.stringify(
      surface.dock + ' [data-keyboard-group="calculus"] [data-calculus-key]')})]
      .map(key => [key.dataset.calculusKey, key.getAttribute('aria-label')])`)
    assert.deepEqual(mounted.map(([id]) => id).sort(), insertionCases.map(([id]) => id).sort())
    assert.equal(mounted.length, 17)
    assert.equal(new Set(mounted.map(([, label]) => label)).size, 17)
    assert.ok(mounted.every(([, label]) => label))
    for (const [key, expected, edits = []] of insertionCases) {
      await source(page, surface, 'x', 0, 1)
      await press(page, surface, key)
      assert.equal((await state(page, surface)).focused, true, key + ' lost editor focus')
      for (const edit of edits) await page.key(edit)
      const text = (await state(page, surface)).source
      assert.equal(text, expected, surface.view + ' ' + key)
      const parsed = await compiledCall(page, 'core', 'core.parse', text)
      assert.equal(parsed.ok, true, key + ' did not pass the compiled parser: ' + JSON.stringify(parsed.error))
    }
    assert.equal(await readOther(), unaffected, 'Calculus keys edited the other workspace')
  } finally {
    await source(page, surface, original)
    await close(page, surface)
  }
  return 'all 17 key clicks, structured sources, and compiled core parses'
}

async function mobileBounds(page) {
  await page.s.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  })
  await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
  const original = (await state(page, solve)).source
  async function touch(selector) {
    const { x, y, w, h } = await position(page, selector)
    assert.ok(w >= 44 && h >= 44, 'Calculus touch target is too small')
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  try {
    await page.waitFor(() => page.evaluate('innerWidth === 390'), 3000, 'Calculus mobile viewport')
    await open(page, solve)
    const layout = await page.evaluate(`(() => {
      const group = document.querySelector('#solve-keyboard [data-keyboard-group="calculus"]')
      return {
        fits: group.scrollWidth <= group.clientWidth + 1,
        names: [...group.querySelectorAll('[data-calculus-family]')].map(el =>
          document.getElementById(el.getAttribute('aria-labelledby'))?.textContent),
      }
    })()`)
    assert.deepEqual(layout, { fits: true, names: ['Integrals', 'Sums and products', 'Limits', 'Derivatives'] })
    await source(page, solve, '')
    await touch('#solve-keyboard [data-calculus-key="double-integral"]')
    await page.waitFor(() => state(page, solve).then(s => s.slot === '0.body/0.body'), 3000, 'touch did not enter the inner integrand')
    const bounds = '#solve-keyboard [data-calculus-bounds]'
    await touch(bounds)
    await page.waitFor(() => state(page, solve).then(s => s.slot === '0.body/0.lower'), 3000, 'inner bounds did not open')
    assert.equal((await state(page, solve)).source, 'int(int(, y, , ), x)')
    await touch(bounds)
    await page.waitFor(() => state(page, solve).then(s => s.source === 'int(int(, y), x)'), 3000, 'blank bounds were not removed')
    await page.key('z', 2)
    assert.equal((await state(page, solve)).source, 'int(int(, y, , ), x)')
    await page.key('0')
    await touch(bounds)
    assert.equal((await state(page, solve)).source, 'int(int(, y, 0, ), x)', 'touch erased an authored bound')
  } finally {
    await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await source(page, solve, original)
    await close(page, solve)
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  return 'four labelled families fit 390px; touch toggles nested blanks with undo and no data loss'
}

async function compiledCalculus(page) {
  await open(page, solve)
  const original = (await state(page, solve)).source
  try {
    for (const [operand, key, expected] of [
      ['1/x', 'calculus-limit-right', '+inf'],
      ['1/x', 'calculus-limit-left', '-inf'],
      ['x^3', 'double-prime', '6 * x'],
      ['x^2', 'calculus-ddx', '2 * x'],
    ]) {
      await source(page, solve, operand, 0, operand.length)
      await press(page, solve, key)
      const text = (await state(page, solve)).source
      const calculated = await compiledCall(page, 'calculus', 'calculus.auto', text)
      assert.equal(calculated.ok, true, key + ' calculus pack error: ' + JSON.stringify(calculated.error))
      assert.equal(calculated.result.text, expected)
    }

    await source(page, solve, '1', 0, 1)
    await press(page, solve, 'bounded-triple-integral')
    for (const edit of fill('0', '1', '0', '2', '0', '3')) await page.key(edit)
    const text = (await state(page, solve)).source
    const actual = await compiledCall(page, 'calculus', 'calculus.auto', text)
    assert.equal(actual.result?.text, '6', JSON.stringify(actual.error))
    await click(page, '#action-chips button[data-i="0"]')
    await page.clickLabel('Solve now')
    await page.waitFor(() => page.evaluate(
      "document.querySelector('#solve-output .answer')?.textContent.trim() === '6'"), 3500,
    'the bounded triple integral did not display 6 in the Solve answer')
  } finally {
    await source(page, solve, original)
    await close(page, solve)
  }
  return 'actual ±∞, first/second derivatives, and visible triple-integral result 6'
}

export const calculusScenarios = [
  { name: 'QT-144 mobile Calculus touch preserves per-integral bounds and undo', fn: mobileBounds },
  { name: 'QT-144 every Calculus key edits Solve', fn: page => everyKey(page, solve) },
  { name: 'QT-144 every Calculus key edits Graph without touching Solve', fn: page => everyKey(page, graph) },
  { name: 'QT-144 triple integral keys retain three nested applications', fn: tripleIntegrals },
  { name: 'QT-144 double integral keys keep independent variables and bounds', fn: doubleIntegrals },
  { name: 'QT-144 authored expressions execute with the compiled Calculus pack', fn: compiledCalculus },
  { name: 'QT-144 single integral keys support bounded and unbounded input', fn: singleIntegrals },
]
