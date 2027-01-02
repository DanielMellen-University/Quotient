// QT-134: renders a structured math document (math-doc.js) as typeset HTML
// for the WYSIWYG editor. The output is a string, so it can be unit tested
// in Node and dropped into the editor view in the browser.
//
// Every row is wrapped in <span class="mq-row" data-path="..."> and every
// child carries data-index, so the caret can be placed at a gap between
// children. Empty slots render a dashed placeholder box.

import { DELIMITERS, getSlot, isEmptyRow, limitApproachSign, pathKey, postfixBaseIsAtomic, presetPostfix, samePath } from './math-doc.js'
import { toPlainText } from './math-serialize.js'

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, ch => ESCAPES[ch])
}

const GLYPHS = {
  pi: '\u03c0', inf: '\u221e', infinity: '\u221e',
  '<=': '\u2264', '>=': '\u2265', '!=': '\u2260',
  '*': '\u22c5', '-': '\u2212',
  alpha: '\u03b1', beta: '\u03b2', gamma: '\u03b3', delta: '\u03b4', epsilon: '\u03b5',
  zeta: '\u03b6', eta: '\u03b7', theta: '\u03b8', iota: '\u03b9', kappa: '\u03ba',
  lambda: '\u03bb', mu: '\u03bc', nu: '\u03bd', xi: '\u03be', omicron: '\u03bf', rho: '\u03c1',
  sigma: '\u03c3', tau: '\u03c4', upsilon: '\u03c5', phi: '\u03c6', chi: '\u03c7',
  psi: '\u03c8', omega: '\u03c9',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
}

const UPRIGHT_FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch',
  'arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc',
  'arcsinh', 'arccosh', 'arctanh', 'arccoth', 'arcsech', 'arccsch',
  'ln', 'log', 'exp', 'lim', 'max', 'min', 'gcd', 'lcm', 'det',
])

export function tokenGlyph(node) {
  if (node.kind === 'symbol' && node.value === 'deg') return '°'
  if (node.kind === 'symbol' && node.value === 'prime') return '′'
  if (node.kind === 'symbol' && node.value === 'double-prime') return '″'
  if (GLYPHS[node.value] !== undefined && (node.kind !== 'identifier' || node.value.length > 1)) return GLYPHS[node.value]
  return node.value
}

function tokenClass(node) {
  if (node.kind === 'number') return 'mq-tok mq-num'
  if (node.kind === 'operator') return 'mq-tok mq-op'
  if (node.kind === 'identifier') return UPRIGHT_FUNCTIONS.has(node.value) ? 'mq-tok mq-fn' : 'mq-tok mq-id'
  if (GLYPHS[node.value] !== undefined && node.value.length > 1) return 'mq-tok mq-sym'
  return 'mq-tok mq-sym'
}

function caretHtml(caret, path, offset) {
  if (!caret || caret.offset !== offset || pathKey(caret.path) !== pathKey(path)) return ''
  return '<span class="mq-caret" aria-hidden="true"></span>'
}

export function renderPlaceholder() {
  return '<span class="mq-ph" aria-hidden="true"></span>'
}

// Renders a row and its children. path is the cursor path of this row.
export function renderRow(r, path = [], caret = null) {
  const key = escapeHtml(pathKey(path))
  let inner = ''
  if (isEmptyRow(r)) {
    inner = caretHtml(caret, path, 0) + renderPlaceholder()
  } else {
    r.children.forEach((child, index) => {
      inner += caretHtml(caret, path, index)
      const selection = caret?.selection
      const chosen = selection && samePath(selection.path, path) && index >= selection.from && index < selection.to
      const decoration = chosen ? ' mq-selected" style="background:var(--accent-soft);border-radius:2px' : ''
      inner += '<span class="mq-child' + decoration + '" data-index="' + index + '">' + renderNode(child, path, index, caret) + '</span>'
    })
    inner += caretHtml(caret, path, r.children.length)
  }
  return '<span class="mq-row" data-path="' + key + '">' + inner + '</span>'
}

function slot(node, name, path, index, caret, cls) {
  const childPath = path.concat([{ index, slot: name }])
  return '<span class="mq-slot ' + cls + '" data-slot="' + escapeHtml(name) + '">' + renderRow(getSlot(node, name), childPath, caret) + '</span>'
}

