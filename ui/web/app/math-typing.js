// QT-134: turns the linear text a user types into a structured math document
// for the WYSIWYG editor, tolerating half-typed input. Unlike
// fromLinearInput (math-linear.js), which rejects incomplete text, this
// parser keeps going: `x^` becomes a superscript with an empty exponent,
// `2/` becomes a fraction with an empty denominator, and `sqrt(` becomes a
// radical whose radicand is still a placeholder.
//
// Structure rules while typing:
//   ^        superscript on the preceding term
//   _        subscript on the preceding term
//   /        fraction with the preceding term as numerator, caret moves to
//            the denominator
//   sqrt(    square root; nthroot(n, x) nth root
//   ( [ |    parentheses, brackets, absolute value
//   pi       shown as the symbol, <= >= != shown as single glyphs

import {
  ACCENT_MARKS, LOGIC_INFIX_GLYPHS, LOGIC_LATEX, LOGIC_PREFIX_GLYPHS, NUMBER_SET_LETTERS, abs, accent, bigop, bracket, ceil, createDocument, derivative, emptyRow, frac, hasMatrixCellSeparator, matrix, MATRIX_EDIT_LIMIT,
  floor, nthroot, paren, row, sqrt, sub, subsup, sup, token, typingWordKind,
} from './math-doc.js'

import { expressionFromClipboardJson, MATH_CLIPBOARD_LIMIT, toEditorSource } from './math-serialize.js'

const ACCENT_KIND = new Map(Object.entries(ACCENT_MARKS).map(([kind, mark]) => [mark, kind]))
const LOGIC_ATOM = new Set(LOGIC_PREFIX_GLYPHS + '∅ℕℤℚℝℂ')
const LOGIC_INFIX = new Set(LOGIC_INFIX_GLYPHS)
const SET_CONTEXT = new Set('∈∉⊂⊆⊃⊇∪∩∁')
const isSetContext = glyph => SET_CONTEXT.has(glyph)

function lex(source) {
  const tokens = []
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (/\s/.test(ch)) { i++; continue }
    const start = i
    if (ch === '\\') {
      let j = i + 1
      while (j < source.length && /[A-Za-z]/.test(source[j])) j++
      const name = source.slice(i + 1, j)
      if (name === 'sqrt') tokens.push({ type: 'sqrt', start, end: j })
      else if (name === 'pi') tokens.push({ type: 'identifier', text: 'pi', start, end: j })
      else if (name.length) tokens.push({ type: 'identifier', text: name, start, end: j })
      else tokens.push({ type: 'symbol', text: '\\', start, end: i + 1 })
      i = Math.max(j, i + 1)
      continue
    }
    if (/[0-9.]/.test(ch)) {
      let j = i
      while (j < source.length && /[0-9.]/.test(source[j])) j++
      tokens.push({ type: 'number', text: source.slice(i, j), start, end: j })
      i = j
      continue
    }
    if (/[A-Za-z]/.test(ch)) {
      let j = i + 1
      while (j < source.length && /[A-Za-z]/.test(source[j])) j++
      const word = source.slice(i, j)
      if (word === 'complement' && source[j] !== '(') tokens.push({ type: 'logical-atom', text: '∁', start, end: j })
      else tokens.push({ type: 'identifier', text: word, start, end: j })
      i = j
      continue
    }
    const two = source.slice(i, i + 2)
    if (two === '<=' || two === '>=' || two === '!=') {
      tokens.push({ type: 'relation', text: two, start, end: i + 2 })
      i += 2
      continue
    }
    if (ch === '\u221a') { tokens.push({ type: 'sqrt', start, end: i + 1 }); i++; continue }
    if (ch === '\u03c0') { tokens.push({ type: 'identifier', text: 'pi', start, end: i + 1 }); i++; continue }
    if (ch === '\u00d7' || ch === '\u22c5') { tokens.push({ type: '*', text: '*', start, end: i + 1 }); i++; continue }
    if (ch === '\u00f7') { tokens.push({ type: '/', text: '/', start, end: i + 1 }); i++; continue }
    if (ch === '\u2212') { tokens.push({ type: '-', text: '-', start, end: i + 1 }); i++; continue }
    if (ch === '\u2264' || ch === '\u2265' || ch === '\u2260') {
      const text = ch === '\u2264' ? '<=' : ch === '\u2265' ? '>=' : '!='
      tokens.push({ type: 'relation', text, start, end: i + 1 })
      i++
      continue
    }
    if (ch === '′' || ch === "'" || ch === '″') {
      const adjacent = (ch === '′' || ch === "'") && (source[i + 1] === '′' || source[i + 1] === "'")
      const double = ch === '″' || adjacent
      i += adjacent ? 2 : 1
      tokens.push({ type: 'prime', text: double ? 'double-prime' : 'prime', start, end: i })
      continue
    }
    if (ACCENT_KIND.has(ch)) { tokens.push({ type: 'accent', text: ch, start, end: i + 1 }); i++; continue }
    if (LOGIC_ATOM.has(ch)) { tokens.push({ type: 'logical-atom', text: ch, start, end: i + 1 }); i++; continue }
    if (LOGIC_INFIX.has(ch)) { tokens.push({ type: 'logic', text: ch, start, end: i + 1 }); i++; continue }
    if (ch === '=' || ch === '<' || ch === '>') { tokens.push({ type: 'relation', text: ch, start, end: i + 1 }); i++; continue }
    if ('+-*/^_()!,[]{}|'.includes(ch)) { tokens.push({ type: ch, text: ch, start, end: i + 1 }); i++; continue }
    const scalar = String.fromCodePoint(source.codePointAt(i))
    tokens.push({ type: 'symbol', text: scalar, start, end: i + scalar.length })
    i += scalar.length
  }
  tokens.push({ type: 'eof', text: '', start: source.length, end: source.length })
  return tokens
}

