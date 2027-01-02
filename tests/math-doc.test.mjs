import { documentFromMathClipboard } from '../ui/web/app/math-typing.js'
// QT-125: unit tests for the structured math document model.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDocument, isEmptyRow, row, token } from '../ui/web/app/math-doc.js'
import { documentFromTyping } from '../ui/web/app/math-typing.js'

test('an empty document is one placeholder row with the caret inside it', () => {
  const doc = createDocument()
  assert.deepEqual(doc.root, { type: 'row', children: [{ type: 'placeholder' }] })
  assert.deepEqual(doc.caret, { path: [], offset: 0 })
  assert.equal(doc.anchor, null)
})

test('rows copy their children and tokens check their kind', () => {
  const x = token('x', 'identifier')
  const r = row([x])
  x.value = 'y'
  assert.equal(r.children[0].value, 'x')
  assert.equal(isEmptyRow(row([])), true)
  assert.throws(() => token('', 'number'))
  assert.throws(() => token('x', 'glyph'))
  const doc = createDocument([token('2', 'number'), token('x', 'identifier')])
  assert.equal(doc.caret.offset, 2)
})

import {
  abs, bigop, bracket, ceil, derivative, emptyRow, floor, frac, logbase, matrix, nthroot,
  paren, piecewise, sqrt, sub, subsup, sup, slotNames,
} from '../ui/web/app/math-doc.js'

test('constructors build every node kind with row slots', () => {
  const nodes = [
    frac(), sup(), sub(), subsup(), sqrt(), nthroot(), logbase(), paren(), bracket(), abs(), floor(), ceil(),
    bigop('integral', {}, ['lower', 'upper', 'variable']), bigop('sum'), bigop('product'), bigop('limit', {}, ['lower', 'variable']),
    derivative('derivative', {}, ['variable', 'order']), derivative('partial', {}, ['variable']),
    piecewise([{ condition: emptyRow() }, { condition: null }], emptyRow()), matrix(2, 3),
  ]
  for (const node of nodes) {
    const doc = createDocument([node])
    assert.equal(doc.root.children[0].type, node.type)
    assert.ok(slotNames(node).length > 0)
  }
  assert.deepEqual(slotNames(frac()), ['numerator', 'denominator'])
  assert.deepEqual(slotNames(nthroot()), ['index', 'radicand'])
  assert.deepEqual(slotNames(matrix(2, 3)).length, 6)
  assert.deepEqual(slotNames(piecewise([{ condition: emptyRow() }, { condition: null }], emptyRow())), ['value:0', 'condition:0', 'value:1', 'otherwise'])
  assert.equal(frac().denominator.children[0].type, 'placeholder')
  assert.throws(() => matrix(0, 2))
  assert.throws(() => bigop('integralish'))
})

import { validateDocument, rowAt, pathKey } from '../ui/web/app/math-doc.js'

test('validateDocument accepts well formed documents', () => {
  assert.equal(validateDocument(createDocument()).ok, true)
  assert.equal(validateDocument(createDocument([frac([token('1', 'number')], null)])).ok, true)
})

test('validateDocument rejects broken invariants', () => {
  const doc = createDocument([token('x', 'identifier')])
  doc.root.children.push({ type: 'placeholder' })
  assert.equal(validateDocument(doc).ok, false)
  const empty = createDocument()
  empty.root.children = []
  assert.equal(validateDocument(empty).ok, false)
  const bad = createDocument([frac()])
  bad.root.children[0].denominator = { type: 'token', kind: 'number', value: '1' }
  assert.equal(validateDocument(bad).ok, false)
  const caret = createDocument([token('x', 'identifier')])
  caret.caret.offset = 5
  assert.equal(validateDocument(caret).ok, false)
  const path = createDocument([token('x', 'identifier')])
  path.caret.path = [{ index: 0, slot: 'body' }]
  assert.equal(validateDocument(path).ok, false)
  const ragged = createDocument([matrix(2, 2)])
  ragged.root.children[0].cells[1].pop()
  assert.equal(validateDocument(ragged).ok, false)
})

test('cursor paths resolve to slot rows', () => {
  const doc = createDocument([sqrt([frac([token('x', 'identifier')], null)])])
  const path = [{ index: 0, slot: 'radicand' }, { index: 0, slot: 'denominator' }]
  assert.equal(isEmptyRow(rowAt(doc.root, path)), true)
  assert.equal(pathKey(path), '0.radicand/0.denominator')
  assert.equal(rowAt(doc.root, [{ index: 3, slot: 'body' }]), null)
})

import { insertNode, insertScientificDecimal, insertScientificDigit, insertTemplate, insertToken, setCaret } from '../ui/web/app/math-edit.js'

const id = name => token(name, 'identifier')
const num = value => token(String(value), 'number')
const op = value => token(value, 'operator')

function valid(doc) {
  const result = validateDocument(doc)
  assert.ok(result.ok, result.errors.join('; '))
  return doc
}

function type(doc, text) {
  for (const ch of text) {
    if (/[0-9.]/.test(ch)) insertToken(doc, ch, 'number')
    else if (/[a-z]/i.test(ch)) insertToken(doc, ch, 'identifier')
    else insertToken(doc, ch, 'operator')
    valid(doc)
  }
  return doc
}

test('insert places tokens at the caret and replaces the placeholder', () => {
  const doc = valid(createDocument())
  type(doc, '2x')
  assert.equal(doc.root.children.length, 2)
  assert.equal(doc.caret.offset, 2)
  setCaret(doc, [], 1)
  insertToken(doc, '+', 'operator')
  valid(doc)
  assert.deepEqual(doc.root.children.map(n => n.value), ['2', '+', 'x'])
})

test('insertNode inserts a structure and leaves the caret after it', () => {
  const doc = createDocument()
  insertNode(doc, sqrt([id('x')]))
  valid(doc)
  assert.equal(doc.caret.offset, 1)
  assert.equal(doc.root.children[0].type, 'sqrt')
})

test('a fraction template puts the caret in the numerator', () => {
  const doc = createDocument()
  insertTemplate(doc, frac())
  valid(doc)
  assert.deepEqual(doc.caret, { path: [{ index: 0, slot: 'numerator' }], offset: 0 })
  type(doc, '1')
  assert.equal(doc.root.children[0].numerator.children[0].value, '1')
})

test('superscript template takes the previous atom as its base', () => {
  const doc = type(createDocument(), 'x')
  insertTemplate(doc, sup(), { baseSlot: 'base' })
  valid(doc)
  assert.equal(doc.caret.path[0].slot, 'upper')
  assert.equal(doc.root.children[0].base.children[0].value, 'x')
  const empty = createDocument()
  insertTemplate(empty, sup(), { baseSlot: 'base' })
  valid(empty)
  assert.equal(empty.caret.path[0].slot, 'base')
})

import { deleteBackward, deleteForward } from '../ui/web/app/math-edit.js'

test('delete backward removes tokens and removes empty structures', () => {
  const doc = type(createDocument(), 'xy')
  deleteBackward(doc)
  valid(doc)
  assert.deepEqual(doc.root.children.map(n => n.value), ['x'])
  const f = createDocument()
  insertTemplate(f, frac())
  deleteBackward(f)
  valid(f)
  assert.equal(f.root.children[0].type, 'placeholder')
  assert.equal(f.caret.path.length, 0)
})

test('delete backward after a filled structure enters its last slot', () => {
  const g = createDocument([frac([id('a')], [id('b')])])
  setCaret(g, [], 1)
  deleteBackward(g)
  valid(g)
  assert.equal(g.caret.path[0].slot, 'denominator')
  assert.equal(g.caret.offset, 1)
  deleteBackward(g)
  valid(g)
  assert.equal(g.root.children[0].denominator.children[0].type, 'placeholder')
})

test('delete forward removes the next token or enters the next structure', () => {
  const doc = createDocument([id('a'), id('b')])
  setCaret(doc, [], 0)
  deleteForward(doc)
  valid(doc)
  assert.deepEqual(doc.root.children.map(n => n.value), ['b'])
  const s = createDocument([sqrt([id('x')])])
  setCaret(s, [], 0)
  deleteForward(s)
  valid(s)
  assert.equal(s.caret.path[0].slot, 'radicand')
})

import { moveLeft, moveRight } from '../ui/web/app/math-edit.js'

test('left and right move into and out of slots', () => {
  const doc = createDocument([id('a'), frac([id('b')], [id('c')]), id('d')])
  setCaret(doc, [], 3)
  moveLeft(doc)
  valid(doc)
  moveLeft(doc)
  valid(doc)
  assert.deepEqual(doc.caret, { path: [{ index: 1, slot: 'denominator' }], offset: 1 })
  moveLeft(doc)
  assert.equal(doc.caret.offset, 0)
  moveLeft(doc)
  assert.deepEqual(doc.caret, { path: [{ index: 1, slot: 'numerator' }], offset: 1 })
  moveLeft(doc)
  moveLeft(doc)
  assert.deepEqual(doc.caret, { path: [], offset: 1 })
  moveRight(doc)
  assert.deepEqual(doc.caret, { path: [{ index: 1, slot: 'numerator' }], offset: 0 })
  for (let i = 0; i < 6; i++) { moveRight(doc); valid(doc) }
  assert.deepEqual(doc.caret, { path: [], offset: 3 })
  moveRight(doc)
  assert.deepEqual(doc.caret, { path: [], offset: 3 })
  setCaret(doc, [], 0)
  moveLeft(doc)
  assert.deepEqual(doc.caret, { path: [], offset: 0 })
})

test('right walks matrix cells in reading order', () => {
  const doc = createDocument()
  insertTemplate(doc, matrix(1, 3))
  const seen = [doc.caret.path[0].slot]
  for (let i = 0; i < 3; i++) { moveRight(doc); valid(doc); seen.push(doc.caret.path.length ? doc.caret.path[0].slot : 'out') }
  assert.deepEqual(seen, ['cell:0:0', 'cell:0:1', 'cell:0:2', 'out'])
})

import { moveDown, moveUp } from '../ui/web/app/math-edit.js'

test('up and down move between fraction, script, and matrix slots', () => {
  const doc = createDocument()
  insertTemplate(doc, frac())
  type(doc, '1')
  moveDown(doc)
  valid(doc)
  assert.equal(doc.caret.path[0].slot, 'denominator')
  type(doc, '2')
  moveUp(doc)
  valid(doc)
  assert.equal(doc.caret.path[0].slot, 'numerator')
  moveUp(doc)
  assert.equal(doc.caret.path[0].slot, 'numerator')

  const m = createDocument()
  insertTemplate(m, matrix(2, 2))
  moveDown(m)
  valid(m)
  assert.equal(m.caret.path[0].slot, 'cell:1:0')
  moveRight(m)
  moveUp(m)
  valid(m)
  assert.equal(m.caret.path[0].slot, 'cell:0:1')

  const s = type(createDocument(), 'x')
  insertTemplate(s, sup(), { baseSlot: 'base' })
  moveDown(s)
  valid(s)
  assert.equal(s.caret.path[0].slot, 'base')
  moveUp(s)
  valid(s)
  assert.equal(s.caret.path[0].slot, 'upper')
})

