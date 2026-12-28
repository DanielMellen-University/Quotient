// Operation registry (QT-132, docs/V2_ARCHITECTURE.md section 16).
// Reads the data rows in operations-data.js and exposes lookups used by the
// Solve action chips, the See All menu, and the command palette.

import { CATEGORIES, INPUT_KINDS, ROWS } from './operations-data.js'

export { CATEGORIES, INPUT_KINDS }

// Operations on the Symbolab pinned action bar, plus the current Solve chips.
const PINNED = new Set([
  'solve.auto', 'algebra.simplify', 'algebra.factor', 'algebra.expand', 'algebra.solve',
  'algebra.solve_for', 'functions.inverse', 'calculus.tangent', 'precalc.line',
])

const SHORT = Object.freeze({
  'calculus.tangent': 'Tangent',
  'algebra.solve_for': 'Solve for',
})

function inputsOf(list) {
  return Object.freeze(list.map(([kind, name, required]) => Object.freeze({
    name, kind, required: !!required, label: name.replace(/\d+$/, ''),
  })))
}

function entryOf(row) {
  const [id, label, category, pack, engineCommand, legacyMode, inputs, template, keywords, result, status] = row
  return Object.freeze({
    id,
    key: id.slice(id.indexOf('.') + 1),
    label,
    title: label,
    shortLabel: SHORT[id] || label,
    category,
    pinned: PINNED.has(id),
    solveChip: legacyMode !== null,
    pack,
    engineCommand,
    legacyMode,
    inputs: inputsOf(inputs),
    template: Object.freeze({ text: template, kind: template ? 'snippet' : 'input' }),
    keywords: Object.freeze([...keywords]),
    result,
    status,
  })
}

export const OPERATIONS = Object.freeze(ROWS.map(entryOf))

const BY_ID = new Map(OPERATIONS.map(op => [op.id, op]))

export function getOperation(id) {
  if (BY_ID.has(id)) return BY_ID.get(id)
  // Accept the short key when it names exactly one operation.
  const hits = OPERATIONS.filter(op => op.key === id)
  return hits.length === 1 ? hits[0] : null
}

export function listOperations() {
  return OPERATIONS
}

// The Solve action chips, in v1 order: Auto, Simplify, Factor, Expand, Solve.
export function solveChips() {
  return OPERATIONS.filter(op => op.solveChip).sort((a, b) => a.legacyMode - b.legacyMode)
}

export function pinnedOperations() {
  return OPERATIONS.filter(op => op.pinned)
}