const CLOSERS = new Set([')', ']', '}', '|', ',', 'eof'])

// Source ranges of produced nodes and slot rows, used to place the caret.
function span(node, start, end) {
  if (node && typeof node === 'object') { node.start = start; node.end = end }
  return node
}

export function sourceRange(node) {
  return node && node.start !== undefined ? { start: node.start, end: node.end } : null
}

class TypingParser {
  constructor(tokens) {
    this.tokens = tokens
    this.at = 0
  }
  // Character offset where the next token starts.
  here() { return this.peek().start }
  // Character offset just after the last consumed token.
  behind() { return this.at > 0 ? this.tokens[this.at - 1].end : 0 }
  peek(k = 0) { return this.tokens[Math.min(this.at + k, this.tokens.length - 1)] }
  next() { return this.tokens[this.at++] }

  // Parses a sequence until a closer or the end. closers lists tokens that end it.
  sequence(closers) {
    const out = []
    out.push(...this.logic(closers))
    while (this.peek().type === ',' && !closers.includes(',')) {
      this.next()
      out.push(span(token(',', 'symbol'), this.behind() - 1, this.behind()))
      out.push(...this.logic(closers))
    }
    return out
  }

  // A slot row built from sequence output, remembering its source span.
  slotRow(children, start, end) {
    return span(children.length ? row(children) : emptyRow(), start, end)
  }

  // Precedence is evaluated by the engine. Keep each authored connective as
  // an operator in the edit tree, including when either side is unfinished.
  logic(closers) {
    const out = this.relation(closers)
    while (this.peek().type === 'logic' && !closers.includes('logic')) {
      const t = this.next()
      out.push(span(token(t.text, 'operator'), t.start, t.end), ...this.relation(closers))
    }
    return out
  }

  relation(closers) {
    const left = this.sum(closers)
    const t = this.peek()
    if (t.type === 'relation' && !closers.includes(t.type)) {
      this.next()
      const opStart = t.start
      return [...left, span(token(t.text, 'operator'), opStart, t.end), ...this.sum(closers)]
    }
    return left
  }

  sum(closers) {
    let out = this.product(closers)
    for (;;) {
      const t = this.peek()
      if ((t.type === '+' || t.type === '-') && !closers.includes(t.type)) {
        this.next()
        out = [...out, span(token(t.text, 'operator'), t.start, t.end), ...this.product(closers)]
        continue
      }
      return out
    }
  }

  startsTerm(t, closers) {
    if (closers.includes(t.type) || CLOSERS.has(t.type)) return false
    return ['number', 'identifier', 'logical-atom', '(', '[', '|', 'sqrt', '{'].includes(t.type)
  }

  product(closers) {
    let out = this.unary(closers)
    for (;;) {
      const t = this.peek()
      if (t.type === '/' && !closers.includes('/')) {
        this.next()
        const right = this.peek().type === '/' || !this.canStartUnary(closers) ? [] : this.unary(closers)
        const start = out.length ? (sourceRange(out[0]) || { start: t.start }).start : t.start
        const numEnd = out.length ? (sourceRange(out[out.length - 1]) || { end: t.start }).end : t.start
        const num = span(out.length ? row(out) : emptyRow(), start, numEnd)
        const denStart = t.end
        const denEnd = right.length ? (sourceRange(right[right.length - 1]) || { end: denStart }).end : denStart
        const den = span(right.length ? row(right) : emptyRow(), denStart, denEnd)
        out = [span(frac(num, den), start, denEnd)]
        continue
      }
      if (t.type === '*' && !closers.includes('*')) {
        this.next()
        out = [...out, span(token('*', 'operator'), t.start, t.end)]
        if (this.canStartUnary(closers)) out.push(...this.unary(closers))
        continue
      }
      if (this.startsTerm(t, closers)) {
        out = [...out, ...this.unary(closers)]
        continue
      }
      return out
    }
  }

