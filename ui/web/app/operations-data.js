// Operation registry data (QT-132, docs/V2_ARCHITECTURE.md section 16).
// Pure data: adding an operation adds a row here and never touches a WASM pack.
//
// Row columns:
//   id, label, category, pack, engineCommand, legacyMode, inputs, template, keywords, result, status
// legacyMode is the v1 Solve chip index passed to the engine bridge, or null
// when the operation has no v1 chip.

export const CATEGORIES = Object.freeze([
  'Algebra',
  'Pre-Calculus & Functions',
  'Calculus',
  'ODEs & Transforms',
  'Series',
  'Linear Algebra & Matrices',
  'Logic & Sets',
  'Probability & Statistics',
  'Number Theory',
])

// Input kinds and the payload keys they read.
export const INPUT_KINDS = Object.freeze({
  expression: 'math expression',
  equation: 'equation or expression',
  variable: 'variable name',
  point: 'point value',
  integer: 'integer',
  number: 'number',
  matrix: 'matrix',
  vector: 'vector',
  list: 'list of values',
  set: 'set',
  text: 'text',
})

const E = 'expression'
const EQ = 'equation'
const V = 'variable'

// Shared input shapes.
const EXPR = [[E, E, true]]
const EXPR_VAR = [[E, E, true], [V, V, false]]
const EQ_VAR = [[EQ, EQ, true], [V, V, false]]

