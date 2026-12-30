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

// QT-147: the See All menu groups operations by subject.
export const SUBJECTS = Object.freeze([
  'Pre-Algebra', 'Algebra', 'Pre-Calculus', 'Calculus', 'Functions',
  'Matrices and Vectors', 'Trigonometry', 'Statistics', 'Discrete Math',
])

const PRE_ALGEBRA = new Set([
  'algebra.evaluate', 'algebra.order_of_operations', 'algebra.fractions',
  'algebra.exponent_rules', 'algebra.rationalize',
])

const BY_CATEGORY = Object.freeze({
  'Algebra': 'Algebra',
  'Pre-Calculus & Functions': 'Pre-Calculus',
  'Calculus': 'Calculus',
  'ODEs & Transforms': 'Calculus',
  'Series': 'Calculus',
  'Linear Algebra & Matrices': 'Matrices and Vectors',
  'Logic & Sets': 'Discrete Math',
  'Probability & Statistics': 'Statistics',
  'Number Theory': 'Discrete Math',
})

export function subjectOf(op) {
  if (PRE_ALGEBRA.has(op.id)) return 'Pre-Algebra'
  if (op.id.startsWith('functions.')) return 'Functions'
  if (op.id === 'precalc.trig_identity') return 'Trigonometry'
  if (op.id.startsWith('probability.')) return 'Statistics'
  return BY_CATEGORY[op.category] || op.category
}

export function groupBySubject(operations = OPERATIONS) {
  return SUBJECTS
    .map(subject => ({ subject, operations: operations.filter(op => subjectOf(op) === subject) }))
    .filter(group => group.operations.length > 0)
}

export function operationsInCategory(category) {
  return OPERATIONS.filter(op => op.category === category)
}

export function operationsForPack(pack) {
  return OPERATIONS.filter(op => op.pack === pack)
}

function normalize(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9^]+/g, ' ').trim()
}

function score(op, query) {
  const label = normalize(op.label)
  const key = normalize(op.key.replace(/_/g, ' '))
  if (label === query || key === query) return 100
  if (label.startsWith(query) || key.startsWith(query)) return 80
  if (op.keywords.some(k => normalize(k) === query)) return 70
  if (op.keywords.some(k => normalize(k).startsWith(query))) return 60
  if (label.includes(query)) return 50
  if (op.keywords.some(k => normalize(k).includes(query))) return 40
  if (normalize(op.category).includes(query)) return 20
  const words = query.split(' ')
  const hay = [label, key, ...op.keywords.map(normalize), normalize(op.category)].join(' ')
  if (words.length > 1 && words.every(w => hay.includes(w))) return 30
  return 0
}

// Ranks operations for a search box or the command palette. An empty query
// returns every operation in registry order.
export function searchOperations(query, options = {}) {
  const limit = options.limit ?? Infinity
  const pool = options.category ? operationsInCategory(options.category) : OPERATIONS
  const q = normalize(query)
  if (!q) return pool.slice(0, limit)
  return pool
    .map((op, index) => ({ op, index, s: score(op, q) }))
    .filter(hit => hit.s > 0)
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .slice(0, limit)
    .map(hit => hit.op)
}

// Command palette entries, all built from the registry.
export function commandPaletteItems(query = '', options = {}) {
  return searchOperations(query, options).map(op => ({
    id: op.id,
    title: op.label,
    subtitle: op.category,
    pack: op.pack,
    status: op.status,
    keywords: op.keywords,
  }))
}

// The registry entry behind a v1 Solve chip index.
export function operationForChip(index) {
  return solveChips().find(op => op.legacyMode === Number(index)) || getOperation('solve.auto')
}

// Pack routing (section 16). Auto asks the classifier which domain the input
// belongs to; every other operation names its own pack.
export function packForOperation(opId, text, classify) {
  const op = getOperation(opId) || getOperation('solve.auto')
  if (op.id === 'solve.auto') return classify ? classify(text) : 'algebra'
  return op.pack
}
