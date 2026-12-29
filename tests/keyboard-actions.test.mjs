import test from 'node:test'
import assert from 'node:assert/strict'
import { getOperation } from '../ui/web/app/operation-registry.js'
import { pinnedKeyboardActions } from '../ui/web/app/keyboard-actions.js'

test('pinned actions use the five registry entries in keyboard order', () => {
  const actions = pinnedKeyboardActions()
  assert.deepEqual(actions.map(op => op.shortLabel), ['Simplify', 'Solve for', 'Inverse', 'Tangent', 'Line'])
  for (const op of actions) assert.strictEqual(op, getOperation(op.id))
})

test('a missing registry entry never creates an unbound button', () => {
  assert.equal(pinnedKeyboardActions(id => id === 'calculus.tangent' ? getOperation(id) : null).length, 1)
})

import { keyboardActionUnavailable } from '../ui/web/app/keyboard-actions.js'

test('pending operations state why the keyboard cannot dispatch them', () => {
  assert.match(keyboardActionUnavailable(getOperation('algebra.solve_for')), /QT-162/)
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
