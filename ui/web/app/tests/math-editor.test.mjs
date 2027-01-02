// QT-134 unit tests for the WYSIWYG math editor: typeset rendering of the
// structured document and the linear typing conversion behind it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDocument, frac, matrix, nthroot, piecewise, row, sqrt, sub, subsup, sup, token, validateDocument, paren, abs, floor, ceil, bracket, bigop, derivative, logbase } from '../math-doc.js'
import { renderMath, tokenGlyph, escapeHtml } from '../math-render.js'
import { caretForOffset, documentFromTyping, documentFromTypingAt, matrixClipboardRows, matrixSourceKeepsShape } from '../math-typing.js'
import { toLatex, toPlainText, toEngineSource, toEditorSource } from '../math-serialize.js'

const id = name => token(name, 'identifier')
const num = value => token(String(value), 'number')
const op = value => token(value, 'operator')
const html = doc => renderMath(doc)
const latex = text => toLatex(documentFromTyping(text))
const count = (text, needle) => text.split(needle).length - 1

test('renders tokens with math glyphs and escapes markup', () => {
  const out = html(createDocument([id('pi'), op('<='), op('>='), op('!='), op('*'), op('-'), id('x')]))
  for (const glyph of ['\u03c0', '\u2264', '\u2265', '\u2260', '\u22c5', '\u2212']) assert.ok(out.includes(glyph), 'missing ' + glyph)
  assert.equal(escapeHtml('<a&"'), '&lt;a&amp;&quot;')
  assert.equal(tokenGlyph(id('theta')), '\u03b8')
  assert.ok(html(createDocument([token('<', 'operator')])).includes('&lt;'))
})

test('renders fractions with numerator, bar, and denominator', () => {
  const out = html(createDocument([frac([num(1)], [id('x')])]))
  assert.ok(out.includes('class="mq-frac"'))
  assert.ok(out.indexOf('mq-num-slot') < out.indexOf('mq-bar'))
  assert.ok(out.indexOf('mq-bar') < out.indexOf('mq-den-slot'))
  assert.ok(out.includes('data-path="0.numerator"') && out.includes('data-path="0.denominator"'))
})

test('renders nested fractions', () => {
  const out = html(createDocument([frac([num(1)], [frac([num(1)], [id('x')])])]))
  assert.equal(count(out, 'class="mq-frac"'), 2)
  assert.ok(out.includes('data-path="0.denominator/0.denominator"'))
})

test('renders superscripts, subscripts, and subsups', () => {
  const supHtml = html(createDocument([sup([id('x')], [num(2)])]))
  assert.ok(supHtml.includes('mq-scripts-up') && supHtml.includes('data-path="0.upper"'))
  const subHtml = html(createDocument([sub([id('x')], [num(1)])]))
  assert.ok(subHtml.includes('mq-scripts-down') && subHtml.includes('data-path="0.lower"'))
  const both = html(createDocument([subsup([id('a')], [num(1)], [id('n')])]))
  assert.ok(both.includes('mq-scripts-both'))
  assert.ok(both.indexOf('data-slot="upper"') < both.indexOf('data-slot="lower"'))
})

test('renders square roots and nth roots with a stretched SVG radical', () => {
  const out = html(createDocument([sqrt([sup([id('x')], [num(2)])])]))
  assert.ok(out.includes('<svg class="mq-radical"'))
  assert.ok(out.includes('preserveAspectRatio="none"'))
  assert.ok(out.includes('mq-sup'))
  const nth = html(createDocument([nthroot([num(3)], [id('x')])]))
  assert.ok(nth.includes('mq-nthroot') && nth.includes('mq-index'))
  assert.ok(nth.indexOf('mq-index') < nth.indexOf('mq-radical'))
})

test('renders every delimiter kind', () => {
  const body = [id('x')]
  assert.ok(html(createDocument([paren(body)])).includes('mq-delim-paren'))
  assert.ok(html(createDocument([bracket(body)])).includes('mq-fence-bracket'))
  assert.ok(html(createDocument([abs(body)])).includes('mq-fence-bar'))
  assert.ok(html(createDocument([floor(body)])).includes('mq-fence-floor'))
  assert.ok(html(createDocument([ceil(body)])).includes('mq-fence-ceil'))
  const tall = html(createDocument([paren([frac([num(1)], [num(2)])])]))
  assert.ok(tall.includes('mq-fence-paren') && tall.includes('mq-frac'))
})

test('renders logarithms with a base', () => {
  const out = html(createDocument([logbase([num(2)], [id('x')])]))
  assert.ok(out.includes('mq-log') && out.includes('mq-log-base'))
})

test('renders matrices as a bracketed grid', () => {
  const out = html(createDocument([matrix(2, 3)]))
  assert.ok(out.includes('data-rows="2" data-cols="3"'))
  assert.equal(count(out, 'class="mq-mrow"'), 2)
  assert.equal(count(out, 'mq-cell'), 6)
  assert.equal(count(out, 'mq-fence-bracket'), 2)
})

test('matrix editing marks only the matrix owning the live caret', () => {
  const doc = createDocument([matrix(2, 3), matrix(3, 4)])
  const caret = { path: [{ index: 1, slot: 'cell:0:0' }], offset: 0 }
  assert.ok(!html(doc).includes('mq-matrix-live'))
  const active = renderMath(doc, caret)
  assert.equal(count(active, 'mq-matrix-live'), 1)
  assert.equal(count(active, '--mq-cols:4'), 1)
  assert.ok(!active.includes('--mq-cols:3'))
})

test('renders piecewise cases with conditions and otherwise', () => {
  const out = html(createDocument([piecewise([{ value: [id('x')], condition: [id('x'), op('>'), num(0)] }, { value: [num(1)], condition: null }], row([num(0)]))]))
  assert.ok(out.includes('mq-piecewise') && out.includes('mq-fence-brace'))
  assert.equal(count(out, 'class="mq-case"'), 3)
  assert.ok(out.includes('>if<') && out.includes('>otherwise<'))
})

test('renders big operators, limits, and derivatives', () => {
  const integral = html(createDocument([bigop('integral', { body: [id('x')], variable: [id('x')], lower: [num(0)], upper: [num(1)] }, ['variable', 'lower', 'upper'])]))
  assert.ok(integral.includes('mq-bigop-integral') && integral.includes('\u222b') && integral.includes('mq-diff'))
  const sum = html(createDocument([bigop('sum', { body: [id('k')], variable: [id('k')], lower: [num(1)], upper: [id('n')] }, ['variable', 'lower', 'upper'])]))
  assert.ok(sum.includes('\u2211') && sum.includes('mq-limit-upper') && sum.includes('mq-limit-lower'))
  const prod = html(createDocument([bigop('product', { body: [id('k')] })]))
  assert.ok(prod.includes('\u220f'))
  const limit = html(createDocument([bigop('limit', { body: [id('x')], variable: [id('x')], lower: [num(0)] }, ['variable', 'lower'])]))
  assert.ok(limit.includes('mq-limit-under') && limit.includes('\u2192'))
  const deriv = html(createDocument([derivative('derivative', { body: [id('y')], variable: [id('x')] }, ['variable'])]))
  assert.ok(deriv.includes('mq-deriv-frac'))
  const partial = html(createDocument([derivative('partial', { body: [id('y')] })]))
  assert.ok(partial.includes('\u2202'))
})

