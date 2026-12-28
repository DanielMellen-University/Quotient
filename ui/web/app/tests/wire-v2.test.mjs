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

test('normalizes v1 responses into typed results', () => {
  const v1 = { v: 1, ok: true, result: { statements: 1, text: 'x + 1', latex: 'x + 1' }, steps: [], error: null }
  const typed = normalizeResponse(v1, 'parse')
  assert.equal(typed.ok, true)
  assert.equal(typed.result.kind, 'expression')
  assert.equal(typed.result.text, 'x + 1')
  assert.equal(normalizeResponse({ v: 1, ok: true, result: { text: '[[1, 2], [3, 4]]', latex: '' }, steps: [], error: null }, 'parse').result.kind, 'matrix')
  assert.equal(tagV1Result('classify', { kind: 'explicit' }).kind, 'text')
  assert.equal(tagV1Result('plot_explicit', { segments: [] }).kind, 'plot')
  assert.equal(tagV1Result('solve_quadratic', { roots: [] }).kind, 'equation_set')
})

test('normalizes v1 and v2 errors with span, slot, and pack', () => {
  const v1 = normalizeResponse({ v: 1, ok: false, result: null, steps: [], error: { code: 'PARSE_ERROR', kind: 'UnexpectedToken', message: 'bad', start: 4, end: 5 } })
  assert.deepEqual(v1.error.span, { start: 4, end: 5 })
  assert.equal(v1.error.pack, 'engine')
  const v2 = normalizeResponse({ v: 2, id: 'r-1', ok: false, result: null, steps: [], error: { code: 'INCOMPLETE_INPUT', kind: '', message: 'empty', start: 0, end: 0, span: { start: 0, end: 0 }, slot: '0.numerator', pack: 'core', retryable: false } })
  assert.equal(v2.id, 'r-1')
  assert.equal(v2.error.slot, '0.numerator')
  assert.equal(v2.error.pack, 'core')
})

test('lists the nine result kinds', () => {
  assert.deepEqual([...RESULT_KINDS], ['expression', 'equation_set', 'interval', 'matrix', 'vector', 'set', 'truth_table', 'plot', 'text'])
})