  canStartUnary(closers) {
    const t = this.peek()
    if (closers.includes(t.type)) return false
    if (t.type === '+' || t.type === '-') return true
    return this.startsTerm(t, closers)
  }

  unary(closers) {
    const t = this.peek()
    if ((t.type === '+' || t.type === '-') && !closers.includes(t.type)) {
      this.next()
      const rest = this.canStartUnary(closers) ? this.unary(closers) : []
      return [span(token(t.text, 'operator'), t.start, t.end), ...rest]
    }
    return this.power(closers)
  }

  power(closers) {
    let base = this.postfix(closers)
    let lower = null
    let upper = null
    for (;;) {
      const t = this.peek()
      if (t.type === '^' && upper === null) {
        this.next()
        upper = this.scriptBody(closers, true)
        continue
      }
      if (t.type === '_' && lower === null) {
        this.next()
        lower = this.scriptBody(closers, false)
        continue
      }
      break
    }
    if (lower === null && upper === null) return base
    const baseStart = base.length ? (sourceRange(base[0]) || { start: 0 }).start : this.behind()
    const baseEnd = base.length ? (sourceRange(base[base.length - 1]) || { end: baseStart }).end : baseStart
    const baseRow = span(base.length ? row(base) : emptyRow(), baseStart, baseEnd)
    const end = this.behind()
    if (lower !== null && upper !== null) return [span(subsup(baseRow, lower, upper), baseStart, end)]
    if (upper !== null) return [span(sup(baseRow, upper), baseStart, end)]
    return [span(sub(baseRow, lower), baseStart, end)]
  }

  // Exponent or subscript: a braced group, or the next postfix term.
  scriptBody(closers, allowPower) {
    const t = this.peek()
    if (t.type === '{') {
      this.next()
      const start = this.here()
      const body = this.sequence(['}'])
      const end = this.here()
      if (this.peek().type === '}') this.next()
      return this.slotRow(body, start, end)
    }
    if (t.type === '(') {
      const start = t.start
      const group = this.group('(', ')')
      return span(row([group]), start, this.behind())
    }
    // A comma ends the statement, so `x^,` leaves an empty exponent.
    if (t.type === ',') return emptyRow()
    const sign = []
    if (t.type === '-' || t.type === '+') {
      this.next()
      sign.push(span(token(t.text, 'operator'), t.start, t.end))
    }
    const body = this.postfix(closers)
    // Right associative: x^2^3 is x^(2^3).
    if (allowPower && body.length && this.peek().type === '^') {
      this.next()
      const nested = this.scriptBody(closers, true)
      const start = body[0].start
      body.splice(0, body.length, span(sup(this.slotRow(body, start, body[body.length - 1].end), nested), start, this.behind()))
    }
    const all = [...sign, ...body]
    const start = all.length ? (sourceRange(all[0]) || { start: this.behind() }).start : this.behind()
    const end = all.length ? (sourceRange(all[all.length - 1]) || { end: start }).end : start
    return this.slotRow(all, start, end)
  }

  postfix(closers) {
    let out = this.primary(closers)
    for (;;) {
      const t = this.peek()
      if (t.type === '!') {
        this.next()
        out = [...out, span(token('!', 'symbol'), t.start, t.end)]
      } else if (t.type === 'prime' && out.length) {
        this.next()
        const start = out[0].start
        const body = out.length === 1 && out[0].type === 'paren'
          ? out[0].body
          : this.slotRow(out, start, t.start)
        const mark = span(token(t.text, 'symbol'), t.start, t.end)
        out = [span(sup(body, this.slotRow([mark], t.start, t.end)), start, t.end)]
      } else if (t.type === 'accent' && out.length) {
        this.next()
        const start = out[0].start
        // The serializer adds parens before a mark to delimit a compound
        // operand. Reuse the row inside them; don't nest new shells on reload.
        const body = out.length === 1 && out[0].type === 'paren'
          ? out[0].body
          : this.slotRow(out, start, t.start)
        out = [span(accent(ACCENT_KIND.get(t.text), body), start, t.end)]
      } else break
    }
    return out
  }

  group(open, close) {
    const openTok = this.next()
    const start = this.here()
    const body = this.sequence([close])
    const end = this.peek().type === close ? this.peek().start : this.behind()
    if (this.peek().type === close) this.next()
    const make = open === '(' ? paren : open === '[' ? bracket : abs
    return span(make(this.slotRow(body, start, end)), openTok.start, this.behind())
  }

