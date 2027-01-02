// QT-125: Symbolab keyboard templates as structured nodes.
// Each template builds a node with placeholder slots. Inserting it moves the
// caret into its first empty slot (see insertTemplate in math-edit.js).

import {
  ACCENT_MARKS, abs, accent, bigop, bracket, ceil, delim, derivative, emptyRow, floor, frac, logbase,
  matrix, MATRIX_EDIT_LIMIT, nthroot, paren, piecewise, row, sqrt, sub, subsup, sup, token, GREEK_KEY_TOKEN, SQUARE_DEFAULT_EXPONENT, KEYBOARD_CALL_PAIR, RECIPROCAL_DEFAULT_NUMERATOR,
} from './math-doc.js'
import { deleteExpressionSelection, setCaret } from './math-edit.js'

import { clearScientificExpression, insertExpressionDelimiter, insertNode, insertScientificDecimal, insertScientificDigit, insertScientificFactorial, insertTemplate } from './math-edit.js'

const id = name => token(name, 'identifier')
const num = value => token(String(value), 'number')
const sym = value => token(value, 'symbol')
const op = value => token(value, 'operator')

// Keep the mathematical source name separate from the visual Greek letter.
export const GREEK_LOWER_KEYS = Object.freeze([
  ['alpha', 'α'], ['beta', 'β'], ['gamma', 'γ'], ['delta', 'δ'],
  ['epsilon', 'ε'], ['zeta', 'ζ'], ['eta', 'η'], ['theta', 'θ'],
  ['iota', 'ι'], ['kappa', 'κ'], ['lambda', 'λ'], ['mu', 'μ'],
  ['nu', 'ν'], ['xi', 'ξ'], ['omicron', 'ο'], ['pi', 'π'],
  ['rho', 'ρ'], ['sigma', 'σ'], ['tau', 'τ'], ['upsilon', 'υ'],
  ['phi', 'φ'], ['chi', 'χ'], ['psi', 'ψ'], ['omega', 'ω'],
].map(([id, caption]) => Object.freeze({ id, caption, label: 'Lowercase Greek ' + id })))
// The screenshot uses eleven Latin-shaped capitals as literal letters.
// Keep the distinct capitals as named identifiers accepted by the lexer.
export const GREEK_UPPER_KEYS = Object.freeze([
  ['A', 'A', 'Alpha'], ['B', 'B', 'Beta'], ['Gamma', 'Γ'], ['Delta', 'Δ'],
  ['E', 'E', 'Epsilon'], ['Z', 'Z', 'Zeta'], ['H', 'H', 'Eta'], ['Theta', 'Θ'],
  ['K', 'K', 'Kappa'], ['Lambda', 'Λ'], ['M', 'M', 'Mu'], ['N', 'N', 'Nu'],
  ['Xi', 'Ξ'], ['Pi', 'Π'], ['P', 'P', 'Rho'], ['Sigma', 'Σ'],
  ['T', 'T', 'Tau'], ['Upsilon', 'Υ'], ['Phi', 'Φ'], ['X', 'X', 'Chi'],
  ['Psi', 'Ψ'], ['Omega', 'Ω'],
].map(([id, caption, name = id]) => Object.freeze({ id, caption, label: 'Uppercase Greek ' + name })))
const GREEK_KEY_IDS = new Set([...GREEK_LOWER_KEYS, ...GREEK_UPPER_KEYS].map(key => key.id))
// The same insertion IDs can appear in both Basic and this dedicated group.
export const TRIG_KEY_FAMILIES = Object.freeze([
  ['trig', 'Trigonometric functions', ['sin', 'cos', 'tan', 'cot', 'sec', 'csc']],
  ['hyperbolic', 'Hyperbolic functions', ['sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch']],
  ['inverse', 'Inverse trigonometric functions', ['arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc']],
  ['inverse-hyperbolic', 'Inverse hyperbolic functions', ['arcsinh', 'arccosh', 'arctanh', 'arccoth', 'arcsech', 'arccsch']],
].map(([id, label, keys]) => Object.freeze({ id, label, keys: Object.freeze(keys) })))

function fn(name) {
  return { nodes: [id(name), paren(emptyRow())], enter: 'body' }
}

function matrixTemplate(rows, cols) {
  return { nodes: [matrix(rows, cols)], enter: 'cell:0:0' }
}

const templates = new Map()

function add(name, tab, build, options = {}) {
  templates.set(name, { name, tab, build, ...options })
}

