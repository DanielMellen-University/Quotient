// QT-138: the pinned keyboard actions are separate from the template keys.
import { getOperation, searchOperations } from './operation-registry.js'

const PINNED_ACTION_IDS = Object.freeze([
  'algebra.simplify',
  'algebra.solve_for',
  'functions.inverse',
  'calculus.tangent',
  'precalc.line',
])

// The registry owns operation metadata and labels, not the keyboard view.
export function pinnedKeyboardActions(lookup = getOperation) {
  return PINNED_ACTION_IDS.map(lookup).filter(Boolean)
}

const UPCOMING = Object.freeze({
  'algebra.solve_for': 'Solve for is not available yet (QT-162).',
  'functions.inverse': 'Inverse functions are not available yet (QT-163).',
  'precalc.line': 'The line constructor is not available yet.',
})

// Pack support is separate from an operation's registry status. A pending
// operation is never forwarded to an Auto fallback.
export function keyboardActionUnavailable(op, isAvailable = () => true) {
  if (op.status !== 'ready') return UPCOMING[op.id] || op.label + ' is not available yet.'
  if (!isAvailable(op.pack)) return 'The ' + op.pack + ' pack is not available.'
  if (!op.solveChip && !PINNED_ACTION_IDS.includes(op.id)) return op.label + ' is not available from the keyboard yet.'
  return ''
}

// Flat registry listing in the keyboard disclosure. Grouped discovery and
// command-palette integration are tracked separately in QT-147.
export function keyboardMenuActions(query = '', search = searchOperations) {
  return search(query).map(op => ({ operation: op, disabledReason: keyboardActionUnavailable(op) }))
}