  // Braces around piecewise cases, sets, and restrictions are displayed.
  // Plain grouping braces, like those of scripts and radicals, stay hidden.
  literalBraces() {
    const before = this.tokens[this.at - 2]?.text
    if (isSetContext(before)) return true
    let depth = 0
    let nested = 0
    for (let k = 0; ; k++) {
      const t = this.peek(k)
      if (t.type === 'eof') return false
      if (t.type === '{') { nested++; depth++; continue }
      if (t.type === '}') {
        if (nested === 0) return k === 0 || isSetContext(this.peek(k + 1).text)
        nested--
        depth--
        continue
      }
      if (t.type === '(' || t.type === '[') { depth++; continue }
      if (t.type === ')' || t.type === ']') { if (depth > 0) depth--; continue }
      if (depth !== 0) continue
      if (t.type === 'relation' || t.type === ',') return true
      if (t.type === 'symbol' && (t.text === ';' || t.text === ':')) return true
      if (t.type === 'identifier' && (t.text === 'if' || t.text === 'otherwise')) return true
    }
  }

  accentFollowsGroup() {
    let level = 0
    for (let i = 0; this.peek(i).type !== 'eof'; i++) {
      const type = this.peek(i).type
      if (type === '(') level++
      else if (type === ')' && --level === 0) return this.peek(i + 1).type === 'accent'
    }
    return false
  }

  primary(closers) {
    const t = this.peek()
    if (closers.includes(t.type) || t.type === 'logic') return []
    if (t.type === 'number') { this.next(); return [span(token(t.text, 'number'), t.start, t.end)] }
    if (t.type === 'identifier') {
      this.next()
      const after = this.peek()
      // A space before an accented group is a separate factor, not a
      // function name plus arguments. This also preserves its caret path.
      if (after.type === '(' && (!this.accentFollowsGroup() ||
          (t.end === after.start && typingWordKind(t.text) === 'identifier'))) return this.call(t.text)
      return [span(token(t.text, typingWordKind(t.text)), t.start, t.end)]
    }
    // A directly authored Greek name can be the head of a call. Keep an
    // adjacent group with that name before applying a postfix accent.
    if (t.type === 'symbol' && /^\p{Script=Greek}$/u.test(t.text) &&
        this.peek(1).type === '(' && t.end === this.peek(1).start) {
      this.next()
      return this.call(t.text)
    }
    if (t.type === '(') return [this.group('(', ')')]
    if (t.type === '[') {
      if (this.peek(1).type === '[') return [this.matrixLiteral()]
      return [this.group('[', ']')]
    }
    if (t.type === '|') return [this.group('|', '|')]
    if (t.type === '{') {
      this.next()
      const start = this.here()
      const literal = this.literalBraces()
      let body = this.sequence(['}'])
      if (literal) {
        // Piecewise cases are separated by semicolons or introduce a value
        // after a colon. Keep reading until the matching closing brace.
        while (this.peek().type === 'symbol' && (this.peek().text === ';' || this.peek().text === ':')) {
          const sep = this.next()
          body.push(span(token(sep.text, 'symbol'), sep.start, sep.end))
          body.push(...this.sequence(['}']))
        }
      }
      const end = this.peek().type === '}' ? this.peek().start : this.behind()
      const closed = this.peek().type === '}'
      const close = this.peek()
      if (closed) this.next()
      if (literal) {
        body = [span(token('{', 'symbol'), t.start, t.end), ...body]
        if (closed) body.push(span(token('}', 'symbol'), close.start, close.end))
        return body
      }
      if (body.length === 0) return [span(paren(this.slotRow([], start, end)), t.start, this.behind())]
      return body
    }
    if (t.type === 'sqrt') {
      this.next()
      return [this.radical()]
    }
    if (t.type === 'eof') return []
    if (CLOSERS.has(t.type)) {
      // Stray closer: keep it visible as a symbol.
      this.next()
      return [span(token(t.text || t.type, 'symbol'), t.start, t.end)]
    }
    this.next()
    return [span(token(t.text || t.type, 'symbol'), t.start, t.end)]
  }

  radical() {
    const open = this.peek()
    if (open.type === '(' || open.type === '{') {
      const close = open.type === '(' ? ')' : '}'
      this.next()
      const start = this.here()
      const body = this.sequence([close])
      const end = this.peek().type === close ? this.peek().start : this.behind()
      if (this.peek().type === close) this.next()
      return span(sqrt(this.slotRow(body, start, end)), start, this.behind())
    }
    const body = this.startsTerm(open, []) ? this.power([]) : []
    const start = body.length ? body[0].start : this.behind()
    const end = body.length ? body[body.length - 1].end : start
    return span(sqrt(this.slotRow(body, start, end)), start, end)
  }

