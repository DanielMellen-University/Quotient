import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from "node:fs"
import { DEFAULT_KEYBOARD_TAB, KEYBOARD_TABS, browserKeyboardStorage, keyboardInput, keyboardTabForKey, readKeyboardPreference, writeKeyboardPreference } from '../ui/web/app/keyboard-panel.js'

import { accent, assertValid, createDocument, paren, row, token } from '../ui/web/app/math-doc.js'
import { renderMath } from '../ui/web/app/math-render.js'
import { documentFromMathClipboard, documentFromTyping, offsetForPosition } from '../ui/web/app/math-typing.js'
import { expressionClipboard, toEditorSource, toEngineSource, toLatex, toPlainText } from '../ui/web/app/math-serialize.js'
import { backspaceExpression, deleteBackward, insertNotation, insertNode, insertTemplate, selectAll } from '../ui/web/app/math-edit.js'
import { insertTemplateByName, LOGIC_KEY_FAMILIES, MATRIX_PRESETS } from '../ui/web/app/math-templates.js'

function verifyMatrixPresets(family, expected) {
  const presets = MATRIX_PRESETS.filter(spec => spec.family === family)
  assert.deepEqual(presets.map(({ rows, cols }) => [rows, cols]), expected)
  for (const { id, rows, cols } of presets) {
    const doc = createDocument()
    insertTemplateByName(doc, id, { insertNode, insertTemplate })
    const [value] = doc.root.children
    assert.equal(value.type, 'matrix')
    assert.deepEqual([value.rows, value.cols, doc.caret.path.at(-1).slot], [rows, cols, 'cell:0:0'])
  }
}

test('Matrix exposes 2×2 through 5×5 square insertion keys', () => {
  verifyMatrixPresets('Matrix', [[2, 2], [3, 3], [4, 4], [5, 5]])
})

test('keyboard panel has the nine approved tab names in order', () => {
  assert.deepEqual(KEYBOARD_TABS.map(tab => tab.label), [
    'Basic', 'Lowercase Greek', 'Uppercase Greek', 'sin cos', 'Operators',
    'Logic and sets', 'Calculus', 'Matrix', 'Numeric keypad',
  ])
  assert.equal(new Set(KEYBOARD_TABS.map(tab => tab.id)).size, 9)
  assert.equal(DEFAULT_KEYBOARD_TAB, 'basic')
  assert.equal(KEYBOARD_TABS.find(tab => tab.id === 'numeric').caption, '')
})

test('keyboard preferences keep each surface separate and survive invalid storage', () => {
  const values = new Map()
  const store = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) }
  writeKeyboardPreference(store, 'solve', { open: true, tab: 'calculus' })
  assert.deepEqual(readKeyboardPreference(store, 'solve'), { open: true, tab: 'calculus' })
  assert.deepEqual(readKeyboardPreference(store, 'graph'), { open: false, tab: 'basic' })
  values.set('graph', '{')
  assert.deepEqual(readKeyboardPreference(store, 'graph'), { open: false, tab: 'basic' })
  values.set('graph', '{"open":"true","tab":"chemistry"}')
  assert.deepEqual(readKeyboardPreference(store, 'graph'), { open: false, tab: 'basic' })
  const disabled = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.doesNotThrow(() => writeKeyboardPreference(disabled, 'graph', { open: true, tab: 'matrix' }))
  assert.deepEqual(readKeyboardPreference(disabled, 'graph'), { open: false, tab: 'basic' })
})

test('keyboard tab navigation wraps and supports Home and End', () => {
  assert.equal(keyboardTabForKey('basic', 'ArrowLeft'), 'numeric')
  assert.equal(keyboardTabForKey('numeric', 'ArrowRight'), 'basic')
  assert.equal(keyboardTabForKey('basic', 'ArrowRight'), 'greek-lower')
  assert.equal(keyboardTabForKey('matrix', 'Home'), 'basic')
  assert.equal(keyboardTabForKey('basic', 'End'), 'numeric')
  assert.equal(keyboardTabForKey('missing', 'ArrowRight'), 'greek-lower')
  assert.equal(keyboardTabForKey('basic', 'Tab'), null)
  assert.equal(keyboardTabForKey('basic', 'constructor'), null)
})