test('up and down move between piecewise branches', () => {
  const p = createDocument()
  insertTemplate(p, piecewise([{ condition: emptyRow() }, { condition: emptyRow() }]))
  assert.equal(p.caret.path[0].slot, 'value:0')
  moveDown(p)
  valid(p)
  assert.equal(p.caret.path[0].slot, 'value:1')
  moveUp(p)
  valid(p)
  assert.equal(p.caret.path[0].slot, 'value:0')
})

import { deleteSelection, hasSelection, selectAll, selectedNodes, selectionRange, setSelection } from '../ui/web/app/math-edit.js'

test('selection ranges delete and collapse', () => {
  const doc = type(createDocument(), 'abcd')
  setSelection(doc, { path: [], offset: 1 }, { path: [], offset: 3 })
  valid(doc)
  assert.equal(hasSelection(doc), true)
  assert.deepEqual(selectedNodes(doc).map(n => n.value), ['b', 'c'])
  assert.equal(selectionRange(doc).start.offset, 1)
  deleteSelection(doc)
  valid(doc)
  assert.deepEqual(doc.root.children.map(n => n.value), ['a', 'd'])
  assert.equal(doc.caret.offset, 1)
  selectAll(doc)
  assert.equal(selectedNodes(doc).length, 2)
  moveLeft(doc)
  assert.equal(hasSelection(doc), false)
  assert.equal(doc.caret.offset, 0)
})

test('a backward selection is ordered and typing replaces it', () => {
  const doc = type(createDocument(), 'abcd')
  setSelection(doc, { path: [], offset: 3 }, { path: [], offset: 1 })
  valid(doc)
  assert.deepEqual(selectedNodes(doc).map(n => n.value), ['b', 'c'])
  type(doc, 'z')
  assert.deepEqual(doc.root.children.map(n => n.value), ['a', 'z', 'd'])
  assert.equal(hasSelection(doc), false)
  deleteBackward(doc)
  valid(doc)
  assert.deepEqual(doc.root.children.map(n => n.value), ['a', 'd'])
})

test('a selection across slots clears both ends', () => {
  const doc = createDocument([id('a'), frac([id('b'), id('c')], [id('d')]), id('e')])
  setSelection(doc, { path: [{ index: 1, slot: 'numerator' }], offset: 1 }, { path: [], offset: 2 })
  valid(doc)
  assert.equal(hasSelection(doc), true)
  deleteBackward(doc)
  valid(doc)
  assert.equal(doc.root.children[0].value, 'a')
  assert.equal(doc.root.children[1].numerator.children.length, 1)
})

import { wrapSelection } from '../ui/web/app/math-edit.js'

test('wrap selection in fraction, radical, superscript, and parentheses', () => {
  const base = () => {
    const doc = type(createDocument(), 'x+1')
    setSelection(doc, { path: [], offset: 0 }, { path: [], offset: 3 })
    return doc
  }
  const f = base()
  wrapSelection(f, 'frac', picked => frac(picked, undefined))
  valid(f)
  assert.equal(f.root.children[0].type, 'frac')
  assert.equal(f.root.children[0].numerator.children.length, 3)
  assert.equal(f.caret.path[0].slot, 'denominator')
  type(f, '2')
  assert.equal(f.root.children[0].denominator.children[0].value, '2')

  const r = base()
  wrapSelection(r, 'sqrt', picked => sqrt(picked))
  valid(r)
  assert.equal(r.root.children[0].radicand.children.length, 3)
  assert.equal(r.caret.offset, 1)

  const p = base()
  wrapSelection(p, 'paren', picked => paren(picked))
  valid(p)
  assert.equal(p.root.children[0].type, 'paren')
  assert.equal(p.root.children[0].body.children.length, 3)

  const s = type(createDocument(), 'x')
  setSelection(s, { path: [], offset: 0 }, { path: [], offset: 1 })
  insertTemplate(s, sup(), { baseSlot: 'base' })
  valid(s)
  assert.equal(s.root.children[0].base.children[0].value, 'x')
  assert.equal(s.caret.path[0].slot, 'upper')

  const none = createDocument()
  wrapSelection(none, 'sqrt', picked => sqrt(picked))
  valid(none)
  assert.equal(none.caret.path[0].slot, 'radicand')
})

import { expressionClipboard, toEditorSource, toEngineSource } from '../ui/web/app/math-serialize.js'

function source(doc) {
  return toEngineSource(doc)
}

test('engine source writes fractions, powers, and products unambiguously', () => {
  assert.equal(source(createDocument([frac([num(1)], [num(2)])])).source, '(1)/(2)')
  assert.equal(source(createDocument([sup([id('x')], [num(2)])])).source, 'x^2')
  assert.equal(source(createDocument([sup([paren([id('x'), op('+'), num(1)])], [id('n'), op('+'), num(1)])])).source, '(x + 1)^(n + 1)')
  assert.equal(source(createDocument([paren([id('a')]), num(2)])).source, '(a)*2')
  assert.equal(source(createDocument([id('b'), id('c')])).source, 'b c')
  assert.equal(source(createDocument([id('x'), paren([id('y')])])).source, 'x(y)')
  assert.equal(source(createDocument([op('-'), sup([id('x')], [num(2)])])).source, '-x^2')
})

test('nested fractions keep their structure in engine source', () => {
  const doc = createDocument([frac([num(1)], [frac([num(2)], [num(3)])])])
  valid(doc)
  assert.equal(source(doc).source, '(1)/((2)/(3))')
})

test('exponents inside radicals serialize', () => {
  const doc = createDocument([sqrt([sup([id('x')], [num(2)]), op('+'), num(1)])])
  valid(doc)
  assert.equal(source(doc).source, 'sqrt(x^2 + 1)')
  const inner = createDocument([sup([sqrt([id('x')])], [frac([num(1)], [num(3)])])])
  assert.equal(source(inner).source, 'sqrt(x)^((1)/(3))')
})

test('matrix cells serialize as matrix literals', () => {
  const doc = createDocument([matrix(2, 2, [[num(1), num(2)], [num(3), num(4)]])])
  valid(doc)
  assert.equal(source(doc).source, '[[1, 2], [3, 4]]')
  assert.equal(source(createDocument([matrix(1, 3, [[num(1), num(2), num(3)]])])).source, '[[1, 2, 3]]')
  assert.equal(source(createDocument([matrix(2, 1, [[num(1)], [num(2)]])])).source, '[[1], [2]]')
  const nested = createDocument([matrix(1, 2, [[frac([num(1)], [num(2)]), sup([id('x')], [num(2)])]])])
  assert.equal(source(nested).source, '[[(1)/(2), x^2]]')
})

test('piecewise, big operators, derivatives, and delimiters serialize to engine calls', () => {
  const pw = createDocument([piecewise([
    { value: [id('x')], condition: [id('x'), op('>'), num(0)] },
    { value: [op('-'), id('x')], condition: [id('x'), op('<='), num(0)] },
  ])])
  assert.equal(source(pw).source, 'piecewise(x, x > 0, -x, x <= 0)')
  const otherwise = createDocument([piecewise([{ value: [id('x')], condition: [id('x'), op('>'), num(0)] }], [num(0)])])
  assert.equal(source(otherwise).source, 'piecewise(x, x > 0, 0)')
  assert.equal(source(createDocument([bigop('integral', { body: [sup([id('x')], [num(2)])], variable: [id('x')] }, ['variable'])])).source, 'int(x^2, x)')
  assert.equal(source(createDocument([bigop('integral', { body: [id('x')], variable: [id('x')], lower: [num(0)], upper: [num(1)] })])).source, 'int(x, x, 0, 1)')
  assert.equal(source(createDocument([bigop('sum', { body: [id('k')], variable: [id('k')], lower: [num(1)], upper: [id('n')] })])).source, 'sum(k, k, 1, n)')
  assert.equal(source(createDocument([bigop('product', { body: [id('k')], variable: [id('k')], lower: [num(1)], upper: [id('n')] })])).source, 'product(k, k, 1, n)')
  assert.equal(source(createDocument([bigop('limit', { body: [frac([id('x')], [num(2)])], variable: [id('x')], lower: [num(0)] })])).source, 'limit((x)/(2), x, 0)')
  assert.equal(source(createDocument([derivative('derivative', { body: [id('x')], variable: [id('x')], order: [num(2)] })])).source, 'diff(x, x, 2)')
  assert.equal(source(createDocument([derivative('partial', { body: [id('x')], variable: [id('y')] })])).source, 'partial(x, y)')
  assert.equal(source(createDocument([abs([id('x')]), floor([id('x')]), ceil([id('x')]), bracket([id('x')]), nthroot([num(3)], [num(8)]), logbase([num(2)], [num(8)])])).source, 'abs(x)floor(x)ceil(x)(x)nthroot(3, 8)log(8, 2)')
  assert.equal(source(createDocument([sub([id('x')], [num(1)])])).source, 'x_1')
  assert.equal(source(createDocument([subsup([id('x')], [num(1)], [num(2)])])).source, 'x_1^2')
})

import { emptySlots } from '../ui/web/app/math-serialize.js'

test('empty slots serialize to an incomplete-input state with slot paths', () => {
  const doc = createDocument()
  insertTemplate(doc, frac())
  type(doc, '1')
  const result = source(doc)
  assert.equal(result.ok, false)
  assert.equal(result.incomplete, true)
  assert.equal(result.source, '')
  assert.equal(result.code, 'INCOMPLETE_INPUT')
  assert.deepEqual(result.emptySlots.map(s => s.path), ['0.denominator'])
  assert.deepEqual(result.emptySlots[0].steps, [{ index: 0, slot: 'denominator' }])
  const nested = createDocument([sqrt([frac([id('x')], undefined)])])
  assert.deepEqual(source(nested).emptySlots.map(s => s.path), ['0.radicand/0.denominator'])
  assert.equal(source(createDocument()).incomplete, true)
  assert.equal(emptySlots(createDocument([id('x')])).length, 0)
  const m = createDocument([matrix(1, 2, [[num(1)], undefined])])
  assert.deepEqual(source(m).emptySlots.map(s => s.path), ['0.cell:0:1'])
})

import { toPlainText } from '../ui/web/app/math-serialize.js'