// Radical sign drawn as a stretched SVG so it follows the radicand height.
// The hook at the left and the rising stroke are fixed in the viewBox; the
// vertical stroke and the top bar stretch with preserveAspectRatio none.
const RADICAL_SVG = '<svg class="mq-radical" viewBox="0 0 24 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
  '<path d="M1 58 L7 52 L12 94 L20 3 L24 3" fill="none" stroke="currentColor" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linejoin="miter" stroke-linecap="butt"/></svg>'

function renderSqrt(node, path, index, caret) {
  return '<span class="mq-sqrt">' + RADICAL_SVG +
    '<span class="mq-radicand">' + slot(node, 'radicand', path, index, caret, 'mq-radicand-slot') + '</span>' +
    '</span>'
}

function renderNthroot(node, path, index, caret) {
  return '<span class="mq-sqrt mq-nthroot">' +
    '<span class="mq-index">' + slot(node, 'index', path, index, caret, 'mq-index-slot') + '</span>' +
    RADICAL_SVG +
    '<span class="mq-radicand">' + slot(node, 'radicand', path, index, caret, 'mq-radicand-slot') + '</span>' +
    '</span>'
}

// Stretchy delimiters. Parentheses and brackets are SVG paths stretched to
// the body height; bars, floors, and ceilings are CSS borders.
const FENCE_PATHS = {
  'paren-l': 'M8 2 C3 25 3 75 8 98',
  'paren-r': 'M2 2 C7 25 7 75 2 98',
  'bracket-l': 'M8 2 L3 2 L3 98 L8 98',
  'bracket-r': 'M2 2 L7 2 L7 98 L2 98',
}

function fence(kind, side) {
  if (kind === 'abs') return '<span class="mq-fence mq-fence-bar" aria-hidden="true"></span>'
  if (kind === 'floor' || kind === 'ceil') {
    return '<span class="mq-fence mq-fence-' + kind + ' mq-fence-' + side + '" aria-hidden="true"></span>'
  }
  if (kind === 'brace') return '<span class="mq-fence mq-fence-brace" aria-hidden="true">{</span>'
  const d = FENCE_PATHS[kind + '-' + side]
  return '<svg class="mq-fence mq-fence-' + kind + '" viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
    '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>'
}

function renderDelim(node, path, index, caret) {
  return '<span class="mq-delim mq-delim-' + node.type + '">' + fence(node.type, 'l') +
    slot(node, 'body', path, index, caret, 'mq-body') +
    fence(node.type, 'r') + '</span>'
}

function renderLogbase(node, path, index, caret) {
  return '<span class="mq-log">' +
    '<span class="mq-tok mq-fn">log</span>' +
    slot(node, 'base', path, index, caret, 'mq-log-base') +
    '<span class="mq-delim mq-delim-paren">' + fence('paren', 'l') +
    slot(node, 'argument', path, index, caret, 'mq-body') +
    fence('paren', 'r') + '</span>' +
    '</span>'
}

function renderMatrix(node, path, index, caret) {
  let cells = ''
  for (let r = 0; r < node.rows; r++) {
    cells += '<span class="mq-mrow">'
    for (let c = 0; c < node.cols; c++) {
      cells += slot(node, 'cell:' + r + ':' + c, path, index, caret, 'mq-cell')
    }
    cells += '</span>'
  }
  const cell = caret?.path[path.length]
  const editing = cell?.index === index && cell.slot.startsWith('cell:') &&
    samePath(caret.path.slice(0, path.length), path)
  const className = editing ? 'mq-matrix mq-matrix-live' : 'mq-matrix'
  const style = editing ? ' style="--mq-cols:' + node.cols + '"' : ''
  return '<span class="' + className + '" data-rows="' + node.rows + '" data-cols="' + node.cols + '"' + style + '>' +
    fence('bracket', 'l') + '<span class="mq-grid">' + cells + '</span>' + fence('bracket', 'r') + '</span>'
}

function renderPiecewise(node, path, index, caret) {
  let lines = ''
  node.branches.forEach((b, i) => {
    lines += '<span class="mq-case">' + slot(node, 'value:' + i, path, index, caret, 'mq-case-value')
    if (b.condition !== null) {
      lines += '<span class="mq-case-if">if</span>' + slot(node, 'condition:' + i, path, index, caret, 'mq-case-cond')
    }
    lines += '</span>'
  })
  if (node.otherwise !== undefined) {
    lines += '<span class="mq-case">' + slot(node, 'otherwise', path, index, caret, 'mq-case-value') +
      '<span class="mq-case-if">otherwise</span></span>'
  }
  return '<span class="mq-piecewise">' + fence('brace', 'l') + '<span class="mq-cases">' + lines + '</span></span>'
}

