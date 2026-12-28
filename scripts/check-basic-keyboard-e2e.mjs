// QT-139: trusted clicks through the shipped Basic tab, in both workspaces.
import assert from 'node:assert/strict'

const solve = { dock: '#solve-keyboard', input: '#solve-input', label: 'Solve' }
const graph = { dock: '#graph-keyboard', input: '#rows .row:nth-child(2) input.row-input', label: 'Graph' }
const sibling = '#rows .row:first-child input.row-input'
const calls = ['sin', 'cos', 'tan', 'cot', 'csc', 'sec'].map(id =>
  ({ id, draft: id + '()', path: '1.body', fill: ['x'], source: id + '(x)' }))

const scenarios = [
  { id: '>=', seed: 'x', draft: 'x >= ', fill: ['2'], source: 'x >= 2' },
  { id: '<=', seed: 'x', draft: 'x <= ', fill: ['2'], source: 'x <= 2' },
  { id: 'cdot', seed: 'x', draft: 'x * ', fill: ['2'], source: 'x * 2' },
  { id: 'divide', draft: '/', path: '0.numerator', fill: ['1', '2'], source: '1/2' },
  { id: 'degrees', draft: '°', path: '0.base', fill: ['90'], source: '(90 * pi / 180)' },
  { id: 'paren', draft: '()', path: '0.body', fill: ['x'], source: '(x)' },
  { id: 'abs', draft: '||', path: '0.body', fill: ['x'], source: '|x|' },
  { id: 'compose', draft: 'f(g())', path: '1.body/1.body', fill: ['x'], source: 'f(g(x))' },
  { id: 'fx', draft: 'f()', path: '1.body', fill: ['x'], source: 'f(x)' },
  { id: 'ln', draft: 'ln()', path: '1.body', fill: ['x'], source: 'ln(x)' },
  { id: 'exp', draft: 'e^', path: '0.upper', fill: ['x'], source: 'e^x' },
  { id: 'prime', draft: '′', path: '0.base', fill: ['x'], source: 'x′' },
  { id: 'partial', draft: 'partial(, )', path: '0.body', fill: ['f', 'x'], source: 'partial(f, x)' },
  { id: 'definite-integral', draft: 'int(, , , )', path: '0.lower', fill: ['0', '1', 'f', 't'], source: 'int(f, t, 0, 1)' },
  { id: 'limit', draft: 'limit(, , )', path: '0.lower', fill: ['0', 'f', 'x'], source: 'limit(f, x, 0)' },
  { id: 'sum', draft: 'sum(, , , )', path: '0.lower', fill: ['1', '4', 'k', 'k'], source: 'sum(k, k, 1, 4)' },
  ...calls,
]

function dom(page, selector, action) {
  return page.evaluate('(' + action + ')(document.querySelector(' + JSON.stringify(selector) + '))')
}

async function position(page, selector) {
  const point = await dom(page, selector, el => {
    if (!el?.getClientRects().length) return null
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const r = el.getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  })
  assert.ok(point, 'visible control missing: ' + selector)
  return point
}

async function click(page, selector) {
  await page.clickAt(...await position(page, selector))
}

async function reveal(page, surface) {
  await page.clickLabel(surface.label)
  if (await dom(page, surface.dock + ' .keyboard-panel', el => el.hidden)) {
    await click(page, surface.dock + ' .keyboard-toggle')
  }
  await click(page, surface.dock + ' [role=tab][aria-label="Basic"]')
}

function sourceState(page, selector) {
  return dom(page, selector, el => ({
    source: el.value,
    focused: document.activeElement === el,
    path: el.closest('.mq-host').querySelector('.mq-caret')?.closest('.mq-row').dataset.path ?? null,
  }))
}

function setSource(page, selector, value = '') {
  return page.evaluate('((el, value) => {' +
    'el.value = value; el.focus(); el.setSelectionRange(el.value.length, el.value.length);' +
    'el.dispatchEvent(new Event("input", { bubbles: true }));' +
    '})(document.querySelector(' + JSON.stringify(selector) + '), ' + JSON.stringify(value) + ')')
}

function keySelector(surface, id) {
  return surface.dock + ' [data-basic-template="' + id + '"]'
}

