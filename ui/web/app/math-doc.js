// QT-125: structured math document tree edited by the WYSIWYG editor.
// The tree is the source of truth; engine source, plain text, and LaTeX are
// derived from it (docs/V2_ARCHITECTURE.md, section 19).
//
// Node kinds and their slots:
//   row          ordered children
//   token        none (kind: number, identifier, operator, symbol)
//   placeholder  none (the single child of an empty slot)
//   frac         numerator, denominator
//   sup          base, upper
//   sub          base, lower
//   subsup       base, lower, upper
//   sqrt         radicand
//   nthroot      index, radicand
//   logbase      base, argument
//   paren, bracket, abs, floor, ceil   body
//   overline, vector                    body
//   bigop        body, lower, upper, variable (integral, sum, product, limit)
//   derivative   body, variable, order (derivative, partial)
//   piecewise    value:i and condition:i per branch, otherwise when present
//   matrix       cell:r:c for each cell, fixed rows and columns
//
// Every slot holds a row. A row is empty only when it holds one placeholder.
// A cursor path is a list of steps { index, slot } from the root row down to
// the row that holds the caret; the caret offset is a gap between children.

export const DELIMITERS = ['paren', 'bracket', 'abs', 'floor', 'ceil']
export const BIGOPS = ['integral', 'sum', 'product', 'limit']
export const LIMIT_SIGNS = Object.freeze({ left: '-', right: '+' })

export function limitApproachSign(node) {
  return node?.type === 'bigop' && node.op === 'limit' && Object.hasOwn(LIMIT_SIGNS, node.side)
    ? LIMIT_SIGNS[node.side]
    : ''
}
export const DERIVATIVES = ['derivative', 'partial']
export const LOGIC_INFIX_GLYPHS = '∈∉⊂⊆⊃⊇∧∨⊕⇒∪∩'
export const LOGIC_PREFIX_GLYPHS = '∀∃¬∁'
export const LOGIC_LATEX = Object.freeze({
  '∈': 'in', '∉': 'notin', '⊂': 'subset', '⊆': 'subseteq', '⊃': 'supset', '⊇': 'supseteq',
  '∧': 'land', '∨': 'lor', '⊕': 'oplus', '⇒': 'Rightarrow', '∪': 'cup', '∩': 'cap',
  '∀': 'forall', '∃': 'exists', '¬': 'neg', '∁': 'complement', '∅': 'emptyset',
})
export const NUMBER_SET_LETTERS = Object.freeze({ 'ℕ': 'N', 'ℤ': 'Z', 'ℚ': 'Q', 'ℝ': 'R', 'ℂ': 'C' })
export const ACCENT_MARKS = Object.freeze({ overline: '\u0304', vector: '\u20d7' })
export const MATRIX_EDIT_LIMIT = 16
export const TOKEN_KINDS = ['number', 'identifier', 'operator', 'symbol']

// Editor-only provenance for the Square button's automatic 2. Symbols stay
// out of engine and clipboard JSON but survive ordinary local undo snapshots.
export const SQUARE_DEFAULT_EXPONENT = Symbol('square default exponent')
export const RECIPROCAL_DEFAULT_NUMERATOR = Symbol('reciprocal default numerator')

// A Greek keyboard key is one visible glyph, even when its source is a name.
export const GREEK_KEY_TOKEN = Symbol('Greek keyboard glyph')

// Editor-only pairing between a virtual key's generated name and argument
// shell. Symbol-keyed provenance stays out of engine and clipboard JSON.
export const KEYBOARD_CALL_PAIR = Symbol('keyboard call pair')

const SYMBOL_WORDS = new Set(['pi', 'inf', 'infinity', 'e', 'i'])

export function typingWordKind(text) {
  return SYMBOL_WORDS.has(text) ? 'symbol' : 'identifier'
}

// A call-shaped editor operand is a same-row identifier and argument group.
// Insertion and serialization must agree about which groups belong to it.
export function isCallPair(head, argumentGroup) {
  return head?.type === 'token' && head.kind === 'identifier' &&
    (argumentGroup?.type === 'paren' || argumentGroup?.type === 'bracket')
}

export function placeholder() {
  return { type: 'placeholder' }
}

export function emptyRow() {
  return { type: 'row', children: [placeholder()] }
}

export function token(value, kind = 'symbol') {
  if (typeof value !== 'string' || value.length === 0) throw new Error('token value must be a non-empty string')
  if (!TOKEN_KINDS.includes(kind)) throw new Error('unknown token kind ' + kind)
  return { type: 'token', kind, value }
}

