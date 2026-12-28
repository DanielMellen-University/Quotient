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

function isBlank(value) {
  if (value === undefined || value === null) return true
  if (typeof value === 'string') return value.trim() === ''
  if (Array.isArray(value)) return value.length === 0 || value.every(isBlank)
  return false
}

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/

function kindProblem(kind, value) {
  if (kind === 'variable' && typeof value === 'string' && !IDENTIFIER.test(value.trim())) return 'must be a variable name'
  if (kind === 'integer') {
    const n = typeof value === 'number' ? value : Number(String(value).trim())
    if (!Number.isInteger(n)) return 'must be an integer'
  }
  if (kind === 'number') {
    const n = typeof value === 'number' ? value : Number(String(value).trim())
    if (!Number.isFinite(n)) return 'must be a number'
  }
  if ((kind === 'matrix' || kind === 'vector' || kind === 'list' || kind === 'set') && typeof value === 'string' && value.trim() === '') return 'is empty'
  return null
}

// Checks a payload against an operation's declared inputs before any pack is
// loaded. A string payload fills the first input. Missing required inputs
// report INCOMPLETE_INPUT, as section 16 describes.
export function validateOperationInputs(opId, payload) {
  const op = getOperation(opId)
  if (!op) {
    return { ok: false, code: 'UNKNOWN_OPERATION', operation: null, errors: [{ input: null, code: 'UNKNOWN_OPERATION', message: 'Unknown operation ' + opId + '.' }], values: {} }
  }
  let values = {}
  if (typeof payload === 'string' || typeof payload === 'number') {
    if (op.inputs.length) values[op.inputs[0].name] = payload
  } else if (payload && typeof payload === 'object') {
    values = { ...payload }
  }
  const errors = []
  const out = {}
  for (const input of op.inputs) {
    const value = values[input.name]
    if (isBlank(value)) {
      if (input.required) {
        errors.push({ input: input.name, code: 'INCOMPLETE_INPUT', message: 'Enter the ' + input.label + ' for ' + op.label + '.' })
      }
      continue
    }
    const problem = kindProblem(input.kind, value)
    if (problem) {
      errors.push({ input: input.name, code: 'INVALID_INPUT', message: 'The ' + input.label + ' for ' + op.label + ' ' + problem + '.' })
      continue
    }
    out[input.name] = typeof value === 'string' ? value.trim() : value
  }
  return { ok: errors.length === 0, code: errors.length ? errors[0].code : null, operation: op.id, errors, values: out }
}

// Groups operations by See All category, in CATEGORIES order. Categories with
// no matching operation are left out.
export function groupByCategory(operations = OPERATIONS) {
  return CATEGORIES
    .map(category => ({ category, operations: operations.filter(op => op.category === category) }))
    .filter(group => group.operations.length > 0)
}

export function operationsInCategory(category) {
  return OPERATIONS.filter(op => op.category === category)
}

export function operationsForPack(pack) {
  return OPERATIONS.filter(op => op.pack === pack)
}