  // The engine's two-argument arrow spelling carries the approach side.
  // Reconstruct that notation without turning the trailing sign into a sum.
  arrowLimit(nameTok, body) {
    const variable = this.peek()
    if (variable.type !== 'identifier') return null
    const arrow = this.peek(1).text === '→' ? 1
      : this.peek(1).text === '-' && this.peek(2).text === '>' ? 2 : 0
    if (!arrow) return null
    const saved = this.at
    this.at += 1 + arrow
    const start = this.here()
    const target = this.sequence([')', ','])
    const close = this.peek()
    if (close.type !== ')' && close.type !== 'eof') { this.at = saved; return null }
    const last = target.at(-1)
    const side = target.length > 1 && last.type === 'token' && last.kind === 'operator'
      ? (last.value === '+' ? 'right' : last.value === '-' ? 'left' : undefined)
      : undefined
    const end = side ? target.pop().start : close.start
    if (close.type === ')') this.next()
    return [span(bigop('limit', {
      body, variable: this.slotRow([span(token(variable.text, 'identifier'), variable.start, variable.end)], variable.start, variable.end),
      lower: this.slotRow(target, start, end),
    }, ['variable', 'lower'], side), nameTok.start, this.behind())]
  }

  call(name) {
    const nameTok = this.tokens[this.at - 1]
    this.next()
    const args = []
    const spans = []
    const readArg = () => {
      const start = this.here()
      const items = this.sequence([')', ','])
      const end = this.peek().type === ')' || this.peek().type === ',' ? this.peek().start : this.behind()
      args.push(items)
      spans.push({ start, end })
    }
    if (this.peek().type !== ')') {
      readArg()
      while (this.peek().type === ',') {
        this.next()
        if ((name === 'limit' || name === 'lim') && args.length === 1) {
          const result = this.arrowLimit(nameTok, this.slotRow(args[0], spans[0].start, spans[0].end))
          if (result) return result
        }
        readArg()
      }
    }
    const closeStart = this.peek().type === ')' ? this.peek().start : this.behind()
    if (this.peek().type === ')') this.next()
    const arg = i => (args[i] ? this.slotRow(args[i], spans[i].start, spans[i].end) : emptyRow())
    const done = node => [span(node, nameTok.start, this.behind())]
    if (name === 'sqrt' && args.length <= 1) return done(sqrt(arg(0)))
    if ((name === 'nthroot' || name === 'root') && args.length <= 2) return done(nthroot(arg(0), arg(1)))
    if (name === 'abs' && args.length <= 1) return done(abs(arg(0)))
    if (name === 'floor' && args.length <= 1) return done(floor(arg(0)))
    if (name === 'ceil' && args.length <= 1) return done(ceil(arg(0)))
    if ((name === 'int' || name === 'integral') && args.length >= 1) {
      const slots = { body: arg(0) }
      const present = []
      if (args.length >= 2) { slots.variable = arg(1); present.push('variable') }
      if (args.length >= 4) { slots.lower = arg(2); slots.upper = arg(3); present.push('lower', 'upper') }
      return done(bigop('integral', slots, present))
    }
    if ((name === 'sum' || name === 'product') && args.length >= 1) {
      const slots = { body: arg(0) }
      const present = []
      if (args.length >= 2) { slots.variable = arg(1); present.push('variable') }
      if (args.length >= 4) { slots.lower = arg(2); slots.upper = arg(3); present.push('lower', 'upper') }
      return done(bigop(name, slots, present))
    }
    if (name === 'limit' && args.length === 3) return done(bigop('limit', { body: arg(0), variable: arg(1), lower: arg(2) }, ['variable', 'lower']))
    if ((name === 'diff' || name === 'partial') && args.length >= 2) {
      const slots = { body: arg(0), variable: arg(1) }
      const present = ['variable']
      if (args.length >= 3) { slots.order = arg(2); present.push('order') }
      return done(derivative(name === 'diff' ? 'derivative' : 'partial', slots, present))
    }
    const body = []
    args.forEach((a, i) => { if (i) body.push(token(',', 'symbol')); body.push(...a) })
    const bodyStart = spans.length ? spans[0].start : closeStart
    return [
      span(token(name, 'identifier'), nameTok.start, nameTok.end),
      span(paren(this.slotRow(body, bodyStart, closeStart)), nameTok.end, this.behind()),
    ]
  }

  cellRow() {
    const start = this.here()
    const items = this.sequence([']', ','])
    const end = this.peek().type === ']' || this.peek().type === ',' ? this.peek().start : this.behind()
    return this.slotRow(items, start, end)
  }

