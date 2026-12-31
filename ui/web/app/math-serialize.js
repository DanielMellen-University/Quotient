// QT-125: serializers from the structured math document to engine source,
// readable plain text, LaTeX, and the JSON tree form.

import { ACCENT_MARKS, BIGOPS, DERIVATIVES, LOGIC_LATEX, NUMBER_SET_LETTERS, TOKEN_KINDS, getSlot, isCallPair, isEmptyRow, limitApproachSign, pathKey, postfixBaseIsAtomic, presetPostfix, slotNames } from './math-doc.js'

const RELATIONS = ['=', '<', '>', '<=', '>=']
const GREEK = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'omicron', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega',
  'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega']

function isSeparator(node) {
  return node.type === 'token' && (node.kind === 'operator' || RELATIONS.includes(node.value) || node.value === ',')
}

function splitRow(children) {
  const operands = []
  const operators = []
  let current = []
  children.forEach((child, index) => {
    const prev = children[index - 1]
    const prefix = child.type === 'token' && (child.value === '-' || child.value === '+') &&
      (index === 0 || isSeparator(prev) || (prev.type === 'token' && (prev.value === '-' || prev.value === '+') && index > 0 && false))
    if (isSeparator(child) && !prefix) {
      operands.push(current)
      operators.push(child.value)
      current = []
    } else {
      current.push(child)
    }
  })
  operands.push(current)
  return { operands, operators }
}

function emptySlotPaths(root) {
  const out = []
  const visitRow = (r, path) => {
    if (isEmptyRow(r)) { out.push({ path: pathKey(path) || 'root', steps: path.map(s => ({ ...s })) }); return }
    r.children.forEach((child, index) => {
      for (const slot of slotNames(child)) visitRow(getSlot(child, slot), path.concat([{ index, slot }]))
    })
  }
  visitRow(root, [])
  return out
}

export function emptySlots(doc) {
  return emptySlotPaths(doc.root ? doc.root : doc)
}

function singleToken(r) {
  return !isEmptyRow(r) && r.children.length === 1 && r.children[0].type === 'token' ? r.children[0] : null
}

function engineBase(base) {
  const text = engineRow(base)
  const only = singleToken(base)
  if (only && (only.kind === 'number' || only.kind === 'identifier')) return text
  if (!isEmptyRow(base) && base.children.length === 1) {
    const t = base.children[0].type
    if (['paren', 'bracket', 'abs', 'floor', 'ceil', 'sqrt', 'nthroot', 'matrix', 'frac'].includes(t)) return text
  }
  return '(' + text + ')'
}

function notationSuffix(node) {
  const preset = presetPostfix(node)
  return preset === 'deg' ? '°' : preset === 'prime' ? '′' : preset === 'double-prime' ? '″' : null
}

let preserveDegreeMarks = false
function serializedPower(node, base, exponent) {
  if (notationSuffix(node) === '°') {
    if (!base) return '°'
    return preserveDegreeMarks ? '(' + base + ')°' : '(' + base + ' * pi / 180)'
  }
  if (notationSuffix(node)) return base + notationSuffix(node)
  return base + '^' + exponent
}

function engineExponent(upper) {
  const only = singleToken(upper)
  if (only && (only.kind === 'number' || only.kind === 'identifier')) return only.value
  if (!isEmptyRow(upper) && upper.children.length === 1 && ['paren', 'bracket'].includes(upper.children[0].type)) return engineRow(upper)
  return '(' + engineRow(upper) + ')'
}

function engineSubscript(node) {
  const base = singleToken(node.base)
  const lower = singleToken(node.lower)
  if (base && lower && base.kind === 'identifier' && /^[A-Za-z0-9]+$/.test(lower.value)) return base.value + '_' + lower.value
  return engineRow(node.base) + '_' + engineRow(node.lower)
}

function directedLimitSource(node, write) {
  return 'limit(' + write(node.body) + ', ' + write(node.variable) + ' -> ' +
    write(node.lower) + limitApproachSign(node) + ')'
}