const BIGOP_GLYPHS = { integral: '∫', sum: '∑', product: '∏' }

function renderBigop(node, path, index, caret) {
  if (node.op === 'limit') {
    let under = ''
    if (node.variable !== undefined || node.lower !== undefined) {
      under = '<span class="mq-limit-under">'
      if (node.variable !== undefined) under += slot(node, 'variable', path, index, caret, 'mq-limit-var')
      if (node.lower !== undefined) under += '<span class="mq-tok mq-op">→</span>' + slot(node, 'lower', path, index, caret, 'mq-limit-to')
      const side = limitApproachSign(node)
      if (side) under += '<sup class="mq-limit-side">' + (side === '-' ? '−' : '+') + '</sup>'
      under += '</span>'
    }
    return '<span class="mq-bigop mq-limit"><span class="mq-limit-head"><span class="mq-opname">lim</span>' + under + '</span>' +
      slot(node, 'body', path, index, caret, 'mq-bigop-body') + '</span>'
  }
  const glyph = BIGOP_GLYPHS[node.op] || node.op
  let limits = ''
  if (node.op === 'integral') {
    if (node.upper !== undefined) limits += '<span class="mq-limit mq-limit-upper">' + slot(node, 'upper', path, index, caret, 'mq-upper') + '</span>'
    if (node.lower !== undefined) limits += '<span class="mq-limit mq-limit-lower">' + slot(node, 'lower', path, index, caret, 'mq-lower') + '</span>'
  } else {
    if (node.upper !== undefined) limits += '<span class="mq-limit mq-limit-upper">' + slot(node, 'upper', path, index, caret, 'mq-upper') + '</span>'
    if (node.lower !== undefined || node.variable !== undefined) {
      let lower = '<span class="mq-limit mq-limit-lower">'
      if (node.variable !== undefined) {
        lower += slot(node, 'variable', path, index, caret, 'mq-limit-var')
        if (node.lower !== undefined) lower += '<span class="mq-tok mq-op">=</span>'
      }
      if (node.lower !== undefined) lower += slot(node, 'lower', path, index, caret, 'mq-lower')
      limits += lower + '</span>'
    }
  }
  let tail = ''
  if (node.op === 'integral' && node.variable !== undefined) {
    tail = '<span class="mq-diff"><span class="mq-tok mq-id">d</span>' + slot(node, 'variable', path, index, caret, 'mq-diff-var') + '</span>'
  }
  return '<span class="mq-bigop mq-bigop-' + node.op + '"><span class="mq-bigop-head"><span class="mq-bigop-sym">' + glyph + '</span>' +
    limits + '</span>' + slot(node, 'body', path, index, caret, 'mq-bigop-body') + tail + '</span>'
}

function renderDerivative(node, path, index, caret) {
  const d = node.kind === 'partial' ? '∂' : 'd'
  // The numerator mirrors the denominator's one editable order slot.
  // Creating a second row at the same path makes click/caret mapping ambiguous.
  const order = node.order !== undefined ? slot(node, 'order', path, index, caret, 'mq-deriv-order') : ''
  const mirror = node.order !== undefined
    ? '<sup class="mq-deriv-order" aria-hidden="true">' +
      (isEmptyRow(node.order) ? renderPlaceholder() : escapeHtml(toPlainText(node.order))) + '</sup>'
    : ''
  const variable = node.variable !== undefined ? slot(node, 'variable', path, index, caret, 'mq-diff-var') : ''
  return '<span class="mq-deriv"><span class="mq-frac mq-deriv-frac">' +
    '<span class="mq-slot mq-num-slot"><span class="mq-row"><span class="mq-tok mq-id">' + d + '</span>' + mirror + '</span></span>' +
    '<span class="mq-bar" aria-hidden="true"></span>' +
    '<span class="mq-slot mq-den-slot"><span class="mq-row"><span class="mq-tok mq-id">' + d + '</span>' + variable + order + '</span></span>' +
    '</span>' + slot(node, 'body', path, index, caret, 'mq-deriv-body') + '</span>'
}