  matrixLiteral() {
    const openTok = this.next()
    const rows = []
    let cols = 0
    for (;;) {
      if (this.peek().type !== '[') break
      this.next()
      const cells = [this.cellRow()]
      while (this.peek().type === ',') {
        this.next()
        cells.push(this.cellRow())
      }
      if (this.peek().type === ']') this.next()
      rows.push(cells)
      if (this.peek().type === ',') { this.next(); continue }
      break
    }
    if (this.peek().type === ']') this.next()
    if (rows.length === 0) rows.push([emptyRow()])
    cols = Math.max(...rows.map(r => r.length))
    for (const r of rows) while (r.length < cols) r.push(emptyRow())
    return span(matrix(rows.length, cols, rows), openTok.start, this.behind())
  }
}

// Returns a document for linear text. Never throws on incomplete input.
export function documentFromTyping(text) {
  const source = String(text == null ? '' : text)
  const parser = new TypingParser(lex(source))
  const children = parser.sequence([])
  // Anything left (unbalanced closers) is appended as symbols.
  while (parser.peek().type !== 'eof') {
    const t = parser.next()
    children.push(span(token(t.text || t.type, 'symbol'), t.start, t.end))
  }
  const doc = createDocument(children.length ? children : undefined)
  doc.caret = { path: [], offset: children.length }
  return doc
}

import { getSlot, isEmptyRow, rowAt, slotNames } from './math-doc.js'

// Finds the caret position { path, offset } for a linear caret offset.
// Picks the deepest slot whose source span contains the offset, then the
// gap after the last child that ends at or before the offset.
export function caretForOffset(doc, offset) {
  let best = { path: [], offset: 0, depth: -1 }
  const visitRow = (r, path, depth, fallbackStart) => {
    const range = sourceRange(r)
    const start = range ? range.start : fallbackStart
    const end = range ? range.end : start
    const inside = depth === 0 || (offset >= start && offset <= end)
    if (inside) {
      let gap = 0
      if (!isEmptyRow(r)) {
        r.children.forEach((child, i) => {
          const cr = sourceRange(child)
          if (cr && cr.end <= offset) gap = i + 1
          else if (cr && child.type === 'token' && cr.start < offset && offset < cr.end) gap = i + 1
          else if (!cr && depth === 0) gap = i + 1
        })
      }
      if (depth >= best.depth) best = { path: path.map(s => ({ ...s })), offset: gap, depth }
      if (!isEmptyRow(r)) {
        r.children.forEach((child, index) => {
          for (const name of slotNames(child)) {
            visitRow(getSlot(child, name), path.concat([{ index, slot: name }]), depth + 1, start)
          }
        })
      }
    }
  }
  // Root row covers the whole text.
  const root = doc.root
  const saved = sourceRange(root)
  if (!saved) span(root, 0, Number.MAX_SAFE_INTEGER)
  visitRow(root, [], 0, 0)
  return { path: best.path, offset: best.offset }
}

export function documentFromTypingAt(text, offset) {
  const doc = documentFromTyping(text)
  const at = offset == null ? String(text == null ? '' : text).length : offset
  doc.caret = caretForOffset(doc, at)
  return doc
}

// Best native-input offset for a gap in the typeset tree. Adjacent slots
// can share an offset, so the editor retains the structured path separately.
export function offsetForPosition(doc, position, textLength) {
  const r = rowAt(doc.root, position.path)
  if (!r) return Math.max(0, textLength)
  const left = position.offset > 0 ? sourceRange(r.children[position.offset - 1]) : null
  const right = sourceRange(r.children[position.offset])
  const range = position.path.length ? sourceRange(r) : null
  const fallback = position.path.length
    ? offsetForPosition(doc, { path: position.path.slice(0, -1), offset: position.path.at(-1).index + 1 }, textLength)
    : position.offset === 0 ? 0 : textLength
  const value = left?.end ?? right?.start ?? range?.start ?? fallback
  return Math.max(0, Math.min(textLength, value))
}

export function documentFromInputSelection(value, start, end = start, direction = 'none', parsed = null) {
  const doc = parsed || documentFromTyping(value)
  const length = String(value ?? '').length
  function edge(offset) {
    if (offset <= 0) return { path: [], offset: 0 }
    if (offset >= length) return { path: [], offset: isEmptyRow(doc.root) ? 0 : doc.root.children.length }
    return caretForOffset(doc, offset)
  }
  if (start === end) {
    doc.caret = caretForOffset(doc, start ?? length)
  } else {
    doc.anchor = edge(direction === 'backward' ? end : start)
    doc.caret = edge(direction === 'backward' ? start : end)
  }
  return doc
}

const LATEX_WORDS = new Set(('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega').split(' '))
const LATEX_LOGIC = new Map(Object.entries(LOGIC_LATEX).map(([glyph, name]) => [name, glyph]))
const LATEX_NUMBER_SETS = new Map(Object.entries(NUMBER_SET_LETTERS).map(([glyph, letter]) => [letter, glyph]))
const LATEX_OPERATORS = new Map([
  ['cdot', '*'], ['times', '*'], ['div', '/'], ['le', '<='], ['leq', '<='],
  ['ge', '>='], ['geq', '>='], ['ne', '!='], ['neq', '!='], ['infty', 'inf'],
])