export const ROWS = [
  // Pinned Solve chips and the Symbolab pinned action bar.
  ['solve.auto', 'Auto', 'Algebra', 'core', 'auto', 0, EQ_VAR, '', ['auto', 'solve', 'calculate', 'go'], 'auto', 'ready'],
  ['algebra.simplify', 'Simplify', 'Algebra', 'algebra', 'simplify', 1, EXPR, '', ['simplify', 'reduce', 'canonical form'], 'expression', 'ready'],
  ['algebra.factor', 'Factor', 'Algebra', 'algebra', 'factor', 2, EXPR, 'factor([])', ['factor', 'factorize', 'factorise'], 'expression', 'ready'],
  ['algebra.expand', 'Expand', 'Algebra', 'algebra', 'expand', 3, EXPR, 'expand([])', ['expand', 'distribute', 'multiply out'], 'expression', 'ready'],
  ['algebra.solve', 'Solve', 'Algebra', 'algebra', 'solve', 4, EQ_VAR, '', ['solve', 'roots', 'equation', 'zeros'], 'solutions', 'ready'],
  ['algebra.solve_for', 'Solve for', 'Algebra', 'algebra', 'solve_for', null, [[EQ, EQ, true], [V, V, true]], 'solve([], [])', ['solve for', 'literal equation', 'rearrange', 'isolate'], 'solutions', 'pack_pending'],
  ['functions.inverse', 'Inverse', 'Pre-Calculus & Functions', 'algebra', 'inverse', null, EXPR_VAR, 'inverse([])', ['inverse', 'inverse function', 'f^-1'], 'expression', 'pack_pending'],
  ['calculus.tangent', 'Tangent line', 'Calculus', 'calculus', 'tangent', null, [[E, E, true], ['point', 'point', true], [V, V, false]], 'tangent([], [])', ['tangent', 'tangent line', 'slope'], 'equation', 'ready'],
  ['precalc.line', 'Line', 'Pre-Calculus & Functions', 'algebra', 'line', null, [['point', 'point1', true], ['point', 'point2', false], ['number', 'slope', false]], '', ['line', 'slope', 'linear equation', 'two points'], 'equation', 'pack_pending'],

  // Algebra: arithmetic, expressions, equations, and inequalities.
  ['algebra.evaluate', 'Evaluate', 'Algebra', 'algebra', 'evaluate', null, EXPR, '', ['evaluate', 'calculate', 'compute', 'arithmetic'], 'number', 'ready'],
  ['algebra.order_of_operations', 'Order of operations', 'Algebra', 'algebra', 'evaluate', null, EXPR, '', ['pemdas', 'bodmas', 'order of operations'], 'number', 'ready'],
  ['algebra.fractions', 'Fractions', 'Algebra', 'algebra', 'fractions', null, EXPR, '([])/([])', ['fractions', 'mixed numbers', 'common denominator'], 'expression', 'ready'],
  ['algebra.partial_fractions', 'Partial fractions', 'Algebra', 'algebra', 'partial_fractions', null, [[E, E, true], [V, V, false]], 'apart([])', ['partial fractions', 'decompose', 'apart'], 'expression', 'pack_pending'],
  ['algebra.complete_square', 'Completing the square', 'Algebra', 'algebra', 'complete_square', null, EXPR_VAR, '', ['complete the square', 'vertex form'], 'expression', 'pack_pending'],
  ['algebra.polynomial_division', 'Polynomial division', 'Algebra', 'algebra', 'polynomial_division', null, [['expression', 'dividend', true], ['expression', 'divisor', true], [V, V, false]], '([])/([])', ['polynomial division', 'long division', 'synthetic division'], 'expression', 'pack_pending'],
  ['algebra.rationalize', 'Rationalize', 'Algebra', 'algebra', 'rationalize', null, EXPR, '', ['rationalize', 'conjugate', 'radicals'], 'expression', 'pack_pending'],
  ['algebra.exponent_rules', 'Exponent rules', 'Algebra', 'algebra', 'simplify', null, EXPR, '', ['exponents', 'powers', 'exponent rules'], 'expression', 'ready'],
  ['algebra.log_properties', 'Logarithm properties', 'Algebra', 'algebra', 'simplify', null, EXPR, 'log([], [])', ['logarithms', 'log rules', 'expand log', 'condense log'], 'expression', 'ready'],
  ['algebra.solve_inequality', 'Solve inequality', 'Algebra', 'algebra', 'solve_inequality', null, [[EQ, 'inequality', true], [V, V, false]], '[] < []', ['inequality', 'solve inequality', 'interval'], 'solutions', 'ready'],
  ['algebra.solve_system', 'Solve system', 'Algebra', 'algebra', 'solve_system', null, [['list', 'equations', true]], '[], []', ['system', 'simultaneous equations', 'linear system'], 'solutions', 'ready'],
  ['algebra.absolute_value', 'Absolute value equations', 'Algebra', 'algebra', 'solve', null, EQ_VAR, 'abs([]) = []', ['absolute value', 'abs equation'], 'solutions', 'ready'],

  // Pre-Calculus and Functions.
  ['functions.domain', 'Domain', 'Pre-Calculus & Functions', 'algebra', 'domain', null, EXPR_VAR, '', ['domain', 'defined'], 'set', 'pack_pending'],
  ['functions.range', 'Range', 'Pre-Calculus & Functions', 'algebra', 'range', null, EXPR_VAR, '', ['range', 'image'], 'set', 'pack_pending'],
  ['functions.asymptotes', 'Asymptotes', 'Pre-Calculus & Functions', 'algebra', 'asymptotes', null, EXPR_VAR, '', ['asymptotes', 'vertical asymptote', 'horizontal asymptote'], 'equations', 'pack_pending'],
  ['functions.intercepts', 'Intercepts', 'Pre-Calculus & Functions', 'algebra', 'intercepts', null, EXPR_VAR, '', ['intercepts', 'x intercept', 'y intercept', 'zeros'], 'points', 'ready'],
  ['functions.composition', 'Composition', 'Pre-Calculus & Functions', 'algebra', 'composition', null, [['expression', 'outer', true], ['expression', 'inner', true], [V, V, false]], '([]) compose ([])', ['composition', 'f of g', 'compose'], 'expression', 'pack_pending'],
  ['functions.parity', 'Even or odd', 'Pre-Calculus & Functions', 'algebra', 'parity', null, EXPR_VAR, '', ['even', 'odd', 'symmetry', 'parity'], 'text', 'pack_pending'],
  ['precalc.slope', 'Slope', 'Pre-Calculus & Functions', 'algebra', 'slope', null, [['point', 'point1', true], ['point', 'point2', true]], '', ['slope', 'gradient', 'rise over run'], 'number', 'pack_pending'],
  ['precalc.conic_properties', 'Conic properties', 'Pre-Calculus & Functions', 'algebra', 'conic_properties', null, [[EQ, EQ, true]], '', ['circle', 'parabola', 'ellipse', 'hyperbola', 'conic'], 'properties', 'pack_pending'],
  ['precalc.complex_form', 'Complex number forms', 'Pre-Calculus & Functions', 'algebra', 'complex_form', null, [[E, 'complex', true]], '', ['complex', 'polar form', 'rectangular form', 'modulus', 'argument'], 'expression', 'pack_pending'],
  ['precalc.sequence', 'Sequences', 'Pre-Calculus & Functions', 'algebra', 'sequence', null, [[E, 'term', true], ['integer', 'count', false]], '', ['sequence', 'arithmetic sequence', 'geometric sequence', 'nth term'], 'list', 'pack_pending'],
  ['precalc.trig_identity', 'Trigonometric identities', 'Pre-Calculus & Functions', 'algebra', 'simplify', null, EXPR, '', ['trig identity', 'simplify trig', 'trigonometric'], 'expression', 'ready'],
]
