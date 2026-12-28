// QT149 scenarios run through the same production browser entry point as the
// regular smoke suite, including the real core pack when built by CI.
import assert from 'node:assert/strict'

const SOLVE = '#solve-input'
const GRAPH = '#rows .row-input'

async function write(page, label, text, nth = 0) {
  await page.clickLabel(label, nth)
  await page.key('a', 2)
  await page.s.send('Input.insertText', { text })
}

async function read(page, selector) {
  const probe = name => {
    const input = document.querySelector(name)
    const hint = document.getElementById(input.getAttribute('aria-describedby'))
    const marked = [...input.parentElement.querySelectorAll('.mq-syntax-error')]
    return {
      value: input.value, focused: document.activeElement === input,
      state: hint?.dataset.validation, message: hint?.textContent,
      invalid: input.getAttribute('aria-invalid'),
      marks: marked.map(node => ({
        glyph: node.textContent,
        slot: node.parentElement.getAttribute('data-path'),
        underline: getComputedStyle(node, '::after').borderBottomStyle,
      })),
    }
  }
  return page.evaluate('(' + probe + ')(' + JSON.stringify(selector) + ')')
}

async function settled(page, selector, expected) {
  await page.waitFor(async () => (await read(page, selector)).state === expected,
    3500, 'live validation did not reach ' + expected + ': ' + selector)
  return read(page, selector)
}

async function solveError(page) {
  await page.load()
  await write(page, 'Math input', '2 + * 3')
  const error = await settled(page, SOLVE, 'invalid')
  assert.equal(error.value, '2 + * 3')
  assert.equal(error.focused, true)
  assert.equal(error.invalid, 'true')
  assert.ok(error.message.trim())
  assert.deepEqual(error.marks, [{ glyph: '⋅', slot: '', underline: 'dotted' }])
  return 'actual syntax error marks only the unexpected operator'
}

async function graphError(page) {
  await page.load()
  await page.clickLabel('Graph')
  const neighbor = '#rows .row:nth-child(2) .row-input'
  const initial = await settled(page, neighbor, 'valid')
  await write(page, 'Math input 1', '1/(x + @)')
  const error = await settled(page, GRAPH, 'invalid')
  assert.equal(error.focused, true)
  assert.equal(error.invalid, 'true')
  assert.deepEqual(error.marks, [{ glyph: '@', slot: '0.denominator/0.body', underline: 'dotted' }])
  assert.equal((await read(page, neighbor)).value, initial.value)
  assert.deepEqual((await read(page, neighbor)).marks, [])
  await write(page, 'Math input 1', '1/(x + 2)')
  const valid = await settled(page, GRAPH, 'valid')
  assert.equal(valid.invalid, null)
  assert.deepEqual(valid.marks, [])
  return 'nested bad token only; nearby expression and focus preserved'
}

// Observe actual core calls without replacing or simulating any result in
// the production browser suite. Each probe uses a freshly loaded page.
async function observeCore(page) {
  const install = async () => {
    const { instance } = await globalThis.__quotientPacks.load('core')
    const original = instance.call.bind(instance)
    globalThis.__qt149Requests = []
    instance.call = request => {
      if (request.op === 'core.parse') globalThis.__qt149Requests.push(request.input.source)
      return original(request)
    }
  }
  await page.evaluate('(' + install + ')()')
}

async function incompleteSlots(page) {
  await page.load()
  await observeCore(page)
  for (const [view, label, selector, source] of [
    ['Solve', 'Math input', SOLVE, '2/'],
    ['Graph', 'Math input 1', GRAPH, 'x^'],
  ]) {
    await page.clickLabel(view)
    await write(page, label, source)
    const draft = await settled(page, selector, 'incomplete')
    assert.equal(draft.focused, true)
    assert.equal(draft.invalid, null)
    assert.deepEqual(draft.marks, [])
    assert.match(draft.message, /empty math slots/i)
    await page.key('2')
    assert.equal((await settled(page, selector, 'valid')).value, source + '2')
  }
  const requests = await page.evaluate('globalThis.__qt149Requests')
  assert.ok(!requests.includes('2/') && !requests.includes('x^'))
  assert.ok(requests.includes('2/2') && requests.includes('x^2'))
  return 'incomplete slots stay neutral, receive no core call, accept typing immediately'
}