// Shared insertion IDs are independent of a template's primary tab: Greek
// pi and theta are also present in their alphabetical group.
export const PINNED_TOP_TEMPLATES = Object.freeze([
  ['square', 'Square', '□²', true],
  ['power', 'Power', '□^□', true],
  ['sqrt', 'Square root', '√□', true],
  ['nthroot', 'Nth root', 'ⁿ√□', true],
  ['fraction', 'Fraction', '□/□', true],
  ['logbase', 'Log with base', 'logᵦ', true],
  ['pi', 'Pi', 'π'],
  ['theta', 'Theta', 'θ'],
  ['infinity', 'Infinity', '∞'],
  ['integral', 'Integral', '∫'],
  ['ddx', 'Derivative d/dx', 'd/dx'],
].map(([id, label, caption, structured = false]) => Object.freeze({ id, label, caption, structured })))

// Pinned top row
add('square', 'pinned', () => {
  const exponent = num(2)
  exponent[SQUARE_DEFAULT_EXPONENT] = true
  return { nodes: [sup(emptyRow(), row([exponent]))], baseSlot: 'base' }
})
add('power', 'pinned', () => ({ nodes: [sup(emptyRow(), emptyRow())], baseSlot: 'base' }))
add('sqrt', 'pinned', () => ({ nodes: [sqrt(emptyRow())] }))
add('nthroot', 'pinned', () => ({ nodes: [nthroot(emptyRow(), emptyRow())] }))
add('fraction', 'pinned', () => ({ nodes: [frac(emptyRow(), emptyRow())] }))
add('logbase', 'pinned', () => ({ nodes: [logbase(emptyRow(), emptyRow())] }))
add('pi', 'pinned', () => ({ nodes: [sym('pi')] }))
add('theta', 'pinned', () => ({ nodes: [id('theta')] }))
add('infinity', 'pinned', () => ({ nodes: [sym('inf')] }))
add('integral', 'pinned', () => ({ nodes: [bigop('integral', {}, ['variable'])] }))
add('ddx', 'pinned', () => ({ nodes: [derivative('derivative', { variable: row([id('x')]) }, ['variable'])] }))

// Basic order is explicit because some keys (like sin) are shared by tabs.
export const BASIC_TEMPLATES = Object.freeze([
  ['>=', 'Greater than or equal to', '≥'],
  ['<=', 'Less than or equal to', '≤'],
  ['cdot', 'Multiplication dot', '⋅'],
  ['divide', 'Division fraction', '□/□', true],
  ['degrees', 'Degrees', '□°', true],
  ['paren', 'Parentheses', '(□)', true],
  ['abs', 'Absolute value', '|□|', true],
  ['compose', 'Function composition', 'f ∘ g', true],
  ['fx', 'Function f of x', 'f(□)', true],
  ['ln', 'Natural logarithm', 'ln(□)', true],
  ['exp', 'Exponential e to a power', 'e^□', true],
  ['prime', 'Prime derivative mark', '□′', true],
  ['partial', 'Partial derivative', '∂/∂□', true],
  ['definite-integral', 'Definite integral', '∫', true],
  ['limit', 'Limit', 'lim', true],
  ['sum', 'Sum', '∑', true],
  ['sin', 'Sine', 'sin(□)', true],
  ['cos', 'Cosine', 'cos(□)', true],
  ['tan', 'Tangent', 'tan(□)', true],
  ['cot', 'Cotangent', 'cot(□)', true],
  ['csc', 'Cosecant', 'csc(□)', true],
  ['sec', 'Secant', 'sec(□)', true],
].map(([id, label, caption, structured = false]) => Object.freeze({ id, label, caption, structured })))

