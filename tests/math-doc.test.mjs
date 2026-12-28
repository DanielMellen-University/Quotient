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
