// QT-133: wire protocol v2 host codec tests, including live round trips
// against the compiled core pack when it is available.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { encodeV2Request, normalizeResponse, callV2, RESULT_KINDS, tagV1Result } from '../wire-v2.js'
import { fromLinearInput } from '../math-linear.js'
import { documentFromTyping } from '../math-typing.js'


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

test('live round trip against the core pack', async t => {
  const core = await openCore()
  if (!core) { t.skip('quotient_core.wasm not built'); return }

  const legacy = normalizeResponse(core.call({ v: 1, op: 'parse', input: 'x^2 + 1' }), 'parse')
  assert.equal(legacy.v, 1)
  assert.equal(legacy.result.kind, 'expression')

  const source = callV2(core, 'core.parse', { source: 'x^2 + 1' }, { id: 'r-1' })
  assert.equal(source.v, 2)
  assert.equal(source.id, 'r-1')
  assert.equal(source.result.kind, 'expression')
  assert.equal(source.result.text, legacy.result.text)

  const doc = fromLinearInput('x^2 + 1').doc
  const tree = callV2(core, 'parse', { doc })
  assert.equal(tree.result.kind, 'expression')
  assert.equal(tree.result.text, source.result.text)

  const matrix = callV2(core, 'core.parse', { source: '[[1, 2], [3, 4]]' })
  assert.equal(matrix.result.kind, 'matrix')
  assert.equal(matrix.result.rows, 2)
  assert.equal(matrix.result.cols, 2)

  const bad = callV2(core, 'core.parse', { source: '2 + * 3' })
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'PARSE_ERROR')
  assert.equal(bad.error.pack, 'core')
  assert.ok(bad.error.span.end >= bad.error.span.start)
})

test('QT-143 editor-only notation travels as parser-compatible wire source', async t => {
  const core = await openCore()
  if (!core) t.diagnostic('quotient_core.wasm not built; parser check skipped')
  for (const [text, source, expected] of [
    ['(x+y)\u0304', '(x + y)\u0304', 'conjugate(x + y)'],
    ['f(v\u20d7)', 'f(v\u20d7)', 'f(vector(v))'],
    ['∁(A)', 'complement (A)', 'complement(A)'],
  ]) {
    const doc = documentFromTyping(text)
    const encoded = encodeV2Request('core.parse', { doc })
    assert.deepEqual(encoded.request.input, { source })
    if (core) assert.equal(callV2(core, 'core.parse', { doc }).result.text, expected)
  }
  const blank = encodeV2Request('core.parse', { doc: documentFromTyping('()\u20d7') })
  assert.equal(blank.response.error.code, 'INCOMPLETE_INPUT')
  assert.equal(blank.response.error.slot, '0.body')
})

test('golden request and response pairs match the core pack', async t => {
  const core = await openCore()
  if (!core) { t.skip('quotient_core.wasm not built'); return }
  const golden = JSON.parse(readFileSync(new URL('./wire-v2.golden.json', import.meta.url), 'utf8'))
  for (const pair of golden) {
    const actual = pair.raw ? core.callRaw(new TextEncoder().encode(pair.raw)) : core.call(pair.request)
    assert.deepEqual(actual, pair.response, pair.name)
  }
})

function corePath() {
  const candidates = [
    process.env.QUOTIENT_CORE_WASM,
    fileURLToPath(new URL('../../../../build/engine/quotient_core.wasm', import.meta.url)),
    fileURLToPath(new URL('../../../../build/ui/quotient_core.wasm', import.meta.url)),
  ].filter(Boolean)
  return candidates.find(p => existsSync(p))
}

async function openCore() {
  const path = corePath()
  if (!path) return null
  const { openEngine } = await import('../../../../engine/tests/wasm-client.mjs')
  return openEngine(readFileSync(path))
}


test('QT-144 one-sided limit keeps its direction through the compiled core wire path', async t => {
  const core = await openCore()
  if (!core) t.diagnostic('quotient_core.wasm not built; parser check skipped')
  const doc = documentFromTyping('limit(1/x, x -> 0+)')
  assert.deepEqual(encodeV2Request('core.parse', { doc }).request.input, { source: 'limit((1)/(x), x -> 0+)' })
  if (core) assert.equal(callV2(core, 'core.parse', { doc }).result.text, 'limit(1 / x, x -> 0+)')
})

test('QT-144 left-limit source distinguishes approach sign from a negative point', async t => {
  const core = await openCore()
  if (!core) t.diagnostic('quotient_core.wasm not built; parser check skipped')
  const doc = documentFromTyping('limit(x, t -> -1-)')
  assert.equal(doc.root.children[0].side, 'left')
  assert.deepEqual(encodeV2Request('core.parse', { doc }).request.input, { source: 'limit(x, t -> -1-)' })
  if (core) assert.equal(callV2(core, 'core.parse', { doc }).result.text, 'limit(x, t -> (-1)-)')
})

test('QT-144 prime travels as derivative notation, not a power of prime', async t => {
  const core = await openCore()
  if (!core) t.diagnostic('quotient_core.wasm not built; parser check skipped')
  const doc = documentFromTyping('(x^3)′')
  assert.deepEqual(encodeV2Request('core.parse', { doc }).request.input, { source: '(x^3)′' })
  if (core) assert.equal(callV2(core, 'core.parse', { doc }).result.text, 'diff(x^3, x, 1)')
})

test('QT-144 double-prime carries second-order differentiation through the core parser', async t => {
  const core = await openCore()
  if (!core) t.diagnostic('quotient_core.wasm not built; parser check skipped')
  for (const spelling of ["f''(x)", 'f′′(x)', 'f″(x)']) {
    const doc = documentFromTyping(spelling)
    assert.deepEqual(encodeV2Request('core.parse', { doc }).request.input, { source: 'f″(x)' })
    if (core) assert.equal(callV2(core, 'core.parse', { doc }).result.text, 'diff(f(x), x, 2)')
  }
})