function engineBigop(node) {
  const body = engineRow(node.body)
  const variable = node.variable !== undefined ? engineRow(node.variable) : null
  const lower = node.lower !== undefined ? engineRow(node.lower) : null
  const upper = node.upper !== undefined ? engineRow(node.upper) : null
  if (node.op === 'integral') {
    const args = [body, variable === null ? 'x' : variable]
    if (lower !== null || upper !== null) args.push(lower === null ? '' : lower, upper === null ? '' : upper)
    return 'int(' + args.join(', ') + ')'
  }
  if (node.op === 'limit') {
    const side = limitApproachSign(node)
    if (side) return directedLimitSource(node, engineRow)
    return 'limit(' + [body, variable ?? 'x', lower ?? '0'].join(', ') + ')'
  }
  const name = node.op === 'product' ? 'product' : 'sum'
  const args = [body]
  if (variable !== null || lower !== null || upper !== null) args.push(variable === null ? 'k' : variable)
  if (lower !== null || upper !== null) args.push(lower === null ? '' : lower, upper === null ? '' : upper)
  return name + '(' + args.join(', ') + ')'
}

function accentSource(node, write) {
  const body = write(node.body)
  const only = singleToken(node.body)
  // Postfix syntax applies to the preceding atom. Group a selection that
  // comprises multiple nodes, or another structure whose precedence differs.
  const atomic = only && (only.kind === 'identifier' || only.kind === 'number' ||
    /^\p{L}$/u.test(only.value))
  const alreadyGrouped = node.body.children.length === 1 && node.body.children[0].type === 'paren'
  return (atomic || alreadyGrouped ? body : '(' + body + ')') + ACCENT_MARKS[node.type]
}

function engineNode(node) {
  switch (node.type) {
    case 'token': return node.kind === 'symbol' && node.value === '∁' ? 'complement' : node.value
    case 'frac': return '(' + engineRow(node.numerator) + ')/(' + engineRow(node.denominator) + ')'
    case 'sqrt': return 'sqrt(' + engineRow(node.radicand) + ')'
    case 'nthroot': return 'nthroot(' + engineRow(node.index) + ', ' + engineRow(node.radicand) + ')'
    case 'logbase': return 'log(' + engineRow(node.argument) + ', ' + engineRow(node.base) + ')'
    case 'abs': return 'abs(' + engineRow(node.body) + ')'
    case 'floor': return 'floor(' + engineRow(node.body) + ')'
    case 'ceil': return 'ceil(' + engineRow(node.body) + ')'
    case 'overline': case 'vector': return accentSource(node, engineRow)
    case 'paren': case 'bracket': return '(' + engineRow(node.body) + ')'
    case 'sup': return serializedPower(node, engineBase(node.base), engineExponent(node.upper))
    case 'sub': return engineSubscript(node)
    case 'subsup': return engineSubscript(node) + '^' + engineExponent(node.upper)
    case 'matrix':
      return '[' + node.cells.map(line => '[' + line.map(cell => engineRow(cell)).join(', ') + ']').join(', ') + ']'
    case 'piecewise': {
      const parts = []
      for (const b of node.branches) {
        parts.push(engineRow(b.value))
        if (b.condition !== null) parts.push(engineRow(b.condition))
      }
      if (node.otherwise !== undefined) parts.push(engineRow(node.otherwise))
      return 'piecewise(' + parts.join(', ') + ')'
    }
    case 'bigop': return engineBigop(node)
    case 'derivative': {
      const name = node.kind === 'partial' ? 'partial' : 'diff'
      const args = [engineRow(node.body)]
      if (node.variable !== undefined) args.push(engineRow(node.variable))
      if (node.order !== undefined) args.push(engineRow(node.order))
      return name + '(' + args.join(', ') + ')'
    }
    default: throw new Error('cannot serialize node ' + node.type)
  }
}

// Joins juxtaposed factors. Writes * when adjacency would change meaning,
// for example (x + 1)2, or x(y), which the parser reads as a call.
// Adjacent parentheses after a name select the engine's function-call
// syntax, even when the parenthesized operand carries an accent.
function needsAccentBoundary(previous, next) {
  return /[\p{L}_][\p{L}0-9_]*$/u.test(previous) && next.startsWith('(')
}

