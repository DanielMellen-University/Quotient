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
  abs, bigop, bracket, createDocument, derivative, emptyRow, frac, matrix,
  nthroot, paren, row, sqrt, sub, subsup, sup, token,
} from './math-doc.js'

const SYMBOL_WORDS = new Set(['pi', 'inf', 'infinity', 'e', 'i'])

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
      tokens.push({ type: 'identifier', text: source.slice(i, j), start, end: j })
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
    if (ch === '=' || ch === '<' || ch === '>') { tokens.push({ type: 'relation', text: ch, start, end: i + 1 }); i++; continue }
    if ('+-*/^_()!,[]{}|'.includes(ch)) { tokens.push({ type: ch, text: ch, start, end: i + 1 }); i++; continue }
    tokens.push({ type: 'symbol', text: ch, start, end: i + 1 })
    i++
  }
  tokens.push({ type: 'eof', text: '', start: source.length, end: source.length })
  return tokens
}

const CLOSERS = new Set([')', ']', '}', '|', ',', 'eof'])

class TypingParser {
  constructor(tokens) {
    this.tokens = tokens
    this.at = 0
  }
  peek(k = 0) { return this.tokens[Math.min(this.at + k, this.tokens.length - 1)] }
  next() { return this.tokens[this.at++] }

  // Parses a sequence until a closer or the end. closers lists tokens that end it.
  sequence(closers) {
    const out = []
    out.push(...this.relation(closers))
    while (this.peek().type === ',' && !closers.includes(',')) {
      this.next()
      out.push(token(',', 'symbol'))
      out.push(...this.relation(closers))
    }
    return out
  }

  relation(closers) {
    const left = this.sum(closers)
    const t = this.peek()
    if (t.type === 'relation' && !closers.includes(t.type)) {
      this.next()
      return [...left, token(t.text, 'operator'), ...this.sum(closers)]
    }
    return left
  }

  sum(closers) {
    let out = this.product(closers)
    for (;;) {
      const t = this.peek()
      if ((t.type === '+' || t.type === '-') && !closers.includes(t.type)) {
        this.next()
        out = [...out, token(t.text, 'operator'), ...this.product(closers)]
        continue
      }
      return out
    }
  }

  startsTerm(t, closers) {
    if (closers.includes(t.type) || CLOSERS.has(t.type)) return false
    return ['number', 'identifier', '(', '[', '|', 'sqrt', '{'].includes(t.type)
  }

  product(closers) {
    let out = this.unary(closers)
    for (;;) {
      const t = this.peek()
      if (t.type === '/' && !closers.includes('/')) {
        this.next()
        const right = this.peek().type === '/' || !this.canStartUnary(closers) ? [] : this.unary(closers)
        out = [frac(row(out), right.length ? row(right) : emptyRow())]
        continue
      }
      if (t.type === '*' && !closers.includes('*')) {
        this.next()
        out = [...out, token('*', 'operator')]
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
      return [token(t.text, 'operator'), ...rest]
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
        upper = this.scriptBody(closers)
        continue
      }
      if (t.type === '_' && lower === null) {
        this.next()
        lower = this.scriptBody(closers)
        continue
      }
      break
    }
    if (lower === null && upper === null) return base
    const baseRow = row(base)
    if (lower !== null && upper !== null) return [subsup(baseRow, lower, upper)]
    if (upper !== null) return [sup(baseRow, upper)]
    return [sub(baseRow, lower)]
  }

  // Exponent or subscript: a braced group, or the next postfix term.
  scriptBody(closers) {
    const t = this.peek()
    if (t.type === '{') {
      this.next()
      const body = this.sequence(['}'])
      if (this.peek().type === '}') this.next()
      return body.length ? row(body) : emptyRow()
    }
    if (t.type === '(') {
      const group = this.group('(', ')')
      return row([group])
    }
    const sign = []
    if (t.type === '-' || t.type === '+') {
      this.next()
      sign.push(token(t.text, 'operator'))
    }
    const body = this.postfix(closers)
    const all = [...sign, ...body]
    return all.length ? row(all) : emptyRow()
  }

  postfix(closers) {
    let out = this.primary(closers)
    while (this.peek().type === '!') {
      this.next()
      out = [...out, token('!', 'symbol')]
    }
    return out
  }

