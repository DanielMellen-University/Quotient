// Round trips from the structured editor through engine and core pack parsing.
// usage: node engine/tests/operator-roundtrip.mjs ENGINE_WASM [CORE_WASM]
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { openEngine } from './wasm-client.mjs'
import { bigop, ceil, floor, frac, paren, row, sub, sup, token } from '../../ui/web/app/math-doc.js'
import { toDegreeMarkedSource, toEditorSource, toEngineSource, toTree } from '../../ui/web/app/math-serialize.js'

const engine = openEngine(readFileSync(process.argv[2]))
const corePath = process.argv[3]
const core = corePath ? openEngine(readFileSync(corePath)) : null

const n = v => token(String(v), 'number')
const id = v => token(v, 'identifier')
const op = v => token(v, 'operator')
const f = (a, b) => frac(n(a), n(b))

function parse(source) {
  const r = engine.call({ v: 1, op: 'parse', input: source })
  assert.equal(r.ok, true, source + ': ' + JSON.stringify(r.error))
  return r.result.text
}

function roundTrip(nodes, expected) {
  const doc = row(nodes)
  const serialized = toEngineSource(doc)
  assert.equal(serialized.ok, true, JSON.stringify(serialized))
  const actual = parse(serialized.source)
  assert.equal(actual, expected, serialized.source)
  assert.equal(parse(actual), actual, 'parsed text must parse back to itself')
  assert.equal(parse(toEditorSource(doc)), expected, 'editor source')
  if (core) {
    const r = core.call({ v: 2, op: 'parse', input: { tree: toTree(doc) } })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.result.text, expected, 'core tree')
  }
}

test('operator round trip: mixed numbers', () => {
  roundTrip([n(2), f(3, 4)], '2 + 3 / 4')
  roundTrip([op('-'), n(2), f(3, 4)], '-(2 + 3 / 4)')
  roundTrip([n(2), f(3, 4), id('x')], '(2 + 3 / 4) * x')
  roundTrip([sup([n(2), f(3, 4)], n(2))], '(2 + 3 / 4)^2')
})

test('operator round trip: explicit multiplication stays multiplication', () => {
  roundTrip([n(2), op('*'), f(3, 4)], '2 * 3 / 4')
  roundTrip([n(2), n(3)], '2 * 3')
  roundTrip([id('x'), f(3, 4)], 'x * 3 / 4')
})

test('operator round trip: degrees', () => {
  const deg = base => sup(base, token('deg', 'symbol'))
  roundTrip([deg(n(30))], '30 * pi / 180')
  roundTrip([deg([n(10), op('+'), n(20)])], '(10 + 20) * pi / 180')
  const marked = toDegreeMarkedSource(row([deg(n(30))]))
  assert.equal(parse(marked), '30 * (pi / 180)')
})

test('operator round trip: floor and ceiling', () => {
  roundTrip([floor([id('x'), op('+'), n(1)])], 'floor(x + 1)')
  roundTrip([ceil(floor(id('x')))], 'ceil(floor(x))')
  assert.equal(parse('⌈⌊x⌋⌉'), 'ceil(floor(x))')
})

test('operator round trip: factorials', () => {
  roundTrip([n(5), op('!')], 'factorial(5)')
  roundTrip([paren([n(2), op('+'), n(3)]), op('!')], 'factorial(2 + 3)')
  roundTrip([floor(id('x')), op('!')], 'factorial(floor(x))')
})

test('operator round trip: limit arrows', () => {
  roundTrip([token('lim', 'identifier'), id('x'), token('→', 'symbol'), n(0), id('x')], 'limit(x, x -> 0)')
  roundTrip([id('lim'), id('x'), op('->'), token('∞', 'symbol'), paren([n(1), op('/'), id('x')])], 'limit(1 / x, x -> inf)')
  roundTrip([bigop('limit', { body: id('x'), variable: id('x'), lower: n(0) })], 'limit(x, x, 0)')
})

test('operator round trip: action arrows', () => {
  roundTrip([id('a'), token('→', 'symbol'), id('a'), op('+'), n(1)], 'action(a, a + 1)')
  roundTrip([id('a'), op('->'), n(3)], 'action(a, 3)')
})

test('operator round trip: implication arrows', () => {
  roundTrip([id('x'), op('⇒'), n(1)], 'implies(x, 1)')
  roundTrip([id('x'), op('→'), id('y')], 'implies(x, y)')
})

test('operator round trip: plain text separates mixed numbers', async () => {
  const { toPlainText } = await import('../../ui/web/app/math-serialize.js')
  const plain = toPlainText(row([n(2), f(3, 4)]))
  assert.equal(plain, '2 3/4')
  assert.equal(parse(plain), '2 + 3 / 4')
})