export function row(children = []) {
  const list = children.map(cloneNode)
  return list.length === 0 ? emptyRow() : { type: 'row', children: list }
}

function slotRow(value) {
  if (value === undefined || value === null) return emptyRow()
  if (Array.isArray(value)) return row(value)
  if (value.type === 'row') return cloneNode(value)
  return row([value])
}

export function frac(numerator, denominator) {
  return { type: 'frac', numerator: slotRow(numerator), denominator: slotRow(denominator) }
}

export function sup(base, upper) {
  return { type: 'sup', base: slotRow(base), upper: slotRow(upper) }
}

// The Basic buttons carry a fixed postfix mark, not a user-entered
// exponent. A typed identifier such as "deg" is not a preset.
export function presetPostfix(node) {
  if (node?.type !== 'sup' || node.upper.children.length !== 1) return null
  const mark = node.upper.children[0]
  return mark.type === 'token' && mark.kind === 'symbol' &&
    ['deg', 'prime', 'double-prime'].includes(mark.value) ? mark.value : null
}

// Editor rendering and clipboard text must show the same mathematical
// grouping for a postfix applied to compound selections.
export function postfixBaseIsAtomic(base) {
  return base.children.length === 1 &&
    ['token', 'placeholder', 'paren', 'bracket', 'abs', 'floor', 'ceil', 'sqrt', 'nthroot'].includes(base.children[0].type)
}

export function sub(base, lower) {
  return { type: 'sub', base: slotRow(base), lower: slotRow(lower) }
}

export function subsup(base, lower, upper) {
  return { type: 'subsup', base: slotRow(base), lower: slotRow(lower), upper: slotRow(upper) }
}

export function sqrt(radicand) {
  return { type: 'sqrt', radicand: slotRow(radicand) }
}

export function nthroot(index, radicand) {
  return { type: 'nthroot', index: slotRow(index), radicand: slotRow(radicand) }
}

export function logbase(base, argument) {
  return { type: 'logbase', base: slotRow(base), argument: slotRow(argument) }
}

export function delim(kind, body) {
  if (!DELIMITERS.includes(kind)) throw new Error('unknown delimiter ' + kind)
  return { type: kind, body: slotRow(body) }
}

export const paren = body => delim('paren', body)
export const bracket = body => delim('bracket', body)
export const abs = body => delim('abs', body)
export const floor = body => delim('floor', body)
export const ceil = body => delim('ceil', body)

export function accent(kind, body) {
  if (!Object.hasOwn(ACCENT_MARKS, kind)) throw new Error('unknown accent ' + kind)
  return { type: kind, body: slotRow(body) }
}

// slots lists which optional slots exist: lower, upper, variable.
export function bigop(op, slots = {}, present = null, side) {
  if (!BIGOPS.includes(op)) throw new Error('unknown big operator ' + op)
  const node = { type: 'bigop', op, body: slotRow(slots.body) }
  if (side !== undefined) {
    if (op !== 'limit' || !Object.hasOwn(LIMIT_SIGNS, side)) throw new Error('invalid limit approach side')
    node.side = side
  }
  const has = present || ['lower', 'upper', 'variable'].filter(name => slots[name] !== undefined)
  for (const name of ['lower', 'upper', 'variable']) {
    if (has.includes(name)) node[name] = slotRow(slots[name])
  }
  if (side !== undefined && (!node.variable || !node.lower)) throw new Error('limit approach needs a variable and point')
  return node
}

export function derivative(kind, slots = {}, present = null) {
  if (!DERIVATIVES.includes(kind)) throw new Error('unknown derivative kind ' + kind)
  const node = { type: 'derivative', kind, body: slotRow(slots.body) }
  const has = present || ['variable', 'order'].filter(name => slots[name] !== undefined)
  for (const name of ['variable', 'order']) {
    if (has.includes(name)) node[name] = slotRow(slots[name])
  }
  return node
}

// branches: [{ value, condition }], condition null marks an otherwise branch.
export function piecewise(branches, otherwise) {
  const node = {
    type: 'piecewise',
    branches: branches.map(b => ({ value: slotRow(b.value), condition: b.condition === null ? null : slotRow(b.condition) })),
  }
  if (otherwise !== undefined) node.otherwise = slotRow(otherwise)
  return node
}

export function matrix(rows, cols, cells = []) {
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1) throw new Error('matrix size must be positive integers')
  const grid = []
  for (let r = 0; r < rows; r++) {
    const line = []
    for (let c = 0; c < cols; c++) line.push(slotRow(cells[r] ? cells[r][c] : undefined))
    grid.push(line)
  }
  return { type: 'matrix', rows, cols, cells: grid }
}