// Basic tab
for (const rel of ['>=', '<=']) add(rel, 'basic', () => ({ nodes: [op(rel)] }))
add('cdot', 'basic', () => ({ nodes: [op('*')] }))
add('divide', 'basic', () => ({ nodes: [frac(emptyRow(), emptyRow())] }))
add('degrees', 'basic', () => ({ nodes: [sup(emptyRow(), row([sym('deg')]))], baseSlot: 'base' }))
add('paren', 'basic', () => ({ nodes: [paren(emptyRow())] }))
add('abs', 'basic', () => ({ nodes: [abs(emptyRow())] }))
// f(g(□)) preserves composition as nested calls in engine source.
add('compose', 'basic', () => ({
  nodes: [id('f'), paren(row([id('g'), paren(emptyRow())]))],
  focusPath: [{ index: 1, slot: 'body' }],
}))
add('fx', 'basic', () => fn('f'))
add('ln', 'basic', () => fn('ln'))
add('exp', 'basic', () => ({ nodes: [sup(row([sym('e')]), emptyRow())] }))
add('prime', 'basic', () => ({ nodes: [sup(emptyRow(), row([sym('prime')]))], baseSlot: 'base' }))
add('partial', 'basic', () => ({ nodes: [derivative('partial', {}, ['variable'])] }))
add('definite-integral', 'basic', () => ({ nodes: [bigop('integral', {}, ['lower', 'upper', 'variable'])] }))
add('limit', 'basic', () => ({ nodes: [bigop('limit', {}, ['lower', 'variable'])] }))
add('sum', 'basic', () => ({ nodes: [bigop('sum', {}, ['lower', 'upper', 'variable'])] }))
for (const name of ['sin', 'cos', 'tan', 'cot', 'csc', 'sec']) add(name, 'basic', () => fn(name))

// Greek tabs
for (const { id: name } of GREEK_LOWER_KEYS) {
  if (!templates.has(name)) add(name, 'greek-lower', () => ({ nodes: [id(name)] }))
}
for (const { id: name } of GREEK_UPPER_KEYS) {
  add(name, 'greek-upper', () => ({ nodes: [id(name)] }))
}

// sin cos tab
for (const { keys } of TRIG_KEY_FAMILIES) {
  for (const name of keys) add(name, 'sincos', () => fn(name), { cancelEmptyCall: true })
}

// Operators tab
add('piecewise-2', 'operators', () => ({ nodes: [piecewise([{ condition: emptyRow() }, { condition: emptyRow() }])] }))
add('piecewise-3', 'operators', () => ({ nodes: [piecewise([{ condition: emptyRow() }, { condition: emptyRow() }, { condition: emptyRow() }])] }))
add('piecewise-otherwise', 'operators', () => ({ nodes: [piecewise([{ condition: emptyRow() }], emptyRow())] }))
add('=', 'operators', () => ({ nodes: [op('=')] }))
add('divide-slash', 'operators', () => ({ nodes: [op('/')] }))
add('times', 'operators', () => ({ nodes: [op('*')] }))
for (const rel of ['<', '>']) add(rel, 'operators', () => ({ nodes: [op(rel)] }))
add('bracket', 'operators', () => ({ nodes: [bracket(emptyRow())] }))
add('mixed', 'operators', () => ({ nodes: [num(1), frac(emptyRow(), emptyRow())] }))
add('factorial', 'operators', () => ({ nodes: [sym('!')] }))
add('floor', 'operators', () => ({ nodes: [floor(emptyRow())] }))
add('ceil', 'operators', () => ({ nodes: [ceil(emptyRow())] }))

// Logic and sets tab. Keep the key metadata and its insertion in one place.
const logicFamilies = []
function logicFamily(id, label, definitions) {
  const keys = definitions.map(([id, caption, label, kind = 'operator']) => {
    if (Object.hasOwn(ACCENT_MARKS, kind)) {
      add(id, 'logic', () => ({ nodes: [accent(kind)], baseSlot: 'body', capturePrevious: false }))
    } else {
      add(id, 'logic', () => ({ nodes: [token(caption, kind)] }))
    }
    return Object.freeze({ id, caption, label })
  })
  logicFamilies.push(Object.freeze({ id, label, keys: Object.freeze(keys) }))
}

logicFamily('membership', 'Membership and inclusion', [
  ['in', '∈', 'Is an element of'],
  ['notin', '∉', 'Is not an element of'],
  ['subset', '⊂', 'Is a proper subset of'],
  ['subseteq', '⊆', 'Is a subset of'],
  ['superset', '⊃', 'Is a proper superset of'],
  ['superseteq', '⊇', 'Is a superset of'],
])

logicFamily('quantifiers', 'Quantifiers', [
  ['forall', '∀', 'For all', 'symbol'],
  ['exists', '∃', 'There exists', 'symbol'],
])

logicFamily('connectives', 'Logical connectives', [
  ['and', '∧', 'Logical and'],
  ['or', '∨', 'Logical or'],
  ['xor', '⊕', 'Exclusive or'],
  ['implies', '⇒', 'Implies'],
  ['not', '¬', 'Logical not', 'symbol'],
])

