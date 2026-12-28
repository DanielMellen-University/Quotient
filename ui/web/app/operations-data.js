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

  // Calculus.
  ['calculus.derivative', 'Derivative', 'Calculus', 'calculus', 'diff', null, EXPR_VAR, 'diff([], x)', ['derivative', 'differentiate', 'diff', 'd/dx'], 'expression', 'ready'],
  ['calculus.higher_derivative', 'Higher order derivative', 'Calculus', 'calculus', 'diff', null, [[E, E, true], [V, V, false], ['integer', 'order', true]], 'diff([], x, [])', ['second derivative', 'nth derivative', 'higher derivative'], 'expression', 'ready'],
  ['calculus.implicit_derivative', 'Implicit differentiation', 'Calculus', 'calculus', 'implicit_diff', null, [[EQ, EQ, true], [V, V, false]], '', ['implicit differentiation', 'dy/dx'], 'expression', 'ready'],
  ['calculus.integral', 'Indefinite integral', 'Calculus', 'calculus', 'integrate', null, EXPR_VAR, 'int([], x)', ['integral', 'integrate', 'antiderivative', 'int'], 'expression', 'ready'],
  ['calculus.definite_integral', 'Definite integral', 'Calculus', 'calculus', 'integrate', null, [[E, E, true], [V, V, false], ['expression', 'lower', true], ['expression', 'upper', true]], 'int([], x, [], [])', ['definite integral', 'area under curve'], 'number', 'ready'],
  ['calculus.limit', 'Limit', 'Calculus', 'calculus', 'limit', null, [[E, E, true], [V, V, false], ['expression', 'point', true]], 'limit([], x, [])', ['limit', 'one sided limit', 'limit at infinity'], 'expression', 'ready'],
  ['calculus.normal_line', 'Normal line', 'Calculus', 'calculus', 'normal', null, [[E, E, true], ['point', 'point', true], [V, V, false]], '', ['normal line', 'perpendicular line'], 'equation', 'pack_pending'],
  ['calculus.extrema', 'Extrema', 'Calculus', 'calculus', 'extrema', null, EXPR_VAR, '', ['extrema', 'minimum', 'maximum', 'critical points'], 'points', 'ready'],
  ['calculus.inflection', 'Inflection points', 'Calculus', 'calculus', 'inflection', null, EXPR_VAR, '', ['inflection', 'concavity', 'second derivative test'], 'points', 'pack_pending'],
  ['calculus.multiple_integral', 'Multiple integral', 'Calculus', 'calculus', 'multiple_integral', null, [[E, E, true], ['list', 'variables', true]], '', ['double integral', 'triple integral', 'multiple integral'], 'expression', 'pack_pending'],
  ['calculus.gradient', 'Gradient', 'Calculus', 'calculus', 'gradient', null, [[E, E, true], ['list', 'variables', false]], '', ['gradient', 'nabla', 'partial derivatives'], 'vector', 'pack_pending'],
  ['calculus.partial_derivative', 'Partial derivative', 'Calculus', 'calculus', 'partial', null, [[E, E, true], [V, V, true]], '', ['partial derivative', 'partial'], 'expression', 'pack_pending'],

  // ODEs and transforms.
  ['ode.solve', 'Solve ODE', 'ODEs & Transforms', 'calculus', 'dsolve', null, [[EQ, EQ, true], ['expression', 'function', false], [V, V, false]], 'dsolve([])', ['ode', 'differential equation', 'dsolve'], 'equation', 'ready'],
  ['ode.second_order', 'Second order ODE', 'ODEs & Transforms', 'calculus', 'dsolve', null, [[EQ, EQ, true], ['expression', 'function', false]], '', ['second order ode', 'characteristic equation', 'cauchy euler'], 'equation', 'pack_pending'],
  ['ode.system', 'System of ODEs', 'ODEs & Transforms', 'calculus', 'dsolve_system', null, [['list', 'equations', true]], '', ['ode system', 'coupled differential equations'], 'equations', 'pack_pending'],
  ['ode.initial_value', 'Initial value problem', 'ODEs & Transforms', 'calculus', 'ivp', null, [[EQ, EQ, true], ['list', 'conditions', true]], '', ['initial value problem', 'ivp', 'initial condition'], 'equation', 'pack_pending'],
  ['transform.laplace', 'Laplace transform', 'ODEs & Transforms', 'calculus', 'laplace', null, [[E, E, true], [V, V, false], ['variable', 's', false]], '', ['laplace', 'laplace transform'], 'expression', 'pack_pending'],
  ['transform.inverse_laplace', 'Inverse Laplace transform', 'ODEs & Transforms', 'calculus', 'inverse_laplace', null, [[E, E, true], ['variable', 's', false], [V, V, false]], '', ['inverse laplace'], 'expression', 'pack_pending'],
  ['transform.fourier', 'Fourier transform', 'ODEs & Transforms', 'calculus', 'fourier', null, [[E, E, true], [V, V, false]], '', ['fourier', 'fourier transform'], 'expression', 'pack_pending'],

  // Series.
  ['series.taylor', 'Taylor series', 'Series', 'calculus', 'taylor', null, [[E, E, true], [V, V, false], ['expression', 'point', false], ['integer', 'order', false]], 'taylor([], x, [], [])', ['taylor', 'maclaurin', 'taylor series'], 'expression', 'ready'],
  ['series.power_series', 'Power series', 'Series', 'calculus', 'power_series', null, [[E, E, true], [V, V, false], ['expression', 'point', false]], '', ['power series', 'series expansion'], 'expression', 'pack_pending'],
  ['series.convergence', 'Convergence test', 'Series', 'calculus', 'convergence', null, [[E, 'term', true], [V, 'index', false]], '', ['convergence', 'ratio test', 'root test', 'integral test'], 'text', 'pack_pending'],
  ['series.sum', 'Summation', 'Series', 'calculus', 'sum', null, [[E, 'term', true], [V, 'index', false], ['expression', 'lower', false], ['expression', 'upper', false]], 'sum([], [], [], [])', ['sum', 'summation', 'sigma', 'series sum'], 'expression', 'pack_pending'],
  ['series.product', 'Product', 'Series', 'calculus', 'product', null, [[E, 'term', true], [V, 'index', false], ['expression', 'lower', false], ['expression', 'upper', false]], '', ['product', 'pi notation'], 'expression', 'pack_pending'],
  ['series.radius', 'Radius of convergence', 'Series', 'calculus', 'radius', null, [[E, 'term', true], [V, V, false]], '', ['radius of convergence', 'interval of convergence'], 'interval', 'pack_pending'],

  // Linear algebra and matrices.
  ['linalg.determinant', 'Determinant', 'Linear Algebra & Matrices', 'linalg', 'det', null, [['matrix', 'matrix', true]], 'det([])', ['determinant', 'det'], 'number', 'ready'],
  ['linalg.inverse', 'Matrix inverse', 'Linear Algebra & Matrices', 'linalg', 'inverse', null, [['matrix', 'matrix', true]], 'inv([])', ['matrix inverse', 'invert matrix'], 'matrix', 'ready'],
  ['linalg.transpose', 'Transpose', 'Linear Algebra & Matrices', 'linalg', 'transpose', null, [['matrix', 'matrix', true]], '', ['transpose'], 'matrix', 'ready'],
  ['linalg.rref', 'Row echelon form', 'Linear Algebra & Matrices', 'linalg', 'rref', null, [['matrix', 'matrix', true]], 'rref([])', ['rref', 'row reduce', 'gaussian elimination'], 'matrix', 'ready'],
  ['linalg.rank', 'Rank', 'Linear Algebra & Matrices', 'linalg', 'rank', null, [['matrix', 'matrix', true]], '', ['rank'], 'number', 'ready'],
  ['linalg.trace', 'Trace', 'Linear Algebra & Matrices', 'linalg', 'trace', null, [['matrix', 'matrix', true]], '', ['trace'], 'number', 'pack_pending'],
  ['linalg.eigenvalues', 'Eigenvalues', 'Linear Algebra & Matrices', 'linalg', 'eigenvalues', null, [['matrix', 'matrix', true]], '', ['eigenvalues', 'characteristic polynomial'], 'list', 'pack_pending'],
  ['linalg.eigenvectors', 'Eigenvectors', 'Linear Algebra & Matrices', 'linalg', 'eigenvectors', null, [['matrix', 'matrix', true]], '', ['eigenvectors', 'eigenspace'], 'vectors', 'pack_pending'],
  ['linalg.diagonalize', 'Diagonalization', 'Linear Algebra & Matrices', 'linalg', 'diagonalize', null, [['matrix', 'matrix', true]], '', ['diagonalize', 'diagonalization'], 'matrices', 'pack_pending'],
  ['linalg.lu', 'LU decomposition', 'Linear Algebra & Matrices', 'linalg', 'lu', null, [['matrix', 'matrix', true]], '', ['lu', 'lu decomposition', 'lu factorization'], 'matrices', 'pack_pending'],
  ['linalg.qr', 'QR decomposition', 'Linear Algebra & Matrices', 'linalg', 'qr', null, [['matrix', 'matrix', true]], '', ['qr', 'qr decomposition'], 'matrices', 'pack_pending'],
  ['linalg.svd', 'Singular value decomposition', 'Linear Algebra & Matrices', 'linalg', 'svd', null, [['matrix', 'matrix', true]], '', ['svd', 'singular values'], 'matrices', 'pack_pending'],
  ['linalg.dot_product', 'Dot product', 'Linear Algebra & Matrices', 'linalg', 'dot', null, [['vector', 'vector1', true], ['vector', 'vector2', true]], '', ['dot product', 'scalar product'], 'number', 'pack_pending'],
  ['linalg.cross_product', 'Cross product', 'Linear Algebra & Matrices', 'linalg', 'cross', null, [['vector', 'vector1', true], ['vector', 'vector2', true]], '', ['cross product', 'vector product'], 'vector', 'pack_pending'],

  // Logic and sets.
  ['logic.truth_table', 'Truth table', 'Logic & Sets', 'discrete', 'truth_table', null, [['expression', 'formula', true]], '', ['truth table', 'boolean', 'logic'], 'table', 'pack_pending'],
  ['logic.simplify', 'Simplify boolean expression', 'Logic & Sets', 'discrete', 'boolean_simplify', null, [['expression', 'formula', true]], '', ['boolean algebra', 'simplify logic'], 'expression', 'pack_pending'],
  ['logic.equivalence', 'Logical equivalence', 'Logic & Sets', 'discrete', 'equivalent', null, [['expression', 'left', true], ['expression', 'right', true]], '', ['equivalence', 'tautology'], 'text', 'pack_pending'],
  ['sets.union', 'Union', 'Logic & Sets', 'discrete', 'union', null, [['set', 'set1', true], ['set', 'set2', true]], '([]) union ([])', ['union', 'sets'], 'set', 'pack_pending'],
  ['sets.intersection', 'Intersection', 'Logic & Sets', 'discrete', 'intersection', null, [['set', 'set1', true], ['set', 'set2', true]], '([]) intersect ([])', ['intersection', 'sets'], 'set', 'pack_pending'],
  ['sets.complement', 'Complement', 'Logic & Sets', 'discrete', 'complement', null, [['set', 'set', true]], '', ['complement', 'sets'], 'set', 'pack_pending'],
  ['sets.difference', 'Set difference', 'Logic & Sets', 'discrete', 'difference', null, [['set', 'set1', true], ['set', 'set2', true]], '', ['set difference', 'relative complement'], 'set', 'pack_pending'],

  // Probability and statistics.
  ['stats.mean', 'Mean', 'Probability & Statistics', 'discrete', 'mean', null, [['list', 'values', true]], 'mean([])', ['mean', 'average'], 'number', 'pack_pending'],
  ['stats.median', 'Median', 'Probability & Statistics', 'discrete', 'median', null, [['list', 'values', true]], '', ['median'], 'number', 'pack_pending'],
  ['stats.mode', 'Mode', 'Probability & Statistics', 'discrete', 'mode', null, [['list', 'values', true]], '', ['mode'], 'list', 'pack_pending'],
  ['stats.variance', 'Variance', 'Probability & Statistics', 'discrete', 'variance', null, [['list', 'values', true]], '', ['variance'], 'number', 'pack_pending'],
  ['stats.stdev', 'Standard deviation', 'Probability & Statistics', 'discrete', 'stdev', null, [['list', 'values', true]], '', ['standard deviation', 'stdev', 'sd'], 'number', 'pack_pending'],
  ['stats.regression', 'Regression', 'Probability & Statistics', 'discrete', 'regress', null, [['list', 'points', true], ['text', 'model', false]], '', ['regression', 'line of best fit', 'least squares'], 'equation', 'pack_pending'],
  ['probability.combinations', 'Combinations', 'Probability & Statistics', 'discrete', 'combinations', null, [['integer', 'n', true], ['integer', 'k', true]], '', ['combinations', 'n choose k', 'binomial coefficient'], 'number', 'pack_pending'],
  ['probability.permutations', 'Permutations', 'Probability & Statistics', 'discrete', 'permutations', null, [['integer', 'n', true], ['integer', 'k', true]], '', ['permutations'], 'number', 'pack_pending'],
  ['probability.binomial', 'Binomial probability', 'Probability & Statistics', 'discrete', 'binomial', null, [['integer', 'n', true], ['integer', 'k', true], ['number', 'p', true]], '', ['binomial', 'binomial probability'], 'number', 'pack_pending'],
  ['probability.normal', 'Normal distribution', 'Probability & Statistics', 'discrete', 'normal', null, [['number', 'mean', true], ['number', 'stdev', true], ['number', 'x', true]], '', ['normal distribution', 'z score', 'gaussian'], 'number', 'pack_pending'],

  // Number theory.
  ['number.gcd', 'Greatest common divisor', 'Number Theory', 'discrete', 'gcd', null, [['list', 'values', true]], 'gcd([], [])', ['gcd', 'greatest common divisor', 'hcf'], 'number', 'pack_pending'],
  ['number.lcm', 'Least common multiple', 'Number Theory', 'discrete', 'lcm', null, [['list', 'values', true]], 'lcm([], [])', ['lcm', 'least common multiple'], 'number', 'pack_pending'],
  ['number.factorint', 'Prime factorization', 'Number Theory', 'discrete', 'factorint', null, [['integer', 'n', true]], '', ['prime factorization', 'prime factors', 'factorint'], 'expression', 'pack_pending'],
  ['number.is_prime', 'Primality test', 'Number Theory', 'discrete', 'isprime', null, [['integer', 'n', true]], '', ['prime', 'is prime', 'primality'], 'text', 'pack_pending'],
  ['number.modular', 'Modular arithmetic', 'Number Theory', 'discrete', 'mod', null, [[E, E, true], ['integer', 'modulus', true]], '', ['modulo', 'modular arithmetic', 'remainder'], 'number', 'pack_pending'],
  ['number.congruence', 'Congruences', 'Number Theory', 'discrete', 'congruence', null, [[EQ, 'congruence', true], ['variable', 'variable', false]], '', ['congruence', 'linear congruence'], 'solutions', 'pack_pending'],
  ['number.base_conversion', 'Base conversion', 'Number Theory', 'discrete', 'base', null, [['text', 'value', true], ['integer', 'from', true], ['integer', 'to', true]], '', ['base conversion', 'binary', 'hexadecimal', 'radix'], 'text', 'pack_pending'],
]
