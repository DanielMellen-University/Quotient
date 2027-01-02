// Readable math text for the web shell: tidies engine sign spellings and
// renders powers, products, and Greek names as HTML.

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
export { esc }

// A plot classification and a parser-confirmed intent describe different
// things. Reserve the existing graph tag for the plot classification.
export function graphRowBadgesHtml(kind, intent) {
  const plot = kind && kind !== 'explicit' ? '<span class="tag">' + esc(kind) + '</span>' : ''
  const syntax = intent ? '<span class="validation-intent">Detected: ' + esc(intent) + '</span>' : ''
  return plot + syntax
}

// Rewrites "x^2 + -(5 * x) + 6" as "x^2 - 5 * x + 6" without changing its value.
export function tidy(text) {
  let s = String(text)
  for (let i = 0; i < 3; i++) {
    s = s.replace(/ \+ -\(([^()+\-]+)\)/g, ' - $1')
    s = s.replace(/ \+ -(?=[\w(.])/g, ' - ')
  }
  return s
}

const NAMES = { pi: '\u03c0', theta: '\u03b8', inf: '\u221e', infinity: '\u221e', tau: '\u03c4' }

function closing(s, i) {
  let depth = 0
  for (let j = i; j < s.length; j++) {
    if (s[j] === '(') depth++
    else if (s[j] === ')' && --depth === 0) return j
  }
  return -1
}

// End offset of the exponent that starts at i (right after '^'), or -1.
// Powers are right associative, so a trailing '^...' belongs to the exponent:
// e^x^2 is e^(x^2). A parenthesized exponent keeps everything inside it.
function exponentEnd(s, i) {
  let j = i
  if (s[j] === '-' || s[j] === '+') j++
  if (s[j] === '(') {
    const end = closing(s, j)
    if (end < 0) return -1
    j = end + 1
  } else {
    const m = /^(?:\d+(?:\.\d+)?|[A-Za-z_]\w*(?:\([^()]*\))?)/.exec(s.slice(j))
    if (!m) return -1
    j += m[0].length
  }
  if (s[j] === '^') {
    const nested = exponentEnd(s, j + 1)
    if (nested > 0) j = nested
  }
  return j
}

function render(s) {
  let out = ''
  let i = 0
  while (i < s.length) {
    const rest = s.slice(i)
    let m
    if ((m = /^sqrt\(/.exec(rest))) {
      const end = closing(s, i + 4)
      if (end > 0) {
        out += '<span class="m-root">\u221a<span class="m-radicand">' + render(s.slice(i + 5, end)) + '</span></span>'
        i = end + 1
        continue
      }
    }
    if (s[i] === '^') {
      const end = exponentEnd(s, i + 1)
      if (end > 0) {
        const next = s.slice(i + 1, end)
        const inner = next[0] === '(' && closing(next, 0) === next.length - 1 ? next.slice(1, -1) : next
        out += '<sup>' + render(inner) + '</sup>'
        i = end
        continue
      }
    }
    if ((m = /^[A-Za-z_]\w*/.exec(rest))) {
      const w = m[0]
      if (NAMES[w]) out += '<i>' + NAMES[w] + '</i>'
      else if (w.length === 1) out += '<i>' + w + '</i>'
      else out += esc(w)
      i += w.length
      continue
    }
    if ((m = /^\d+(?:\.\d+)?/.exec(rest))) {
      out += m[0]
      i += m[0].length
      continue
    }
    if ((m = /^\s*\*\s*/.exec(rest))) {
      const before = s.slice(0, i)
      const after = s.slice(i + m[0].length)
      const juxtapose = /\d$/.test(before) && /^[A-Za-z(]/.test(after)
      out += juxtapose ? '' : '<span class="m-op">\u00b7</span>'
      i += m[0].length
      continue
    }
    if (rest.startsWith('<=')) { out += '\u2264'; i += 2; continue }
    if (rest.startsWith('>=')) { out += '\u2265'; i += 2; continue }
    if (rest.startsWith('!=')) { out += '\u2260'; i += 2; continue }
    out += esc(s[i])
    i++
  }
  return out
}

export function mathHtml(text) {
  return '<span class="math">' + render(tidy(text)) + '</span>'
}

// Plain-text form for canvas labels.
export function mathPlain(text) {
  return tidy(text).replace(/\bpi\b/g, '\u03c0').replace(/\btheta\b/g, '\u03b8').replace(/\s*\*\s*/g, '')
}

// Splits a recorded step into a heading, a rule tag, and an optional formula.
const RULES = [
  [/standard form/i, 'Standard form'],
  [/coefficient/i, 'Coefficients'],
  [/discriminant/i, 'Discriminant'],
  [/factor/i, 'Factoring'],
  [/product is zero|zero product/i, 'Zero product'],
  [/solving each|gives|solution/i, 'Solution'],
  [/substitut/i, 'Substitution'],
  [/eliminat/i, 'Elimination'],
  [/expand/i, 'Expansion'],
  [/simplif/i, 'Simplify'],
  [/interval|sign/i, 'Intervals'],
]

export function describeStep(step) {
  const generic = step.title === 'Calculate the result'
  const after = step.after || ''
  if (generic) {
    const tag = (RULES.find(([re]) => re.test(after)) || [null, 'Evaluate'])[1]
    const colon = after.indexOf(': ')
    if (colon > 0 && colon < after.length - 3) {
      return { title: after.slice(0, colon), body: '', formula: after.slice(colon + 2).replace(/\.$/, ''), tag }
    }
    return { title: after || step.title, body: '', formula: '', tag }
  }
  const tag = (step.rule || 'step').replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase())
  return { title: step.title, body: step.explanation || '', formula: after, tag }
}

// Escapes prose and typesets the math fragments inside it.
export function proseHtml(text) {
  const re = /(?:[\w(]+(?:\^[\w(]+\)?)?(?:\s*[-+*/=<>]\s*-?[\w(]+(?:\^[\w(]+\)?)?)+)|[A-Za-z]\^\w+/g
  let out = '', at = 0, m
  while ((m = re.exec(text))) {
    let end = m.index + m[0].length
    // Keep balanced parentheses together, so a compound exponent such as
    // e^((1/2) * x^2) stays one fragment instead of stopping at the inner ')'.
    let depth = 0
    for (const ch of m[0]) depth += ch === '(' ? 1 : ch === ')' ? -1 : 0
    while (depth > 0 && end < text.length) {
      const ch = text[end]
      if (ch === ',' || ch === ';' || ch === '\n') break
      depth += ch === '(' ? 1 : ch === ')' ? -1 : 0
      end++
    }
    if (depth === 0 && text[end] === '^') {
      const sup = exponentEnd(text, end + 1)
      if (sup > 0) end = sup
    }
    out += esc(text.slice(at, m.index)) + mathHtml(text.slice(m.index, end))
    at = end
    re.lastIndex = end
  }
  return out + esc(text.slice(at))
}