test('plain text is readable and marks empty slots', () => {
  assert.equal(toPlainText(createDocument([frac([num(1)], [frac([num(2)], [num(3)])])])), '1/(2/3)')
  assert.equal(toPlainText(createDocument([frac([id('x')], undefined)])), 'x/([])')
  assert.equal(toPlainText(createDocument()), '')
  assert.equal(toPlainText(createDocument([abs([id('x')])])), '|x|')
  assert.equal(toPlainText(createDocument([bracket([id('x')])])), '[x]')
  assert.equal(toPlainText(createDocument([nthroot([num(3)], [id('x')])])), 'root(3, x)')
  assert.equal(toPlainText(createDocument([sup([id('x')], [num(2)])])), 'x^2')
  assert.equal(toPlainText(createDocument([matrix(2, 2, [[num(1), num(2)], [num(3), num(4)]])])), '[[1, 2], [3, 4]]')
  assert.equal(toPlainText(createDocument([piecewise([{ value: [id('x')], condition: [id('x'), op('>'), num(0)] }], [num(0)])])), '{ x if x>0; 0 otherwise }')
})

test('plain text preserves the boundaries of adjacent Greek factors and authored names', () => {
  const constant = token('pi', 'symbol')
  for (const [factors, spelling] of [
    [[id('alpha'), id('beta')], 'alpha beta'],
    [[id('A'), id('B')], 'A B'],
    [[constant, id('Pi')], 'pi Pi'],
    [[id('Pi'), constant], 'Pi pi'],
  ]) {
    const doc = createDocument(factors)
    assert.equal(toPlainText(doc), spelling)
    assert.equal(source(doc).source, spelling)
    const pasted = documentFromMathClipboard({ plain: toPlainText(doc) })
    assert.deepEqual(pasted.root.children.map(({ kind, value }) => [kind, value]),
      factors.map(({ kind, value }) => [kind, value]))
  }
  assert.equal(toPlainText(createDocument([id('alphabeta')])), 'alphabeta')
  assert.equal(toPlainText(createDocument([num(2), id('alpha'), id('beta')])), '2alpha beta')
  assert.equal(toPlainText(createDocument([frac([id('alpha'), id('beta')], [constant, id('Pi')])])), '(alpha beta)/(pi Pi)')
  assert.equal(toPlainText(createDocument([id('sin'), paren([id('alpha')])])), 'sin(alpha)')
})

import { toLatex, toTree } from '../ui/web/app/math-serialize.js'

test('LaTeX renders structures and draws empty slots as square boxes', () => {
  assert.equal(toLatex(createDocument([frac([num(1)], [frac([num(2)], [num(3)])])])), '\\frac{1}{\\frac{2}{3}}')
  assert.equal(toLatex(createDocument([frac([id('x')], undefined)])), '\\frac{x}{\\square}')
  assert.equal(toLatex(createDocument()), '\\square')
  assert.equal(toLatex(createDocument([sqrt([sup([id('x')], [num(2)]), op('+'), num(1)])])), '\\sqrt{{x}^{2} + 1}')
  assert.equal(toLatex(createDocument([nthroot([num(3)], [id('x')])])), '\\sqrt[3]{x}')
  assert.equal(toLatex(createDocument([matrix(2, 2, [[num(1), num(2)], [num(3), num(4)]])])), '\\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix}')
  assert.equal(toLatex(createDocument([abs([id('x')])])), '\\left|x\\right|')
  assert.equal(toLatex(createDocument([id('pi')])), '\\pi')
  assert.equal(toTree(createDocument([frac()])).children[0].type, 'frac')
})

import { fromLinearInput } from '../ui/web/app/math-linear.js'

const ROUND_TRIP = [
  'x^2 - 5x + 6 = 0', '2x + y = 5, x - y = 1', 'x^2 - 4 < 0', 'diff(x^3 - 2x, x)', '1/2x',
  '(x+1)/(x-1)', 'sqrt(x) + 2', 'int(x^2, x, 0, 1)', '[[1,2],[3,4]]', 'sin(x)^2', '-x^2',
  'f(x, y)', 'sum(k^2, k, 1, n)', 'limit(sin(x)/x, x, 0)', 'abs(x)', 'x_1^2', 'nthroot(3, 8)',
  'a/b/c', 'x^(n+1) + 1', '(x + 1)(x - 1)', '2(x + 1)', 'x!', '(x + 1)!', 'e^(2x)', 'pi/2',
  '-1/2', 'x/2y', 'floor(x)', 'ceil(x)', 'x >= 1', 'cbrt(8)', 'sqrt(x, 3)', 'log(x, 2)',
  'y = x^2', '3x', 'x^2^3', '(x^2)^3', 'a/(b*c)',
]

test('linear input round-trips into a structured document', () => {
  for (const text of ROUND_TRIP) {
    const parsed = fromLinearInput(text)
    assert.equal(parsed.ok, true, text + ': ' + JSON.stringify(parsed.error))
    valid(parsed.doc)
    assert.equal(source(parsed.doc).ok, true, text)
  }
  const bad = fromLinearInput('x +')
  assert.equal(bad.ok, false)
  const chain = fromLinearInput('x < y <= z')
  assert.equal(chain.ok, true)
  assert.equal(source(chain.doc).source, 'x < y <= z')
  assert.equal(fromLinearInput('x = y = z').ok, false)
  assert.equal(fromLinearInput('x < y = z').ok, false)
})

test('linear fractions become fraction nodes and powers become superscripts', () => {
  assert.equal(fromLinearInput('1/2').doc.root.children[0].type, 'frac')
  assert.equal(fromLinearInput('x^2').doc.root.children[0].type, 'sup')
  assert.equal(fromLinearInput('sqrt(x)').doc.root.children[0].type, 'sqrt')
  assert.equal(fromLinearInput('\u221a(x)').doc.root.children[0].type, 'sqrt')
  assert.equal(source(fromLinearInput('x(x+1)').doc).source, 'x(x + 1)')
  assert.equal(fromLinearInput('[[1,2],[3,4]]').doc.root.children[0].type, 'matrix')
  assert.equal(fromLinearInput('int(x, x, 0, 1)').doc.root.children[0].type, 'bigop')
})

import { BASIC_TEMPLATES, GREEK_LOWER_KEYS, GREEK_UPPER_KEYS, LOGIC_KEY_FAMILIES, PINNED_TOP_TEMPLATES, SCIENTIFIC_DIGITS, SCIENTIFIC_KEYS, buildTemplate, insertScientificKey, insertTemplateByName, templateNames, TRIG_KEY_FAMILIES } from '../ui/web/app/math-templates.js'
import * as edit from '../ui/web/app/math-edit.js'

test('keyboard templates cover the Symbolab tabs', () => {
  const names = templateNames()
  assert.ok(names.length >= 100, 'template count ' + names.length)
  for (const name of ['square', 'power', 'sqrt', 'nthroot', 'fraction', 'logbase', 'pi', 'integral', 'ddx', 'piecewise-2', 'matrix-2x2', 'column-vector-7', 'alpha', 'Omega', 'arcsin']) {
    assert.ok(names.includes(name), name)
  }
})

test('lowercase Greek keyboard follows the whole alphabet with pi as a constant', () => {
  assert.equal(GREEK_LOWER_KEYS.map(key => key.caption).join(''), 'αβγδεζηθικλμνξοπρστυφχψω')
  assert.equal(new Set(GREEK_LOWER_KEYS.map(key => key.id)).size, 24)
  for (const key of GREEK_LOWER_KEYS) {
    assert.equal(key.label, 'Lowercase Greek ' + key.id)
    assert.deepEqual(buildTemplate(key.id).nodes, [
      token(key.id, key.id === 'pi' ? 'symbol' : 'identifier'),
    ])
  }
})

test('all lowercase Greek names render as their mathematical glyphs and pi stays upright', () => {
  for (const key of GREEK_LOWER_KEYS) {
    const doc = createDocument(buildTemplate(key.id).nodes)
    const kind = key.id === 'pi' ? 'sym' : 'id'
    assert.ok(renderMath(doc).includes('mq-tok mq-' + kind + '">' + key.caption + '</span>'), key.id)
  }
})

test('uppercase Greek keyboard follows the design and keeps capital Pi an identifier', () => {
  assert.equal(GREEK_UPPER_KEYS.map(key => key.caption).join(''), 'ABΓΔEZHΘKΛMNΞΠPΣTΥΦXΨΩ')
  assert.equal(new Set(GREEK_UPPER_KEYS.map(key => key.id)).size, 22)
  assert.equal(new Set(GREEK_UPPER_KEYS.map(key => key.label)).size, 22)
  for (const key of GREEK_UPPER_KEYS) {
    assert.match(key.label, /^Uppercase Greek /)
    assert.deepEqual(buildTemplate(key.id).nodes, [token(key.id, 'identifier')])
  }
  assert.equal(buildTemplate('Pi').nodes[0].kind, 'identifier')
  assert.equal(buildTemplate('pi').nodes[0].kind, 'symbol')
})

test('uppercase Greek glyphs use italic identifier styling, including Pi and Upsilon', () => {
  for (const key of GREEK_UPPER_KEYS) {
    const doc = createDocument(buildTemplate(key.id).nodes)
    assert.ok(renderMath(doc).includes('mq-tok mq-id">' + key.caption + '</span>'), key.id)
  }
})

test('Greek key glyphs edit atomically without changing authored names or wire data', () => {
  const original = createDocument()
  insertTemplateByName(original, 'beta', edit)
  assert.deepEqual(JSON.parse(JSON.stringify(original.root)).children, [id('beta')])

  const fresh = createDocument(original.root.children)
  edit.insertTypedExpression(fresh, row([id('x')]), true)
  assert.equal(source(fresh).source, 'beta x')
  edit.backspaceExpression(fresh)
  edit.backspaceExpression(fresh)
  assert.ok(isEmptyRow(fresh.root))

  const typed = createDocument([id('beta')])
  edit.backspaceExpression(typed)
  assert.equal(source(typed).source, 'bet')
})

test('pinned top templates have exact order, labels and independently buildable IDs', () => {
  assert.deepEqual(PINNED_TOP_TEMPLATES.map(key => key.id), [
    'square', 'power', 'sqrt', 'nthroot', 'fraction', 'logbase', 'pi',
    'theta', 'infinity', 'integral', 'ddx',
  ])
  assert.equal(new Set(PINNED_TOP_TEMPLATES.map(key => key.label)).size, 11)
  for (const key of PINNED_TOP_TEMPLATES) {
    assert.ok(key.caption && Object.isFrozen(key))
    valid(createDocument(buildTemplate(key.id).nodes))
  }
})

test('template insertion moves the caret into the first empty slot', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'nthroot', edit)
  valid(doc)
  assert.equal(doc.caret.path[0].slot, 'index')
  const m = createDocument()
  insertTemplateByName(m, 'matrix-3x3', edit)
  valid(m)
  assert.equal(m.caret.path[0].slot, 'cell:0:0')
  const p = createDocument()
  insertTemplateByName(p, 'piecewise-2', edit)
  valid(p)
  assert.equal(p.caret.path[0].slot, 'value:0')
  const s = type(createDocument(), 'x')
  insertTemplateByName(s, 'square', edit)
  valid(s)
  assert.equal(source(s).source, 'x^2')
  const f = createDocument()
  insertTemplateByName(f, 'sin', edit)
  valid(f)
  assert.equal(f.caret.path[0].slot, 'body')
  type(f, 'x')
  assert.equal(source(f).source, 'sin(x)')
  assert.equal(buildTemplate('mixed').nodes.length, 2)
})