// Source spans attached by the typing parser (start, end) survive cloning.
function keepRange(node, copy) {
  if (node.start !== undefined) copy.start = node.start
  if (node.end !== undefined) copy.end = node.end
  return copy
}

export function cloneNode(node) {
  if (node.type === 'row') return keepRange(node, { type: 'row', children: node.children.map(cloneNode) })
  if (node.type === 'token') {
    const copy = { type: 'token', kind: node.kind, value: node.value }
    if (node[SQUARE_DEFAULT_EXPONENT]) copy[SQUARE_DEFAULT_EXPONENT] = true
    if (node[GREEK_KEY_TOKEN]) copy[GREEK_KEY_TOKEN] = true
    if (node[KEYBOARD_CALL_PAIR]) copy[KEYBOARD_CALL_PAIR] = node[KEYBOARD_CALL_PAIR]
    if (node[RECIPROCAL_DEFAULT_NUMERATOR]) copy[RECIPROCAL_DEFAULT_NUMERATOR] = true
    return keepRange(node, copy)
  }
  if (node.type === 'placeholder') return { type: 'placeholder' }
  const copy = { ...node }
  for (const name of slotNames(node)) setSlot(copy, name, cloneNode(getSlot(node, name)))
  if (node.type === 'piecewise') copy.branches = node.branches.map(b => ({ value: cloneNode(b.value), condition: b.condition === null ? null : cloneNode(b.condition) }))
  if (node.type === 'matrix') copy.cells = node.cells.map(line => line.map(cloneNode))
  return keepRange(node, copy)
}

// Slot names in navigation order (left to right, top to bottom reading order).
export function slotNames(node) {
  switch (node.type) {
    case 'frac': return ['numerator', 'denominator']
    case 'sup': return ['base', 'upper']
    case 'sub': return ['base', 'lower']
    case 'subsup': return ['base', 'lower', 'upper']
    case 'sqrt': return ['radicand']
    case 'nthroot': return ['index', 'radicand']
    case 'logbase': return ['base', 'argument']
    case 'paren': case 'bracket': case 'abs': case 'floor': case 'ceil':
    case 'overline': case 'vector': return ['body']
    case 'bigop': return ['lower', 'upper', 'body', 'variable'].filter(name => name === 'body' || node[name] !== undefined)
    case 'derivative': return ['body', 'variable', 'order'].filter(name => name === 'body' || node[name] !== undefined)
    case 'piecewise': {
      const names = []
      node.branches.forEach((b, i) => {
        names.push('value:' + i)
        if (b.condition !== null) names.push('condition:' + i)
      })
      if (node.otherwise !== undefined) names.push('otherwise')
      return names
    }
    case 'matrix': {
      const names = []
      for (let r = 0; r < node.rows; r++) for (let c = 0; c < node.cols; c++) names.push('cell:' + r + ':' + c)
      return names
    }
    default: return []
  }
}

export function getSlot(node, name) {
  if (node.type === 'piecewise') {
    if (name === 'otherwise') return node.otherwise
    const [kind, i] = name.split(':')
    const branch = node.branches[Number(i)]
    if (!branch) return undefined
    return kind === 'value' ? branch.value : branch.condition === null ? undefined : branch.condition
  }
  if (node.type === 'matrix') {
    const [, r, c] = name.split(':')
    const line = node.cells[Number(r)]
    return line ? line[Number(c)] : undefined
  }
  return node[name]
}

export function setSlot(node, name, value) {
  if (node.type === 'piecewise') {
    if (name === 'otherwise') { node.otherwise = value; return }
    const [kind, i] = name.split(':')
    node.branches[Number(i)][kind] = value
    return
  }
  if (node.type === 'matrix') {
    const [, r, c] = name.split(':')
    node.cells[Number(r)][Number(c)] = value
    return
  }
  node[name] = value
}

// Direct matrix cell source cannot distinguish these bare tokens from
// delimiters. Commas inside an actual argument/list node are not bare.
export function hasMatrixCellSeparator(row) {
  return row.children.some(node => node.type === 'token' && /[,;]/.test(node.value))
}

export function isEmptyRow(r) {
  return r.children.length === 1 && r.children[0].type === 'placeholder'
}

export function clonePath(path) {
  return path.map(step => ({ index: step.index, slot: step.slot }))
}

export function pathKey(path) {
  return path.map(step => step.index + '.' + step.slot).join('/')
}

export function samePath(a, b) {
  return a.length === b.length && a.every((step, i) => step.index === b[i].index && step.slot === b[i].slot)
}