// Parse math notation copied by a calculator, not general TeX. Accepted
// commands create existing expression nodes rather than generating markup.
export function documentFromClipboardLatex(text) {
  if (typeof text !== 'string' || text.length > 16384) return null
  let source = text.trim()
  if (source.startsWith('$$') && source.endsWith('$$')) source = source.slice(2, -2)
  else if (source.startsWith('$') && source.endsWith('$')) source = source.slice(1, -1)
  else if ((source.startsWith('\\(') && source.endsWith('\\)')) ||
    (source.startsWith('\\[') && source.endsWith('\\]'))) source = source.slice(2, -2)
  let i = 0
  const skip = () => { while (i < source.length && /\s/.test(source[i])) i++ }
  const fail = () => { throw new TypeError('Unsupported or incomplete math LaTeX') }
  const nodes = r => isEmptyRow(r) ? [] : r.children
  function command() {
    if (source[i++] !== '\\') fail()
    const n = /^[A-Za-z]+/.exec(source.slice(i))
    if (!n) return source[i++] || fail()
    i += n[0].length
    return n[0]
  }
  function group(open, close, depth) {
    skip()
    if (source[i++] !== open) fail()
    const content = read(close, depth)
    if (source[i++] !== close) fail()
    return row(content)
  }
  function script(depth) {
    skip()
    if (source[i] === '{') return group('{', '}', depth)
    if (source[i] === '\\') return row(macro(depth))
    if (i === source.length || !/[A-Za-z0-9+-]/.test(source[i])) fail()
    return documentFromTyping(source[i++]).root
  }
  function macro(depth) {
    const name = command()
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      return [frac(group('{', '}', depth), group('{', '}', depth))]
    }
    if (name === 'overline' || name === 'bar' || name === 'vec') {
      return [accent(name === 'vec' ? 'vector' : 'overline', group('{', '}', depth))]
    }
    if (name === 'sqrt') {
      skip()
      const index = source[i] === '[' ? group('[', ']', depth) : null
      const content = group('{', '}', depth)
      return [index ? nthroot(index, content) : sqrt(content)]
    }
    if (name === 'mathrm' || name === 'operatorname' || name === 'mathit') return nodes(group('{', '}', depth))
    if (name === 'square') return []
    if (name === 'left') {
      skip()
      const opening = source[i] === '\\' ? command() : source[i++]
      const pairs = { '(': [')', paren], '[': [']', bracket], '|': ['|', abs], lfloor: ['rfloor', floor], lceil: ['rceil', ceil] }
      const pair = pairs[opening]
      if (!Array.isArray(pair)) fail()
      const content = read('\\right', depth)
      if (command() !== 'right') fail()
      skip()
      const closing = source[i] === '\\' ? command() : source[i++]
      if (closing !== pair[0]) fail()
      return [pair[1](content)]
    }
    if (name === 'mathbb') {
      const items = nodes(group('{', '}', depth))
      const glyph = items.length === 1 && LATEX_NUMBER_SETS.get(items[0].value)
      if (!glyph) fail()
      return [token(glyph)]
    }
    const logic = LATEX_LOGIC.get(name)
    if (logic) return [token(logic, LOGIC_INFIX.has(logic) ? 'operator' : 'symbol')]
    if (LATEX_WORDS.has(name)) return [token(name, 'identifier')]
    if (LATEX_OPERATORS.has(name)) return [token(LATEX_OPERATORS.get(name), name === 'infty' ? 'symbol' : 'operator')]
    if (name === ',' || name === '!' || name === ';' || name === ' ') return []
    if (['{', '}', '%', '#', '&', '_', '$'].includes(name)) return [token(name)]
    fail()
  }
  function read(stop, depth) {
    if (depth > 24) fail()
    const out = []
    let raw = ''
    const flush = () => {
      if (!raw) return
      out.push(...nodes(documentFromTyping(raw).root))
      raw = ''
    }
    while (i < source.length && (!stop || !source.startsWith(stop, i))) {
      const ch = source[i]
      if (ch === '\\') { flush(); out.push(...macro(depth + 1)); continue }
      if (ch === '{') {
        flush()
        const grp = group('{', '}', depth + 1)
        skip()
        if ((source[i] === '^' || source[i] === '_') && !isEmptyRow(grp)) out.push(grp)
        else out.push(...nodes(grp))
        continue
      }
      if (ch === '^' || ch === '_') {
        flush()
        i++
        const base = out.pop()
        const body = script(depth + 1)
        if (base?.type === 'sub' && ch === '^') out.push(subsup(base.base, base.lower, body))
        else if (base?.type === 'sup' && ch === '_') out.push(subsup(base.base, body, base.upper))
        else out.push(ch === '^' ? sup(base, body) : sub(base, body))
        continue
      }
      if (ch === '}' || ch === '$') fail()
      raw += ch
      i++
    }
    flush()
    return out
  }
  try {
    const content = read('', 0)
    return i === source.length && content.length ? createDocument(content) : null
  } catch {
    return null
  }
}