test('a filled square leaves the caret after the power instead of inside its base', () => {
  const blank = createDocument()
  insertTemplateByName(blank, 'square', edit)
  assert.deepEqual(blank.caret, { path: [{ index: 0, slot: 'base' }], offset: 0 })
  const filled = type(createDocument(), 'x')
  insertTemplateByName(filled, 'square', edit)
  assert.deepEqual(filled.caret, { path: [], offset: 1 })
  assert.equal(source(filled).source, 'x^2')
})

test('pinned powers preserve operator and punctuation boundaries before a fresh base', () => {
  for (const [boundary, name, recipe, wanted] of [
    ['=', 'square', '^2', 'x = ^2'],
    ['+', 'square', '^2', 'x + ^2'],
    ['*', 'power', '^', 'x * ^'],
    ['>=', 'power', '^', 'x >= ^'],
    [',', 'power', '^', 'x, ^'],
  ]) {
    const kind = boundary === ',' ? 'symbol' : 'operator'
    const doc = createDocument([id('x'), token(boundary, kind)])
    insertTemplateByName(doc, name, edit)
    valid(doc)
    assert.equal(toEditorSource(doc), wanted)
    assert.equal(doc.root.children[1].value, boundary)
    assert.ok(isEmptyRow(doc.root.children[2].base))
    assert.deepEqual(doc.caret, { path: [{ index: 2, slot: 'base' }], offset: 0 }, recipe)
  }
  const mid = createDocument([id('x'), op('+'), id('y')])
  edit.setCaret(mid, [], 2)
  insertTemplateByName(mid, 'square', edit)
  valid(mid)
  assert.equal(mid.root.children[3].value, 'y')
  assert.ok(isEmptyRow(mid.root.children[2].base))
})

test('pinned powers wrap complete factorial operands and intact function calls', () => {
  for (const [base, key, expected, caret] of [
    [[id('x'), token('!', 'symbol')], 'square', '(x!)^2', []],
    [[id('x'), token('!', 'symbol'), token('!', 'symbol')], 'power', '(x!!)^', [{ index: 0, slot: 'upper' }]],
    [[id('sin'), paren([id('x')])], 'power', '(sin(x))^', [{ index: 0, slot: 'upper' }]],
    [[id('sin'), paren([id('x')]), token('!', 'symbol')], 'square', '(sin(x)!)^2', []],
  ]) {
    const doc = createDocument(base)
    insertTemplateByName(doc, key, edit)
    valid(doc)
    assert.equal(toEditorSource(doc), expected)
    assert.equal(doc.root.children.length, 1)
    assert.equal(doc.root.children[0].base.children.length, base.length)
    assert.deepEqual(doc.caret.path, caret)
  }
})

test('pinned powers preserve the serializer’s bracketed call operand, including its postfix', () => {
  for (const [nodes, before, display, serialized] of [
    [[id('sin'), bracket([id('x')])], 'sin(x)', '(sin[x])^2', '(sin(x))^2'],
    [[id('cos'), bracket([id('sin'), bracket([id('x')])]), token('!', 'symbol')],
      'cos(sin(x))!', '(cos[sin[x]]!)^2', '(cos(sin(x))!)^2'],
  ]) {
    const doc = createDocument(nodes)
    assert.equal(source(doc).source, before)
    insertTemplateByName(doc, 'square', edit)
    valid(doc)
    assert.equal(toEditorSource(doc), display)
    assert.equal(source(doc).source, serialized)
    assert.equal(doc.root.children[0].base.children.length, nodes.length)
    assert.deepEqual(doc.caret, { path: [], offset: 1 })
  }

  const coefficient = createDocument([num(2), bracket([id('x')])])
  insertTemplateByName(coefficient, 'square', edit)
  valid(coefficient)
  assert.equal(coefficient.root.children[0].value, '2', 'numeric coefficients are not call heads')
  assert.equal(coefficient.root.children[1].base.children[0].type, 'bracket')
})

test('cancelling a blank square removes its automatic exponent but preserves edits', () => {
  const square = () => {
    const doc = createDocument([id('x'), op('+')])
    insertTemplateByName(doc, 'square', edit)
    return doc
  }
  const untouched = square()
  assert.deepEqual(toTree(untouched).children[2].upper.children, [{ type: 'token', kind: 'number', value: '2' }])
  edit.backspaceExpression(untouched)
  valid(untouched)
  assert.equal(toEditorSource(untouched), 'x + ')
  assert.deepEqual(untouched.caret, { path: [], offset: 2 })

  const edited = square()
  edit.setCaret(edited, [{ index: 2, slot: 'upper' }], 1)
  edit.backspaceExpression(edited)
  edit.insertTypedExpression(edited, row([num(2)]))
  edit.setCaret(edited, [{ index: 2, slot: 'base' }], 0)
  edit.backspaceExpression(edited)
  valid(edited)
  assert.equal(toEditorSource(edited), 'x + 2', 'an explicitly retyped 2 is user input')
})

test('symbol template insertion replaces a selected expression across slots', () => {
  const doc = createDocument([frac([id('a')], [id('b')])])
  edit.setSelection(doc,
    { path: [{ index: 0, slot: 'numerator' }], offset: 0 },
    { path: [{ index: 0, slot: 'denominator' }], offset: 1 })
  insertTemplateByName(doc, 'pi', edit)
  valid(doc)
  assert.equal(source(doc).source, 'pi')
  assert.deepEqual(doc.caret, { path: [], offset: 1 })
})

test('a template applied across fraction slots uses the displayed whole selection', () => {
  const selected = () => {
    const doc = createDocument([frac([id('a')], [id('b')])])
    edit.setSelection(doc,
      { path: [{ index: 0, slot: 'numerator' }], offset: 0 },
      { path: [{ index: 0, slot: 'denominator' }], offset: 1 })
    return doc
  }
  const wrapped = selected()
  insertTemplateByName(wrapped, 'power', edit)
  valid(wrapped)
  assert.equal(wrapped.root.children[0].base.children[0].type, 'frac')
  assert.deepEqual(wrapped.caret, { path: [{ index: 0, slot: 'upper' }], offset: 0 })
  const replaced = selected()
  insertTemplateByName(replaced, 'sqrt', edit)
  valid(replaced)
  assert.deepEqual(replaced.caret, { path: [{ index: 0, slot: 'radicand' }], offset: 0 })
  assert.equal(replaced.root.children[0].type, 'sqrt')
})

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getSlot, slotNames as slotsFor } from '../ui/web/app/math-doc.js'

function corePath() {
  const candidates = [
    process.env.QUOTIENT_CORE_WASM,
    fileURLToPath(new URL('../build/engine/quotient_core.wasm', import.meta.url)),
  ].filter(Boolean)
  return candidates.find(p => existsSync(p))
}

async function openCore() {
  const path = corePath()
  if (!path) return null
  const { openEngine } = await import('../engine/tests/wasm-client.mjs')
  return openEngine(readFileSync(path))
}

test('round-tripped linear input keeps its meaning in the engine parser', async t => {
  const core = await openCore()
  if (!core) { t.skip('quotient_core.wasm not built'); return }
  for (const text of ROUND_TRIP) {
    const before = core.call({ v: 1, op: 'parse', input: text })
    assert.equal(before.ok, true, text + ' should parse')
    const out = source(fromLinearInput(text).doc).source
    const after = core.call({ v: 1, op: 'parse', input: out })
    assert.equal(after.ok, true, text + ' -> ' + out + ' should parse: ' + JSON.stringify(after.error))
    assert.equal(after.result.text, before.result.text, text + ' -> ' + out)
  }
})

function fillSlots(doc) {
  const fill = node => {
    if (node.type !== 'row') return
    if (node.children.length === 1 && node.children[0].type === 'placeholder') {
      node.children = [id('x')]
      return
    }
    for (const child of node.children) {
      for (const slot of slotsFor(child).map(name => getSlot(child, name)).filter(Boolean)) fill(slot)
    }
  }
  fill(doc.root)
}

test('every keyboard template serializes to syntax the parser accepts once filled', async t => {
  const core = await openCore()
  const failures = []
  for (const name of templateNames()) {
    const doc = createDocument()
    const bare = buildTemplate(name).nodes
    const operatorOnly = bare.every(n => n.type === 'token' && (n.kind === 'operator' || n.value === '!'))
    if (operatorOnly) type(doc, 'x')
    insertTemplateByName(doc, name, edit)
    if (operatorOnly && bare[0].value !== '!') type(doc, 'y')
    valid(doc)
    if (bare.some(n => slotsFor(n).length > 0)) {
      assert.equal(source(doc).incomplete, true, name + ' with empty slots should be incomplete')
    }
    fillSlots(doc)
    valid(doc)
    const out = source(doc)
    assert.equal(out.ok, true, name + ' filled should serialize')
    if (core) {
      const parsed = core.call({ v: 1, op: 'parse', input: out.source })
      if (!parsed.ok) failures.push(name + ': ' + out.source + ' ' + parsed.error.message)
    }
  }
  assert.deepEqual(failures, [])
  if (!core) t.diagnostic('quotient_core.wasm not built; parser acceptance not checked')
})

import { cloneDocument } from '../ui/web/app/math-doc.js'

test('QT-143 every logic key reaches the current compiled parser with its intended meaning', async t => {
  const core = await openCore()
  if (!core) { t.skip('quotient_core.wasm not built'); return }
  // Stored independently of the key table: test the operation, not just
  // whether the current caption can be inserted and accepted as a variable.
  const cases = [
    ['in', 'x', 'A', 'in(x, A)'], ['notin', 'x', 'A', 'notin(x, A)'],
    ['subset', 'A', 'B', 'subset(A, B)'], ['subseteq', 'A', 'B', 'subseteq(A, B)'],
    ['superset', 'A', 'B', 'superset(A, B)'], ['superseteq', 'A', 'B', 'superseteq(A, B)'],
    ['forall', '', 'x, x > 0', 'forall(x, x > 0)'], ['exists', '', 'x, x > 0', 'exists(x, x > 0)'],
    ['and', 'p', 'q', 'and(p, q)'], ['or', 'p', 'q', 'or(p, q)'],
    ['xor', 'p', 'q', 'xor(p, q)'], ['implies', 'p', 'q', 'implies(p, q)'],
    ['not', '', 'p', 'not(p)'], ['union', 'A', 'B', 'union(A, B)'],
    ['intersection', 'A', 'B', 'intersection(A, B)'],
    ['emptyset', '', '', 'emptyset()'], ['complement', '', '(A)', 'complement(A)'],
    ...['N', 'Z', 'Q', 'R', 'C'].map(letter => ['number-set-' + letter.toLowerCase(), '', '', 'numberset(' + letter + ')']),
    ['conjugate-bar', '', 'x + y', 'conjugate(x + y)'],
    ['vector-arrow', '', 'v', 'vector(v)'],
  ]
  assert.deepEqual(cases.map(([key]) => key), LOGIC_KEY_FAMILIES.flatMap(f => f.keys.map(k => k.id)))
  for (const [key, head, tail, meaning] of cases) {
    const doc = documentFromTyping(head)
    insertTemplateByName(doc, key, edit)
    if (tail) {
      for (const child of documentFromTyping(tail).root.children) insertNode(doc, child)
    }
    const serialized = toEditorSource(valid(doc))
    assert.equal(toEditorSource(documentFromTyping(serialized)), serialized, key + ' document round trip')
    for (const input of [serialized, toEngineSource(doc).source]) {
      const parsed = core.call({ v: 1, op: 'parse', input })
      assert.equal(parsed.ok, true, key + ': ' + input + ': ' + JSON.stringify(parsed.error))
      assert.equal(parsed.result.text, meaning, key + ': ' + input)
    }
  }
})

