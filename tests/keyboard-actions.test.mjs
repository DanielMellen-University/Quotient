import test from 'node:test'
import assert from 'node:assert/strict'
import { getOperation } from '../ui/web/app/operation-registry.js'
import { pinnedKeyboardActions } from '../ui/web/app/keyboard-actions.js'

test('pinned actions use the four registry entries in keyboard order', () => {
  const actions = pinnedKeyboardActions()
  assert.deepEqual(actions.map(op => op.shortLabel), ['Solve for', 'Inverse', 'Tangent', 'Line'])
  for (const op of actions) assert.strictEqual(op, getOperation(op.id))
})

test('a missing registry entry never creates an unbound button', () => {
  assert.equal(pinnedKeyboardActions(id => id === 'calculus.tangent' ? getOperation(id) : null).length, 1)
})

import { keyboardActionUnavailable } from '../ui/web/app/keyboard-actions.js'

test('pending operations state why the keyboard cannot dispatch them', () => {
  assert.equal(keyboardActionUnavailable(getOperation('algebra.solve_for')), '')
  assert.match(keyboardActionUnavailable(getOperation('functions.inverse')), /QT-163/)
  assert.match(keyboardActionUnavailable(getOperation('precalc.line')), /not available yet/)
})

test('availability distinguishes shipped pinned routes and unsupported menu items', () => {
  assert.equal(keyboardActionUnavailable(getOperation('algebra.simplify')), '')
  assert.equal(keyboardActionUnavailable(getOperation('calculus.tangent')), '')
  assert.match(keyboardActionUnavailable(getOperation('calculus.tangent'), pack => pack !== 'calculus'), /calculus pack/)
  assert.match(keyboardActionUnavailable(getOperation('algebra.evaluate')), /not available from the keyboard/)
})

import { keyboardMenuActions } from '../ui/web/app/keyboard-actions.js'

test('See All lists and searches registry entries, including unavailable items', () => {
  const entries = keyboardMenuActions()
  assert.ok(entries.length > 50)
  assert.strictEqual(entries[0].operation, getOperation('solve.auto'))
  const tangents = keyboardMenuActions('tangent')
  assert.equal(tangents[0].operation.id, 'calculus.tangent')
  assert.equal(tangents[0].disabledReason, '')
  const inverse = keyboardMenuActions('inverse function')[0]
  assert.equal(inverse.operation.id, 'functions.inverse')
  assert.match(inverse.disabledReason, /QT-163/)
  assert.deepEqual(keyboardMenuActions('not-a-quotient-operation'), [])
})

const { keyboardActionRequest, expressionVariables, tangentCurve } = await import('../ui/web/app/keyboard-actions.js')

test('simplify sends the current expression to its registry pack', () => {
  const r = keyboardActionRequest(getOperation('algebra.simplify'), { text: ' 2*x + 3*x ' })
  assert.equal(r.pack, 'algebra')
  assert.deepEqual(r.request, { v: 2, op: 'simplify', input: { source: '2*x + 3*x' } })
  assert.throws(() => keyboardActionRequest(getOperation('algebra.simplify'), { text: ' ' }), /Enter an expression/)
})

test('solve for swaps the chosen variable with the solver variable', () => {
  assert.deepEqual(expressionVariables('sin(t) + pi * x + 2 * y = e'), ['t', 'x', 'y'])
  assert.deepEqual(expressionVariables('1000 * θ + x_1'), ['θ', 'x_1'])
  const op = getOperation('algebra.solve_for')
  const r = keyboardActionRequest(op, { text: '2 * x + y = 6', variable: 'y' })
  assert.deepEqual(r.request, { v: 2, op: 'solve', input: { source: '2 * y + x = 6' } })
  assert.equal(r.restore('x = 6 + -(2 * y)'), 'y = 6 + -(2 * x)')
  const g = keyboardActionRequest(op, { text: '2 * θ = 6', variable: 'θ' })
  assert.equal(g.request.input.source, '2 * x = 6')
})

test('tangent builds explicit scalar and implicit coordinate requests', () => {
  const op = getOperation('calculus.tangent')
  for (const text of ['x^2', 'y = x^2', '(y = x^2)', 'f(x) = x^2', '((x^2))']) {
    const r = keyboardActionRequest(op, { text, x: '2' })
    assert.equal(r.pack, 'calculus')
    assert.equal(r.request.op, 'tangent')
    assert.equal(r.request.input.source, 'tangent(x^2, 2)', text)
  }
  assert.equal(tangentCurve('x^2 + y^2 = 25').implicit, true)
  assert.equal(keyboardActionRequest(op, { text: 'x^2 + y^2 = 25', x: '3', y: '4' }).request.input.source, 'tangent(x^2 + y^2 = 25, 3, 4)')
  for (const text of ['(1, 2)', '[1, 2]', 'x^2 < 4', 'x^2 = y = 1', 't^2', 'x = 2', 'tangent(x^2, 2)']) {
    assert.throws(() => tangentCurve(text), undefined, text)
  }
  assert.throws(() => keyboardActionRequest(op, { text: 'x^2', x: '(2, 4)' }), /not a tuple/)
  assert.throws(() => keyboardActionRequest(op, { text: 'x^2 + y^2 = 25', x: '3' }), /Enter a value for y/)
})

test('tangent rejects piecewise functions and domain restrictions', () => {
  for (const text of ['x^2 {x > 0}', '{x if x < 0; 2 otherwise}', 'piecewise(-x if x < 0; x otherwise)']) {
    assert.throws(() => tangentCurve(text), /does not support piecewise/)
  }
})

const { keyboardActionApplies } = await import('../ui/web/app/keyboard-actions.js')

test('pinned actions apply according to the current input', () => {
  assert.equal(keyboardActionApplies('algebra.solve_for', 'y^2 = 4'), true)
  assert.equal(keyboardActionApplies('calculus.tangent', 'sin(x)'), true)
  for (const id of ['algebra.solve_for', 'calculus.tangent']) {
    for (const text of ['', '   ', '(1, 2)', '[[x]]', 'x^2 {x > 0}']) {
      assert.equal(keyboardActionApplies(id, text), false, id + ': ' + text)
    }
    assert.equal(keyboardActionApplies(id, '2 + *', { ok: false }), false)
  }
  assert.equal(keyboardActionApplies('algebra.solve_for', '42'), false)
  assert.equal(keyboardActionApplies('algebra.solve_for', 'min(x, 2)'), true)
  assert.equal(keyboardActionApplies('algebra.solve_for', 'row(x)', { ok: true, result: { statements: 1, text: '[[x]]' } }), false)
  assert.equal(keyboardActionApplies('calculus.tangent', 'y^2'), false)
})