async function intentLabels(page) {
  await page.load()
  for (const [source, kind] of [
    ['y = x^2', 'Equation'], ['int(x,x)', 'Integral'], ['[[1,2],[3,4]]', 'Matrix'],
  ]) {
    await write(page, 'Math input', source)
    const result = await settled(page, SOLVE, 'valid')
    assert.equal(result.message, 'Detected: ' + kind)
    assert.equal(result.invalid, null)
    assert.deepEqual(result.marks, [])
  }
  await page.clickLabel('Graph')
  await write(page, 'Math input 1', 'y = x^2')
  assert.match((await settled(page, GRAPH, 'valid')).message, /Detected: Equation/)
  return 'parser-confirmed equation, integral and matrix intent without evaluation claims'
}

async function burstAndUnicode(page) {
  await page.load()
  await observeCore(page)
  await write(page, 'Math input', 'π + * 3')
  assert.deepEqual((await settled(page, SOLVE, 'invalid')).marks,
    [{ glyph: '⋅', slot: '', underline: 'dotted' }])
  const inputBurst = () => {
    const input = document.getElementById('solve-input')
    input.value = 'z + * 4'
    input.value = 'z + * 5'
    input.value = 'z + 6'
    return {
      value: input.value,
      marked: !!input.parentElement.querySelector('.mq-syntax-error'),
      invalid: input.getAttribute('aria-invalid'),
      state: document.getElementById('solve-hint').dataset.validation,
    }
  }
  assert.deepEqual(await page.evaluate('(' + inputBurst + ')()'),
    { value: 'z + 6', marked: false, invalid: null, state: 'pending' })
  assert.equal((await settled(page, SOLVE, 'valid')).value, 'z + 6')
  const calls = await page.evaluate('globalThis.__qt149Requests')
  assert.deepEqual(calls.filter(source => source.startsWith('z')), ['z + 6'])
  return 'UTF-8 offsets mark the right glyph; one newest parser call after a write burst'
}

async function retireGraphRow(page) {
  await page.load()
  await page.clickLabel('Graph')
  await observeCore(page)
  const removeWhilePending = () => {
    const row = document.querySelector('#rows .row')
    const input = row.querySelector('input')
    input.value = 'retired + @'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    row.querySelector('button.del').click()
    return !input.isConnected
  }
  assert.equal(await page.evaluate('(' + removeWhilePending + ')()'), true)
  const survivor = await settled(page, GRAPH, 'valid')
  assert.equal(survivor.value, 'y = x^2/4 - 2')
  assert.deepEqual(survivor.marks, [])
  assert.ok(!(await page.evaluate('globalThis.__qt149Requests')).includes('retired + @'))
  return 'a removed editor cancels its queued parse without affecting the remaining row'
}

async function unclosedOpeners(page) {
  await page.load()
  const geometry = selector => {
    const view = document.querySelector(selector).parentElement
    const markers = [...view.querySelectorAll('.mq-syntax-opening')]
    return markers.map(marker => {
      const glyph = marker.getBoundingClientRect()
      const operand = marker.closest('.mq-child').getBoundingClientRect()
      return {
        fence: marker.matches('svg.mq-fence-paren'),
        visible: getComputedStyle(marker).boxShadow !== 'none',
        narrow: glyph.width > 0 && glyph.width < operand.width,
      }
    })
  }
  for (const [view, label, selector] of [['Solve', 'Math input', SOLVE], ['Graph', 'Math input 1', GRAPH]]) {
    await page.clickLabel(view)
    for (const [source, radical] of [['(x+y', false], ['sqrt(3', true], ['√(3', true]]) {
      await write(page, label, source)
      const result = await settled(page, selector, 'invalid')
      assert.equal(result.value, source)
      assert.match(result.message, /unclosed parenthesis/i)
      assert.deepEqual(result.marks, [])
      const expected = radical ? [] : [{ fence: true, visible: true, narrow: true }]
      assert.deepEqual(await page.evaluate('(' + geometry + ')(' + JSON.stringify(selector) + ')'), expected)
    }
  }
  return 'literal fence only; a source-only radical delimiter is described without a guessed underline'
}

export const liveValidationScenarios = [
  { name: 'QT-149 unclosed visible fences are precise and hidden radical openers are message-only', fn: unclosedOpeners },
  { name: 'QT-149 cancels pending Graph validation when the row is deleted', fn: retireGraphRow },
  { name: 'QT-149 debounces rapid source changes and maps Unicode byte spans', fn: burstAndUnicode },
  { name: 'QT-149 accepts and identifies equation, integral and matrix input', fn: intentLabels },
  { name: 'QT-149 incomplete slots are neutral and do not call the parser', fn: incompleteSlots },
  { name: 'QT-149 Graph marks only the nested bad token and clears it on correction', fn: graphError },
  { name: 'QT-149 Solve underlines only the offending source token', fn: solveError },
]