test('inaccessible localStorage is treated as ephemeral mode', () => {
  const win = { get localStorage() { throw new Error('denied') } }
  assert.equal(browserKeyboardStorage(win), null)
  assert.doesNotThrow(() => writeKeyboardPreference(null, 'solve', { open: true, tab: 'basic' }))
})

test('both keyboard docks sit below their inputs and before results or sliders', () => {
  const html = readFileSync(new URL('../ui/web/index.html', import.meta.url), 'utf8')
  for (const [input, dock, after] of [
    ['solve-form', 'solve-keyboard', 'solve-output'],
    ['add-row', 'graph-keyboard', 'sliders'],
  ]) {
    const at = key => html.indexOf('id="' + key + '"')
    assert.ok(at(input) >= 0 && at(input) < at(dock) && at(dock) < at(after))
  }
})

test('keyboard targeting resolves the currently focused or active graph input without touching Solve', () => {
  const solve = { id: 'solve-input' }
  const first = { matches: selector => selector === 'input.row-input' }
  const active = { matches: first.matches }
  const detached = { matches: first.matches }
  const expressionRow = { querySelector: () => active }
  const typedRow = { querySelector: () => null }
  let selected = expressionRow
  const rows = {
    contains: el => [first, active].includes(el),
    querySelector: selector => selector === '.row.active' ? selected : first,
  }
  const ownerDocument = {
    activeElement: first,
    getElementById: id => ({ rows, 'solve-input': solve }[id] ?? null),
  }
  const dock = id => ({ id, ownerDocument })
  assert.equal(keyboardInput(dock('solve-keyboard')), solve)
  assert.equal(keyboardInput(dock('graph-keyboard')), first)
  ownerDocument.activeElement = detached
  assert.equal(keyboardInput(dock('graph-keyboard')), active)
  selected = typedRow
  assert.equal(keyboardInput(dock('graph-keyboard')), null)
  selected = null
  assert.equal(keyboardInput(dock('graph-keyboard')), first)
  assert.equal(keyboardInput(dock('unknown')), null)
})

test('Matrix exposes row vector widths two through six', () => {
  verifyMatrixPresets('Row vector', [[1, 2], [1, 3], [1, 4], [1, 5], [1, 6]])
})

test('Matrix exposes column vector heights two through seven', () => {
  verifyMatrixPresets('Column vector', [[2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1]])
  assert.equal(new Set(MATRIX_PRESETS.map(key => key.id)).size, 15)
})

function logicInsertion(id, children = []) {
  const doc = createDocument(children)
  doc.caret.offset = children.length
  insertTemplateByName(doc, id, { insertNode, insertTemplate })
  return doc.root.children.at(-1)
}

test('Logic membership keys insert actual relation glyphs as operator tokens', () => {
  const family = LOGIC_KEY_FAMILIES.find(item => item.id === 'membership')
  assert.deepEqual(family.keys.slice(0, 2).map(key => key.id), ['in', 'notin'])
  for (const [key, value] of [['in', '∈'], ['notin', '∉']]) {
    assert.deepEqual(logicInsertion(key), { type: 'token', kind: 'operator', value })
  }
})

test('Subset and superset keys preserve direction and properness', () => {
  for (const [key, value] of [
    ['subset', '⊂'], ['subseteq', '⊆'], ['superset', '⊃'], ['superseteq', '⊇'],
  ]) {
    assert.deepEqual(logicInsertion(key), { type: 'token', kind: 'operator', value })
  }
})

test('Quantifier keys start statements without becoming ordinary names', () => {
  for (const [key, value] of [['forall', '∀'], ['exists', '∃']]) {
    const inserted = logicInsertion(key)
    const doc = createDocument([inserted, token('x', 'identifier'), token(','),
      token('x', 'identifier'), token('∈', 'operator'), token('ℝ')])
    assert.equal(inserted.kind, 'symbol')
    assert.equal(toEngineSource(doc).source, value + 'x, x ∈ ℝ')
  }
})