function renderFrac(node, path, index, caret) {
  return '<span class="mq-frac">' +
    slot(node, 'numerator', path, index, caret, 'mq-num-slot') +
    '<span class="mq-bar" aria-hidden="true"></span>' +
    slot(node, 'denominator', path, index, caret, 'mq-den-slot') +
    '</span>'
}

export function renderNode(node, path = [], index = 0, caret = null) {
  switch (node.type) {
    case 'token':
      return '<span class="' + tokenClass(node) + '">' + escapeHtml(tokenGlyph(node)) + '</span>'
    case 'placeholder':
      return renderPlaceholder()
    case 'frac':
      return renderFrac(node, path, index, caret)
    case 'sup': {
      let base = slot(node, 'base', path, index, caret, 'mq-base')
      if (presetPostfix(node) && !postfixBaseIsAtomic(node.base)) {
        base = '<span class="mq-delim mq-delim-paren mq-postfix-group">' +
          fence('paren', 'l') + base + fence('paren', 'r') + '</span>'
      }
      return '<span class="mq-script mq-sup">' + base +
        '<span class="mq-scripts mq-scripts-up">' + slot(node, 'upper', path, index, caret, 'mq-upper') + '</span>' +
        '</span>'
    }
    case 'sub':
      return '<span class="mq-script mq-sub">' +
        slot(node, 'base', path, index, caret, 'mq-base') +
        '<span class="mq-scripts mq-scripts-down">' + slot(node, 'lower', path, index, caret, 'mq-lower') + '</span>' +
        '</span>'
    case 'paren': case 'bracket': case 'abs': case 'floor': case 'ceil':
      return renderDelim(node, path, index, caret)
    case 'overline': case 'vector':
      return '<span class="mq-accent mq-accent-' + node.type + '">' +
        '<span class="mq-accent-line" aria-hidden="true"></span>' +
        slot(node, 'body', path, index, caret, 'mq-accent-body') + '</span>'
    case 'logbase':
      return renderLogbase(node, path, index, caret)
    case 'matrix':
      return renderMatrix(node, path, index, caret)
    case 'piecewise':
      return renderPiecewise(node, path, index, caret)
    case 'bigop':
      return renderBigop(node, path, index, caret)
    case 'derivative':
      return renderDerivative(node, path, index, caret)
    case 'sqrt':
      return renderSqrt(node, path, index, caret)
    case 'nthroot':
      return renderNthroot(node, path, index, caret)
    case 'subsup':
      return '<span class="mq-script mq-subsup">' +
        slot(node, 'base', path, index, caret, 'mq-base') +
        '<span class="mq-scripts mq-scripts-both">' +
        slot(node, 'upper', path, index, caret, 'mq-upper') +
        slot(node, 'lower', path, index, caret, 'mq-lower') +
        '</span></span>'
    default:
      return '<span class="mq-unknown">' + escapeHtml(node.type) + '</span>'
  }
}

// Renders a whole document. caret is { path, offset } or null.
export function renderMath(doc, caret = null, selection = null) {
  const root = doc.root ? doc.root : doc
  const decoration = caret && selection ? { ...caret, selection } : caret
  return '<span class="mq-math">' + renderRow(root, [], decoration) + '</span>'
}

export { DELIMITERS }

// Match a pointer to a gap in the visible DOM, not the transparent input's
// linear glyph positions. Nested rows win only when the hit is inside them.
export function gapAtPoint(view, x, y) {
  const rows = [...view.querySelectorAll('.mq-row')]
  if (!rows.length) return { path: [], offset: 0 }
  let target = rows[0]
  let targetDepth = 0
  for (const row of rows) {
    const rect = row.getBoundingClientRect()
    const depth = row.dataset.path ? row.dataset.path.split('/').length : 0
    if (depth > targetDepth && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
      target = row
      targetDepth = depth
    }
  }
  const children = [...target.children].filter(node => node.classList.contains('mq-child'))
  let offset = children.length
  for (const [index, child] of children.entries()) {
    const rect = child.getBoundingClientRect()
    if (x < (rect.left + rect.right) / 2) { offset = index; break }
  }
  const path = target.dataset.path ? target.dataset.path.split('/').map(step => {
    const dot = step.indexOf('.')
    return { index: Number(step.slice(0, dot)), slot: step.slice(dot + 1) }
  }) : []
  return { path, offset }
}