logicFamily('sets', 'Set operations', [
  ['union', '∪', 'Union'],
  ['intersection', '∩', 'Intersection'],
  ['emptyset', '∅', 'Empty set', 'symbol'],
  ['complement', '∁', 'Set complement', 'symbol'],
])

logicFamily('number-sets', 'Number sets', [
  ['number-set-n', 'ℕ', 'Natural numbers', 'symbol'],
  ['number-set-z', 'ℤ', 'Integers', 'symbol'],
  ['number-set-q', 'ℚ', 'Rational numbers', 'symbol'],
  ['number-set-r', 'ℝ', 'Real numbers', 'symbol'],
  ['number-set-c', 'ℂ', 'Complex numbers', 'symbol'],
])

logicFamily('accents', 'Conjugate and vector accents', [
  ['conjugate-bar', 'x̄', 'Conjugate bar', 'overline'],
  ['vector-arrow', 'v⃗', 'Vector arrow', 'vector'],
])

export const LOGIC_KEY_FAMILIES = Object.freeze(logicFamilies)

// Calculus uses shared insertions where the notation already exists.
export const CALCULUS_KEY_FAMILIES = Object.freeze([
  ['integrals', 'Integrals', [
    ['calculus-integral', '∫', 'Indefinite integral'],
    ['calculus-definite-integral', '∫ₐᵇ', 'Definite integral'],
    ['double-integral', '∬', 'Indefinite double integral'],
    ['bounded-double-integral', '∬ₐᵇ', 'Definite double integral'],
    ['triple-integral', '∭', 'Indefinite triple integral'],
    ['bounded-triple-integral', '∭ₐᵇ', 'Definite triple integral'],
  ]],
  ['aggregates', 'Sums and products', [
    ['calculus-sum', '∑', 'Summation'],
    ['product', '∏', 'Product'],
  ]],
  ['limits', 'Limits', [
    ['calculus-limit', 'lim', 'Limit at a point'],
    ['calculus-limit-infinity', 'lim→∞', 'Limit as x approaches infinity'],
    ['calculus-limit-right', 'lim→0⁺', 'Limit as x approaches zero from the right'],
    ['calculus-limit-left', 'lim→0⁻', 'Limit as x approaches zero from the left'],
  ]],
  ['derivatives', 'Derivatives', [
    ['calculus-ddx', 'd/dx', 'First derivative with respect to x'],
    ['second-derivative', 'd²/dx²', 'Second derivative with respect to x'],
    ['prime', 'f′', 'Prime derivative mark'],
    ['double-prime', 'f″', 'Double prime derivative mark'],
    ['calculus-partial', '∂/∂x', 'Partial derivative'],
  ]],
].map(([id, label, keys]) => Object.freeze({ id, label, keys: Object.freeze(
  keys.map(([id, caption, label]) => Object.freeze({ id, caption, label }))) })))

// Iterated integrals are nested applications, not a product of ∫ symbols.
function integralTemplate(depth, bounded) {
  const variables = ['x', 'y', 'z']
  let body
  for (let i = depth - 1; i >= 0; i--) {
    const slots = { body: body ? [body] : undefined, variable: [id(variables[i])] }
    body = bigop('integral', slots, bounded ? ['lower', 'upper', 'variable'] : ['variable'])
  }
  return {
    nodes: [body],
    ...(depth === 1 ? { baseSlot: 'body', capturePrevious: false } : {}),
    ...(depth > 1 ? { selectionSlotPath: Array(depth).fill('body') } : {}),
    ...(depth > 1 && !bounded ? { focusSlotPath: Array(depth).fill('body') } : {}),
  }
}

add('calculus-integral', 'calculus', () => integralTemplate(1, false))
add('calculus-definite-integral', 'calculus', () => integralTemplate(1, true))
add('double-integral', 'calculus', () => integralTemplate(2, false))
add('bounded-double-integral', 'calculus', () => integralTemplate(2, true))
add('triple-integral', 'calculus', () => integralTemplate(3, false))
add('bounded-triple-integral', 'calculus', () => integralTemplate(3, true))
function aggregateTemplate(name) {
  return {
    nodes: [bigop(name, { variable: [id('k')] }, ['lower', 'upper', 'variable'])],
    baseSlot: 'body', capturePrevious: false,
  }
}

add('calculus-sum', 'calculus', () => aggregateTemplate('sum'))
add('product', 'calculus', () => aggregateTemplate('product'))

