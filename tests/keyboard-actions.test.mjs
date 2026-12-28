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