test('Connectives remain token boundaries inside a compound expression', () => {
  const doc = createDocument([
    token('p', 'identifier'), logicInsertion('and'), token('q', 'identifier'),
    logicInsertion('or'), token('r', 'identifier'),
  ])
  assert.equal(toEngineSource(doc).source, 'p ∧ q ∨ r')
})

test('Implication does not insert the assignment arrow', () => {
  const doc = createDocument([
    token('p', 'identifier'), logicInsertion('implies'), token('q', 'identifier'),
    logicInsertion('xor'), token('r', 'identifier'),
  ])
  assert.equal(toEngineSource(doc).source, 'p ⇒ q ⊕ r')
})

test('Negation is a prefix glyph rather than a binary connective', () => {
  const negation = logicInsertion('not')
  const doc = createDocument([negation, token('p', 'identifier'), logicInsertion('and'), token('q', 'identifier')])
  assert.equal(negation.kind, 'symbol')
  assert.equal(toEngineSource(doc).source, '¬p ∧ q')
})

test('Union and intersection compose without converting operands to concatenated names', () => {
  const doc = createDocument([
    token('A', 'identifier'), logicInsertion('union'), token('B', 'identifier'),
    logicInsertion('intersection'), token('C', 'identifier'),
  ])
  assert.equal(toEngineSource(doc).source, 'A ∪ B ∩ C')
})

test('Empty set is a complete, editable symbol beside another set', () => {
  const empty = logicInsertion('emptyset')
  const doc = createDocument([token('A', 'identifier'), logicInsertion('union'), empty])
  assert.deepEqual(empty, { type: 'token', kind: 'symbol', value: '∅' })
  assert.equal(toEngineSource(doc).source, 'A ∪ ∅')
})

test('Complement keeps its visible glyph and writes a spaced parser prefix', () => {
  const complement = logicInsertion('complement')
  const arg = token('A', 'identifier')
  for (const [operand, expected] of [[arg, 'complement A'], [paren(row([arg])), 'complement (A)']]) {
    const doc = createDocument([complement, operand])
    assert.equal(toEngineSource(doc).source, expected)
    assert.equal(toEditorSource(doc), expected)
    assert.ok(toPlainText(doc).startsWith('∁'))
  }
})

test('Number set keys insert double-struck symbols rather than variables', () => {
  for (const [key, value] of [
    ['number-set-n', 'ℕ'], ['number-set-z', 'ℤ'], ['number-set-q', 'ℚ'],
    ['number-set-r', 'ℝ'], ['number-set-c', 'ℂ'],
  ]) {
    const result = logicInsertion(key)
    assert.deepEqual(result, { type: 'token', kind: 'symbol', value })
    assert.equal(toEngineSource(createDocument([token('x', 'identifier'), logicInsertion('in'), result])).source, 'x ∈ ' + value)
  }
})

test('Logic infix glyphs retain operator boundaries on input reparse or plain paste', () => {
  for (const glyph of '∈∉⊂⊆⊃⊇∧∨⊕⇒∪∩') {
    const doc = documentFromTyping('x+1' + glyph + 'y^2')
    assert.equal(doc.root.children[3].kind, 'operator', glyph)
    assert.equal(toEditorSource(doc), 'x + 1 ' + glyph + ' y^2')
    const unfinished = documentFromTyping(glyph + 'y')
    assert.equal(unfinished.root.children[0].kind, 'operator')
  }
})

test('Quantifiers, number sets and prefix glyphs survive a text reparse', () => {
  for (const [text, output] of [
    ['∀x ∈ ℕ, ¬(x ∈ ∅)', '∀x ∈ ℕ, ¬(x ∈ ∅)'],
    ['∃x ∈ ℚ, x ∈ ℝ', '∃x ∈ ℚ, x ∈ ℝ'],
    ['∁(A) ∪ ∅', 'complement (A) ∪ ∅'],
    ['complement A ∩ ℂ', 'complement A ∩ ℂ'],
  ]) {
    const doc = documentFromTyping(text)
    assert.equal(toEditorSource(doc), output)
    assert.equal(toEditorSource(documentFromTyping(output)), output)
  }
  const authored = documentFromTyping('complement(A)')
  assert.equal(authored.root.children[0].kind, 'identifier')
  assert.equal(toEditorSource(authored), 'complement(A)')
})