export function samePos(a, b) {
  return a.offset === b.offset && samePath(a.path, b.path)
}

// Returns the row at path, or null when the path does not resolve.
export function rowAt(root, path) {
  let current = root
  for (const step of path) {
    if (!current || current.type !== 'row') return null
    const child = current.children[step.index]
    if (!child) return null
    const slot = getSlot(child, step.slot)
    if (!slot || slot.type !== 'row') return null
    current = slot
  }
  return current && current.type === 'row' ? current : null
}

// Parent link of a row: the node that owns the slot and the slot name.
export function parentOf(root, path) {
  if (path.length === 0) return null
  const parentRow = rowAt(root, path.slice(0, -1))
  const step = path[path.length - 1]
  if (!parentRow) return null
  const node = parentRow.children[step.index]
  if (!node) return null
  return { row: parentRow, index: step.index, node, slot: step.slot }
}

export function createDocument(root) {
  const doc = {
    root: root ? slotRow(root) : emptyRow(),
    caret: { path: [], offset: 0 },
    anchor: null,
  }
  const r = doc.root
  doc.caret.offset = isEmptyRow(r) ? 0 : r.children.length
  return doc
}

export function cloneDocument(doc) {
  return {
    root: cloneNode(doc.root),
    caret: { path: clonePath(doc.caret.path), offset: doc.caret.offset },
    anchor: doc.anchor ? { path: clonePath(doc.anchor.path), offset: doc.anchor.offset } : null,
  }
}

function checkRow(r, path, errors, depth) {
  const here = pathKey(path) || 'root'
  if (!r || typeof r !== 'object' || r.type !== 'row' || !Array.isArray(r.children)) {
    errors.push(here + ': slot does not hold a row')
    return
  }
  if (depth > 64) {
    errors.push(here + ': nesting deeper than 64')
    return
  }
  if (r.children.length === 0) errors.push(here + ': empty row without a placeholder')
  const holders = r.children.filter(child => child && child.type === 'placeholder')
  if (holders.length > 0 && r.children.length !== 1) errors.push(here + ': placeholder beside other children')
  r.children.forEach((child, index) => {
    if (!child || typeof child !== 'object') { errors.push(here + ': missing child ' + index); return }
    if (child.type === 'placeholder') return
    if (child.type === 'row') { errors.push(here + ': nested row at ' + index); return }
    if (child.type === 'token') {
      if (typeof child.value !== 'string' || child.value.length === 0) errors.push(here + ': token ' + index + ' has no value')
      if (!TOKEN_KINDS.includes(child.kind)) errors.push(here + ': token ' + index + ' has unknown kind')
      return
    }
    const names = slotNames(child)
    if (names.length === 0) { errors.push(here + ': unknown node type ' + child.type + ' at ' + index); return }
    if (child.type === 'matrix') {
      if (!Array.isArray(child.cells) || child.cells.length !== child.rows || child.cells.some(line => !Array.isArray(line) || line.length !== child.cols)) {
        errors.push(here + ': matrix at ' + index + ' is not ' + child.rows + ' by ' + child.cols)
        return
      }
    }
    if (child.type === 'piecewise' && (!Array.isArray(child.branches) || child.branches.length === 0)) {
      errors.push(here + ': piecewise at ' + index + ' has no branches')
      return
    }
    for (const slot of names) {
      checkRow(getSlot(child, slot), path.concat([{ index, slot }]), errors, depth + 1)
    }
  })
}

function checkPos(root, pos, label, errors) {
  if (!pos || !Array.isArray(pos.path) || !Number.isInteger(pos.offset)) {
    errors.push(label + ': malformed position')
    return
  }
  const r = rowAt(root, pos.path)
  if (!r) { errors.push(label + ': path does not resolve to a slot'); return }
  const max = isEmptyRow(r) ? 0 : r.children.length
  if (pos.offset < 0 || pos.offset > max) errors.push(label + ': offset ' + pos.offset + ' outside 0..' + max)
}

// Invariant checker. Returns { ok, errors }.
export function validateDocument(doc) {
  const errors = []
  if (!doc || typeof doc !== 'object') return { ok: false, errors: ['document missing'] }
  checkRow(doc.root, [], errors, 0)
  checkPos(doc.root, doc.caret, 'caret', errors)
  if (doc.anchor !== null && doc.anchor !== undefined) checkPos(doc.root, doc.anchor, 'anchor', errors)
  return { ok: errors.length === 0, errors }
}

export function assertValid(doc) {
  const result = validateDocument(doc)
  if (!result.ok) throw new Error('invalid math document: ' + result.errors.join('; '))
  return doc
}