test('A singleton beside a set operator retains its braces in the edited source', () => {
  for (const [input, expected] of [
    ['x∈{1}', 'x ∈ {1}'], ['{1}∪{2}', '{1} ∪ {2}'],
    ['∁{x}', 'complement {x}'], ['x∉{y+1}', 'x ∉ {y + 1}'],
  ]) {
    const doc = documentFromTyping(input)
    assert.equal(toEditorSource(doc), expected)
    assert.equal(toEditorSource(documentFromTyping(expected)), expected)
  }
  assert.equal(toEditorSource(documentFromTyping('2{x+1}')), '2x + 1')
})

test('QT-143 plain-only clipboard keeps independent factors outside their accent', async t => {
  const core = await openCore()
  if (!core) t.diagnostic('quotient_core.wasm not built; AST check skipped')
  for (const [prefix, mark, expected] of [
    ['x', '\u20d7', 'x * vector(y + z)'],
    ['x', '\u0304', 'x * conjugate(y + z)'],
    ['π', '\u0304', 'pi * conjugate(y + z)'],
    ['Γ', '\u20d7', 'Γ * vector(y + z)'],
  ]) {
    const original = documentFromTyping(prefix + ' (y + z)' + mark)
    const { plain } = expressionClipboard(original.root)
    assert.equal(plain, (prefix === 'π' ? 'pi' : prefix) + ' (y+z)' + mark)
    const pasted = documentFromMathClipboard({ plain })
    assert.equal(pasted.root.children.length, 2)
    assert.equal(toEditorSource(pasted), toEditorSource(original))
    if (core) assert.equal(core.call({ v: 1, op: 'parse', input: toEditorSource(pasted) }).result.text, expected)
  }
  const call = documentFromTyping('f(x)\u20d7')
  const pastedCall = documentFromMathClipboard({ plain: expressionClipboard(call.root).plain })
  assert.equal(pastedCall.root.children.length, 1)
  assert.equal(toEditorSource(pastedCall), '(f(x))\u20d7')
})

test('QT-143 accents distinguish constant multiplication from an authored Greek call', async t => {
  const core = await openCore()
  if (!core) t.diagnostic('quotient_core.wasm not built; AST check skipped')
  for (const [typed, expected, meaning] of [
    ['π(y+z)\u0304', 'pi (y + z)\u0304', 'pi * conjugate(y + z)'],
    ['e(y+z)\u20d7', 'e (y + z)\u20d7', 'e * vector(y + z)'],
    ['Γ(y+z)\u20d7', '(Γ(y + z))\u20d7', 'vector(Γ(y + z))'],
  ]) {
    const original = documentFromTyping(typed)
    const pasted = documentFromMathClipboard({ plain: expressionClipboard(original.root).plain })
    assert.equal(toEditorSource(original), expected)
    assert.equal(toEditorSource(pasted), expected)
    if (core) assert.equal(core.call({ v: 1, op: 'parse', input: expected }).result.text, meaning)
  }
})

test('random edit sequences keep the invariants after every edit', () => {
  let seed = 11
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  const structures = [() => frac(), () => sqrt(), () => nthroot(), () => sup(), () => paren(), () => abs(), () => matrix(2, 2), () => piecewise([{ condition: emptyRow() }, { condition: emptyRow() }]), () => bigop('sum', {}, ['lower', 'upper', 'variable'])]
  for (let run = 0; run < 40; run++) {
    const doc = createDocument()
    for (let step = 0; step < 60; step++) {
      const choice = rnd(12)
      if (choice < 3) type(doc, String.fromCharCode(97 + rnd(3)))
      else if (choice === 3) insertToken(doc, '+', 'operator')
      else if (choice === 4) insertTemplate(doc, structures[rnd(structures.length)](), {})
      else if (choice === 5) deleteBackward(doc)
      else if (choice === 6) deleteForward(doc)
      else if (choice === 7) moveLeft(doc)
      else if (choice === 8) moveRight(doc)
      else if (choice === 9) moveUp(doc)
      else if (choice === 10) moveDown(doc)
      else {
        const anchor = cloneDocument(doc).caret
        moveLeft(doc)
        setSelection(doc, anchor, doc.caret)
      }
      const result = validateDocument(doc)
      assert.ok(result.ok, 'run ' + run + ' step ' + step + ' choice ' + choice + ': ' + result.errors.join('; '))
      const out = toEngineSource(doc)
      if (out.incomplete) assert.ok(out.emptySlots.length > 0)
    }
  }
})

test('Basic relations keep their order and write canonical operators', () => {
  assert.deepEqual(BASIC_TEMPLATES.slice(0, 2).map(({ id, caption }) => [id, caption]), [
    ['>=', '≥'], ['<=', '≤'],
  ])
  for (const { id } of BASIC_TEMPLATES.slice(0, 2)) {
    const doc = type(createDocument(), 'x')
    insertTemplateByName(doc, id, edit)
    type(doc, 'y')
    assert.equal(source(doc).source, 'x ' + id + ' y')
  }
})

test('Basic multiplication and division preserve symbol and fraction semantics', () => {
  const product = type(createDocument(), 'x')
  insertTemplateByName(product, 'cdot', edit)
  type(product, 'y')
  assert.equal(source(product).source, 'x * y')
  const quotient = createDocument()
  insertTemplateByName(quotient, 'divide', edit)
  assert.deepEqual(quotient.caret.path, [{ index: 0, slot: 'numerator' }])
  type(quotient, 'x')
  assert.ok(edit.movePlaceholder(quotient, 1))
  type(quotient, 'y')
  assert.equal(source(quotient).source, '(x)/(y)')
})

test('Basic composition enters the innermost argument of nested function calls', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'compose', edit)
  assert.deepEqual(doc.caret, {
    path: [{ index: 1, slot: 'body' }, { index: 1, slot: 'body' }], offset: 0,
  })
  assert.equal(source(doc).incomplete, true)
  type(doc, 'x')
  valid(doc)
  assert.equal(source(doc).source, 'f(g(x))')
})

test('Basic Degrees attach to the selected angle', () => {
  const doc = createDocument([num(90)])
  insertTemplateByName(doc, 'degrees', edit)
  assert.equal(doc.root.children[0].base.children[0].value, '90')
  assert.equal(doc.root.children[0].upper.children[0].value, 'deg')
})

test('Basic Parentheses focus their grouped expression', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'paren', edit)
  assert.equal(doc.caret.path.at(-1).slot, 'body')
  type(doc, 'x')
  assert.equal(source(doc).source, '(x)')
})

test('Basic Absolute value focuses inside its bars', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'abs', edit)
  assert.equal(doc.caret.path.at(-1).slot, 'body')
  type(doc, 'x')
  assert.equal(source(doc).source, 'abs(x)')
})

test('Basic f of x focuses the function argument', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'fx', edit)
  assert.deepEqual(doc.caret, { path: [{ index: 1, slot: 'body' }], offset: 0 })
  type(doc, 'x')
  assert.equal(source(doc).source, 'f(x)')
})

test('Basic Natural log has an editable argument', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'ln', edit)
  assert.equal(doc.caret.path.at(-1).slot, 'body')
  type(doc, 'x')
  assert.equal(source(doc).source, 'ln(x)')
})

test('Basic Exponential preserves e and enters its exponent', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'exp', edit)
  assert.equal(doc.caret.path.at(-1).slot, 'upper')
  type(doc, 'x')
  assert.equal(source(doc).source, '(e)^x')
})

test('Basic Prime stays with its operand', () => {
  const doc = type(createDocument(), 'x')
  insertTemplateByName(doc, 'prime', edit)
  assert.equal(doc.root.children[0].base.children[0].value, 'x')
  assert.equal(doc.root.children[0].upper.children[0].value, 'prime')
})

test('Basic Partial derivative retains body and variable slots', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'partial', edit)
  assert.equal(doc.caret.path.at(-1).slot, 'body')
  type(doc, 'f')
  assert.ok(edit.movePlaceholder(doc, 1))
  type(doc, 'x')
  assert.equal(source(doc).source, 'partial(f, x)')
})

test('Basic Definite integral enters lower then upper bound', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'definite-integral', edit)
  for (const [slot, text] of [['lower', '0'], ['upper', '1'], ['body', 'x'], ['variable', 't']]) {
    assert.equal(doc.caret.path.at(-1).slot, slot)
    type(doc, text)
    if (slot !== 'variable') assert.ok(edit.movePlaceholder(doc, 1))
  }
  assert.equal(source(doc).source, 'int(x, t, 0, 1)')
})

test('Basic Limit enters its destination and keeps a variable slot', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'limit', edit)
  for (const [slot, text] of [['lower', '0'], ['body', 'f'], ['variable', 'x']]) {
    assert.equal(doc.caret.path.at(-1).slot, slot)
    type(doc, text)
    if (slot !== 'variable') assert.ok(edit.movePlaceholder(doc, 1))
  }
  assert.equal(source(doc).source, 'limit(f, x, 0)')
})

test('Basic Summation retains bounds body and index', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'sum', edit)
  for (const [slot, text] of [['lower', '1'], ['upper', '4'], ['body', 'k'], ['variable', 'k']]) {
    assert.equal(doc.caret.path.at(-1).slot, slot)
    type(doc, text)
    if (slot !== 'variable') assert.ok(edit.movePlaceholder(doc, 1))
  }
  assert.equal(source(doc).source, 'sum(k, k, 1, 4)')
})

test('Basic direct trig keys share their call templates', () => {
  for (const name of ['sin', 'cos', 'tan']) {
    assert.equal(BASIC_TEMPLATES.filter(key => key.id === name).length, 1)
    const doc = createDocument()
    insertTemplateByName(doc, name, edit)
    assert.equal(doc.caret.path.at(-1).slot, 'body')
    type(doc, 'x')
    assert.equal(source(doc).source, name + '(x)')
  }
})

