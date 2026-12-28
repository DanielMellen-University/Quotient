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