export function documentFromMathClipboard({ structure = '', latex = '', plain = '' } = {}) {
  const exact = expressionFromClipboardJson(structure)
  if (exact && !isEmptyRow(exact)) return createDocument(exact)
  const parsed = documentFromClipboardLatex(latex)
  if (parsed) return parsed
  if (typeof plain !== 'string' || !plain.trim() || plain.length > MATH_CLIPBOARD_LIMIT) return null
  if (/\\[A-Za-z[(]|^\s*\$/.test(plain)) {
    const formatted = documentFromClipboardLatex(plain)
    if (formatted) return formatted
  }
  try {
    const doc = documentFromTyping(plain.replace(/[\r\n]+/g, ' '))
    return isEmptyRow(doc.root) ? null : doc
  } catch {
    // Extremely deep or malformed input should not affect the active editor.
    return null
  }
}

// undefined means ordinary expression text, null means an invalid grid.
// Tokenize only top-level separators. Nested calls/lists keep their commas;
// a tab outside quotes/brackets wins over comma as the column delimiter.
export function matrixClipboardRows(plain) {
  if (!/[,\t\r\n]/.test(plain)) return undefined
  if (plain.length > MATH_CLIPBOARD_LIMIT) return null
  const trimmed = plain.trim()
  for (const [open, close] of [['$$', '$$'], ['$', '$'], ['\\(', '\\)'], ['\\[', '\\]']]) {
    const end = trimmed.indexOf(close, open.length)
    if (trimmed.startsWith(open) && end >= open.length && end === trimmed.length - close.length) return undefined
  }
  const text = plain.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  const closing = { '(': ')', '[': ']', '{': '}' }
  const stack = [], parts = []
  let field = '', quoted = false, closedQuote = false, invalid = false, tabs = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') field += ch
      else if (text[i + 1] === '"') { field += '"'; i++ }
      else { quoted = false; closedQuote = true }
      continue
    }
    if (!stack.length && (ch === ',' || ch === '\t' || ch === '\n')) {
      parts.push([field, ch])
      field = ''
      tabs ||= ch === '\t'
      closedQuote = false
      continue
    }
    if (!stack.length && ch === '"' && !field.trim() && !closedQuote) { quoted = true; continue }
    if (closedQuote && ch.trim()) invalid = true
    if (Object.hasOwn(closing, ch)) stack.push(closing[ch])
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.pop() !== ch) invalid = true
    }
    field += ch
  }
  if (!parts.length) return quoted && /^\s*"/.test(text) ? null : undefined
  if (invalid || quoted || stack.length) return null
  const data = [[]]
  const delimiter = tabs ? '\t' : ','
  let cell = ''
  for (const [value, separator] of [...parts, [field, '\n']]) {
    cell += value
    if (separator === delimiter || separator === '\n') {
      data.at(-1).push(cell)
      cell = ''
      if (separator === '\n') data.push([])
    } else cell += separator
  }
  data.pop()
  const width = data[0].length
  if (data.length > MATRIX_EDIT_LIMIT || width > MATRIX_EDIT_LIMIT ||
      data.some(line => line.length !== width)) return null
  try {
    const cells = data.map(line => line.map(field => {
      const source = field.trim()
      const parsed = documentFromMathClipboard({ plain: source })
      if (!parsed && source) throw new Error('Invalid matrix cell')
      return parsed?.root ?? emptyRow()
    }))
    if (cells.some(line => line.some(hasMatrixCellSeparator))) return null
    return cells
  } catch {
    return null
  }
}

// A single edit may introduce a nested matrix or change token boundaries.
// Confirm exact dimensions and cell nesting when the visible source is
// parsed again, before committing a clipboard edit into the editor history.
export function matrixSourceKeepsShape(doc) {
  function shape(row) {
    return row.children.flatMap(node => node.type === 'matrix'
      ? [[node.rows, node.cols, node.cells.map(line => line.map(shape))]]
      : slotNames(node).flatMap(slot => shape(getSlot(node, slot))))
  }
  try {
    const reparsed = documentFromTyping(toEditorSource(doc))
    return JSON.stringify(shape(doc.root)) === JSON.stringify(shape(reparsed.root))
  } catch {
    return false
  }
}