test('Basic reciprocal trig keys share their call templates', () => {
  for (const name of ['cot', 'csc', 'sec']) {
    assert.equal(BASIC_TEMPLATES.filter(key => key.id === name).length, 1)
    const doc = createDocument()
    insertTemplateByName(doc, name, edit)
    assert.equal(doc.caret.path.at(-1).slot, 'body')
    type(doc, 'x')
    assert.equal(source(doc).source, name + '(x)')
  }
})

test('Basic degrees displays a degree mark but serializes an actual radian conversion', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'degrees', edit)
  assert.equal(source(doc).incomplete, true)
  assert.equal(toEditorSource(doc), '°')
  insertToken(doc, '90', 'number')
  assert.equal(toEditorSource(doc), '(90 * pi / 180)')
  assert.equal(source(doc).source, '(90 * pi / 180)')
  assert.equal(toPlainText(doc), '90°')
  assert.match(renderMath(doc), /°/)
  assert.ok(toLatex(doc).includes(String.fromCharCode(92) + 'circ'))
})

import { renderMath } from '../ui/web/app/math-render.js'

test('Basic prime serializes the supported postfix derivative notation, not a power', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'prime', edit)
  assert.equal(source(doc).incomplete, true)
  assert.equal(toEditorSource(doc), '′')
  type(doc, 'x')
  assert.equal(toEditorSource(doc), 'x′')
  assert.equal(source(doc).source, 'x′')
  assert.equal(toPlainText(doc), 'x′')
  assert.match(renderMath(doc), /′/)
  assert.ok(toLatex(doc).includes(String.fromCharCode(92) + 'prime'))
})

test('empty Basic postfix templates cancel without leaving synthetic exponent text', () => {
  for (const id of ['degrees', 'prime']) {
    const doc = createDocument()
    insertTemplateByName(doc, id, edit)
    edit.backspaceExpression(doc)
    assert.equal(toEditorSource(doc), '')
    assert.deepEqual(doc.caret, { path: [], offset: 0 })
    valid(doc)
  }
  const explicit = createDocument([sup(emptyRow(), row([id('prime')]))])
  setCaret(explicit, [{ index: 0, slot: 'base' }], 0)
  edit.backspaceExpression(explicit)
  assert.equal(toEditorSource(explicit), 'prime', 'preserve a user-authored exponent')
})

test('authored deg and prime identifiers do not render or copy as Basic suffix marks', () => {
  for (const ident of ['deg', 'prime']) {
    for (const doc of [createDocument([id(ident)]), createDocument([sup(row([id('x')]), row([id(ident)]))])]) {
      assert.match(renderMath(doc), new RegExp('>' + ident + '<'))
      assert.doesNotMatch(renderMath(doc), /[°′]/)
      assert.ok(toLatex(doc).includes(String.fromCharCode(92) + 'mathrm{' + ident + '}'))
    }
    assert.equal(source(createDocument([sup(row([id('x')]), row([id(ident)]))])).source, 'x^' + ident)
  }
})

test('copy preserves visible grouping of a compound Basic postfix operand', () => {
  const bs = String.fromCharCode(92)
  for (const [key, mark, latex] of [['degrees', '°', 'circ'], ['prime', '′', 'prime']]) {
    const doc = createDocument([id('x'), op('+'), num(1)])
    edit.selectAll(doc)
    insertTemplateByName(doc, key, edit)
    assert.equal(toPlainText(doc), '(x+1)' + mark)
    assert.match(renderMath(doc), /mq-postfix-group/)
    assert.equal((renderMath(doc).match(/mq-fence-paren/g) || []).length, 2)
    const atom = createDocument([id('x')])
    insertTemplateByName(atom, key, edit)
    assert.doesNotMatch(renderMath(atom), /mq-postfix-group/)
    assert.equal(toLatex(doc), '{' + bs + 'left(x + 1' + bs + 'right)}^{' + bs + latex + '}')
  }
})

test('multi-node templates replace the whole visible cross-slot expression', () => {
  for (const [name, want, path] of [
    ['compose', 'f(g()) + z', [{ index: 1, slot: 'body' }, { index: 1, slot: 'body' }]],
    ['fx', 'f() + z', [{ index: 1, slot: 'body' }]],
    ['sin', 'sin() + z', [{ index: 1, slot: 'body' }]],
  ]) {
    const doc = fromLinearInput('(a+b)/(c+d) + z').doc
    edit.setSelection(doc, { path: [{ index: 0, slot: 'numerator' }], offset: 1 },
      { path: [{ index: 0, slot: 'denominator' }], offset: 0 })
    assert.deepEqual(edit.selectionEnvelope(doc), { path: [], from: 0, to: 1 })
    insertTemplateByName(doc, name, edit)
    assert.equal(toEditorSource(doc), want)
    assert.deepEqual(doc.caret, { path, offset: 0 })
    valid(doc)
  }
})

test('QT141 catalog has 24 distinct callable functions in four keyboard families', () => {
  assert.deepEqual(TRIG_KEY_FAMILIES.map(({ id, keys }) => [id, keys.join(' ')]), [
    ['trig', 'sin cos tan cot sec csc'],
    ['hyperbolic', 'sinh cosh tanh coth sech csch'],
    ['inverse', 'arcsin arccos arctan arccot arcsec arccsc'],
    ['inverse-hyperbolic', 'arcsinh arccosh arctanh arccoth arcsech arccsch'],
  ])
  const names = TRIG_KEY_FAMILIES.flatMap(({ keys }) => keys)
  assert.equal(new Set(names).size, 24)
  assert.ok(Object.isFrozen(TRIG_KEY_FAMILIES))
  for (const group of TRIG_KEY_FAMILIES) {
    assert.ok(Object.isFrozen(group) && Object.isFrozen(group.keys))
    for (const name of group.keys) {
      const { nodes } = buildTemplate(name)
      assert.deepEqual(nodes, [id(name), paren(emptyRow())])
    }
  }
})


test('QT141 fills each named function body without losing its call or argument caret', () => {
  for (const { keys } of TRIG_KEY_FAMILIES) for (const name of keys) {
    const doc = createDocument()
    insertTemplateByName(doc, name, edit)
    valid(doc)
    assert.deepEqual(doc.caret, { path: [{ index: 1, slot: 'body' }], offset: 0 })
    assert.equal(source(doc).incomplete, true)
    type(doc, 'x')
    assert.equal(source(doc).source, name + '(x)')
  }
})


test('QT141 cancels just an untouched generated call after a preceding operator', () => {
  for (const { keys } of TRIG_KEY_FAMILIES) for (const name of keys) {
    const doc = type(createDocument(), 'x+')
    insertTemplateByName(doc, name, edit)
    const copied = cloneDocument(doc)
    edit.backspaceExpression(copied)
    valid(copied)
    assert.equal(toEditorSource(copied), 'x + ', name)
    assert.deepEqual(copied.caret, { path: [], offset: 2 }, name)
    assert.equal(toEditorSource(doc), 'x + ' + name + '()', 'cloning preserves independent history')
  }
})

test('QT141 does not cancel typed, edited, or JSON-round-tripped function names', () => {
  const typed = createDocument([id('sin'), paren(emptyRow())])
  edit.setCaret(typed, [{ index: 1, slot: 'body' }], 0)
  edit.backspaceExpression(typed)
  assert.equal(toEditorSource(typed), 'sin')

  const generated = createDocument()
  insertTemplateByName(generated, 'sin', edit)
  const serialized = JSON.parse(JSON.stringify(generated))
  edit.backspaceExpression(serialized)
  assert.equal(toEditorSource(serialized), 'sin', 'the wire format must omit editor provenance')

  type(generated, 'x')
  edit.backspaceExpression(generated)
  assert.equal(toEditorSource(generated), 'sin()')
  edit.backspaceExpression(generated)
  assert.equal(toEditorSource(generated), 'sin', 'a previously populated call is not untouched')
})

test('QT141 provenance requires the matching generated name, not merely its spelling', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'sin', edit)
  doc.root.children[0] = id('sin')
  edit.backspaceExpression(doc)
  valid(doc)
  assert.equal(toEditorSource(doc), 'sin')
})



test('QT141 native span refresh transfers only the matched untouched generated call', () => {
  const previous = createDocument([id('sin'), paren(emptyRow()), op('+')])
  insertTemplateByName(previous, 'sin', edit)
  const text = toEditorSource(previous)
  const refreshed = documentFromTyping(text)
  assert.equal(edit.restoreKeyboardCallPairs(previous.root, refreshed.root), true)

  const authored = cloneDocument(refreshed)
  edit.setCaret(authored, [{ index: 1, slot: 'body' }], 0)
  edit.backspaceExpression(authored)
  assert.equal(toEditorSource(authored), 'sin + sin()')

  edit.setCaret(refreshed, [{ index: 4, slot: 'body' }], 0)
  edit.backspaceExpression(refreshed)
  assert.equal(toEditorSource(refreshed), 'sin() + ')

  const changed = documentFromTyping('cos() + sin()')
  assert.equal(edit.restoreKeyboardCallPairs(previous.root, changed.root), false)
  edit.setCaret(changed, [{ index: 4, slot: 'body' }], 0)
  edit.backspaceExpression(changed)
  assert.equal(toEditorSource(changed), 'cos() + sin')
})