async function expectInsert(page, surface, { id, seed = '', draft, path = '', fill, source }) {
  const unrelated = surface === graph ? [sibling, solve.input] : [graph.input]
  const unchanged = await Promise.all(unrelated.map(selector => dom(page, selector, el => el.value)))
  await setSource(page, surface.input, seed)
  await click(page, keySelector(surface, id))
  await page.waitFor(async () => (await sourceState(page, surface.input)).source === draft, 2000, id + ' draft source')
  assert.deepEqual(await sourceState(page, surface.input), { source: draft, path, focused: true }, id + ' did not focus its slot')
  for (const [i, text] of fill.entries()) {
    if (i) await page.key('Tab')
    await page.s.send('Input.insertText', { text })
  }
  assert.equal((await sourceState(page, surface.input)).source, source, id + ' serialized source')
  assert.deepEqual(await Promise.all(unrelated.map(selector => dom(page, selector, el => el.value))), unchanged, id + ' touched another editor')
}

function surfaceCoverage(surface) {
  return {
    name: 'QT-139 ' + surface.label + ' inserts every Basic key with focus and canonical source',
    async fn(page) {
      await reveal(page, surface)
      const buttons = await dom(page, surface.dock, dock => Array.from(
        dock.querySelectorAll('[data-basic-template]'),
        key => [key.dataset.basicTemplate, key.getAttribute('aria-label'), key.type, !!key.getClientRects().length],
      ))
      assert.deepEqual(buttons.map(key => key[0]), scenarios.map(entry => entry.id))
      assert.ok(buttons.every(([, label, type, visible]) => label && type === 'button' && visible))
      for (const entry of scenarios) await expectInsert(page, surface, entry)
      await setSource(page, surface.input)
      await click(page, surface.dock + ' .keyboard-toggle')
      return scenarios.length + ' real key activations, matching source, focus and caret in the actual editor'
    },
  }
}

export const basicKeyboardScenarios = [surfaceCoverage(solve), surfaceCoverage(graph)]

async function activateWithKey(page, key, code, vk, text) {
  const event = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }
  await page.s.send('Input.dispatchKeyEvent', { type: 'keyDown', text, unmodifiedText: text, ...event })
  await page.s.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
}

basicKeyboardScenarios.push({
  name: 'QT-139 native keyboard activation records one Basic insertion',
  async fn(page) {
    await reveal(page, solve)
    await setSource(page, solve.input, 'x')
    await dom(page, keySelector(solve, 'compose'), button => button.focus())
    await activateWithKey(page, 'Enter', 'Enter', 13, '\r')
    await page.waitFor(async () => (await sourceState(page, solve.input)).source === 'x f(g())', 2000, 'Enter did not insert composition')
    assert.equal((await sourceState(page, solve.input)).path, '2.body/1.body')
    await page.key('z', 2)
    assert.equal((await sourceState(page, solve.input)).source, 'x')
    await page.key('z', 10)
    assert.equal((await sourceState(page, solve.input)).source, 'x f(g())')

    await setSource(page, solve.input)
    await dom(page, keySelector(solve, 'fx'), button => button.focus())
    await activateWithKey(page, ' ', 'Space', 32, ' ')
    await page.waitFor(async () => (await sourceState(page, solve.input)).source === 'f()', 2000, 'Space did not insert f(x)')
    assert.equal((await sourceState(page, solve.input)).path, '1.body')
    await click(page, solve.dock + ' .keyboard-toggle')
    return 'native Enter and Space restore editor focus with one reversible edit'
  },
})

basicKeyboardScenarios.push({
  name: 'QT-139 Basic keys wrap and receive touch without covering the graph',
  async fn(page) {
    await page.s.send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    })
    try {
      await page.waitFor(() => page.evaluate('innerWidth === 390'), 3000, 'mobile width was not applied')
      await reveal(page, graph)
      const layout = await dom(page, graph.dock, dock => {
        const rail = document.querySelector('#rail').getBoundingClientRect()
        const keys = Array.from(dock.querySelectorAll('[data-basic-template]'), key => key.getBoundingClientRect())
        return {
          count: keys.length,
          fits: keys.every(r => r.left >= rail.left && r.right <= rail.right),
          target: keys.every(r => r.width >= 44 && r.height >= 44),
          wraps: new Set(keys.map(r => r.y)).size > 1,
        }
      })
      assert.deepEqual(layout, { count: 22, fits: true, target: true, wraps: true })
      await setSource(page, graph.input)
      const [x, y] = await position(page, keySelector(graph, 'compose'))
      await page.s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await page.s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await page.waitFor(async () => (await sourceState(page, graph.input)).source === 'f(g())', 2000, 'touch did not activate composition')
      assert.equal((await sourceState(page, graph.input)).path, '1.body/1.body')
      await click(page, graph.dock + ' .keyboard-toggle')
    } finally {
      await page.s.send('Emulation.clearDeviceMetricsOverride')
    }
    return 'all 22 targets fit the 390px rail, with real touch activation'
  },
})

