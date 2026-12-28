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

export const liveValidationScenarios = [
  { name: 'QT-149 Graph marks only the nested bad token and clears it on correction', fn: graphError },
  { name: 'QT-149 Solve underlines only the offending source token', fn: solveError },
]