test('QT141 refreshing authored or edited call spans does not create provenance', () => {
  const authored = documentFromTyping('sin()')
  assert.equal(edit.restoreKeyboardCallPairs(authored.root, documentFromTyping('sin()').root), false)
  const edited = createDocument()
  insertTemplateByName(edited, 'sin', edit)
  type(edited, 'x')
  edit.backspaceExpression(edited)
  assert.equal(edit.restoreKeyboardCallPairs(edited.root, documentFromTyping('sin()').root), false)

})
test('scientific digit keys follow calculator order and use exact number nodes', () => {
  assert.deepEqual(SCIENTIFIC_DIGITS, ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0'])
  for (const digit of SCIENTIFIC_DIGITS) {
    assert.deepEqual(buildTemplate(digit).nodes, [num(digit)])
  }
})


test('scientific digits combine with typed digits into one literal in any slot', () => {
  const doc = createDocument([sqrt([num(1)])])
  setCaret(doc, [{ index: 0, slot: 'radicand' }], 1)
  for (const digit of ['2', '0', '3']) assert.equal(insertScientificDigit(doc, digit), true)
  assert.equal(insertScientificDigit(doc, '12'), false)
  assert.deepEqual(valid(doc).root.children[0].radicand.children, [num(1203)])
  assert.equal(toEditorSource(doc), 'sqrt(1203)')
})


test('scientific decimal starts at zero, joins digits, and rejects a repeated point', () => {
  const doc = createDocument()
  assert.equal(insertScientificDecimal(doc), true)
  assert.equal(toEditorSource(valid(doc)), '0.')
  insertScientificDigit(doc, '5')
  assert.equal(insertScientificDecimal(doc), false)
  assert.equal(toEditorSource(valid(doc)), '0.5')
  const other = createDocument([num(12)])
  assert.equal(insertScientificDecimal(other), true)
  insertScientificDigit(other, '3')
  assert.equal(toEditorSource(valid(other)), '12.3')
})

test('scientific key IDs dispatch digits and decimal only to the live model', () => {
  const doc = createDocument()
  for (const key of ['1', '2', 'decimal', '5']) assert.equal(insertScientificKey(doc, key), true)
  assert.equal(insertScientificKey(doc, 'not-a-key'), false)
  assert.equal(toEditorSource(valid(doc)), '12.5')
})

test('scientific x and y are separate variable tokens, not one fused name', () => {
  const doc = createDocument([num(2)])
  insertScientificKey(doc, 'x')
  insertScientificKey(doc, 'y')
  assert.deepEqual(valid(doc).root.children, [num(2), id('x'), id('y')])
  assert.equal(toEditorSource(doc), '2x y')
})

test('scientific arithmetic operators use the parser spellings', () => {
  const doc = createDocument()
  for (const key of ['minus', '2', 'plus', '3', 'multiply', '4', 'minus', '1']) insertScientificKey(doc, key)
  assert.deepEqual(valid(doc).root.children, [op('-'), num(2), op('+'), num(3), op('*'), num(4), op('-'), num(1)])
})

test('scientific Equals inserts a relation suitable for a graph law or equation', () => {
  const doc = createDocument()
  for (const key of ['y', 'equals', '2', 'x']) insertScientificKey(doc, key)
  assert.equal(toEditorSource(valid(doc)), 'y = 2x')
})

test('scientific parentheses enter and leave the nearest structural group', () => {
  const doc = createDocument()
  assert.equal(insertScientificKey(doc, 'close'), false)
  for (const key of ['open', '2', 'plus', 'open', '3', 'close']) insertScientificKey(doc, key)
  assert.equal(doc.caret.path.length, 1)
  insertScientificKey(doc, 'close')
  assert.equal(doc.caret.path.length, 0)
  assert.equal(toEditorSource(valid(doc)), '(2 + (3))')
})

test('scientific Divide wraps the previous operand and enters the denominator', () => {
  const doc = createDocument()
  for (const key of ['x', 'plus', '2', 'divide']) insertScientificKey(doc, key)
  assert.deepEqual(doc.caret.path, [{ index: 2, slot: 'denominator' }])
  insertScientificKey(doc, '3')
  assert.equal(toEditorSource(valid(doc)), 'x + 2/3')
})

test('scientific powers reuse the pinned operand and exponent behavior', () => {
  const doc = createDocument()
  for (const key of ['x', 'plus', 'square', '3']) insertScientificKey(doc, key)
  assert.equal(toEditorSource(valid(doc)), 'x + 3^2')
  const powered = createDocument([num(2)])
  insertScientificKey(powered, 'power')
  assert.deepEqual(powered.caret.path, [{ index: 0, slot: 'upper' }])
  insertScientificKey(powered, '5')
  assert.equal(toEditorSource(valid(powered)), '2^5')
})

test('scientific radicals and absolute value focus the correct input slot', () => {
  for (const [key, slot, value] of [['sqrt', 'radicand', 'sqrt(9)'], ['absolute', 'body', '|9|']]) {
    const doc = createDocument()
    insertScientificKey(doc, key)
    assert.deepEqual(doc.caret.path, [{ index: 0, slot }])
    insertScientificKey(doc, '9')
    assert.equal(toEditorSource(valid(doc)), value)
  }
  const doc = createDocument()
  insertScientificKey(doc, 'root')
  assert.deepEqual(doc.caret.path, [{ index: 0, slot: 'index' }])
})

test('scientific constants and remaining functions retain their math semantics', () => {
  const angle = createDocument()
  insertScientificKey(angle, 'pi')
  assert.equal(toEditorSource(valid(angle)), 'pi')
  const fac = createDocument([num(4)])
  insertScientificKey(fac, 'factorial')
  assert.equal(toEditorSource(valid(fac)), '4!')
  const log = createDocument()
  insertScientificKey(log, 'log')
  assert.deepEqual(log.caret.path, [{ index: 0, slot: 'base' }])
  const rec = createDocument([num(5)])
  insertScientificKey(rec, 'inverse')
  assert.equal(toEditorSource(valid(rec)), '1/5')
})

test('scientific Clear resets the whole expression and nested caret without leaving a selection', () => {
  const doc = createDocument([sqrt([num(25)]), op('+'), num(4)])
  setCaret(doc, [{ index: 0, slot: 'radicand' }], 1)
  assert.equal(insertScientificKey(doc, 'clear'), true)
  assert.deepEqual(valid(doc), createDocument())
  assert.equal(insertScientificKey(doc, 'clear'), false)
})

test('scientific keypad exposes six complete rows with unique IDs and names', () => {
  assert.equal(SCIENTIFIC_KEYS.length, 30)
  const keys = SCIENTIFIC_KEYS.map(key => key.key)
  assert.equal(new Set(keys).size, keys.length)
  assert.deepEqual(keys.filter(key => /[0-9]/.test(key)), SCIENTIFIC_DIGITS)
  assert.deepEqual(keys.slice(0, 5), ['7', '8', '9', 'divide', 'clear'])
  assert.ok(SCIENTIFIC_KEYS.every(({ label, caption }) => label && caption))
  assert.ok(Object.isFrozen(SCIENTIFIC_KEYS) && SCIENTIFIC_KEYS.every(Object.isFrozen))
})


test('cancelling a blank keypad reciprocal drops only its automatic numerator', () => {
  const typed = createDocument([num(1)])
  insertScientificKey(typed, 'divide')
  edit.backspaceExpression(typed)
  assert.equal(toEditorSource(valid(typed)), '1')
  const preset = createDocument([id('x'), op('+')])
  insertScientificKey(preset, 'inverse')
  edit.backspaceExpression(preset)
  assert.equal(toEditorSource(valid(preset)), 'x + ')
})


test('scientific factorial groups complete power/fraction operands in editor and clipboard source', () => {
  for (const [value, template, expected, latex] of [
    [3, 'square', '(3^2)!', '\\left({3}^{2}\\right) !'],
    [4, 'inverse', '(1/4)!', '\\left(\\frac{1}{4}\\right) !'],
  ]) {
    const doc = createDocument([num(value)])
    insertScientificKey(doc, template)
    insertScientificKey(doc, 'factorial')
    assert.equal(toEditorSource(valid(doc)), expected)
    assert.equal(toEngineSource(doc).source, template === 'inverse' ? '((1)/(4))!' : expected)
    assert.equal(toPlainText(doc), expected)
    assert.equal(toLatex(doc), latex)
    assert.equal(doc.root.children[0].type, 'paren')
  }
  const doc = createDocument([id('x'), op('+')])
  assert.equal(insertScientificKey(doc, 'factorial'), false)
  assert.equal(toEditorSource(doc), 'x + ')
})

test('scientific factorial groups a selected expression and leaves ordinary calls and typed factorial alone', () => {
  const selected = createDocument([num(2), op('+'), num(3)])
  edit.selectAll(selected)
  assert.equal(insertScientificKey(selected, 'factorial'), true)
  assert.equal(toEditorSource(valid(selected)), '(2 + 3)!')
  const call = createDocument([id('sin'), paren([id('x')])])
  assert.equal(insertScientificKey(call, 'factorial'), true)
  assert.equal(toEditorSource(valid(call)), 'sin(x)!')
  assert.equal(toEditorSource(documentFromTyping('3^2!')), '3^(2!)')
})

import { insertSizedMatrix } from '../ui/web/app/math-templates.js'

test('custom matrix inserts exact bounded dimensions at the current slot', () => {
  const doc = createDocument([frac()])
  const parent = [{ index: 0, slot: 'numerator' }]
  setCaret(doc, parent, 0)
  assert.equal(insertSizedMatrix(doc, 7, 4), doc)
  assert.deepEqual(doc.caret.path, [...parent, { index: 0, slot: 'cell:0:0' }])
  const value = doc.root.children[0].numerator.children[0]
  assert.deepEqual([value.rows, value.cols], [7, 4])
  assert.ok(valid(doc))
  const before = structuredClone(doc)
  for (const [r, c] of [[0, 3], [3, -1], [1.5, 3], [3, 17], ['2', 3]]) {
    assert.equal(insertSizedMatrix(doc, r, c), false)
    assert.deepEqual(doc, before)
  }
})

import { matrixCellAt, moveMatrixCellByTab, pasteMatrixCells, resizeMatrix } from '../ui/web/app/math-edit.js'

const cellPath = (r, c, index = 0) => [{ index, slot: `cell:${r}:${c}` }]
const filledGrid = () => createDocument([matrix(2, 2, [[[num(1)], [num(2)]], [[num(3)], [num(4)]]])])

test('add row inserts empty cells below the active cell and preserves remaining values', () => {
  const doc = filledGrid()
  setCaret(doc, cellPath(0, 1), 1)
  assert.equal(resizeMatrix(doc, 'row', 1), doc)
  const [value] = doc.root.children
  assert.deepEqual([value.rows, value.cols], [3, 2])
  assert.deepEqual(value.cells.map(line => line.map(slot => slot.children[0].value)), [['1', '2'], [undefined, undefined], ['3', '4']])
  assert.deepEqual(doc.caret, { path: cellPath(1, 1), offset: 0 })
  assert.equal(matrixCellAt(doc).r, 1)
  valid(doc)
})

test('add column keeps every row rectangular and enters the new column', () => {
  const doc = filledGrid()
  setCaret(doc, cellPath(1, 0), 0)
  resizeMatrix(doc, 'column', 1)
  const [value] = doc.root.children
  assert.deepEqual(value.cells.map(line => line.map(slot => slot.children[0].value)), [['1', undefined, '2'], ['3', undefined, '4']])
  assert.deepEqual(doc.caret.path, cellPath(1, 1))
  valid(doc)
})

test('remove row retains the same column and refuses a zero-height matrix', () => {
  const doc = filledGrid()
  setCaret(doc, cellPath(1, 1), 0)
  resizeMatrix(doc, 'row', -1)
  assert.deepEqual(doc.caret.path, cellPath(0, 1))
  assert.deepEqual(doc.root.children[0].cells.map(line => line.map(slot => slot.children[0].value)), [['1', '2']])
  const before = structuredClone(doc)
  assert.equal(resizeMatrix(doc, 'row', -1), false)
  assert.deepEqual(doc, before)
  valid(doc)
})

test('remove column preserves the other column across every row', () => {
  const doc = filledGrid()
  setCaret(doc, cellPath(1, 0), 0)
  resizeMatrix(doc, 'column', -1)
  assert.deepEqual(doc.caret.path, cellPath(1, 0))
  assert.deepEqual(doc.root.children[0].cells.map(line => line.map(slot => slot.children[0].value)), [['2'], ['4']])
  assert.equal(resizeMatrix(doc, 'column', -1), false)
  valid(doc)
})

test('matrix resize is local to the innermost matrix and rejects spanning selections', () => {
  const doc = createDocument([id('a'), matrix(1, 1, [[[matrix(2, 2)]]]), id('z')])
  const nested = (r, c) => [...cellPath(0, 0, 1), ...cellPath(r, c)]
  setCaret(doc, nested(1, 1), 0)
  doc.anchor = { path: nested(0, 1), offset: 0 }
  const before = structuredClone(doc)
  assert.equal(resizeMatrix(doc, 'row', -1), false)
  assert.deepEqual(doc, before)
  setCaret(doc, nested(1, 1), 0)
  assert.equal(resizeMatrix(doc, 'row', 1), doc)
  const [a, outer, z] = doc.root.children
  assert.deepEqual([a.value, outer.rows, outer.cols, z.value], ['a', 1, 1, 'z'])
  assert.equal(outer.cells[0][0].children[0].rows, 3)
  assert.deepEqual(doc.caret.path, nested(2, 1))
  valid(doc)
})

test('matrix Tab visits filled cells in order and releases at both edges', () => {
  const doc = filledGrid()
  assert.equal(moveMatrixCellByTab(doc, 1), null)
  setCaret(doc, cellPath(0, 0), 1)
  assert.equal(moveMatrixCellByTab(doc, -1), false)
  for (const [r, c] of [[0, 1], [1, 0], [1, 1]]) {
    assert.equal(moveMatrixCellByTab(doc, 1), true)
    assert.deepEqual(doc.caret, { path: cellPath(r, c), offset: 0 })
  }
  assert.equal(moveMatrixCellByTab(doc, 1), false)
  assert.equal(moveMatrixCellByTab(doc, -1), true)
  assert.deepEqual(doc.caret.path, cellPath(1, 0))
  valid(doc)
})

test('grid paste is an atomic rectangle at the active cell', () => {
  const doc = filledGrid()
  const cells = [[row([num(5)]), emptyRow()]]
  setCaret(doc, cellPath(1, 1), 1)
  const before = structuredClone(doc)
  assert.equal(pasteMatrixCells(doc, cells), false)
  assert.deepEqual(doc, before)
  setCaret(doc, cellPath(1, 0), 1)
  assert.equal(pasteMatrixCells(doc, cells), doc)
  assert.deepEqual(doc.root.children[0].cells.map(line => line.map(slot => slot.children[0].value)), [['1', '2'], ['5', undefined]])
  assert.deepEqual(doc.caret, { path: cellPath(1, 1), offset: 0 })
  assert.notEqual(doc.root.children[0].cells[1][0], cells[0][0])
  valid(doc)
})

test('QT-144 summation preserves the chosen expression and both bounds', () => {
  const doc = createDocument([id('k')])
  setSelection(doc, { path: [], offset: 0 }, { path: [], offset: 1 })
  insertTemplateByName(doc, 'calculus-sum', edit)
  assert.equal(pathKey(doc.caret.path), '0.lower')
  assert.equal(source(doc).incomplete, true)
  insertNode(doc, num(1))
  assert.equal(edit.movePlaceholder(doc, 1), true)
  assert.equal(pathKey(doc.caret.path), '0.upper')
  insertNode(doc, num(4))
  assert.equal(source(doc).source, 'sum(k, k, 1, 4)')
  assert.equal(doc.root.children[0].variable.children[0].value, 'k')
})

test('QT-144 product preserves the chosen expression and both bounds', () => {
  const doc = createDocument([id('k')])
  setSelection(doc, { path: [], offset: 0 }, { path: [], offset: 1 })
  insertTemplateByName(doc, 'product', edit)
  assert.equal(pathKey(doc.caret.path), '0.lower')
  assert.equal(source(doc).incomplete, true)
  insertNode(doc, num(1))
  assert.equal(edit.movePlaceholder(doc, 1), true)
  assert.equal(pathKey(doc.caret.path), '0.upper')
  insertNode(doc, num(4))
  assert.equal(source(doc).source, 'product(k, k, 1, 4)')
  assert.equal(doc.root.children[0].variable.children[0].value, 'k')
})

test('QT-144 limit leaves the approach point editable and preserves the expression', () => {
  const doc = createDocument([id('x')])
  selectAll(doc)
  insertTemplateByName(doc, 'calculus-limit', edit)
  assert.equal(pathKey(doc.caret.path), '0.lower')
  assert.equal(source(doc).incomplete, true)
  insertNode(doc, num(2))
  assert.equal(source(doc).source, 'limit(x, x, 2)')
  assert.equal(toLatex(doc), '\\lim_{x\\to 2} x')
})

test('QT-144 infinity preset places the caret in the function body', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'calculus-limit-infinity', edit)
  assert.equal(pathKey(doc.caret.path), '0.body')
  insertNode(doc, id('x'))
  assert.equal(source(doc).source, 'limit(x, x, inf)')
  assert.equal(toLatex(doc), '\\lim_{x\\to \\infty} x')
})

