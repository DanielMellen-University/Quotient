// QT-143: use real keyboard-dock pointer events in the compiled app.
import assert from 'node:assert/strict'

const solve = { view: 'Solve', dock: '#solve-keyboard', input: '#solve-input' }
const graph = { view: 'Graph', dock: '#graph-keyboard', input: '#rows input.row-input' }
const binary = [
  ['in', '∈'], ['notin', '∉'], ['subset', '⊂'], ['subseteq', '⊆'],
  ['superset', '⊃'], ['superseteq', '⊇'], ['and', '∧'], ['or', '∨'],
  ['xor', '⊕'], ['implies', '⇒'], ['union', '∪'], ['intersection', '∩'],
]
const atoms = [
  ['emptyset', '∅'], ['number-set-n', 'ℕ'], ['number-set-z', 'ℤ'],
  ['number-set-q', 'ℚ'], ['number-set-r', 'ℝ'], ['number-set-c', 'ℂ'],
]

function selector(surface, id) {
  return surface.dock + ' [data-logic-key="' + id + '"]'
}

async function point(page, selector) {
  const pos = await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el || !el.getClientRects().length) return null
    el.scrollIntoView({block: 'nearest', inline: 'nearest'})
    const r = el.getBoundingClientRect()
    return {x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height}
  })()`)
  assert.ok(pos, 'visible control missing: ' + selector)
  return pos
}

async function click(page, selector) {
  const { x, y } = await point(page, selector)
  await page.clickAt(x, y)
}

async function open(page, surface) {
  await page.clickLabel(surface.view)
  const hidden = await page.evaluate(
    `document.querySelector(${JSON.stringify(surface.dock + ' .keyboard-panel')}).hidden`)
  if (hidden) await click(page, surface.dock + ' .keyboard-toggle')
  await click(page, surface.dock + ' [aria-controls$="-group-logic"]')
}

async function close(page, surface) {
  await click(page, surface.dock + ' [aria-controls$="-group-basic"]')
  await click(page, surface.dock + ' .keyboard-toggle')
}

async function setSource(page, surface, value, start = value.length, end = start) {
  await page.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(surface.input)})
    input.value = ${JSON.stringify(value)}
    input.focus()
    input.setSelectionRange(${start}, ${end}, 'forward')
    input.dispatchEvent(new Event('input', {bubbles: true}))
    input.dispatchEvent(new Event('select'))
  })()`)
}