test('renders empty slots as dashed placeholders', () => {
  const out = html(createDocument([frac([id('x')], undefined), sqrt(undefined)]))
  assert.equal(count(out, 'class="mq-ph"'), 2)
  assert.equal(count(html(createDocument()), 'class="mq-ph"'), 1)
})

test('places the caret at the requested gap', () => {
  const doc = createDocument([id('x'), op('+'), num(1)])
  const out = renderMath(doc, { path: [], offset: 1 })
  assert.equal(count(out, 'mq-caret'), 1)
  assert.ok(out.indexOf('mq-caret') < out.indexOf('data-index="1"'))
  assert.ok(out.indexOf('mq-caret') > out.indexOf('data-index="0"'))
  const nested = renderMath(createDocument([frac([id('a')], undefined)]), { path: [{ index: 0, slot: 'denominator' }], offset: 0 })
  const den = nested.indexOf('data-path="0.denominator"')
  assert.ok(nested.indexOf('mq-caret') > den)
  assert.equal(count(renderMath(doc), 'mq-caret'), 0)
})

test('typing x^2 creates a superscript', () => {
  assert.equal(latex('x^2'), '{x}^{2}')
  assert.equal(latex('x^{n+1}'), '{x}^{n + 1}')
})

test('typing a slash wraps the preceding term into the numerator', () => {
  assert.equal(latex('1/2'), '\\frac{1}{2}')
  assert.equal(latex('1+2/3'), '1 + \\frac{2}{3}')
  assert.equal(latex('x^2/3'), '\\frac{{x}^{2}}{3}')
  assert.equal(latex('(x+1)/(x-1)'), '\\frac{\\left(x + 1\\right)}{\\left(x - 1\\right)}')
})

test('typing a slash leaves the caret in the empty denominator', () => {
  const doc = documentFromTypingAt('2/', 2)
  assert.deepEqual(doc.caret, { path: [{ index: 0, slot: 'denominator' }], offset: 0 })
  assert.equal(latex('2/'), '\\frac{2}{\\square}')
  const later = documentFromTypingAt('1/2', 3)
  assert.deepEqual(later.caret.path, [{ index: 0, slot: 'denominator' }])
})

test('typing sqrt( or \\sqrt inserts a radical, and nth roots', () => {
  assert.equal(latex('sqrt(x)'), '\\sqrt{x}')
  assert.equal(latex('sqrt('), '\\sqrt{\\square}')
  assert.equal(latex('\\sqrt{x+1}'), '\\sqrt{x + 1}')
  assert.equal(latex('\\sqrt'), '\\sqrt{\\square}')
  assert.equal(latex('nthroot(3, x)'), '\\sqrt[3]{x}')
  const doc = documentFromTypingAt('sqrt(', 5)
  assert.deepEqual(doc.caret, { path: [{ index: 0, slot: 'radicand' }], offset: 0 })
})

test('typing an underscore creates a subscript', () => {
  assert.equal(latex('x_1'), '{x}_{1}')
  assert.equal(latex('x_1^2'), '{x}_{1}^{2}')
  assert.equal(latex('a_'), '{a}_{\\square}')
})

test('typing pi, <=, >=, and != converts to symbols', () => {
  assert.equal(latex('pi'), '\\pi')
  assert.equal(latex('\\pi'), '\\pi')
  const out = html(documentFromTyping('pi r^2, a <= b, b >= c, c != d'))
  for (const glyph of ['\u03c0', '\u2264', '\u2265', '\u2260']) assert.ok(out.includes(glyph), 'missing ' + glyph)
  assert.ok(!out.includes('!='))
})

test('half typed input still produces a valid document', () => {
  for (const text of ['', 'x^', '/', '(', '((x', 'sqrt(', '[', '[[1,', '|', 'sin(', 'x_', '{', ')', '2//3', 'a +', String.fromCharCode(92), 'nthroot(', 'int(', ',']) {
    const doc = documentFromTyping(text)
    const check = validateDocument(doc)
    assert.ok(check.ok, JSON.stringify(text) + ': ' + check.errors.join('; '))
    assert.ok(!toLatex(doc).includes('eof'), JSON.stringify(text) + ' leaked eof')
  }
})

test('caret mapping stays inside the document for every offset', () => {
  for (const text of ['x^2 + 1/2', 'sqrt(x+1)', 'sin(x)', '[[1,2],[3,4]]', '2/', '']) {
    for (let o = 0; o <= text.length; o++) {
      const doc = documentFromTypingAt(text, o)
      assert.ok(validateDocument(doc).ok, text + ' at ' + o)
      const caret = caretForOffset(doc, o)
      assert.ok(Number.isInteger(caret.offset) && caret.offset >= 0)
    }
  }
})

test('typed matrices, integrals, and delimiters become structures', () => {
  assert.ok(latex('[[1, 2], [3, 4]]').includes('\\begin{bmatrix}'))
  assert.ok(latex('int(x^2, x, 0, 1)').includes('\\int'))
  assert.equal(latex('|x|'), '\\left|x\\right|')
  assert.equal(latex('[x]'), '\\left[x\\right]')
})

test('structured position ordering distinguishes parent gaps and fraction slots', async () => {
  const { comparePositions } = await import('../math-edit.js')
  const doc = documentFromTyping('1/2+3')
  const start = { path: [], offset: 0 }
  const numerator = { path: [{ index: 0, slot: 'numerator' }], offset: 1 }
  const denominator = { path: [{ index: 0, slot: 'denominator' }], offset: 0 }
  const after = { path: [], offset: 1 }
  const positions = [start, numerator, denominator, after]
  for (const [i, a] of positions.entries()) {
    for (const [j, b] of positions.entries()) {
      assert.equal(Math.sign(comparePositions(doc, a, b)), Math.sign(i - j))
    }
  }
})