function limitTemplate(target, side) {
  return {
    nodes: [bigop('limit', { variable: [id('x')], lower: target }, ['lower', 'variable'], side)],
    baseSlot: 'body', capturePrevious: false,
  }
}

add('calculus-limit', 'calculus', () => limitTemplate())
add('calculus-limit-infinity', 'calculus', () => limitTemplate([sym('inf')]))
add('calculus-limit-right', 'calculus', () => limitTemplate([num(0)], 'right'))
add('calculus-limit-left', 'calculus', () => limitTemplate([num(0)], 'left'))
function leibnizTemplate(order) {
  return {
    nodes: [derivative('derivative', {
      variable: [id('x')], ...(order === undefined ? {} : { order: [num(order)] }),
    })],
    baseSlot: 'body', capturePrevious: false,
  }
}

add('calculus-ddx', 'calculus', () => leibnizTemplate())
add('double-prime', 'calculus', () => ({ nodes: [sup(emptyRow(), [sym('double-prime')])], baseSlot: 'base' }))
add('second-derivative', 'calculus', () => leibnizTemplate(2))
add('calculus-partial', 'calculus', () => ({
  nodes: [derivative('partial', {}, ['variable'])], baseSlot: 'body', capturePrevious: false,
}))
add('subscript', 'calculus', () => ({ nodes: [sub(emptyRow(), emptyRow())], baseSlot: 'base' }))
add('subsup', 'calculus', () => ({ nodes: [subsup(emptyRow(), emptyRow(), emptyRow())], baseSlot: 'base' }))

// Matrix tab: use the same dimensions for the keys and their insertions.
export const MATRIX_PRESETS = Object.freeze([
  ...Array.from({ length: 4 }, (_, i) => ['matrix-' + (i + 2) + 'x' + (i + 2), i + 2, i + 2, 'Matrix']),
  ...Array.from({ length: 5 }, (_, i) => ['row-vector-' + (i + 2), 1, i + 2, 'Row vector']),
  ...Array.from({ length: 6 }, (_, i) => ['column-vector-' + (i + 2), i + 2, 1, 'Column vector']),
].map(([id, rows, cols, family]) => Object.freeze({ id, rows, cols, family })))
for (const { id, rows, cols } of MATRIX_PRESETS) add(id, 'matrix', () => matrixTemplate(rows, cols))
export function insertSizedMatrix(doc, rows, cols) {
  if (![rows, cols].every(n => Number.isInteger(n) && n >= 1 && n <= MATRIX_EDIT_LIMIT)) return false
  return insertTemplate(doc, matrix(rows, cols))
}

// Numeric keypad
// Physical calculator order, separate from the internal template inventory.
export const SCIENTIFIC_DIGITS = Object.freeze([
  '7', '8', '9', '4', '5', '6', '1', '2', '3', '0',
])

for (let d = 0; d <= 9; d++) add(String(d), 'numeric', () => ({ nodes: [num(d)] }))
add('decimal', 'numeric', () => ({ nodes: [num('0.')] }))
for (const o of ['+', '-']) add(o, 'numeric', () => ({ nodes: [op(o)] }))

const scientificKeys = new Map()
function scientificKey(key, caption, label, apply) {
  scientificKeys.set(key, Object.freeze({ key, caption, label, apply }))
}
for (const digit of SCIENTIFIC_DIGITS) {
  scientificKey(digit, digit, digit, doc => insertScientificDigit(doc, digit))
}
scientificKey('decimal', '.', 'Decimal point', insertScientificDecimal)

for (const name of ['x', 'y']) {
  scientificKey(name, name, name, doc => insertTemplate(doc, id(name)))
}

for (const [key, caption, label, value] of [
  ['plus', '+', 'Add', '+'], ['minus', '−', 'Subtract', '-'],
  ['multiply', '×', 'Multiply', '*'],
]) {
  scientificKey(key, caption, label, doc => insertTemplate(doc, op(value)))
}

// The keypad can construct an equation in either workspace; the existing
// Solve submit control evaluates the completed expression.
scientificKey('equals', '=', 'Equals sign', doc => insertTemplate(doc, op('=')))

scientificKey('open', '(', 'Open parentheses', doc => insertExpressionDelimiter(doc, '('))
scientificKey('close', ')', 'Close parentheses', doc => insertExpressionDelimiter(doc, ')'))

