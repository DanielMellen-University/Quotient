// QT-138: the pinned keyboard actions are separate from the template keys.
import { getOperation } from './operation-registry.js'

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