function joinFactors(parts) {
  let out = ''
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    let sep = ''
    if (i > 0) {
      const prev = parts[i - 1]
      const prevEndsWord = /[A-Za-z0-9_]$/.test(prev.text)
      const prevEndsIdent = /[A-Za-z_][A-Za-z0-9_]*$/.test(prev.text)
      if (prev.prefixWord) sep = ' '
      else if (prevEndsWord && /^[0-9.]/.test(part.text)) sep = /[0-9]$/.test(prev.text) || !prevEndsIdent ? '*' : '*'
      // A space before an accented parenthesis is already a parser
      // juxtaposition boundary. Don't invent an editable multiplication node.
      else if (part.accent && needsAccentBoundary(prev.text, part.text)) sep = ' '
      else if (part.text.startsWith('(') && prevEndsIdent && !prev.isCall) sep = '*'
      else if (prevEndsIdent && /^[A-Za-z_]/.test(part.text)) sep = ' '
      else if (/[)]$/.test(prev.text) && /^[0-9.]/.test(part.text)) sep = '*'
    }
    out += sep + part.text
  }
  return out
}

function integerRow(r) {
  const t = singleToken(r)
  return t !== null && t.kind === 'number' && /^[0-9]+$/.test(t.value) ? t.value : null
}

function mixedNumberAt(nodes, i) {
  const whole = nodes[i]
  const fraction = nodes[i + 1]
  if (whole?.type !== 'token' || whole.kind !== 'number' || !/^[0-9]+$/.test(whole.value)) return null
  if (fraction?.type !== 'frac') return null
  const numerator = integerRow(fraction.numerator)
  const denominator = integerRow(fraction.denominator)
  if (numerator === null || denominator === null) return null
  return whole.value + ' ' + numerator + '/' + denominator
}

function engineOperand(nodes, write = engineNode) {
  const parts = []
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    const mixed = mixedNumberAt(nodes, i)
    if (mixed !== null) {
      // Group the mixed number when it stands beside another factor or a factorial.
      const after = nodes[i + 2]
      const grouped = (parts.length > 0 && !parts[parts.length - 1].prefix) || after !== undefined
      parts.push({ text: grouped ? '(' + mixed + ')' : mixed })
      i++
      continue
    }
    if (node.type === 'token' && node.value === '!') {
      if (parts.length) parts[parts.length - 1].text += '!'
      else parts.push({ text: '!' })
      continue
    }
    if (node.type === 'token' && (node.value === '-' || node.value === '+') && parts.length === 0 && i === 0) {
      parts.push({ text: node.value, prefix: true })
      continue
    }
    const text = write(node)
    const next = nodes[i + 1]
    const isCall = isCallPair(node, next)
    parts.push({ text, isCall, accent: Object.hasOwn(ACCENT_MARKS, node.type), prefixWord: node.type === 'token' && node.kind === 'symbol' && node.value === '∁' })
  }
  const merged = []
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].prefix && i + 1 < parts.length) {
      merged.push({ ...parts[i + 1], text: parts[i].text + parts[i + 1].text })
      i++
    } else merged.push(parts[i])
  }
  return joinFactors(merged)
}

function engineRow(r, write = engineNode) {
  if (isEmptyRow(r)) return ''
  const { operands, operators } = splitRow(r.children)
  let out = engineOperand(operands[0], write)
  operators.forEach((op, i) => {
    let right = engineOperand(operands[i + 1], write)
    // A sign right after an operator is a prefix sign on the next operand.
    if ((op === '+' || op === '-') && operands[i + 1].length === 0) right = ''
    if (op === ',') out += ', ' + right
    else if (op === '*' || op === '/') out += ' ' + op + ' ' + right
    else out += ' ' + op + ' ' + right
  })
  return out
}

export function toEngineSource(doc) {
  const root = doc.root ? doc.root : doc
  const empties = emptySlotPaths(root)
  if (empties.length > 0) {
    return { ok: false, source: '', incomplete: true, emptySlots: empties, code: 'INCOMPLETE_INPUT' }
  }
  try {
    return { ok: true, source: engineRow(root), incomplete: false, emptySlots: [] }
  } catch (error) {
    return { ok: false, source: '', incomplete: false, emptySlots: [], error: String(error.message || error) }
  }
}

