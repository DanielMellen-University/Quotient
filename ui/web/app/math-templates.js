// QT-125: Symbolab keyboard templates as structured nodes.
// Each template builds a node with placeholder slots. Inserting it moves the
// caret into its first empty slot (see insertTemplate in math-edit.js).

import {
  abs, bigop, bracket, ceil, delim, derivative, emptyRow, floor, frac, logbase,
  matrix, nthroot, paren, piecewise, row, sqrt, sub, subsup, sup, token, SQUARE_DEFAULT_EXPONENT, RECIPROCAL_DEFAULT_NUMERATOR,
} from './math-doc.js'

import { clearScientificExpression, insertExpressionDelimiter, insertNode, insertScientificDecimal, insertScientificDigit, insertScientificFactorial, insertTemplate } from './math-edit.js'

const id = name => token(name, 'identifier')
const num = value => token(String(value), 'number')
const sym = value => token(value, 'symbol')
const op = value => token(value, 'operator')

const GREEK_LOWER = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'omicron', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega']
const GREEK_UPPER = ['Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega']
const TRIG = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch',
  'arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc', 'arcsinh', 'arccosh', 'arctanh', 'arccoth', 'arcsech', 'arccsch']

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

// Basic tab
for (const rel of ['>=', '<=']) add(rel, 'basic', () => ({ nodes: [op(rel)] }))
add('cdot', 'basic', () => ({ nodes: [op('*')] }))
add('divide', 'basic', () => ({ nodes: [frac(emptyRow(), emptyRow())] }))
add('degrees', 'basic', () => ({ nodes: [sup(emptyRow(), row([sym('deg')]))], baseSlot: 'base' }))
add('paren', 'basic', () => ({ nodes: [paren(emptyRow())] }))
add('abs', 'basic', () => ({ nodes: [abs(emptyRow())] }))
add('compose', 'basic', () => ({ nodes: [sym('compose')] }))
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
for (const name of GREEK_LOWER) add(name, 'greek-lower', () => ({ nodes: [name === 'pi' ? sym('pi') : id(name)] }))
for (const name of GREEK_UPPER) add(name, 'greek-upper', () => ({ nodes: [id(name)] }))

// sin cos tab
for (const name of TRIG) add(name, 'sincos', () => fn(name))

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

// Logic and sets tab
for (const name of ['in', 'notin', 'forall', 'exists', 'and', 'or', 'not', 'xor', 'union', 'intersection', 'subset', 'emptyset']) {
  add(name, 'logic', () => ({ nodes: [id(name)] }))
}

// Calculus tab
add('double-integral', 'calculus', () => ({ nodes: [bigop('integral', {}, ['variable']), bigop('integral', {}, ['variable'])] }))
add('triple-integral', 'calculus', () => ({ nodes: [bigop('integral', {}, ['variable']), bigop('integral', {}, ['variable']), bigop('integral', {}, ['variable'])] }))
add('product', 'calculus', () => ({ nodes: [bigop('product', {}, ['lower', 'upper', 'variable'])] }))
add('second-derivative', 'calculus', () => ({ nodes: [derivative('derivative', { variable: row([id('x')]), order: row([num(2)]) }, ['variable', 'order'])] }))
add('subscript', 'calculus', () => ({ nodes: [sub(emptyRow(), emptyRow())], baseSlot: 'base' }))
add('subsup', 'calculus', () => ({ nodes: [subsup(emptyRow(), emptyRow(), emptyRow())], baseSlot: 'base' }))

// Matrix tab
for (let n = 2; n <= 5; n++) add('matrix-' + n + 'x' + n, 'matrix', () => matrixTemplate(n, n))
for (let n = 2; n <= 6; n++) add('row-vector-' + n, 'matrix', () => matrixTemplate(1, n))
for (let n = 2; n <= 7; n++) add('column-vector-' + n, 'matrix', () => matrixTemplate(n, 1))
add('matrix-custom', 'matrix', () => matrixTemplate(2, 3))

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
  return { nodes: built.nodes, baseSlot: built.baseSlot || null }
}

// Inserts a keyboard template at the caret. Multi-node templates insert each
// node in order; the caret ends in the first empty slot of the structure.
export function insertTemplateByName(doc, name, edit) {
  const built = buildTemplate(name)
  const nodes = built.nodes
  if (nodes.length === 1) {
    edit.insertTemplate(doc, nodes[0], { baseSlot: built.baseSlot })
    return doc
  }
  let structured = null
  for (const node of nodes) {
    if (slotCount(node) > 0 && !structured) {
      structured = node
      edit.insertTemplate(doc, node, { baseSlot: built.baseSlot })
    } else {
      edit.insertNode(doc, node)
    }
  }
  return doc
}

function slotCount(node) {
  return node.type === 'token' || node.type === 'placeholder' ? 0 : 1
}