scientificKey('divide', '÷', 'Divide', doc => insertTemplate(doc, frac(), { baseSlot: 'numerator' }))

function scientificTemplate(key, caption, label, template = key) {
  scientificKey(key, caption, label, doc => insertTemplateByName(doc, template, { insertNode, insertTemplate }))
}
scientificTemplate('power', 'xʸ', 'Power')
scientificTemplate('square', 'x²', 'Square')

scientificTemplate('sqrt', '√x', 'Square root')
scientificTemplate('root', 'ⁿ√x', 'Nth root', 'nthroot')
scientificTemplate('absolute', '|x|', 'Absolute value', 'abs')

scientificTemplate('pi', 'π', 'Pi')
scientificTemplate('log', 'logᵦ', 'Log with base', 'logbase')
scientificKey('factorial', 'x!', 'Factorial', insertScientificFactorial)
scientificKey('inverse', '1/x', 'Reciprocal', doc => {
  const one = num(1)
  one[RECIPROCAL_DEFAULT_NUMERATOR] = true
  const value = frac([one])
  return insertTemplate(doc, value, { baseSlot: 'denominator' })
})

scientificKey('clear', 'C', 'Clear expression', clearScientificExpression)

export const SCIENTIFIC_KEYS = Object.freeze([
  ['7', '8', '9', 'divide', 'clear'],
  ['4', '5', '6', 'multiply', 'power'],
  ['1', '2', '3', 'minus', 'sqrt'],
  ['0', 'decimal', 'equals', 'plus', 'pi'],
  ['open', 'close', 'x', 'y', 'absolute'],
  ['square', 'root', 'log', 'factorial', 'inverse'],
].flat().map(key => {
  const { caption, label } = scientificKeys.get(key)
  return Object.freeze({ key, caption, label })
}))

export function insertScientificKey(doc, key) {
  return scientificKeys.get(key)?.apply(doc) ?? false
}

export const TEMPLATES = templates

export function templateNames() {
  return [...templates.keys()]
}

export function templateInfo(name) {
  const t = templates.get(name)
  if (!t) throw new Error('unknown template ' + name)
  return { name: t.name, tab: t.tab }
}

// Builds the template content: { nodes, baseSlot }.
export function buildTemplate(name) {
  const t = templates.get(name)
  if (!t) throw new Error('unknown template ' + name)
  const built = t.build()
  return {
    nodes: built.nodes,
    baseSlot: built.baseSlot || null,
    ...(built.capturePrevious === false ? { capturePrevious: false } : {}),
    ...(built.focusPath ? { focusPath: built.focusPath } : {}),
    ...(built.focusSlotPath ? { focusSlotPath: built.focusSlotPath } : {}),
    ...(built.selectionSlotPath ? { selectionSlotPath: built.selectionSlotPath } : {}),
  }
}

// Inserts a keyboard template at the caret. Multi-node templates insert each
// node in order; the caret ends in the first empty slot of the structure.
export function insertTemplateByName(doc, name, edit) {
  const built = buildTemplate(name)
  const nodes = built.nodes
  if (templates.get(name).cancelEmptyCall) {
    const pair = Symbol(name)
    for (const node of nodes) node[KEYBOARD_CALL_PAIR] = pair
  }
  if (nodes.length === 1) {
    if (GREEK_KEY_IDS.has(name)) nodes[0][GREEK_KEY_TOKEN] = true
    edit.insertTemplate(doc, nodes[0], {
      baseSlot: built.baseSlot, capturePrevious: built.capturePrevious,
      focusSlotPath: built.focusSlotPath, selectionSlotPath: built.selectionSlotPath,
    })
    return doc
  }
  // Calls are multiple adjacent nodes, but one editor action. Remove the
  // same visible selection envelope as a single-node template before
  // inserting any of the call, including selections spanning two slots.
  deleteExpressionSelection(doc)
  let structured = null
  for (const node of nodes) {
    if (slotCount(node) > 0 && !structured) {
      structured = node
      const wrapper = built.focusPath && [...doc.caret.path, { index: doc.caret.offset, slot: 'body' }]
      edit.insertTemplate(doc, node, { baseSlot: built.baseSlot })
      if (wrapper) setCaret(doc, wrapper.concat(built.focusPath), 0)
    } else {
      edit.insertNode(doc, node)
    }
  }
  return doc
}

function slotCount(node) {
  return node.type === 'token' || node.type === 'placeholder' ? 0 : 1
}