basicKeyboardScenarios.push({
  name: 'QT-139 Basic controls are not active or focusable on other tabs',
  async fn(page) {
    await reveal(page, solve)
    const tab = solve.dock + ' [role=tab][aria-label="Basic"]'
    await dom(page, tab, el => el.focus())
    await page.key('ArrowRight')
    assert.equal(await dom(page, solve.dock + ' [data-keyboard-group="basic"]', group => group.hidden), true)
    assert.equal(await dom(page, keySelector(solve, 'fx'), key => key.getClientRects().length), 0)
    assert.equal(await page.evaluate("document.activeElement.getAttribute('aria-label')"), 'Lowercase Greek')
    await page.key('ArrowLeft')
    assert.equal(await dom(page, solve.dock + ' [data-keyboard-group="basic"]', group => group.hidden), false)
    await page.key('Tab')
    assert.equal(await page.evaluate('document.activeElement.dataset.basicTemplate'), '>=')
    await page.key('Escape')
    assert.equal(await dom(page, solve.dock + ' .keyboard-panel', panel => panel.hidden), true)
    return 'tab navigation skips hidden keys and reaches the visible Basic controls in order'
  },
})

basicKeyboardScenarios.push({
  name: 'QT-139 Backspace cancels empty degree and prime shells without leftover marks',
  async fn(page) {
    for (const surface of [solve, graph]) {
      await reveal(page, surface)
      for (const [id, draft] of [['degrees', '°'], ['prime', '′']]) {
        await setSource(page, surface.input)
        await click(page, keySelector(surface, id))
        await page.waitFor(async () => (await sourceState(page, surface.input)).source === draft, 2000, id + ' did not insert')
        assert.equal((await sourceState(page, surface.input)).path, '0.base')
        await page.key('Backspace')
        const result = await sourceState(page, surface.input)
        assert.equal(result.source, '', id + ' leaked a synthetic suffix')
        assert.equal(result.focused, true)
        await page.s.send('Input.insertText', { text: '7' })
        assert.equal((await sourceState(page, surface.input)).source, '7')
      }
      await click(page, surface.dock + ' .keyboard-toggle')
    }
    return 'blank suffixes cancel in both real editors and leave normal typing'
  },
})

basicKeyboardScenarios.push({
  name: 'QT-139 degree and prime preserve operators and bind complete operands',
  async fn(page) {
    for (const surface of [solve, graph]) {
      await reveal(page, surface)
      for (const [initial, id, draft, typed, continuation] of [
        ['x+', 'degrees', 'x + °', 'x + (90 * pi / 180)', '90'],
        ['y =', 'prime', 'y = ′', 'y = x′', 'x'],
      ]) {
        await setSource(page, surface.input, initial)
        await click(page, keySelector(surface, id))
        await page.waitFor(async () => (await sourceState(page, surface.input)).source === draft, 2000, initial + ' postfix draft')
        assert.deepEqual(await sourceState(page, surface.input), { source: draft, focused: true, path: '2.base' })
        await page.s.send('Input.insertText', { text: continuation })
        assert.equal((await sourceState(page, surface.input)).source, typed)
      }
      for (const [initial, id, expected] of [
        ['sin(x)', 'prime', '(sin(x))′'],
        ['cos[x]!', 'prime', '(cos[x]!)′'],
        ['x!!', 'degrees', '((x!!) * pi / 180)'],
        ['x', 'degrees', '(x * pi / 180)'],
      ]) {
        await setSource(page, surface.input, initial)
        await click(page, keySelector(surface, id))
        await page.waitFor(async () => (await sourceState(page, surface.input)).source === expected, 2000, initial + ' complete postfix')
        assert.deepEqual(await sourceState(page, surface.input), { source: expected, focused: true, path: '' })
      }
      await setSource(page, surface.input)
      await click(page, surface.dock + ' .keyboard-toggle')
    }
    return 'operators stay outside fresh bases; complete calls and postfixes keep their meaning'
  },
})

