// Unit checks for the operation registry (QT-132).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, statSync } from 'node:fs'
import {
  CATEGORIES, OPERATIONS, getOperation, solveChips, pinnedOperations,
} from '../operation-registry.js'
import { PACKS } from '../pack-loader.js'

const FIELDS = ['id', 'label', 'shortLabel', 'category', 'pinned', 'pack', 'engineCommand', 'legacyMode', 'inputs', 'template', 'keywords', 'status', 'result']

test('every entry declares the full schema', () => {
  assert.ok(OPERATIONS.length >= 80, 'expected a broad registry, got ' + OPERATIONS.length)
  for (const op of OPERATIONS) {
    for (const f of FIELDS) assert.ok(f in op, op.id + ' is missing ' + f)
    assert.match(op.id, /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/, 'id is not namespaced: ' + op.id)
    assert.ok(op.label && op.shortLabel && op.engineCommand, op.id + ' has an empty label or command')
    assert.ok(Array.isArray(op.inputs) && op.inputs.length > 0, op.id + ' declares no inputs')
    for (const input of op.inputs) {
      assert.equal(typeof input.name, 'string')
      assert.equal(typeof input.kind, 'string')
      assert.equal(typeof input.required, 'boolean')
    }
    assert.ok(op.inputs.some(i => i.required), op.id + ' has no required input')
    assert.equal(typeof op.template.text, 'string')
    assert.ok(op.keywords.length > 0, op.id + ' has no keywords')
    assert.ok(['ready', 'pack_pending'].includes(op.status), op.id + ' has status ' + op.status)
    assert.ok(Object.isFrozen(op), op.id + ' is not frozen')
  }
})

test('operation ids and keys are unique', () => {
  const ids = OPERATIONS.map(op => op.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const op of OPERATIONS) assert.equal(getOperation(op.id), op)
})

test('every pack id is one of the architecture packs', () => {
  for (const op of OPERATIONS) assert.ok(PACKS[op.pack], op.id + ' names unknown pack ' + op.pack)
  assert.equal(getOperation('solve.auto').pack, 'core')
})

test('categories are the nine See All categories, with no chemistry', () => {
  assert.deepEqual([...CATEGORIES], [
    'Algebra', 'Pre-Calculus & Functions', 'Calculus', 'ODEs & Transforms', 'Series',
    'Linear Algebra & Matrices', 'Logic & Sets', 'Probability & Statistics', 'Number Theory',
  ])
  for (const op of OPERATIONS) assert.ok(CATEGORIES.includes(op.category), op.id + ' has category ' + op.category)
  for (const c of CATEGORIES) assert.ok(OPERATIONS.some(op => op.category === c), 'empty category ' + c)
  assert.ok(!OPERATIONS.some(op => /chem|periodic/i.test(op.id + op.label + op.category)))
})

test('pinned chips and the Solve chip row match the current UI', () => {
  assert.deepEqual(solveChips().map(op => op.label), ['Auto', 'Simplify', 'Factor', 'Expand', 'Solve'])
  assert.deepEqual(solveChips().map(op => op.legacyMode), [0, 1, 2, 3, 4])
  const pinned = pinnedOperations().map(op => op.key).sort()
  assert.deepEqual(pinned, ['auto', 'expand', 'factor', 'inverse', 'line', 'simplify', 'solve', 'solve_for', 'tangent'])
})

const { validateOperationInputs } = await import('../operation-registry.js')

test('validation reports missing required inputs as INCOMPLETE_INPUT', () => {
  const missing = validateOperationInputs('algebra.solve_for', 'x + y = 1')
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'INCOMPLETE_INPUT')
  assert.deepEqual(missing.errors.map(e => e.input), ['variable'])

  const empty = validateOperationInputs('algebra.factor', '   ')
  assert.equal(empty.code, 'INCOMPLETE_INPUT')
  assert.equal(validateOperationInputs('algebra.factor', {}).code, 'INCOMPLETE_INPUT')
  assert.equal(validateOperationInputs('algebra.factor', null).code, 'INCOMPLETE_INPUT')

  const line = validateOperationInputs('precalc.line', { point2: '(1, 2)' })
  assert.deepEqual(line.errors.map(e => e.input), ['point1'])
})

test('validation accepts complete payloads and trims strings', () => {
  const ok = validateOperationInputs('algebra.solve_for', { equation: ' x + y = 1 ', variable: 'y' })
  assert.equal(ok.ok, true)
  assert.equal(ok.code, null)
  assert.deepEqual(ok.values, { equation: 'x + y = 1', variable: 'y' })
  const str = validateOperationInputs('factor', 'x^2 - 1')
  assert.equal(str.ok, true)
  assert.equal(str.operation, 'algebra.factor')
  // Optional inputs may be left out.
  assert.equal(validateOperationInputs('calculus.derivative', 'x^2').ok, true)
})

test('validation rejects values of the wrong kind', () => {
  assert.equal(validateOperationInputs('algebra.solve_for', { equation: 'x + y = 1', variable: '2y' }).code, 'INVALID_INPUT')
  assert.equal(validateOperationInputs('calculus.higher_derivative', { expression: 'x^3', order: 'two' }).code, 'INVALID_INPUT')
  assert.equal(validateOperationInputs('calculus.higher_derivative', { expression: 'x^3', order: '2' }).ok, true)
  assert.equal(validateOperationInputs('probability.binomial', { n: 10, k: 3, p: 'half' }).code, 'INVALID_INPUT')
  assert.equal(validateOperationInputs('probability.binomial', { n: 10, k: 3, p: 0.5 }).ok, true)
})

test('validation rejects unknown operations', () => {
  const r = validateOperationInputs('algebra.nope', 'x')
  assert.equal(r.ok, false)
  assert.equal(r.code, 'UNKNOWN_OPERATION')
})
