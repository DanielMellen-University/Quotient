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
]