// The native input continues to be the app's source interface. An incomplete
// active slot is represented by the ordinary draft spelling (2/, x^, etc.),
// not by a visible placeholder glyph or an artificial engine variable.
export function toEditorSource(doc) {
  function editableRow(r) { return engineRow(r, editableNode) }
  function grouped(r) {
    const text = editableRow(r)
    if (!text || /^[A-Za-z0-9.]+$/.test(text) || (r.children.length === 1 && ['paren', 'sqrt', 'nthroot', 'floor', 'ceil', 'abs'].includes(r.children[0].type))) return text
    return '(' + text + ')'
  }
  function editableNode(node) {
    switch (node.type) {
      case 'frac': return grouped(node.numerator) + '/' + grouped(node.denominator)
      case 'sup': return serializedPower(node, grouped(node.base), grouped(node.upper))
      case 'sub': return grouped(node.base) + '_' + grouped(node.lower)
      case 'subsup': return grouped(node.base) + '_' + grouped(node.lower) + '^' + grouped(node.upper)
      case 'sqrt': return 'sqrt(' + editableRow(node.radicand) + ')'
      case 'nthroot': return 'nthroot(' + editableRow(node.index) + ', ' + editableRow(node.radicand) + ')'
      case 'paren': return '(' + editableRow(node.body) + ')'
      case 'bracket': return '[' + editableRow(node.body) + ']'
      case 'abs': return '|' + editableRow(node.body) + '|'
      case 'overline': case 'vector': return accentSource(node, editableRow)
      case 'floor': case 'ceil': return node.type + '(' + editableRow(node.body) + ')'
      case 'matrix': return '[' + node.cells.map(line => '[' + line.map(editableRow).join(', ') + ']').join(', ') + ']'
      case 'bigop': return limitApproachSign(node) ? directedLimitSource(node, editableRow) : engineNode(node)
      default: return engineNode(node)
    }
  }
  return editableRow(doc.root || doc)
}

// Plain text

function plainRow(r) {
  if (isEmptyRow(r)) return '[]'
  let previous = ''
  const parts = []
  for (let i = 0; i < r.children.length; i++) {
    const node = r.children[i]
    const next = plainNode(node)
    if (!next) continue
    // Keep distinct source tokens distinct after a plain-only paste. A
    // single authored identifier is already one piece and is never split.
    const joinsName = /[A-Za-z_][A-Za-z0-9_]*$/.test(previous) && /^[A-Za-z0-9_]/.test(next)
    const joinsAccent = Object.hasOwn(ACCENT_MARKS, node.type) && needsAccentBoundary(previous, next)
    if (joinsName || joinsAccent || (i > 0 && mixedNumberAt(r.children, i - 1) !== null)) parts.push(' ')
    parts.push(next)
    previous = next
  }
  return parts.join('')
}

function group(text) {
  return /^[A-Za-z0-9_.]+$/.test(text) ? text : '(' + text + ')'
}

