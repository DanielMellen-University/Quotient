// QT-133: wire protocol v2 host codec tests, including live round trips
// against the compiled core pack when it is available.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { encodeV2Request, normalizeResponse, callV2, RESULT_KINDS, tagV1Result } from '../wire-v2.js'
import { fromLinearInput } from '../math-linear.js'


test('encodes a v2 request from linear source', () => {
  const out = encodeV2Request('algebra.solve', { source: 'x^2 - 5x + 6 = 0' }, { id: 'r-17', options: { variable: 'x' } })
  assert.equal(out.ok, true)
  assert.deepEqual(out.request, {
    v: 2, id: 'r-17', op: 'algebra.solve', input: { source: 'x^2 - 5x + 6 = 0' }, options: { variable: 'x' },
  })
})

test('encodes a v2 request from a structured document tree', () => {
  const doc = fromLinearInput('x^2 + 1').doc
  const out = encodeV2Request('core.parse', { doc }, { args: { steps: false } })
  assert.equal(out.ok, true)
  assert.equal(out.request.input.tree.type, 'row')
  assert.deepEqual(out.request.args, { steps: false })
})

test('an empty slot becomes an incomplete input error before any pack call', () => {
  const doc = fromLinearInput('x/2').doc
  const frac = doc.root.children.find(n => n.type === 'frac')
  assert.ok(frac)
  frac.numerator = { type: 'row', children: [{ type: 'placeholder' }] }
  const out = encodeV2Request('core.parse', { doc })
  assert.equal(out.ok, false)
  assert.equal(out.response.error.code, 'INCOMPLETE_INPUT')
  assert.equal(out.response.error.slot, '0.numerator')
})

test('rejects source and tree together and an empty operation id', () => {
  assert.equal(encodeV2Request('core.parse', { source: 'x', tree: {} }).response.error.code, 'INVALID_REQUEST')
  assert.equal(encodeV2Request('', { source: 'x' }).ok, false)
})
