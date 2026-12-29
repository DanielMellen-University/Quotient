// QT-125: converts existing linear input text into a structured math document.
// The structure mirrors the engine grammar (docs/PARSER.md): postfix
// factorial, right-associative powers, prefix signs, multiplication and
// division, addition and subtraction, relations, and comma statements.

import {
  abs, bigop, bracket, ceil, createDocument, delim, derivative, emptyRow, floor,
  frac, matrix, nthroot, paren, row, sqrt, sub, sup, token,
} from './math-doc.js'

const GLYPHS = {
  '\u00d7': '*', '\u00f7': '/', '\u2212': '-', '\u03c0': 'pi', '\u2264': '<=', '\u2265': '>=',
  '\u00b7': '*', '\u2219': '*',
}

export class LinearInputError extends Error {
  constructor(message, start, end) {
    super(message)
    this.start = start
    this.end = end
  }
}

function normalize(text) {
  let out = ''
  for (const ch of text) out += GLYPHS[ch] !== undefined ? GLYPHS[ch] : ch
  return out
}

function lex(source) {
  const tokens = []
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (/\s/.test(ch)) { i++; continue }
    const start = i
    if (/[0-9.]/.test(ch)) {
      let j = i
      while (j < source.length && /[0-9.]/.test(source[j])) j++
      if (source[j] === 'e' || source[j] === 'E') {
        let k = j + 1
        if (source[k] === '+' || source[k] === '-') k++
        if (/[0-9]/.test(source[k] || '')) { k++; while (k < source.length && /[0-9]/.test(source[k])) k++; j = k }
      }
      const text = source.slice(i, j)
      if (!/^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) throw new LinearInputError('Invalid number', start, j)
      tokens.push({ type: 'number', text, start, end: j })
      i = j
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1
      while (j < source.length && /[A-Za-z0-9_]/.test(source[j])) j++
      tokens.push({ type: 'identifier', text: source.slice(i, j), start, end: j })
      i = j
      continue
    }
    if (ch === '\u221a') {
      tokens.push({ type: 'sqrt', text: ch, start, end: i + 1 })
      i++
      continue
    }
    const two = source.slice(i, i + 2)
    if (two === '<=' || two === '>=') {
      tokens.push({ type: 'relation', text: two, start, end: i + 2 })
      i += 2
      continue
    }
    if ('+-*/^!(),=<>[]'.includes(ch)) {
      const type = ch === '=' || ch === '<' || ch === '>' ? 'relation' : ch
      tokens.push({ type, text: ch, start, end: i + 1 })
      i++
      continue
    }
    throw new LinearInputError('Invalid character', start, i + 1)
  }
  tokens.push({ type: 'eof', text: '', start: source.length, end: source.length })
  return tokens
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens
    this.at = 0
  }
  peek(k = 0) { return this.tokens[this.at + k] }
  next() { return this.tokens[this.at++] }
  expect(type) {
    const t = this.peek()
    if (t.type !== type) throw new LinearInputError('Expected ' + type, t.start, t.end)
    return this.next()
  }

  statements() {
    const out = []
    out.push(...this.relation())
    while (this.peek().type === ',') {
      out.push(token(',', 'symbol'))
      this.next()
      out.push(...this.relation())
    }
    const t = this.peek()
    if (t.type !== 'eof') throw new LinearInputError('Unexpected token after expression', t.start, t.end)
    return out
  }

  relation() {
    const left = this.sum()
    const t = this.peek()
    if (t.type === 'relation') {
      this.next()
      const right = this.sum()
      const out = [...left, token(t.text, 'operator'), ...right]
      let previous = t.text
      while (this.peek().type === 'relation') {
        const after = this.peek()
        if (previous === '=' || after.text === '=') throw new LinearInputError('A chained comparison belongs in a domain restriction', after.start, after.end)
        this.next()
        out.push(token(after.text, 'operator'), ...this.sum())
        previous = after.text
      }
      return out
    }
    return left
  }

  sum() {
    let out = this.product()
    while (this.peek().type === '+' || this.peek().type === '-') {
      const op = this.next()
      out = [...out, token(op.text, 'operator'), ...this.product()]
    }
    return out
  }

  startsPrimary(t) {
    return ['number', 'identifier', '(', '[', 'sqrt'].includes(t.type)
  }

  product() {
    let out = this.unary()
    for (;;) {
      const t = this.peek()
      if (t.type === '*' || t.type === '/') {
        this.next()
        const right = this.unary()
        if (t.type === '/') out = [frac(row(out), row(right))]
        else out = [...out, token('*', 'operator'), ...right]
        continue
      }
      if (this.startsPrimary(t)) {
        // Implicit multiplication. A number directly after a number is rejected
        // by the engine, so keep that refusal.
        if (t.type === 'number' && out.length && out[out.length - 1].type === 'token' && out[out.length - 1].kind === 'number') {
          throw new LinearInputError('Unexpected token after expression', t.start, t.end)
        }
        const right = this.unary()
        out = [...out, ...right]
        continue
      }
      return out
    }
  }

  unary() {
    const t = this.peek()
    if (t.type === '+' || t.type === '-') {
      this.next()
      const rest = this.unary()
      return t.type === '-' ? [token('-', 'operator'), ...rest] : rest
    }
    return this.power()
  }

  power() {
    const base = this.postfix()
    if (this.peek().type === '^') {
      this.next()
      const exponent = this.unary()
      const baseNode = base.length === 1 ? base[0] : paren(row(base))
      return [sup(row([baseNode]), row(exponent))]
    }
    return base
  }

  postfix() {
    let out = this.primary()
    while (this.peek().type === '!') {
      this.next()
      out = [...out, token('!', 'symbol')]
    }
    return out
  }

  primary() {
    const t = this.peek()
    if (t.type === 'number') { this.next(); return [token(t.text, 'number')] }
    if (t.type === 'identifier') {
      this.next()
      const after = this.peek()
      if (after.type === '(' && after.start === t.end) {
        const args = this.callArgs()
        return this.callNode(t.text, args)
      }
      return [token(t.text, t.text === 'pi' || t.text === 'inf' || t.text === 'e' || t.text === 'i' ? 'symbol' : 'identifier')]
    }
    if (t.type === '(') {
      this.next()
      const body = this.relation()
      this.expect(')')
      return [paren(row(body))]
    }
    if (t.type === '[') return [this.matrixLiteral()]
    if (t.type === 'sqrt') {
      this.next()
      if (this.peek().type === '(') {
        this.next()
        const body = this.relation()
        this.expect(')')
        return [sqrt(row(body))]
      }
      return [sqrt(row(this.power()))]
    }
    throw new LinearInputError('Expected expression', t.start, t.end)
  }

  callArgs() {
    this.expect('(')
    const args = []
    if (this.peek().type !== ')') {
      args.push(this.relation())
      while (this.peek().type === ',') { this.next(); args.push(this.relation()) }
    }
    this.expect(')')
    return args
  }

  callNode(name, args) {
    const arg = i => row(args[i])
    if (name === 'sqrt' && args.length === 1) return [sqrt(arg(0))]
    if ((name === 'nthroot' || name === 'root') && args.length === 2) return [nthroot(arg(0), arg(1))]
    if (name === 'abs' && args.length === 1) return [abs(arg(0))]
    if (name === 'floor' && args.length === 1) return [floor(arg(0))]
    if (name === 'ceil' && args.length === 1) return [ceil(arg(0))]
    if ((name === 'int' || name === 'integral') && args.length >= 1) {
      const slots = { body: arg(0) }
      const present = []
      if (args.length >= 2) { slots.variable = arg(1); present.push('variable') }
      if (args.length >= 4) { slots.lower = arg(2); slots.upper = arg(3); present.push('lower', 'upper') }
      return [bigop('integral', slots, present)]
    }
    if (name === 'limit' && args.length === 3) return [bigop('limit', { body: arg(0), variable: arg(1), lower: arg(2) }, ['variable', 'lower'])]
    if ((name === 'sum' || name === 'product' || name === 'prod') && args.length >= 1) {
      const slots = { body: arg(0) }
      const present = []
      if (args.length >= 2) { slots.variable = arg(1); present.push('variable') }
      if (args.length >= 4) { slots.lower = arg(2); slots.upper = arg(3); present.push('lower', 'upper') }
      return [bigop(name === 'sum' ? 'sum' : 'product', slots, present)]
    }
    if ((name === 'diff' || name === 'partial') && args.length >= 2) {
      const slots = { body: arg(0), variable: arg(1) }
      const present = ['variable']
      if (args.length >= 3) { slots.order = arg(2); present.push('order') }
      return [derivative(name === 'diff' ? 'derivative' : 'partial', slots, present)]
    }
    // Generic call: name followed by a parenthesis group, kept adjacent.
    const body = []
    args.forEach((a, i) => { if (i) body.push(token(',', 'symbol')); body.push(...a) })
    return [token(name, 'identifier'), paren(body)]
  }

  matrixLiteral() {
    this.expect('[')
    const rows = []
    this.expect('[')
    rows.push(this.matrixRow())
    while (this.peek().type === ',') {
      this.next()
      this.expect('[')
      rows.push(this.matrixRow())
    }
    this.expect(']')
    const cols = rows[0].length
    if (rows.some(r => r.length !== cols)) throw new LinearInputError('Matrix rows must all have the same width', 0, 0)
    return matrix(rows.length, cols, rows)
  }

  matrixRow() {
    const cells = [row(this.relation())]
    while (this.peek().type === ',') { this.next(); cells.push(row(this.relation())) }
    this.expect(']')
    return cells
  }
}

// Returns { ok, doc, error }.
export function fromLinearInput(text) {
  try {
    const source = normalize(String(text))
    const parser = new Parser(lex(source))
    const children = parser.statements()
    const doc = createDocument(children.length ? children : undefined)
    doc.caret = { path: [], offset: children.length ? children.length : 0 }
    return { ok: true, doc, error: null }
  } catch (error) {
    if (error instanceof LinearInputError) return { ok: false, doc: null, error: { message: error.message, start: error.start, end: error.end } }
    throw error
  }
}

export { bracket, ceil, delim, emptyRow, sub }