test('QT-144 approaches from the right survive structured editing and both clipboard forms', () => {
  const doc = createDocument([frac([num(1)], [id('x')])])
  selectAll(doc)
  insertTemplateByName(doc, 'calculus-limit-right', edit)
  assert.equal(source(doc).source, 'limit((1)/(x), x -> 0+)')
  assert.equal(doc.root.children[0].side, 'right')
  assert.equal(toLatex(doc), '\\lim_{x\\to 0^{+}} \\frac{1}{x}')
  const clips = expressionClipboard(doc.root)
  for (const restored of [documentFromTyping(toEditorSource(doc)), documentFromTyping(clips.plain), documentFromMathClipboard(clips)]) {
    assert.equal(restored.root.children[0].side, 'right')
    assert.equal(source(restored).source, source(doc).source)
  }
  const changed = documentFromTyping('limit(x^2, y → a+1+)')
  assert.equal(source(changed).source, 'limit(x^2, y -> a + 1+)')
})

test('QT-144 left preset uses a prefilled point but an editable variable', () => {
  const doc = createDocument()
  insertTemplateByName(doc, 'calculus-limit-left', edit)
  assert.equal(pathKey(doc.caret.path), '0.body')
  insertNode(doc, id('x'))
  setCaret(doc, [{ index: 0, slot: 'variable' }], 1)
  edit.backspaceExpression(doc)
  insertNode(doc, id('t'))
  assert.equal(source(doc).source, 'limit(x, t -> 0-)')
})

test('QT-144 Leibniz key differentiates the selected expression in a structured body', () => {
  const doc = createDocument([sup([id('x')], [num(2)])])
  selectAll(doc)
  insertTemplateByName(doc, 'calculus-ddx', edit)
  assert.equal(source(doc).source, 'diff(x^2, x)')
  assert.equal(doc.root.children[0].body.children[0].type, 'sup')
  assert.equal(toLatex(doc), '\\frac{d}{d x} \\left({x}^{2}\\right)')
})

test('QT-144 second derivative presets an editable order without changing the expression', () => {
  const doc = createDocument([sup([id('x')], [num(3)])])
  selectAll(doc)
  insertTemplateByName(doc, 'second-derivative', edit)
  assert.equal(source(doc).source, 'diff(x^3, x, 2)')
  setCaret(doc, [{ index: 0, slot: 'order' }], 1)
  edit.backspaceExpression(doc)
  insertNode(doc, num(3))
  assert.equal(source(doc).source, 'diff(x^3, x, 3)')
})

test('QT-144 prime is a derivative mark and survives typed source round trips', () => {
  const doc = createDocument([id('x'), op('+'), id('y')])
  selectAll(doc)
  insertTemplateByName(doc, 'prime', edit)
  assert.equal(source(doc).source, '(x + y)′')
  assert.equal(source(documentFromTyping(toEditorSource(doc))).source, '(x + y)′')
  assert.equal(source(documentFromTyping("f'(x)")).source, 'f′(x)')
})

test('QT-144 double-prime key captures the preceding call as one derivative operand', () => {
  const doc = documentFromTyping('sin(x)')
  insertTemplateByName(doc, 'double-prime', edit)
  assert.equal(source(doc).source, '(sin(x))″')
  assert.equal(toPlainText(doc), '(sin(x))″')
  assert.ok(toLatex(doc).includes('\\prime\\prime'))
})

test('QT-144 partial derivative prompts for the variable after capturing an expression', () => {
  const doc = documentFromTyping('x^2*y')
  selectAll(doc)
  insertTemplateByName(doc, 'calculus-partial', edit)
  assert.equal(pathKey(doc.caret.path), '0.variable')
  assert.equal(source(doc).incomplete, true)
  insertNode(doc, id('y'))
  assert.equal(source(doc).source, 'partial(x^2 * y, y)')
})

test('QT-144 multi-integral keys wrap the selected expression into the innermost body', () => {
  const selected = documentFromTyping('x*y')
  selectAll(selected)
  insertTemplateByName(selected, 'triple-integral', edit)
  assert.equal(source(selected).source, 'int(int(int(x * y, z), y), x)')
  assert.equal(pathKey(selected.caret.path), '')
  const bounded = documentFromTyping('x*y')
  selectAll(bounded)
  insertTemplateByName(bounded, 'bounded-double-integral', edit)
  assert.equal(pathKey(bounded.caret.path), '0.lower')
  assert.equal(toEditorSource(bounded), 'int(int(x * y, y, , ), x, , )')
})

test('QT-144 optional bounds apply only to the current integral and do not discard numbers', () => {
  const doc = documentFromTyping('int(int(x,y),x)')
  setCaret(doc, [{ index: 0, slot: 'body' }, { index: 0, slot: 'body' }], 1)
  assert.equal(edit.toggleIntegralBounds(doc), true)
  assert.equal(pathKey(doc.caret.path), '0.body/0.lower')
  assert.equal(toEditorSource(doc), 'int(int(x, y, , ), x)')
  assert.equal(edit.toggleIntegralBounds(doc), true)
  assert.equal(toEditorSource(doc), 'int(int(x, y), x)')
  assert.equal(edit.toggleIntegralBounds(doc), true)
  insertNode(doc, num(0))
  assert.equal(edit.toggleIntegralBounds(doc), false)
  assert.equal(toEditorSource(doc), 'int(int(x, y, 0, ), x)')
  assert.equal(edit.toggleIntegralBounds(createDocument([id('x')])), false)
})

test('QT-144 plain-only copies restore nested bounds, sums, products and derivative slots', () => {
  for (const text of [
    'int(int(x*y,y,0,2),x)', 'sum(k^2,k,1,n)', 'product(k,k,1,n)',
    'diff(x^3,x,2)', 'partial((x+1)/y,y)', 'limit(x,x,inf)', 'int(,x,0,)',
  ]) {
    const doc = documentFromTyping(text)
    const pasted = documentFromMathClipboard({ plain: toPlainText(doc) })
    assert.deepEqual(source(pasted), source(doc), text)
    assert.deepEqual(slotNames(pasted.root.children[0]), slotNames(doc.root.children[0]), text)
  }
})