test('Accent slots serialize a complete selected operand, not just its last term', () => {
  const x = token('x', 'identifier')
  const y = token('y', 'identifier')
  const complex = createDocument([accent('overline', [x, token('+', 'operator'), y])])
  assertValid(complex)
  assert.equal(toEngineSource(complex).source, '(x + y)\u0304')
  assert.equal(toEditorSource(complex), '(x + y)\u0304')
  assert.equal(toPlainText(complex), '(x+y)\u0304')
  assert.equal(toEngineSource(createDocument([accent('vector', [x])])).source, 'x\u20d7')
  const blank = createDocument([accent('vector')])
  assert.equal(toEditorSource(blank), '()\u20d7')
  assert.equal(toEngineSource(blank).incomplete, true)
  assert.throws(() => accent('constructor', [x]), /unknown accent/)
})

test('Both accents render a line above a real editable slot', () => {
  for (const kind of ['overline', 'vector']) {
    const doc = createDocument([accent(kind)])
    const html = renderMath(doc)
    assert.match(html, new RegExp('class="mq-accent mq-accent-' + kind + '"'))
    assert.match(html, /mq-accent-line" aria-hidden="true"/)
    assert.match(html, /data-slot="body".*data-path="0.body".*mq-ph/)
  }
})

const logicEdit = { insertNode, insertTemplate }

test('Conjugate bar wraps a selection or opens a slot without capturing the previous operand', () => {
  const x = token('x', 'identifier')
  const y = token('y', 'identifier')
  const selected = createDocument([x, token('+', 'operator'), y])
  selectAll(selected)
  insertTemplateByName(selected, 'conjugate-bar', logicEdit)
  assert.equal(toEngineSource(selected).source, '(x + y)\u0304')
  assert.deepEqual(selected.caret, { path: [], offset: 1 })
  const next = createDocument([x])
  insertTemplateByName(next, 'conjugate-bar', logicEdit)
  assert.equal(next.root.children[0].value, 'x')
  assert.equal(next.root.children[1].type, 'overline')
  assert.deepEqual(next.caret, { path: [{ index: 1, slot: 'body' }], offset: 0 })
  insertNode(next, y)
  assert.equal(toEngineSource(next).source, 'x y\u0304')
})

test('Vector arrow opens a distinct editable slot and cancels cleanly on backspace', () => {
  const x = token('x', 'identifier')
  const doc = createDocument([x])
  insertTemplateByName(doc, 'vector-arrow', logicEdit)
  assert.equal(toEngineSource(doc).incomplete, true)
  assert.deepEqual(doc.caret.path, [{ index: 1, slot: 'body' }])
  deleteBackward(doc)
  assert.deepEqual(doc.root.children, [x])
  assert.deepEqual(doc.caret, { path: [], offset: 1 })
  selectAll(doc)
  insertTemplateByName(doc, 'vector-arrow', logicEdit)
  assert.equal(doc.root.children[0].type, 'vector')
  assert.equal(toEngineSource(doc).source, 'x\u20d7')
})

test('Typed and plain-pasted accent marks reconstruct the same grouped body', () => {
  for (const [input, expected, kind] of [
    ['x\u0304', 'x\u0304', 'overline'],
    ['(x+y)\u20d7', '(x + y)\u20d7', 'vector'],
    ['f(x)\u0304', '(f(x))\u0304', 'overline'],
    ['x!\u20d7', '(x!)\u20d7', 'vector'],
    ['()\u0304', '()\u0304', 'overline'],
  ]) {
    const doc = documentFromMathClipboard({ plain: input })
    assert.equal(doc.root.children[0].type, kind)
    assert.equal(toEditorSource(doc), expected)
    assert.equal(toEditorSource(documentFromTyping(expected)), expected)
  }
  const next = documentFromTyping('()\u20d7')
  next.caret = { path: [{ index: 0, slot: 'body' }], offset: 0 }
  assert.equal(offsetForPosition(next, next.caret, 3), 1)
})

test('Backspace at the start of a filled accent unwraps instead of deleting its expression', () => {
  for (const kind of ['overline', 'vector']) {
    const expression = [token('x', 'identifier'), token('+', 'operator'), token('y', 'identifier')]
    const doc = createDocument([accent(kind, expression)])
    doc.caret = { path: [{ index: 0, slot: 'body' }], offset: 0 }
    backspaceExpression(doc)
    assert.deepEqual(doc.root.children, expression)
    assert.deepEqual(doc.caret, { path: [], offset: 0 })
  }
})

test('Fraction and power notation cannot consume adjacent logic operators', () => {
  const a = token('a', 'identifier')
  const b = token('b', 'identifier')
  for (const glyph of '∈∉⊂⊆⊃⊇∧∨⊕⇒∪∩') {
    const relation = token(glyph, 'operator')
    const doc = createDocument([a, relation, b])
    insertNotation(doc, '/')
    assert.deepEqual(doc.root.children.slice(0, 2), [a, relation])
    assert.deepEqual(doc.root.children[2].numerator.children, [b])
    const trailing = createDocument([a, relation])
    insertNotation(trailing, '^')
    assert.deepEqual(trailing.root.children.slice(0, 2), [a, relation])
    assert.equal(trailing.root.children[2].base.children[0].type, 'placeholder')
  }
})

test('Logic and number set LaTeX copies paste as their original mathematical symbols', () => {
  const text = '∀x ∈ ℕ, ¬(x ∉ ℚ) ⇒ x ∈ ℝ'
  const expected = String.raw`\forall x \in \mathbb{N} , \neg \left(x \notin \mathbb{Q}\right) \Rightarrow x \in \mathbb{R}`
  assert.equal(toLatex(documentFromTyping(text)), expected)
  const pasted = documentFromMathClipboard({ latex: expected })
  assert.ok(pasted)
  assert.equal(toEditorSource(pasted), text)
  const sets = documentFromTyping('∁A ⊂ ℂ ∪ ∅')
  assert.equal(toLatex(sets), String.raw`\complement A \subset \mathbb{C} \cup \emptyset`)
  assert.equal(toEditorSource(documentFromMathClipboard({ latex: toLatex(sets) })), 'complement A ⊂ ℂ ∪ ∅')
})

test('Accent clipboard formats keep their grouped operand and restore the editable slot', () => {
  for (const [kind, name, mark] of [['overline', 'overline', '\u0304'], ['vector', 'vec', '\u20d7']]) {
    const doc = documentFromTyping('(x+y)' + mark)
    const data = expressionClipboard(doc.root)
    assert.equal(data.latex, '\\' + name + '{x + y}')
    for (const mime of ['latex', 'plain', 'structure']) {
      const pasted = documentFromMathClipboard({ [mime]: data[mime] })
      assert.equal(pasted.root.children[0].type, kind)
      assert.equal(toEditorSource(pasted), '(x + y)' + mark)
      assert.deepEqual(pasted.root.children[0].body.children.map(n => n.value), ['x', '+', 'y'])
    }
  }
})

test('Logic keys form six visible families with unique accessible names', () => {
  const order = ['membership', 'quantifiers', 'connectives', 'sets', 'number-sets', 'accents']
  assert.deepEqual(LOGIC_KEY_FAMILIES.map(family => family.id), order)
  const keys = LOGIC_KEY_FAMILIES.flatMap(family => family.keys)
  assert.equal(keys.length, 24)
  assert.equal(new Set(keys.map(key => key.id)).size, keys.length)
  assert.equal(new Set(keys.map(key => key.label)).size, keys.length)
  assert.ok(keys.every(key => key.caption && key.label))
})

test('Caret offsets still map into an empty accent following an existing operand', () => {
  const doc = createDocument([token('x', 'identifier')])
  insertTemplateByName(doc, 'vector-arrow', logicEdit)
  const source = toEditorSource(doc)
  assert.equal(source, 'x ()\u20d7')
  const parsed = documentFromTyping(source)
  assert.equal(parsed.root.children.length, 2)
  assert.equal(offsetForPosition(parsed, doc.caret, source.length), source.indexOf(')'))
})