function copyFabricatedMath(page, input) {
  return dom(page, input, field => {
    const clipboardData = new DataTransfer()
    field.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }))
    return { plain: clipboardData.getData('text/plain'), latex: clipboardData.getData('text/latex') }
  })
}

basicKeyboardScenarios.push({
  name: 'QT-139 authored deg and prime stay literals and copied postfixes keep grouping',
  async fn(page) {
    for (const surface of [solve, graph]) {
      await reveal(page, surface)
      for (const word of ['deg', 'prime']) {
        for (const source of [word, 'x^' + word]) {
          await setSource(page, surface.input, source)
          const rendered = await dom(page, surface.input, input => input.closest('.mq-host').querySelector('.mq-view').textContent)
          assert.ok(rendered.includes(word), source + ' was shown as a different token')
          assert.doesNotMatch(rendered, /[°′]/)
          await page.key('a', 2)
          const copied = await copyFabricatedMath(page, surface.input)
          assert.equal(copied.plain, source)
          assert.ok(copied.latex.includes(String.fromCharCode(92) + 'mathrm{' + word + '}'))
        }
      }
      for (const [id, draft, mark, latex] of [
        ['degrees', '((x + 1) * pi / 180)', '°', 'circ'],
        ['prime', '(x + 1)′', '′', 'prime'],
      ]) {
        await setSource(page, surface.input, 'x+1')
        await page.key('a', 2)
        await click(page, keySelector(surface, id))
        assert.equal((await sourceState(page, surface.input)).source, draft)
        const delimiters = await dom(page, surface.input, input => {
          const group = input.closest('.mq-host').querySelector('.mq-postfix-group')
          return Array.from(group?.querySelectorAll(':scope > .mq-fence-paren') || [], fence =>
            fence.getBoundingClientRect().width > 0 && fence.getBoundingClientRect().height > 0)
        })
        assert.deepEqual(delimiters, [true, true], 'the compound operand shows both parentheses')
        await page.key('a', 2)
        const copied = await copyFabricatedMath(page, surface.input)
        const bs = String.fromCharCode(92)
        assert.deepEqual(copied, {
          plain: '(x+1)' + mark,
          latex: '{' + bs + 'left(x + 1' + bs + 'right)}^{' + bs + latex + '}',
        })
      }
      await setSource(page, surface.input)
      await click(page, surface.dock + ' .keyboard-toggle')
    }
    return 'literal names render unchanged; fabricated clipboard preserves grouped degree and prime operands'
  },
})

basicKeyboardScenarios.push({
  name: 'QT-139 multi-node Basic keys replace the visibly selected fraction once',
  async fn(page) {
    const startingSource = '(a+b)/(c+d) + z'
    for (const surface of [solve, graph]) {
      await reveal(page, surface)
      const unrelated = surface === graph ? [sibling, solve.input] : [graph.input]
      const unchanged = await Promise.all(unrelated.map(selector => dom(page, selector, input => input.value)))
      for (const [id, source, path] of [
        ['compose', 'f(g()) + z', '1.body/1.body'],
        ['fx', 'f() + z', '1.body'],
        ['sin', 'sin() + z', '1.body'],
        ['abs', '|| + z', '0.body'],
      ]) {
        await setSource(page, surface.input, startingSource)
        await dom(page, surface.input, input => {
          input.setSelectionRange(2, 9)
          input.dispatchEvent(new Event('select', { bubbles: true }))
        })
        assert.equal((await copyFabricatedMath(page, surface.input)).plain, '((a+b))/((c+d))')
        const selectedFractions = await dom(page, surface.input, input =>
          input.closest('.mq-host').querySelectorAll('.mq-selected .mq-frac').length)
        assert.equal(selectedFractions, 1, 'the whole fraction is visibly selected')
        await click(page, keySelector(surface, id))
        assert.deepEqual(await sourceState(page, surface.input), { source, path, focused: true })
        assert.deepEqual(await Promise.all(unrelated.map(selector => dom(page, selector, input => input.value))), unchanged)
        await page.key('z', 2)
        assert.equal((await sourceState(page, surface.input)).source, startingSource, id + ' undo is one edit')
      }
      await setSource(page, surface.input)
      await click(page, surface.dock + ' .keyboard-toggle')
    }
    return 'Compose, f(x), Sine and Abs preserve trailing +z, other rows and single undo in both editors'
  },
})