function plainNode(node) {
  switch (node.type) {
    case 'token': return node.value
    case 'placeholder': return '[]'
    case 'frac': return group(plainRow(node.numerator)) + '/' + group(plainRow(node.denominator))
    case 'sqrt': return 'sqrt(' + plainRow(node.radicand) + ')'
    case 'nthroot': return 'root(' + plainRow(node.index) + ', ' + plainRow(node.radicand) + ')'
    case 'logbase': return 'log_' + group(plainRow(node.base)) + '(' + plainRow(node.argument) + ')'
    case 'abs': return '|' + plainRow(node.body) + '|'
    case 'floor': return 'floor(' + plainRow(node.body) + ')'
    case 'ceil': return 'ceil(' + plainRow(node.body) + ')'
    case 'overline': case 'vector': return accentSource(node, plainRow)
    case 'paren': return '(' + plainRow(node.body) + ')'
    case 'bracket': return '[' + plainRow(node.body) + ']'
    case 'sup': {
      const mark = notationSuffix(node)
      const base = plainRow(node.base)
      if (mark) return (postfixBaseIsAtomic(node.base) ? base : '(' + base + ')') + mark
      return group(base) + '^' + group(plainRow(node.upper))
    }
    case 'sub': return plainRow(node.base) + '_' + group(plainRow(node.lower))
    case 'subsup': return plainRow(node.base) + '_' + group(plainRow(node.lower)) + '^' + group(plainRow(node.upper))
    case 'matrix': return '[' + node.cells.map(line => '[' + line.map(plainRow).join(', ') + ']').join(', ') + ']'
    case 'piecewise': {
      const parts = node.branches.map(b => plainRow(b.value) + (b.condition === null ? '' : ' if ' + plainRow(b.condition)))
      if (node.otherwise !== undefined) parts.push(plainRow(node.otherwise) + ' otherwise')
      return '{ ' + parts.join('; ') + ' }'
    }
    case 'bigop': {
      // Use parseable arrow notation in plain-only copies, too.
      const side = limitApproachSign(node)
      if (side) return directedLimitSource(node, plainRow)
      let text = node.op
      if (node.lower !== undefined || node.variable !== undefined) {
        text += '[' + (node.variable !== undefined ? plainRow(node.variable) + (node.lower !== undefined ? ' = ' : '') : '') + (node.lower !== undefined ? plainRow(node.lower) : '') + ']'
      }
      if (node.upper !== undefined) text += ' to ' + plainRow(node.upper)
      return text + '(' + plainRow(node.body) + ')'
    }
    case 'derivative': {
      let text = node.kind === 'partial' ? 'partial' : 'd/d' + (node.variable !== undefined ? plainRow(node.variable) : 'x')
      if (node.order !== undefined) text += '^' + group(plainRow(node.order))
      if (node.kind === 'partial' && node.variable !== undefined) text += '/partial ' + plainRow(node.variable)
      return text + '(' + plainRow(node.body) + ')'
    }
    default: return ''
  }
}

export function toPlainText(doc) {
  const root = doc.root ? doc.root : doc
  if (isEmptyRow(root)) return ''
  return plainRow(root)
}

// LaTeX

const BS = String.fromCharCode(92)
const LATEX_SYMBOLS = {
  pi: BS + 'pi', theta: BS + 'theta', inf: BS + 'infty', infinity: BS + 'infty', '*': BS + 'cdot ', '<=': BS + 'le ', '>=': BS + 'ge ',
}

function latexToken(node) {
  const v = node.value
  if (node.kind === 'symbol' && v === 'deg') return BS + 'circ'
  if (node.kind === 'symbol' && v === 'prime') return BS + 'prime'
  if (node.kind === 'symbol' && v === 'double-prime') return BS + 'prime' + BS + 'prime'
  if (Object.hasOwn(LOGIC_LATEX, v)) return BS + LOGIC_LATEX[v]
  if (Object.hasOwn(NUMBER_SET_LETTERS, v)) return BS + 'mathbb{' + NUMBER_SET_LETTERS[v] + '}'
  if (LATEX_SYMBOLS[v]) return LATEX_SYMBOLS[v]
  if (GREEK.includes(v)) return BS + v
  if (node.kind === 'identifier' && v.length > 1) return BS + 'mathrm{' + v.replace(/_/g, BS + '_') + '}'
  return v
}

function latexRow(r) {
  if (isEmptyRow(r)) return BS + 'square'
  return r.children.map(latexNode).join(' ')
}

