// QT-125: unit tests for the structured math document model.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDocument, isEmptyRow, row, token } from '../ui/web/app/math-doc.js'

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
