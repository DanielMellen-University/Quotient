// Round trips from the structured editor through engine and core pack parsing.
// usage: node engine/tests/operator-roundtrip.mjs ENGINE_WASM [CORE_WASM]
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { openEngine } from './wasm-client.mjs'
import { frac, row, sup, token } from '../../ui/web/app/math-doc.js'
import { toEditorSource, toEngineSource, toTree } from '../../ui/web/app/math-serialize.js'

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