function latexNode(node) {
  switch (node.type) {
    case 'token': return latexToken(node)
    case 'placeholder': return BS + 'square'
    case 'overline': case 'vector': return BS + (node.type === 'overline' ? 'overline{' : 'vec{') + latexRow(node.body) + '}'
    case 'frac': return BS + 'frac{' + latexRow(node.numerator) + '}{' + latexRow(node.denominator) + '}'
    case 'sqrt': return BS + 'sqrt{' + latexRow(node.radicand) + '}'
    case 'nthroot': return BS + 'sqrt[' + latexRow(node.index) + ']{' + latexRow(node.radicand) + '}'
    case 'logbase': return BS + 'log_{' + latexRow(node.base) + '}' + BS + 'left(' + latexRow(node.argument) + BS + 'right)'
    case 'abs': return BS + 'left|' + latexRow(node.body) + BS + 'right|'
    case 'floor': return BS + 'left' + BS + 'lfloor ' + latexRow(node.body) + BS + 'right' + BS + 'rfloor'
    case 'ceil': return BS + 'left' + BS + 'lceil ' + latexRow(node.body) + BS + 'right' + BS + 'rceil'
    case 'paren': return BS + 'left(' + latexRow(node.body) + BS + 'right)'
    case 'bracket': return BS + 'left[' + latexRow(node.body) + BS + 'right]'
    case 'sup': {
      let base = latexRow(node.base)
      if (notationSuffix(node) && !postfixBaseIsAtomic(node.base)) base = BS + 'left(' + base + BS + 'right)'
      return '{' + base + '}^{' + latexRow(node.upper) + '}'
    }
    case 'sub': return '{' + latexRow(node.base) + '}_{' + latexRow(node.lower) + '}'
    case 'subsup': return '{' + latexRow(node.base) + '}_{' + latexRow(node.lower) + '}^{' + latexRow(node.upper) + '}'
    case 'matrix': return BS + 'begin{bmatrix}' + node.cells.map(line => line.map(latexRow).join(' & ')).join(' ' + BS + BS + ' ') + BS + 'end{bmatrix}'
    case 'piecewise': {
      const lines = node.branches.map(b => latexRow(b.value) + (b.condition === null ? '' : ' & ' + latexRow(b.condition)))
      if (node.otherwise !== undefined) lines.push(latexRow(node.otherwise) + ' & ' + BS + 'text{otherwise}')
      return BS + 'begin{cases}' + lines.join(' ' + BS + BS + ' ') + BS + 'end{cases}'
    }
    case 'bigop': {
      const symbol = { integral: BS + 'int', sum: BS + 'sum', product: BS + 'prod', limit: BS + 'lim' }[node.op]
      let text = symbol
      if (node.op === 'limit') {
        if (node.variable !== undefined || node.lower !== undefined) {
          text += '_{' + (node.variable !== undefined ? latexRow(node.variable) : '') + (node.lower !== undefined ? BS + 'to ' + latexRow(node.lower) : '') +
            (limitApproachSign(node) ? '^{' + limitApproachSign(node) + '}' : '') + '}'
        }
      } else if (node.lower !== undefined || (node.op !== 'integral' && node.variable !== undefined)) {
        text += '_{' + (node.op !== 'integral' && node.variable !== undefined ? latexRow(node.variable) + (node.lower !== undefined ? ' = ' : '') : '') + (node.lower !== undefined ? latexRow(node.lower) : '') + '}'
      }
      if (node.upper !== undefined) text += '^{' + latexRow(node.upper) + '}'
      text += ' ' + latexRow(node.body)
      if (node.op === 'integral') text += ' ' + BS + ', d' + (node.variable !== undefined ? latexRow(node.variable) : '')
      return text
    }
    case 'derivative': {
      const d = node.kind === 'partial' ? BS + 'partial' : 'd'
      const order = node.order !== undefined ? '^{' + latexRow(node.order) + '}' : ''
      const variable = node.variable !== undefined ? latexRow(node.variable) : ''
      return BS + 'frac{' + d + order + '}{' + d + ' ' + variable + order + '} ' + BS + 'left(' + latexRow(node.body) + BS + 'right)'
    }
    default: return ''
  }
}

export function toLatex(doc) {
  const root = doc.root ? doc.root : doc
  if (isEmptyRow(root)) return BS + 'square'
  return root.children.map(latexNode).join(' ')
}

// JSON tree form, the shape sent as input.tree in a v2 request.
export function toTree(doc) {
  return JSON.parse(JSON.stringify(doc.root ? doc.root : doc))
}

// Keep the Basic degree mark distinct from a conversion the user typed.
export function toDegreeMarkedSource(doc) {
  preserveDegreeMarks = true
  try { return toEditorSource(doc) }
  finally { preserveDegreeMarks = false }
}