test('Tab order visits nested empty slots without trapping focus at either end', async () => {
  const { movePlaceholder, placeholderPositions } = await import('../math-edit.js')
  const doc = documentFromTyping('sqrt()+x^')
  doc.caret = { path: [], offset: 0 }
  const positions = placeholderPositions(doc)
  assert.deepEqual(positions.map(p => p.path.at(-1).slot), ['radicand', 'upper'])
  assert.equal(movePlaceholder(doc, -1), false)
  assert.equal(movePlaceholder(doc, 1), true)
  assert.deepEqual(doc.caret, positions[0])
  assert.equal(movePlaceholder(doc, 1), true)
  assert.deepEqual(doc.caret, positions[1])
  assert.equal(movePlaceholder(doc, 1), false)
  assert.equal(movePlaceholder(doc, -1), true)
  assert.deepEqual(doc.caret, positions[0])
  assert.deepEqual(placeholderPositions(documentFromTyping('')), [])
})

test('Shift arrows extend and retract across structure boundaries without losing the anchor', async () => {
  const { moveArrow } = await import('../math-edit.js')
  const doc = documentFromTyping('1/2+3')
  doc.caret = { path: [], offset: 0 }
  assert.equal(moveArrow(doc, 'ArrowRight', true), true)
  assert.deepEqual(doc.anchor, { path: [], offset: 0 })
  assert.deepEqual(doc.caret, { path: [{ index: 0, slot: 'numerator' }], offset: 0 })
  moveArrow(doc, 'ArrowRight', true)
  assert.equal(doc.caret.offset, 1)
  moveArrow(doc, 'ArrowLeft', true)
  moveArrow(doc, 'ArrowLeft', true)
  assert.equal(doc.anchor, null)
  assert.deepEqual(doc.caret, { path: [], offset: 0 })
})

test('vertical arrows enter adjacent fractions and scripts and exit at the outer edge', async () => {
  const { moveArrow } = await import('../math-edit.js')
  const doc = documentFromTyping('1/2+x^3')
  doc.caret = { path: [], offset: 1 }
  moveArrow(doc, 'ArrowDown')
  assert.equal(doc.caret.path[0].slot, 'denominator')
  moveArrow(doc, 'ArrowUp')
  assert.equal(doc.caret.path[0].slot, 'numerator')
  moveArrow(doc, 'ArrowUp')
  assert.deepEqual(doc.caret, { path: [], offset: 0 })
  doc.caret = { path: [], offset: 3 }
  moveArrow(doc, 'ArrowUp')
  assert.equal(doc.caret.path[0].slot, 'upper')
  moveArrow(doc, 'ArrowDown')
  assert.equal(doc.caret.path[0].slot, 'base')
  moveArrow(doc, 'ArrowDown')
  assert.deepEqual(doc.caret, { path: [], offset: 3 })
})

test('selection crossing sibling slots yields a complete subexpression for copying', async () => {
  const { selectedExpression, selectionEnvelope, setSelection } = await import('../math-edit.js')
  const doc = documentFromTyping('(x+1)/(x-1)+z')
  const den = { path: [{ index: 0, slot: 'denominator' }], offset: 1 }
  const num = { path: [{ index: 0, slot: 'numerator' }], offset: 0 }
  setSelection(doc, den, num)
  assert.deepEqual(selectionEnvelope(doc), { path: [], from: 0, to: 1 })
  assert.equal(selectedExpression(doc).children[0].type, 'frac')
  assert.notEqual(selectedExpression(doc).children[0], doc.root.children[0])
  assert.deepEqual(doc.anchor, den)
})

test('native offsets bridge the visible slots without using synthetic root spans', async () => {
  const { offsetForPosition } = await import('../math-typing.js')
  const text = ' 42/5 '
  const doc = documentFromTyping(text)
  assert.equal(offsetForPosition(doc, { path: [{ index: 0, slot: 'numerator' }], offset: 1 }, text.length), 3)
  assert.equal(offsetForPosition(doc, { path: [{ index: 0, slot: 'denominator' }], offset: 0 }, text.length), 4)
  assert.equal(offsetForPosition(doc, { path: [{ index: 0, slot: 'denominator' }], offset: 1 }, text.length), 5)
  assert.equal(offsetForPosition(documentFromTyping('2/'), { path: [{ index: 0, slot: 'denominator' }], offset: 0 }, 2), 2)
  assert.equal(offsetForPosition(documentFromTyping(''), { path: [], offset: 0 }, 0), 0)
})

test('native full-field selection includes an entire fraction in either direction', async () => {
  const { documentFromInputSelection } = await import('../math-typing.js')
  const { selectedExpression } = await import('../math-edit.js')
  for (const direction of ['forward', 'backward']) {
    const doc = documentFromInputSelection('2/3', 0, 3, direction)
    assert.deepEqual(doc.anchor.path, [])
    assert.deepEqual(doc.caret.path, [])
    assert.equal(selectedExpression(doc).children[0].type, 'frac')
  }
})