function state(page, surface) {
  return page.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(surface.input)})
    const host = input.closest('.mq-host')
    return {source: input.value, focused: input === document.activeElement,
      caret: host.querySelector('.mq-caret')?.closest('.mq-row').dataset.path ?? null,
      accent: host.querySelector('.mq-accent')?.className ?? null,
      glyphs: [...host.querySelectorAll('.mq-tok')].map(el => el.textContent)}
  })()`)
}

function sourceFor(page, surface) {
  return page.evaluate(`document.querySelector(${JSON.stringify(surface.input)})?.value ?? null`)
}

async function everyKey(page, surface) {
  await open(page, surface)
  const original = await sourceFor(page, surface)
  const other = surface === solve ? graph : solve
  const unaffected = await sourceFor(page, other)
  const seen = []
  const apply = async (key, input, expected, start, end = start, glyph = null) => {
    await setSource(page, surface, input, start, end)
    await click(page, selector(surface, key))
    const now = await state(page, surface)
    assert.equal(now.source, expected, surface.view + ' ' + key)
    assert.equal(now.focused, true, key + ' lost editor focus')
    if (glyph) assert.ok(now.glyphs.includes(glyph), key + ' did not display ' + glyph)
    seen.push(key)
    return now
  }
  try {
    for (const [key, glyph] of binary) {
      await apply(key, 'a b', 'a ' + glyph + ' b', 1, 1, glyph)
    }
    for (const [key, glyph] of atoms) await apply(key, '', glyph, 0, 0, glyph)
    await apply('forall', 'x, x>0', '∀x, x > 0', 0, 0, '∀')
    await apply('exists', 'x, x>0', '∃x, x > 0', 0, 0, '∃')
    await apply('not', 'p', '¬p', 0, 0, '¬')
    await apply('complement', '(A)', 'complement (A)', 0, 0, '∁')
    assert.match((await apply('conjugate-bar', 'x+y', '(x + y)\u0304', 0, 3)).accent, /mq-accent-overline/)
    assert.match((await apply('vector-arrow', 'v', 'v\u20d7', 0, 1)).accent, /mq-accent-vector/)
    const mounted = await page.evaluate(`[...document.querySelectorAll(${JSON.stringify(
      surface.dock + ' [data-keyboard-group="logic"] [data-logic-key]')})]
      .map(key => [key.dataset.logicKey, key.getAttribute('aria-label')])`)
    assert.deepEqual(mounted.map(([id]) => id).sort(), seen.sort())
    assert.equal(mounted.length, 24)
    assert.equal(new Set(mounted.map(([, label]) => label)).size, 24)
    assert.ok(mounted.every(([, label]) => label))
    assert.equal(await sourceFor(page, other), unaffected, 'keys edited the other workspace')
  } finally {
    await setSource(page, surface, original)
    await close(page, surface)
  }
  return 'all 24 visible, named keys inserted through real pointer events'
}

async function accentEditing(page) {
  await open(page, solve)
  const original = await sourceFor(page, solve)
  try {
    await setSource(page, solve, 'x')
    await click(page, selector(solve, 'vector-arrow'))
    let now = await state(page, solve)
    assert.equal(now.source, 'x ()\u20d7')
    assert.equal(now.caret, '1.body')
    assert.equal(await page.evaluate("document.querySelector('#solve-input').selectionStart"), 3)
    await page.key('Backspace')
    assert.equal(await sourceFor(page, solve), 'x')
    await click(page, selector(solve, 'vector-arrow'))
    await page.key('y')
    now = await state(page, solve)
    assert.equal(now.source, 'x y\u20d7')
    assert.equal(now.caret, '1.body')
    await page.key('z', 2)
    assert.equal(await sourceFor(page, solve), 'x ()\u20d7')
    await page.key('z', 2)
    assert.equal(await sourceFor(page, solve), 'x')

    await setSource(page, solve, '1+x+y', 2, 5)
    await click(page, selector(solve, 'conjugate-bar'))
    assert.equal(await sourceFor(page, solve), '1 + (x + y)\u0304')
    await page.key('z', 2)
    assert.equal(await sourceFor(page, solve), '1+x+y')
    await page.key('z', 10)
    assert.equal(await sourceFor(page, solve), '1 + (x + y)\u0304')
  } finally {
    await setSource(page, solve, original)
    await close(page, solve)
  }
  return 'next-slot caret, blank cancellation, partial selection, undo and redo'
}

async function mobileTouch(page) {
  await page.s.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  })
  await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
  const original = await sourceFor(page, solve)
  try {
    await page.waitFor(() => page.evaluate('innerWidth === 390'), 3000, 'Logic mobile viewport')
    await open(page, solve)
    await setSource(page, solve, 'v', 0, 1)
    const key = selector(solve, 'vector-arrow')
    const { x, y, w, h } = await point(page, key)
    assert.ok(w >= 44 && h >= 44, 'accent touch target too small')
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitFor(() => sourceFor(page, solve).then(text => text === 'v\u20d7'), 3000, 'touch missed the vector key or lost its selection')
    const layout = await page.evaluate(`(() => {
      const board = document.querySelector('#solve-keyboard [data-keyboard-group="logic"]')
      const names = [...board.querySelectorAll('[data-logic-family]')].map(group =>
        document.getElementById(group.getAttribute('aria-labelledby'))?.textContent)
      return { fits: board.scrollWidth <= board.clientWidth + 1, names }
    })()`)
    assert.deepEqual(layout, { fits: true, names: [
      'Membership and inclusion', 'Quantifiers', 'Logical connectives',
      'Set operations', 'Number sets', 'Conjugate and vector accents',
    ] })
  } finally {
    await setSource(page, solve, original)
    await close(page, solve)
    await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  return '390px target reached by touch; visible named families fit the dock'
}

async function plainClipboard(page) {
  await page.clickLabel('Solve')
  const original = await sourceFor(page, solve)
  try {
    for (const [name, mark] of [
      ['x', '\u20d7'], ['x', '\u0304'], ['pi', '\u0304'], ['Γ', '\u20d7'],
    ]) {
      const source = name + ' (y + z)' + mark
      await setSource(page, solve, source)
      await page.key('a', 2)
      const plain = await page.evaluate(`(() => {
        const input = document.querySelector('#solve-input')
        const data = new DataTransfer()
        input.dispatchEvent(new ClipboardEvent('copy', {clipboardData: data, bubbles: true, cancelable: true}))
        return data.getData('text/plain')
      })()`)
      assert.equal(plain, name + ' (y+z)' + mark, 'copy fused the name to the accented group')
      await setSource(page, solve, '')
      const pasted = await page.evaluate(`(() => {
        const input = document.querySelector('#solve-input')
        const data = new DataTransfer()
        data.setData('text/plain', ${JSON.stringify(plain)})
        input.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}))
        const host = input.closest('.mq-host')
        return {
          source: input.value,
          atEnd: input.selectionStart === input.value.length && input.selectionEnd === input.value.length,
          sibling: host.querySelector('.mq-math > .mq-row > .mq-child > .mq-tok')?.textContent,
          accentBody: host.querySelector('.mq-accent-body')?.textContent,
        }
      })()`)
      assert.deepEqual(pasted, {source, atEnd: true, sibling: name === 'pi' ? 'π' : name, accentBody: 'y+z'})
    }
  } finally {
    await setSource(page, solve, original)
  }
  return 'both accent operands, constant and Greek prefixes survive in-memory plain-only copy/paste'
}

export const logicScenarios = [
  { name: 'QT-143 every Logic key edits Solve', fn: page => everyKey(page, solve) },
  { name: 'QT-143 every Logic key edits the active Graph row', fn: page => everyKey(page, graph) },
  { name: 'QT-143 accents preserve caret, partial selection, undo and redo', fn: accentEditing },
  { name: 'QT-143 mobile touch inserts vector accent without overflow', fn: mobileTouch },
  { name: 'QT-143 plain-only clipboard preserves accented juxtaposition', fn: plainClipboard },
]