const degreeSources = new Map()

export function rememberDegrees(doc, source) {
  if (!doc || !source.includes(' * pi / 180)')) return
  try {
    const marked = toDegreeMarkedSource(doc)
    if (marked !== source) {
      if (degreeSources.size > 256) degreeSources.clear()
      degreeSources.set(source, marked)
      degreeSources.set(source.trim(), marked.trim())
    }
  } catch { /* An incomplete draft has no engine source yet. */ }
}

export function degreeMarkedSource(source) {
  return degreeSources.get(source) ?? source
}

export const MATH_CLIPBOARD_TYPE = 'application/x-quotient-math+json'
export const MATH_CLIPBOARD_LIMIT = 16384

export function expressionClipboard(root) {
  if (!root || isEmptyRow(root)) return null
  const data = {
    plain: toPlainText(root),
    latex: toLatex(root),
    structure: JSON.stringify({ version: 1, root }),
  }
  if (data.structure.length > MATH_CLIPBOARD_LIMIT) data.structure = ''
  return data
}

// Clipboard data is untrusted. Copy only known math fields, with depth,
// length and grid checks before traversing anything from the payload.
export function expressionFromClipboardJson(text) {
  if (typeof text !== 'string' || !text || text.length > MATH_CLIPBOARD_LIMIT) return null
  let budget = 2048
  function invalid() { throw new TypeError('Invalid structured math clipboard') }
  function safeRow(r, depth) {
    if (--budget < 0 || depth > 24 || !r || r.type !== 'row' ||
      !Array.isArray(r.children) || !r.children.length || r.children.length > 512) invalid()
    if (r.children.length === 1 && r.children[0]?.type === 'placeholder') return { type: 'row', children: [{ type: 'placeholder' }] }
    return { type: 'row', children: r.children.map(node => safeNode(node, depth)) }
  }
  function safeNode(n, depth) {
    if (--budget < 0 || !n || typeof n !== 'object') invalid()
    const type = n.type
    if (type === 'token') {
      if (!TOKEN_KINDS.includes(n.kind) || typeof n.value !== 'string' || !n.value.length || n.value.length > 512) invalid()
      return { type, kind: n.kind, value: n.value }
    }
    if (type === 'matrix') {
      if (!Number.isInteger(n.rows) || n.rows < 1 || n.rows > 16 ||
        !Number.isInteger(n.cols) || n.cols < 1 || n.cols > 16 ||
        !Array.isArray(n.cells) || n.cells.length !== n.rows ||
        n.cells.some(line => !Array.isArray(line) || line.length !== n.cols)) invalid()
      return { type, rows: n.rows, cols: n.cols, cells: n.cells.map(line => line.map(cell => safeRow(cell, depth + 1))) }
    }
    if (type === 'piecewise') {
      if (!Array.isArray(n.branches) || !n.branches.length || n.branches.length > 32) invalid()
      const branches = n.branches.map(b => {
        if (!b || typeof b !== 'object') invalid()
        return { value: safeRow(b.value, depth + 1), condition: b.condition === null ? null : safeRow(b.condition, depth + 1) }
      })
      return n.otherwise === undefined ? { type, branches } : { type, branches, otherwise: safeRow(n.otherwise, depth + 1) }
    }
    const fields = slotNames(n)
    if (!fields.length) invalid()
    const clean = { type }
    if (type === 'bigop') {
      if (!BIGOPS.includes(n.op)) invalid()
      clean.op = n.op
      if (n.side !== undefined) {
        if (!limitApproachSign(n) || !n.variable || !n.lower) invalid()
        clean.side = n.side
      }
    }
    if (type === 'derivative') {
      if (!DERIVATIVES.includes(n.kind)) invalid()
      clean.kind = n.kind
    }
    for (const field of fields) clean[field] = safeRow(n[field], depth + 1)
    return clean
  }
  try {
    const payload = JSON.parse(text)
    return payload?.version === 1 ? safeRow(payload.root, 0) : null
  } catch {
    return null
  }
}