  group(open, close) {
    this.next()
    const body = this.sequence([close])
    if (this.peek().type === close) this.next()
    const make = open === '(' ? paren : open === '[' ? bracket : abs
    return make(body.length ? row(body) : emptyRow())
  }

  primary(closers) {
    const t = this.peek()
    if (closers.includes(t.type)) return []
    if (t.type === 'number') { this.next(); return [token(t.text, 'number')] }
    if (t.type === 'identifier') {
      this.next()
      const after = this.peek()
      if (after.type === '(') return this.call(t.text)
      return [token(t.text, SYMBOL_WORDS.has(t.text) ? 'symbol' : 'identifier')]
    }
    if (t.type === '(') return [this.group('(', ')')]
    if (t.type === '[') {
      if (this.peek(1).type === '[') return [this.matrixLiteral()]
      return [this.group('[', ']')]
    }
    if (t.type === '|') return [this.group('|', '|')]
    if (t.type === '{') {
      this.next()
      const body = this.sequence(['}'])
      if (this.peek().type === '}') this.next()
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
      return [token(t.text || t.type, 'symbol')]
    }
    this.next()
    return [token(t.text || t.type, 'symbol')]
  }

  radical() {
    const t = this.peek()
    if (t.type === '(') {
      this.next()
      const body = this.sequence([')'])
      if (this.peek().type === ')') this.next()
      return sqrt(body.length ? row(body) : emptyRow())
    }
    if (t.type === '{') {
      this.next()
      const body = this.sequence(['}'])
      if (this.peek().type === '}') this.next()
      return sqrt(body.length ? row(body) : emptyRow())
    }
    const body = this.startsTerm(t, []) ? this.power([]) : []
    return sqrt(body.length ? row(body) : emptyRow())
  }

  call(name) {
    this.next()
    const args = []
    if (this.peek().type !== ')') {
      args.push(this.sequence([')', ',']).filter((_, i, a) => true))
      while (this.peek().type === ',') {
        this.next()
        args.push(this.sequence([')', ',']))
      }
    }
    if (this.peek().type === ')') this.next()
    const arg = i => (args[i] && args[i].length ? row(args[i]) : emptyRow())
    if (name === 'sqrt' && args.length <= 1) return [sqrt(arg(0))]
    if ((name === 'nthroot' || name === 'root') && args.length <= 2) return [nthroot(arg(0), arg(1))]
    if (name === 'abs' && args.length <= 1) return [abs(arg(0))]
    if ((name === 'int' || name === 'integral') && args.length >= 1) {
      const slots = { body: arg(0) }
      const present = []
      if (args.length >= 2) { slots.variable = arg(1); present.push('variable') }
      if (args.length >= 4) { slots.lower = arg(2); slots.upper = arg(3); present.push('lower', 'upper') }
      return [bigop('integral', slots, present)]
    }
    if ((name === 'sum' || name === 'product') && args.length >= 1) {
      const slots = { body: arg(0) }
      const present = []
      if (args.length >= 2) { slots.variable = arg(1); present.push('variable') }
      if (args.length >= 4) { slots.lower = arg(2); slots.upper = arg(3); present.push('lower', 'upper') }
      return [bigop(name, slots, present)]
    }
    if (name === 'limit' && args.length === 3) return [bigop('limit', { body: arg(0), variable: arg(1), lower: arg(2) }, ['variable', 'lower'])]
    if ((name === 'diff' || name === 'partial') && args.length >= 2) {
      const slots = { body: arg(0), variable: arg(1) }
      const present = ['variable']
      if (args.length >= 3) { slots.order = arg(2); present.push('order') }
      return [derivative(name === 'diff' ? 'derivative' : 'partial', slots, present)]
    }
    const body = []
    args.forEach((a, i) => { if (i) body.push(token(',', 'symbol')); body.push(...a) })
    return [token(name, 'identifier'), paren(body.length ? body : emptyRow())]
  }

  matrixLiteral() {
    this.next()
    const rows = []
    let cols = 0
    for (;;) {
      if (this.peek().type !== '[') break
      this.next()
      const cells = [row(this.sequence([']', ',']))]
      while (this.peek().type === ',') {
        this.next()
        cells.push(row(this.sequence([']', ','])))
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
    return matrix(rows.length, cols, rows)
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
    children.push(token(t.text || t.type, 'symbol'))
  }
  const doc = createDocument(children.length ? children : undefined)
  doc.caret = { path: [], offset: children.length }
  return doc
}