test('selection paint highlights a whole fraction without styling its descendants independently', async () => {
  const { selectionEnvelope, setSelection } = await import('../math-edit.js')
  const doc = documentFromTyping('1/2+x')
  setSelection(doc, { path: [], offset: 0 }, { path: [], offset: 1 })
  const result = renderMath(doc, doc.caret, selectionEnvelope(doc))
  assert.equal(count(result, 'mq-selected'), 1)
  assert.match(result, /mq-selected" style="[^"]+" data-index="0"><span class="mq-frac"/)
  assert.equal(count(result, 'mq-caret'), 1)
})

test('Backspace unwraps an empty denominator or script without losing the base', async () => {
  const { backspaceExpression } = await import('../math-edit.js')
  for (const [input, expected] of [['2/', '2'], ['x^', 'x'], ['n_', 'n']]) {
    const doc = documentFromTypingAt(input, input.length)
    backspaceExpression(doc)
    assert.equal(doc.root.children[0].value, expected)
    assert.deepEqual(doc.caret, { path: [], offset: 1 })
    assert.equal(validateDocument(doc).ok, true)
  }
  const doc = documentFromTypingAt('sqrt(x)', 5)
  backspaceExpression(doc)
  assert.equal(doc.root.children[0].value, 'x')
  assert.deepEqual(doc.caret, { path: [], offset: 0 })
})

test('deleting a selection across slots removes exactly the highlighted expression', async () => {
  const { deleteExpressionSelection, setSelection } = await import('../math-edit.js')
  const doc = documentFromTyping('1/2+x')
  setSelection(doc, { path: [{ index: 0, slot: 'numerator' }], offset: 0 },
    { path: [{ index: 0, slot: 'denominator' }], offset: 1 })
  assert.equal(deleteExpressionSelection(doc), true)
  assert.deepEqual(doc.root.children.map(n => n.value), ['+', 'x'])
  assert.deepEqual(doc.caret, { path: [], offset: 0 })
})

test('slash wraps the preceding term and focuses the denominator', async () => {
  const { insertNotation, setCaret } = await import('../math-edit.js')
  const doc = documentFromTyping('a+2*x')
  setCaret(doc, [], doc.root.children.length)
  assert.equal(insertNotation(doc, '/'), true)
  const node = doc.root.children[2]
  assert.equal(node.type, 'frac')
  assert.deepEqual(node.numerator.children.map(n => n.value), ['2', '*', 'x'])
  assert.deepEqual(doc.caret, { path: [{ index: 2, slot: 'denominator' }], offset: 0 })
})

test('selected base becomes an exponent base and a second script preserves the first', async () => {
  const { insertNotation, setSelection, setCaret } = await import('../math-edit.js')
  const doc = documentFromTyping('a+b')
  setSelection(doc, { path: [], offset: 0 }, { path: [], offset: 3 })
  insertNotation(doc, '^')
  assert.equal(doc.root.children[0].type, 'sup')
  assert.equal(doc.root.children[0].base.children.length, 3)
  assert.equal(doc.caret.path.at(-1).slot, 'upper')
  setCaret(doc, [], 1)
  insertNotation(doc, '_')
  assert.equal(doc.root.children[0].type, 'subsup')
  assert.equal(doc.caret.path.at(-1).slot, 'lower')
  assert.equal(validateDocument(doc).ok, true)
})

test('edited tree mirrors unambiguous engine source without placeholder tokens', async () => {
  const { toEditorSource } = await import('../math-serialize.js')
  assert.equal(toEditorSource(createDocument([frac([num(2)])])), '2/')
  assert.equal(toEditorSource(createDocument([sub([id('x')], [num(1)])])), 'x_1')
  assert.equal(toEditorSource(createDocument([sup([id('x')])])), 'x^')
  assert.equal(toEditorSource(createDocument([frac([id('x'), op('+'), num(1)], [frac([num(2)], [id('a')])])])), '(x + 1)/(2/a)')
  assert.equal(toEditorSource(createDocument()), '')
})

test('typed-layout hit testing prefers the targeted fraction slot', async () => {
  const { gapAtPoint } = await import('../math-render.js')
  const makeRect = (left, top, right, bottom) => () => ({ left, right, top, bottom })
  const makeChild = (left, right) => ({ classList: { contains: () => true }, getBoundingClientRect: makeRect(left, 0, right, 45) })
  const root = { dataset: { path: '' }, children: [makeChild(10, 30), makeChild(30, 50)], getBoundingClientRect: makeRect(10, 0, 50, 45) }
  const denominator = { dataset: { path: '0.denominator' }, children: [makeChild(13, 25)], getBoundingClientRect: makeRect(12, 26, 26, 44) }
  const view = { querySelectorAll: () => [root, denominator] }
  assert.deepEqual(gapAtPoint(view, 15, 34), { path: [{ index: 0, slot: 'denominator' }], offset: 0 })
  assert.deepEqual(gapAtPoint(view, 23, 34), { path: [{ index: 0, slot: 'denominator' }], offset: 1 })
  assert.deepEqual(gapAtPoint(view, 46, 34), { path: [], offset: 2 })
})

test('undo snapshots preserve exact value, slot and selection independent of mutation', async () => {
  const { EditorHistory, setSelection, insertNotation } = await import('../math-edit.js')
  const doc = documentFromTyping('x+y')
  setSelection(doc, { path: [], offset: 0 }, { path: [], offset: 3 })
  const history = new EditorHistory(2)
  history.record({ value: 'x + y', doc })
  insertNotation(doc, '/')
  const past = history.undo({ value: '(x+y)/', doc })
  assert.equal(past.value, 'x + y')
  assert.equal(past.doc.root.children.length, 3)
  assert.deepEqual(past.doc.anchor, { path: [], offset: 0 })
  const next = history.redo(past)
  assert.equal(next.doc.caret.path[0].slot, 'denominator')
  assert.equal(next.value, '(x+y)/')
  history.record(next)
  assert.equal(history.redo(next), null)
  history.reset()
  assert.equal(history.undo(next), null)
})

test('the editor history bounds old snapshots and drops redo after a new edit', async () => {
  const { EditorHistory } = await import('../math-edit.js')
  const history = new EditorHistory(2)
  const state = value => ({ value, doc: documentFromTyping(value) })
  for (const value of ['1', '2', '3']) history.record(state(value))
  assert.equal(history.undo(state('4')).value, '3')
  assert.equal(history.undo(state('3')).value, '2')
  assert.equal(history.undo(state('2')), null)
  history.record(state('2'))
  assert.equal(history.redo(state('5')), null)
})

test('structured clipboard round trips nested slots and strips arbitrary fields', async () => {
  const { expressionClipboard, expressionFromClipboardJson } = await import('../math-serialize.js')
  const doc = createDocument([frac([num(2)], [sqrt([id('x')])])])
  const data = expressionClipboard(doc.root)
  assert.equal(data.plain, '2/(sqrt(x))')
  assert.equal(data.latex, '\\frac{2}{\\sqrt{x}}')
  const payload = JSON.parse(data.structure)
  payload.root.children[0].url = 'not a math field'
  assert.deepEqual(expressionFromClipboardJson(JSON.stringify(payload)), doc.root)
})

test('structured clipboard rejects unknown versions and oversized or malformed math', async () => {
  const { expressionFromClipboardJson, MATH_CLIPBOARD_LIMIT } = await import('../math-serialize.js')
  const encode = node => JSON.stringify({ version: 1, root: { type: 'row', children: [node] } })
  assert.equal(expressionFromClipboardJson('x'.repeat(MATH_CLIPBOARD_LIMIT + 1)), null)
  assert.equal(expressionFromClipboardJson('{"version":2}'), null)
  assert.equal(expressionFromClipboardJson(encode({ type: 'matrix', rows: 1e8, cols: 1, cells: [] })), null)
  assert.equal(expressionFromClipboardJson(encode({ type: 'piecewise', branches: [null] })), null)
  assert.equal(expressionFromClipboardJson(encode({ type: 'token', kind: 'html', value: '<b>' })), null)
  assert.equal(expressionFromClipboardJson(encode({ type: 'surprise' })), null)
})

test('LaTeX clipboard parses nested fractions, roots, Greek, scripts, and fences', async () => {
  const { documentFromClipboardLatex } = await import('../math-typing.js')
  const doc = documentFromClipboardLatex('$\\frac{{x}_{1}^{2}+\\pi}{\\sqrt[3]{\\left(y+1\\right)}}$')
  assert.equal(doc.root.children[0].type, 'frac')
  const f = doc.root.children[0]
  assert.equal(f.numerator.children[0].type, 'subsup')
  assert.equal(f.numerator.children[2].value, 'pi')
  assert.equal(f.denominator.children[0].type, 'nthroot')
  assert.equal(f.denominator.children[0].radicand.children[0].type, 'paren')
  assert.equal(validateDocument(doc).ok, true)
})

test('unsupported or malformed clipboard LaTeX falls back instead of being partially applied', async () => {
  const { documentFromClipboardLatex } = await import('../math-typing.js')
  assert.equal(documentFromClipboardLatex('\\frac{1}'), null)
  assert.equal(documentFromClipboardLatex('\\unfamiliar{a}'), null)
  assert.equal(documentFromClipboardLatex('\\left(x\\right]'), null)
  assert.equal(documentFromClipboardLatex('{'.repeat(26) + 'x' + '}'.repeat(26)), null)
})

test('inserting within a structured slot keeps typed digits in one token', async () => {
  const { insertTypedExpression, setCaret } = await import('../math-edit.js')
  const { toEditorSource } = await import('../math-serialize.js')
  const doc = documentFromTyping('2/3')
  setCaret(doc, [{ index: 0, slot: 'denominator' }], 1)
  assert.equal(insertTypedExpression(doc, documentFromTyping('4').root, true), true)
  assert.equal(toEditorSource(doc), '2/34')
  assert.equal(doc.caret.offset, 1)
  assert.equal(validateDocument(doc).ok, true)
})

test('pasted subexpressions keep tree boundaries and cross-slot selection is replaced as shown', async () => {
  const { replaceExpression, setSelection } = await import('../math-edit.js')
  const doc = documentFromTyping('1/2+x')
  setSelection(doc, { path: [{ index: 0, slot: 'numerator' }], offset: 0 },
    { path: [{ index: 0, slot: 'denominator' }], offset: 1 })
  assert.equal(replaceExpression(doc, documentFromTyping('sqrt(y)').root), true)
  assert.deepEqual(doc.root.children.map(n => n.type), ['sqrt', 'token', 'token'])
  assert.equal(doc.anchor, null)
  assert.equal(validateDocument(doc).ok, true)
})

test('clipboard format preference is structure, then LaTeX, then linear math', async () => {
  const { documentFromMathClipboard } = await import('../math-typing.js')
  const { expressionClipboard } = await import('../math-serialize.js')
  const source = createDocument([frac([num(1)], [id('v')])])
  const data = expressionClipboard(source.root)
  assert.deepEqual(documentFromMathClipboard({ structure: data.structure, latex: '\\sqrt{2}', plain: 'x' }).root, source.root)
  assert.equal(documentFromMathClipboard({ structure: 'malformed', latex: '\\sqrt{2}', plain: 'x' }).root.children[0].type, 'sqrt')
  assert.equal(documentFromMathClipboard({ latex: '\\unsupported{a}', plain: 'x^2' }).root.children[0].type, 'sup')
  assert.equal(documentFromMathClipboard({ plain: '\\frac{2}{3}' }).root.children[0].type, 'frac')
  assert.equal(documentFromMathClipboard({ plain: '  ' }), null)
})

test('Shift-arrow within one row snapshots the gap before in-place movement', async () => {
  const { moveArrow, selectionEnvelope } = await import('../math-edit.js')
  const doc = documentFromTypingAt('1/2', 2)
  moveArrow(doc, 'ArrowRight', true)
  assert.deepEqual(selectionEnvelope(doc), { path: [{ index: 0, slot: 'denominator' }], from: 0, to: 1 })
  moveArrow(doc, 'ArrowLeft', true)
  assert.equal(doc.anchor, null)
})

test('Backspace in a populated slot removes a single digit before removing a structure', async () => {
  const { backspaceExpression, setCaret } = await import('../math-edit.js')
  const { toEditorSource } = await import('../math-serialize.js')
  const doc = documentFromTyping('2/34')
  setCaret(doc, [{ index: 0, slot: 'denominator' }], 1)
  backspaceExpression(doc)
  assert.equal(toEditorSource(doc), '2/3')
  backspaceExpression(doc)
  assert.equal(toEditorSource(doc), '2/')
  backspaceExpression(doc)
  assert.equal(toEditorSource(doc), '2')
  assert.equal(validateDocument(doc).ok, true)
})

test('nested keypad delimiters enter and leave the correct wrapper without leaving literal closers', async () => {
  const { insertExpressionDelimiter, insertTypedExpression, setCaret } = await import('../math-edit.js')
  const { toEditorSource } = await import('../math-serialize.js')
  for (const [start, slot, prefix, body, expected] of [
    ['2/', 'denominator', 'sqrt', '9', '2/sqrt(9)'],
    ['2/', 'denominator', '', '3+4', '2/(3 + 4)'],
    ['x^', 'upper', 'sqrt', '9', 'x^sqrt(9)'],
  ]) {
    const doc = documentFromTyping(start)
    setCaret(doc, [{ index: 0, slot }], 0)
    if (prefix) insertTypedExpression(doc, documentFromTyping(prefix).root)
    assert.equal(insertExpressionDelimiter(doc, '('), true)
    assert.equal(doc.caret.path.at(-1).slot, prefix ? 'radicand' : 'body')
    insertTypedExpression(doc, documentFromTyping(body).root)
    assert.equal(insertExpressionDelimiter(doc, ')'), true)
    assert.equal(doc.caret.path.at(-1).slot, slot)
    assert.equal(toEditorSource(doc), expected)
    assert.equal(validateDocument(doc).ok, true)
  }
})

test('incremental words classify full function and constant tokens like linear typing', async () => {
  const { insertTypedExpression, setCaret } = await import('../math-edit.js')
  const { toEditorSource } = await import('../math-serialize.js')
  for (const [word, expectedKind] of [['sin', 'identifier'], ['ceil', 'identifier'], ['exp', 'identifier'], ['pi', 'symbol'], ['e', 'symbol'], ['i', 'symbol']]) {
    const doc = documentFromTyping('2/')
    setCaret(doc, [{ index: 0, slot: 'denominator' }], 0)
    for (const ch of word) insertTypedExpression(doc, documentFromTyping(ch).root, true)
    assert.deepEqual(doc.root.children[0].denominator.children.map(({ type, kind, value }) => ({ type, kind, value })), [{ type: 'token', kind: expectedKind, value: word }])
    assert.equal(toEditorSource(doc), '2/' + word)
  }
})

test('incremental composite relations become one baseline operator token', async () => {
  const { insertTypedExpression, setCaret } = await import('../math-edit.js')
  const { toEditorSource } = await import('../math-serialize.js')
  for (const relation of ['<=', '>=', '!=']) {
    const doc = documentFromTyping('x^(x)')
    setCaret(doc, [{ index: 0, slot: 'upper' }, { index: 0, slot: 'body' }], 1)
    for (const ch of relation + '2') insertTypedExpression(doc, documentFromTyping(ch).root, true)
    const parts = doc.root.children[0].upper.children[0].body.children
    assert.deepEqual(parts.map(node => node.value), ['x', relation, '2'])
    assert.equal(parts[1].kind, 'operator')
    assert.equal(toEditorSource(doc), 'x^(x ' + relation + ' 2)')
  }
})


test('QT141 renders all inverse trigonometric arc names upright', () => {
  for (const name of ['arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc']) {
    const out = html(documentFromTyping(name + '(x)'))
    assert.match(out, new RegExp('class="mq-tok mq-fn"[^>]*>' + name + '</span>'))
  }
})


test('QT141 renders inverse hyperbolic names as operators without rewriting them', () => {
  for (const name of ['arcsinh', 'arccosh', 'arctanh', 'arccoth', 'arcsech', 'arccsch']) {
    const out = html(documentFromTyping(name + '(x)'))
    assert.match(out, new RegExp('class="mq-tok mq-fn"[^>]*>' + name + '</span>'))
  }
  assert.match(html(documentFromTyping('arcsinhx')), /class="mq-tok mq-id"[^>]*>arcsinhx<\/span>/)
})


test('the editor module imports without requiring a global browser input constructor', async () => {
  const { mathEditorFor } = await import('../math-editor.js')
  assert.equal(mathEditorFor(null), null)
})

test('literal braces show around piecewise expressions, sets, and restrictions', () => {
  const cases = [
    ['{1 if x > 0; 0 otherwise}', '{', '}'],
    ['{x < 0: -1, 1}', '{', '}'],
    ['{1, 2, 3}', '{', '}'],
    ['{}', '{', '}'],
    ['x^2 {x > 0}', '{', '}'],
  ]
  for (const [input] of cases) {
    const doc = documentFromTyping(input)
    const values = doc.root.children.filter(n => n.type === 'token').map(n => n.value)
    assert.equal(values.filter(v => v === '{').length, 1, input)
    assert.equal(values.filter(v => v === '}').length, 1, input)
    const plain = toPlainText(doc)
    assert.ok(plain.indexOf('{') < plain.lastIndexOf('}'), input + ': ' + plain)
    assert.ok(html(doc).includes('{') && html(doc).includes('}'), input)
    const engine = toEngineSource(doc)
    assert.ok(engine.ok, input + ': ' + JSON.stringify(engine))
    assert.ok(engine.source.includes('{') && engine.source.includes('}'), input + ': ' + engine.source)
  }
  const partial = documentFromTyping('{1, 2')
  assert.equal(partial.root.children[0].value, '{')
  const nested = documentFromTyping('{{1, 2}, {3, 4}}')
  assert.equal(nested.root.children.filter(n => n.value === '{').length, 3)
  assert.equal(nested.root.children.filter(n => n.value === '}').length, 3)
})

test('grouping braces remain hidden in scripts, radicals, and grouped expressions', () => {
  assert.equal(latex('x^{n+1}'), '{x}^{n + 1}')
  assert.equal(latex('x_{12}'), '{x}_{12}')
  assert.equal(latex('\\sqrt{x+1}'), '\\sqrt{x + 1}')
  assert.equal(toPlainText(documentFromTyping('{x+1}')), toPlainText(documentFromTyping('x+1')))
  assert.equal(documentFromTyping('2{x+1}').root.children.some(n => n.value === '{' || n.value === '}'), false)
  assert.equal(documentFromTyping('{f(1, 2)}').root.children.some(n => n.value === '{'), false)
  const nested = documentFromTyping('x^{y_{2}}')
  assert.equal(nested.root.children[0].type, 'sup')
  assert.equal(nested.root.children[0].upper.children[0].type, 'sub')
})

import { createCoreSyntaxCheck, createGraphSyntaxCheck } from '../math-editor.js'

test('live syntax uses shipped core.parse v2 with the exact untrimmed source', () => {
  const requests = []
  const check = createCoreSyntaxCheck({
    call(request) {
      requests.push(request)
      return { v: 2, ok: true, result: { kind: 'expression' } }
    },
  })
  assert.deepEqual(check('  π + 1  '), { kind: 'valid', matrix: false })
  assert.deepEqual(requests, [{ v: 2, op: 'core.parse', input: { source: '  π + 1  ' }, options: { steps: false } }])
})

test('live syntax distinguishes typed matrix results and neutral pack absence', () => {
  assert.deepEqual(createCoreSyntaxCheck({ call: () => ({ v: 2, ok: true, result: { kind: 'matrix' } }) })('[[1]]'),
    { kind: 'valid', matrix: true })
  for (const pack of [null, { call() { throw Error('Unavailable') } },
    { call: () => ({ ok: true, result: { kind: 'expression' } }) },
    { call: () => ({ v: 2, ok: true, result: { kind: 'text' } }) }]) {
    assert.deepEqual(createCoreSyntaxCheck(pack)('x'), { kind: 'unavailable' })
  }
})

test('Graph confirms a complete pair only through its own analyzer, preserving exact source', () => {
  const core = createCoreSyntaxCheck({ call({ input: { source } }) {
    const start = new TextEncoder().encode(source.slice(0, source.indexOf(','))).length
    return { v: 2, ok: false, error: {
      code: 'PARSE_ERROR', kind: 'UnexpectedToken', message: 'Expected closing parenthesis',
      span: { start, end: start + 1 },
    } }
  } })
  for (const [source, kind] of [[' (π, 3) ', 'point'], ['(cos(t), sin(t)){t > 0}', 'parametric']]) {
    const seen = []
    const check = createGraphSyntaxCheck(core, input => {
      seen.push(input)
      return { state: 'valid', kind }
    })
    const parsed = check(source)
    assert.deepEqual(seen, [source])
    assert.deepEqual(parsed, { kind: 'valid', graphPair: true })
    assert.equal(detectSyntaxIntent(documentFromTyping(source), parsed), null)
    assert.equal(core(source).kind, 'invalid')
  }
})

test('Graph preserves core diagnostics unless the analyzer verifies the whole coordinate pair', () => {
  const source = '(2,,3)'
  const result = { kind: 'invalid', parserKind: 'UnexpectedToken', range: { start: 2, end: 3 }, message: 'Check the expression.' }
  for (const analyzer of [
    () => ({ state: 'invalid', kind: 'error' }),
    () => ({ state: 'invalid', kind: 'point' }),
    () => ({ state: 'valid', kind: 'explicit' }),
    () => null,
    () => { throw new Error('Graph analyzer unavailable') },
  ]) {
    assert.equal(createGraphSyntaxCheck(() => result, analyzer)(source), result)
  }
  for (const [input, diagnostic] of [
    [source, { kind: 'unavailable' }],
    [source, { kind: 'valid', matrix: true }],
    [source, { ...result, range: { start: 4, end: 5 } }],
    [source, { ...result, range: null }],
    [source, { ...result, parserKind: 'MismatchedDelimiter' }],
    ['f(2,3)', { ...result, range: { start: 3, end: 4 } }],
  ]) {
    const check = createGraphSyntaxCheck(() => diagnostic, () => assert.fail('non-pair diagnosis called Graph analyzer'))
    assert.equal(check(input), diagnostic)
  }
})

import { syntaxCharacterRange } from '../math-editor.js'

test('syntax spans map leading whitespace and Unicode scalars exactly to editor offsets', () => {
  const text = ' π😀*'
  assert.deepEqual(syntaxCharacterRange(text, { start: 1, end: 3 }), { start: 1, end: 2 })
  assert.deepEqual(syntaxCharacterRange(text, { start: 3, end: 7 }), { start: 2, end: 4 })
  assert.deepEqual(syntaxCharacterRange(text, { start: 7, end: 8 }), { start: 4, end: 5 })
  assert.deepEqual(syntaxCharacterRange(text, { start: 8, end: 8 }), { start: 5, end: 5 })
  for (const span of [undefined, { start: 2, end: 3 }, { start: 3, end: 6 }, { start: 8, end: 9 },
    { start: -1, end: 0 }, { start: 4, end: 3 }, { start: 0.5, end: 1 }]) {
    assert.equal(syntaxCharacterRange(text, span), null)
  }
})

test('live syntax reports v2 syntax diagnostics but not parser capacities or stale protocol', () => {
  const bad = { code: 'PARSE_ERROR', kind: 'UnexpectedToken', message: 'Expected an expression.', span: { start: 5, end: 6 } }
  const result = (error, v = 2) => createCoreSyntaxCheck({ call: () => ({ v, ok: false, error }) })(' π +*')
  assert.deepEqual(result(bad), {
    kind: 'invalid', message: bad.message, range: { start: 4, end: 5 }, parserKind: 'UnexpectedToken',
  })
  for (const kind of ['InputLimit', 'TokenLimit', 'DepthLimit', 'NumberLimit']) {
    assert.deepEqual(result({ ...bad, kind }), { kind: 'unavailable', message: 'This input exceeds the live parser limits.' })
  }
  assert.deepEqual(result(bad, 1), { kind: 'unavailable' })
  assert.deepEqual(result({ ...bad, code: 'OUTPUT_LIMIT' }), { kind: 'unavailable' })
  assert.equal(result({ ...bad, span: { start: 2, end: 3 } }).range, null)
})

test('live syntax guards source byte limits and escaped envelope size before calling core', () => {
  const calls = []
  const check = createCoreSyntaxCheck({ call(req) {
    calls.push(req.input.source)
    return { v: 2, ok: true, result: { kind: 'expression' } }
  } })
  assert.equal(check('π'.repeat(4096)).kind, 'valid')
  assert.equal(check('π'.repeat(4097)).kind, 'unavailable')
  assert.equal(check('\u0001'.repeat(6000)).kind, 'unavailable')
  assert.equal(check('x'.repeat(8193)).kind, 'unavailable')
  assert.deepEqual(calls, ['π'.repeat(4096)])
})

import { createSyntaxQueue, SYNTAX_CHECK_DELAY } from '../math-editor.js'

function manualSyntaxClock() {
  const jobs = new Map()
  let id = 0
  return {
    schedule(job, delay) { assert.equal(delay, SYNTAX_CHECK_DELAY); jobs.set(++id, job); return id },
    cancel(key) { jobs.delete(key) },
    flush() { for (const [key, job] of jobs) { jobs.delete(key); job() } },
    size() { return jobs.size },
  }
}

test('each editor debounces bursts, publishes neutral local state, and cancels retired timers', () => {
  const clock = manualSyntaxClock()
  const calls = []
  const states = []
  const queue = createSyntaxQueue(source => { calls.push(source); return { kind: 'valid' } }, value => states.push(value), clock)
  queue.update('x')
  queue.update('x+')
  queue.update('x+1')
  queue.update('x+1')
  assert.equal(clock.size(), 1)
  assert.deepEqual(calls, [])
  clock.flush()
  assert.deepEqual(calls, ['x+1'])
  assert.deepEqual(states.at(-1), { source: 'x+1', kind: 'valid' })
  queue.update('x^', { kind: 'incomplete' })
  assert.deepEqual(states.at(-1), { source: 'x^', kind: 'incomplete' })
  queue.update('retired')
  queue.reset()
  clock.flush()
  assert.deepEqual(calls, ['x+1'])
})

test('late results cannot paint an earlier request or an editor that was retired', async () => {
  const clock = manualSyntaxClock()
  const results = []
  const states = []
  const queue = createSyntaxQueue(() => new Promise((resolve, reject) => results.push({ resolve, reject })),
    value => states.push(value), clock)
  queue.update('first')
  clock.flush()
  queue.update('second')
  clock.flush()
  results[0].resolve({ kind: 'invalid' })
  results[1].reject(Error('No pack'))
  await Promise.resolve()
  assert.deepEqual(states.map(result => [result.source, result.kind]), [
    ['first', 'pending'], ['second', 'pending'], ['second', 'unavailable'],
  ])
  queue.update('retired')
  clock.flush()
  queue.reset()
  results[2].resolve({ kind: 'valid' })
  await Promise.resolve()
  assert.deepEqual(states.at(-1), { kind: 'pending', source: 'retired' })
})

import { detectSyntaxIntent } from '../math-editor.js'

test('intent comes from successful syntax and distinguishes outer equations, integrals and matrices', () => {
  const intent = text => detectSyntaxIntent(documentFromTyping(text), { kind: 'valid' })
  assert.equal(intent('((y=x^2))'), 'Equation')
  assert.equal(intent('int(x,x)+2'), 'Integral')
  assert.equal(intent('f(y=x)'), 'Expression')
  assert.equal(intent('x<3'), 'Expression')
  const matrixDoc = documentFromTyping('[[1,2],[3,4]]')
  assert.equal(detectSyntaxIntent(matrixDoc, { kind: 'valid', matrix: true }), 'Matrix')
  assert.equal(detectSyntaxIntent(matrixDoc, { kind: 'invalid', matrix: true }), null)
})

import { localSyntaxState } from '../math-editor.js'

test('real empty slots are neutral but the typing parser’s artificial ragged padding is not', () => {
  const state = source => localSyntaxState(source, documentFromTyping(source))?.kind ?? null
  assert.equal(state('  '), 'empty')
  assert.equal(state('2/'), 'incomplete')
  assert.equal(state('x^(1/)'), 'incomplete')
  assert.equal(state('[[1,],[2,3]]'), 'incomplete')
  assert.equal(state('[[1],[2,3]]'), null)
  assert.equal(state('([[1],[2,3]])'), null)
  assert.equal(state('[[1,2],[3,4]]'), null)
  const blank = createDocument([matrix(2, 2)])
  assert.equal(localSyntaxState(toPlainText(blank), blank)?.kind, 'incomplete')
  assert.equal(state('π'.repeat(4097)), 'unavailable')
})

test('unknown astral input stays one glyph with one complete source span', () => {
  const [left, operator, glyph] = documentFromTyping('x+😀').root.children
  assert.equal(left.value, 'x')
  assert.equal(glyph.value, '😀')
  assert.equal(operator.value, '+')
  assert.deepEqual([glyph.start, glyph.end], [2, 4])
})

test('unmatched closing delimiters and trailing symbols retain exact source spans', () => {
  const bracket = documentFromTyping(' x ]').root.children.at(-1)
  assert.deepEqual([bracket.value, bracket.start, bracket.end], [']', 3, 4])
  const [, glyph, right] = documentFromTyping('x😀y').root.children
  assert.deepEqual([glyph.start, glyph.end, right.start], [1, 3, 3])
})

import { syntaxTargets } from '../math-editor.js'

test('syntax targets mark only the nested bad token and do not guess at zero-length input', () => {
  const source = '1/(x + @)'
  const doc = documentFromTyping(source)
  assert.deepEqual([...syntaxTargets(source, doc, { start: 7, end: 8 })], ['0.denominator/0.body#2'])
  assert.deepEqual([...syntaxTargets(source, doc, { start: 9, end: 9 })], [])
  assert.deepEqual([...syntaxTargets(source, documentFromTyping('y'), { start: 7, end: 8 })], [])
  const glyph = 'π+😀'
  assert.deepEqual([...syntaxTargets(glyph, documentFromTyping(glyph), { start: 2, end: 4 })], ['#2'])
})

test('unclosed visible fences target only the opener and invisible radical delimiters stay message-only', () => {
  for (const [source, expected] of [['(x+y', ['#0:opening']], ['sqrt(3', []], ['√(3', []]]) {
    const start = source.indexOf('(')
    assert.deepEqual([...syntaxTargets(source, documentFromTyping(source), { start, end: start + 1 }, 'UnclosedDelimiter')], expected)
  }
})

test('matrix clipboard parses CRLF TSV, including empty fields and vector rows', () => {
  const fields = matrixClipboardRows('1\t2\r\n\t4\r\n')
  assert.deepEqual(fields.map(line => line.map(cell => cell.children[0].value)), [['1', '2'], [undefined, '4']])
  assert.deepEqual(matrixClipboardRows('1\n2').map(line => line.length), [1, 1])
  assert.equal(matrixClipboardRows('1\t2\n3'), null)
  assert.equal(matrixClipboardRows('1\n'), undefined)
  assert.equal(matrixClipboardRows(Array(17).fill('1').join('\t')), null)
})

test('matrix clipboard CSV preserves commas inside nested expressions and quoted fields', () => {
  const cells = matrixClipboardRows('sin(x,y),"min(3,4)"\n[[1,2]],5')
  assert.deepEqual(cells.map(line => line.length), [2, 2])
  assert.equal(cells[0][0].children[0].value, 'sin')
  assert.equal(cells[0][1].children[0].value, 'min')
  assert.equal(cells[1][0].children[0].type, 'matrix')
  assert.equal(matrixClipboardRows('sin(x,y)'), undefined)
  assert.equal(matrixClipboardRows('[[1,2],[3,4]]'), undefined)
  assert.equal(matrixClipboardRows('1,"min(3,4)'), null)
  assert.equal(matrixClipboardRows('1,2]'), null)
  assert.equal(matrixClipboardRows('1,2\n3'), null)
  assert.deepEqual(matrixClipboardRows('sin(x,y)\t2\n3\t4').map(line => line.length), [2, 2])
})

test('plain spreadsheet rectangles may include independent TeX math cells', () => {
  const csv = matrixClipboardRows(String.raw`\alpha,2` + '\n3,4')
  assert.deepEqual(csv.map(line => line.map(slot => slot.children[0].value)), [['alpha', '2'], ['3', '4']])
  const tsv = matrixClipboardRows(String.raw`\frac{1}{2}` + '\t2\n3\t4')
  assert.equal(tsv[0][0].children[0].type, 'frac')
  assert.deepEqual(tsv.map(line => line.length), [2, 2])
  assert.equal(matrixClipboardRows(String.raw`$\alpha,2$`), undefined)
  assert.equal(matrixClipboardRows(String.raw`\(x,y\)`), undefined)
  assert.equal(matrixClipboardRows(String.raw`\[x,y\]`), undefined)
})

test('grid cells with nested commas round-trip without inventing matrix columns', () => {
  for (const source of ['"a,b",2\n3,4', 'a,b\t2\n3\t4']) {
    assert.equal(matrixClipboardRows(source), null)
  }
  const cells = matrixClipboardRows('"sin(x,y)","(a,b)"\n[[1,2]],7')
  const value = createDocument([matrix(2, 2, cells)])
  const reparsed = documentFromTyping(toEditorSource(value)).root.children[0]
  assert.deepEqual([reparsed.rows, reparsed.cols], [2, 2])
  assert.equal(reparsed.cells[0][0].children[1].type, 'paren')
  assert.equal(reparsed.cells[0][1].children[0].type, 'paren')
  assert.equal(reparsed.cells[1][0].children[0].type, 'matrix')
})

test('matrix paste rejects bare semicolons and detects topology loss after reparsing', () => {
  assert.equal(matrixClipboardRows('"a;b",2\n3,4'), null)
  assert.equal(matrixClipboardRows('a;b\t2\n3\t4'), null)
  for (const separator of [',', ';']) {
    const doc = createDocument([matrix(2, 2, [[row([id('a'), op(separator), id('b')]), num(2)], [num(3), num(4)]])])
    assert.equal(matrixSourceKeepsShape(doc), false)
  }
  const valid = createDocument([matrix(2, 2, matrixClipboardRows('min(x,y),2\n[[1,2]],4'))])
  assert.equal(matrixSourceKeepsShape(valid), true)
})

test('QT-144 derivative order has one editable caret path and a static numerator mirror', () => {
  const doc = createDocument([derivative('derivative', { body: [id('x')], variable: [id('x')], order: [num(2)] })])
  const output = html(doc)
  assert.equal((output.match(/data-path="0\.order"/g) ?? []).length, 1)
  assert.match(output, /<sup class="mq-deriv-order" aria-hidden="true">2<\/sup>/)
  assert.match(output, /data-slot="order"/)
})
