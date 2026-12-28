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
