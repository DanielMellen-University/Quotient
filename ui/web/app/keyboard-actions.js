// QT-138: the pinned keyboard actions are separate from the template keys.
import { getOperation, packForOperation, searchOperations, validateOperationInputs } from './operation-registry.js'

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

const CONSTANTS = new Set(['pi', 'e', 'tau', 'inf', 'infinity', 'i'])
const TOKEN = /\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|[A-Za-z_\u0370-\u03ff][A-Za-z0-9_\u0370-\u03ff]*/g

function mapNames(text, fn) {
  return text.replace(TOKEN, (name, offset) => {
    if (/^\d/.test(name)) return name
    const call = /^\s*\(/.test(text.slice(offset + name.length))
    return call || CONSTANTS.has(name) ? name : fn(name)
  })
}

export function expressionVariables(text) {
  const vars = []
  mapNames(text, name => {
    if (!vars.includes(name)) vars.push(name)
    return name
  })
  return vars
}

function ungroup(text) {
  let s = text.trim()
  while (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0
    let whole = true
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++
      else if (s[i] === ')' && --depth === 0 && i < s.length - 1) { whole = false; break }
    }
    if (!whole) break
    s = s.slice(1, -1).trim()
  }
  return s
}

// Tangent input accepted by the calculus pack: a scalar function of x, or an
// implicit equation in x and y.
export function tangentCurve(text) {
  let curve = ungroup(text)
  if (!curve) throw new Error('Enter an expression or an equation.')
  if (curve.includes(',') || /[\[\]{}]/.test(curve)) {
    throw new Error('Tangent needs a scalar function of x or an equation in x and y. Tuples, lists, and matrices are not supported.')
  }
  if (/[<>≤≥≠!]/.test(curve)) throw new Error('Tangent needs an expression or a single equation, not an inequality.')
  if (/^tangent\s*\(/.test(curve)) throw new Error('Enter only the curve. Tangent will ask for the point.')
  const sides = curve.split('=')
  if (sides.length > 2 || sides.some(side => !side.trim())) throw new Error('Tangent needs a single equation with both sides filled in.')
  let implicit = false
  if (sides.length === 2) {
    const left = sides[0].trim()
    const right = sides[1].trim()
    const rv = expressionVariables(right)
    if ((left === 'y' || /^f\s*\(\s*x\s*\)$/.test(left)) && !rv.includes('y')) curve = ungroup(right)
    else implicit = true
  }
  const vars = expressionVariables(curve)
  const extra = vars.filter(v => implicit ? v !== 'x' && v !== 'y' : v !== 'x')
  if (extra.length) {
    throw new Error('Tangent supports ' + (implicit ? 'equations in x and y' : 'functions of x') + ' only; found ' + extra.join(', ') + '.')
  }
  if (implicit && !vars.includes('y')) throw new Error('An implicit equation for Tangent must contain y.')
  return { curve, implicit }
}

function scalar(value, label) {
  const s = String(value ?? '').trim()
  if (!s) throw new Error('Enter a value for ' + label + '.')
  if (/[,\[\]{}=<>]/.test(s)) throw new Error('Enter a single number for ' + label + ', not a tuple.')
  if (!/^[0-9A-Za-z+\-*/^().\s]+$/.test(s)) throw new Error('Enter a single number for ' + label + '.')
  return s
}

// Build the pack request from the registry entry. Input text is already
// normalized by the core parser for solve and tangent.
export function keyboardActionRequest(op, payload) {
  const text = String(payload.text ?? '').trim()
  if (!text) throw new Error('Enter an expression or an equation.')
  let source = text
  let values = {}
  let restore = value => value
  if (op.id === 'algebra.simplify') {
    values[op.inputs[0].name] = text
  } else if (op.id === 'algebra.solve_for') {
    const variable = payload.variable
    values = { [op.inputs[0].name]: text, [op.inputs[1].name]: variable }
    if (!variable) throw new Error('Choose a variable to solve for.')
    if (variable !== 'x') {
      const swap = value => mapNames(String(value), name => name === variable ? 'x' : name === 'x' ? variable : name)
      source = swap(text)
      restore = swap
    }
  } else if (op.id === 'calculus.tangent') {
    const { curve, implicit } = tangentCurve(text)
    const x = scalar(payload.x, 'x')
    const y = implicit ? scalar(payload.y, 'y') : null
    values = { [op.inputs[0].name]: curve, [op.inputs[1].name]: x }
    source = op.engineCommand + '(' + [curve, x, ...(implicit ? [y] : [])].join(', ') + ')'
  } else {
    throw new Error(op.label + ' is not available from the keyboard yet.')
  }
  const check = validateOperationInputs(op.id, values)
  if (!check.ok) {
    // The registry validator accepts ASCII variable names; Greek names are
    // swapped with x before the algebra pack receives the equation.
    const greekOnly = op.id === 'algebra.solve_for' && /^[\u0370-\u03ff][\u0370-\u03ff0-9_]*$/.test(payload.variable || '') &&
      check.errors.every(e => e.input === op.inputs[1].name)
    if (!greekOnly) throw new Error(check.errors[0].message)
  }
  return { op, pack: packForOperation(op.id, text), request: { v: 2, op: op.engineCommand, input: { source } }, restore }
}
