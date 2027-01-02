// Unit checks for the web app's pure helpers.
import './keyboard-panel.test.mjs'
import './graph-rail.test.mjs'
import './graph-points.test.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { tidy, mathHtml, proseHtml, describeStep, graphRowBadgesHtml } from '../ui/web/app/mathfmt.js'
import { gridStep, fmt, GraphView, PALETTE, curveColor } from '../ui/web/app/graph.js'
import { getOperation } from '../ui/web/app/operation-registry.js'
import { algebraPackInput, matrixPackAnswer, namedPackAnswer, namedPackInput, packAnswer, packAnswerUsesRadianTrig, resultHtml, withAlgebraSolveDetails, withSolveDetails } from '../ui/web/app/solve.js'

test('tidy rewrites engine sign spellings', () => {
  assert.equal(tidy('x^2 + -(5 * x) + 6'), 'x^2 - 5 * x + 6')
  assert.equal(tidy('x^2 + -4'), 'x^2 - 4')
})

test('mathHtml escapes markup and raises powers', () => {
  assert.ok(mathHtml('x^2').includes('<sup>2</sup>'))
  assert.ok(!mathHtml('<img src=x>').includes('<img'))
  assert.ok(mathHtml('2 * x').includes('2<i>x</i>'))
})

test('graph badges keep plot classification distinct from live syntax intent', () => {
  assert.equal(graphRowBadgesHtml('polar', 'Equation'),
    '<span class="tag">polar</span><span class="validation-intent">Detected: Equation</span>')
  assert.equal(graphRowBadgesHtml('implicit', null), '<span class="tag">implicit</span>')
  assert.equal(graphRowBadgesHtml('explicit', 'Equation'),
    '<span class="validation-intent">Detected: Equation</span>')
  assert.equal(graphRowBadgesHtml(null, 'Matrix'),
    '<span class="validation-intent">Detected: Matrix</span>')
  assert.equal(graphRowBadgesHtml('<kind>', '<intent>'),
    '<span class="tag">&lt;kind&gt;</span><span class="validation-intent">Detected: &lt;intent&gt;</span>')
})

test('proseHtml leaves words alone and typesets formulas', () => {
  const h = proseHtml('Solving each equation gives x = 2 and x = 3.')
  assert.ok(h.startsWith('Solving each equation gives <span class="math">'))
  assert.equal((h.match(/class="math"/g) || []).length, 2)
})

test('describeStep splits a generic step into heading and formula', () => {
  const d = describeStep({ rule: 'evaluate', title: 'Calculate the result', after: 'Read the coefficients: a = 1, b = -5, c = 6.' })
  assert.deepEqual(d, { title: 'Read the coefficients', body: '', formula: 'a = 1, b = -5, c = 6', tag: 'Coefficients' })
})

test('gridStep follows the 1-2-5 sequence', () => {
  assert.equal(gridStep(100, 80).step, 1)
  assert.equal(gridStep(60, 80).step, 2)
  assert.equal(gridStep(20, 80).step, 5)
  assert.equal(fmt(2.0000000000000004), '2')
  assert.equal(fmt(-0.25), '-0.25')
})

test('resultHtml shows Graph this only for plottable answers', () => {
  const r = { ok: true, text: 'x = 2', op: 'solve', verified: true, meta: 'Solved with solve', plottable: true, steps: [] }
  assert.ok(resultHtml('x = 2', r).includes('Graph this'))
  assert.ok(!resultHtml('x = 2', { ...r, plottable: false }).includes('Graph this'))
})

test('QT266 pack steps use the Solve card fields for displayed formulas and substeps', () => {
  const r = packAnswer({
    ok: true,
    result: { kind: 'expression', text: '2 * x', verified: true },
    steps: [{ rule: 'diff_power', title: 'Apply the power rule', before_text: 'x^2', after_text: '2 * x',
      substeps: [{ title: 'Decrease exponent', after_text: 'x' }] }],
  }, 'Derivative')
  assert.equal(r.steps[0].before, 'x^2')
  assert.equal(r.steps[0].after, '2 * x')
  assert.equal(r.steps[0].substeps[0].after, 'x')
  assert.equal(r.meta, 'Solved with Derivative, 1 step recorded')
  const html = resultHtml('x^2', r)
  assert.match(html, /class="formula"><span class="math">2<i>x<\/i>/)
  assert.match(html, /Decrease exponent: <span class="math"><i>x<\/i>/)
})

test('QT266 algebra pack uses the selected operation and respects Solve wrappers', () => {
  assert.deepEqual(algebraPackInput('factor(x^3 - 8)', 'auto', 'factor'),
    { v: 2, op: 'algebra.factor', input: { source: 'x^3 - 8' } })
  assert.equal(algebraPackInput('x^2 - 4 < 0', 'solve', 'inequality').op, 'algebra.inequality')
  assert.equal(algebraPackInput('x + y = 3, x - y = 1', 'solve', 'system').op, 'algebra.system')
  assert.equal(algebraPackInput('x^2 - 5x + 6 = 0', 'auto', 'solve').op, 'algebra.auto')
  assert.equal(algebraPackInput('factor( )', 'expand', '').input.source, 'factor( )')
})

test('QT266 named Solve commands are sent only to their shipped matching route', () => {
  assert.deepEqual(namedPackInput(getOperation('calculus.integral'), 'calculus', 'x^2'),
    { v: 2, op: 'calculus.integrate', input: { source: 'x^2' } })
  assert.equal(namedPackInput(getOperation('calculus.implicit_derivative'), 'calculus', 'x^2+y^2=1'), null)
  assert.equal(namedPackInput(getOperation('calculus.derivative'), 'algebra', 'x^2'), null)
  assert.equal(namedPackInput(getOperation('solve.auto'), 'algebra', 'x^2'), null)
  assert.equal(namedPackInput(getOperation('series.sum'), 'calculus', 'x^2'), null)
})

test('QT266 named computation failures do not turn into successful Auto results', () => {
  const request = { v: 2, op: 'calculus.diff', input: { source: 'x + @' } }
  const invalid = { call(sent) {
    assert.deepEqual(sent, request)
    return { ok: false, error: { code: 'PARSE_ERROR', message: 'Invalid character' } }
  } }
  assert.deepEqual(namedPackAnswer(invalid, request, 'Derivative'), { ok: false, error: 'Invalid character' })
  const unknown = { call() { return { ok: false, error: { code: 'UNKNOWN_OP', message: 'Unknown operation' } } } }
  const malformedOrInterrupted = [
    unknown,
    { call() { return { ok: true, result: {} } } },
    { call() { throw new Error('Unexpected ABI response') } },
  ]
  for (const instance of malformedOrInterrupted) {
    assert.deepEqual(namedPackAnswer(instance, request, 'Derivative'),
      { ok: false, error: 'Derivative could not return an answer for this input.' })
  }
})

test('QT266 keeps the fresh answer and graph handoff, and only preserves compatible bridge workings', () => {
  const fresh = packAnswer({ ok: true, result: { text: 'x^3 / 3 + C', op: 'integrate' },
    steps: [{ title: 'Integrate', after_text: 'x^3 / 3 + C' }] }, 'integrate')
  const bridge = { ok: true, text: '(1 / 3) * x^3 + C', op: 'integrate', plottable: true, steps: [
    { title: 'Old format' }, { title: 'Old format second step' },
  ], meta: 'Legacy metadata' }
  const rendered = withSolveDetails(fresh, bridge)
  assert.equal(rendered.text, fresh.text)
  assert.equal(rendered.steps, fresh.steps)
  assert.equal(rendered.plottable, true)
  assert.equal(withSolveDetails(fresh, { ...bridge, text: fresh.text }).steps, bridge.steps)
  assert.equal(withSolveDetails(fresh, { ...bridge, op: 'simplify' }).text, bridge.text)
  assert.equal(withSolveDetails(fresh, { ok: false }).text, fresh.text)
})

test('QT266 compact algebra never degrades an already working exact bridge result', () => {
  const bridge = { ok: true, text: 'x = -2.0, x = 2.0', op: 'solve', plottable: true, steps: [{ title: 'Absolute value' }] }
  const approximate = packAnswer({ ok: true, result: { op: 'solve', text: 'x = -2.0, x = 1.9999999997526055' } }, 'Algebra')
  assert.equal(withAlgebraSolveDetails(approximate, bridge), bridge)
  assert.equal(withAlgebraSolveDetails(approximate, { ok: false }).text, approximate.text)
  const matching = packAnswer({ ok: true, result: { op: 'solve', text: bridge.text } }, 'Algebra')
  assert.equal(withAlgebraSolveDetails(matching, bridge).steps, bridge.steps)
  assert.equal(namedPackInput(getOperation('algebra.absolute_value'), 'algebra', 'abs(x)=2'), null)
})

test('QT266 matrix syntax distinguishes a computed zero from an unresolved function echo', () => {
  const computed = matrixPackAnswer({ ok: true, result: { kind: 'number', text: '0' } }, '[[0]][1;1]')
  assert.equal(computed.text, '0')
  assert.equal(matrixPackAnswer({ ok: true, result: { kind: 'expression', text: 'det([[1, 2], [3, 4]])' } },
    'det([[1,2],[3,4]])'), null)
  assert.equal(matrixPackAnswer({ ok: true, result: { kind: 'expression', text: '1 + det([[1, 2], [3, 4]])' } },
    '(1+det([[1,2],[3,4]]))'), null)
  assert.equal(matrixPackAnswer({ ok: true, result: { kind: 'expression', text: 'inv([[1]]) + x' } },
    'x + (inv([[1]]))'), null)
  assert.equal(matrixPackAnswer({ ok: true, result: { kind: 'expression', text: 'notdet(x)' } },
    'notdet(x)').text, 'notdet(x)')
  const singular = matrixPackAnswer({ ok: false, error: { code: 'INVALID_REQUEST', message: 'Singular' } }, '[[1]]^-1')
  assert.equal(singular.error, 'Singular')
})

test('QT266 degree-mode output guard sees generated inverse trig and nested intermediates', () => {
  assert.equal(packAnswerUsesRadianTrig({ text: 'atan(x) + C' }), true)
  assert.equal(packAnswerUsesRadianTrig({ text: 'arctan2(y, x)' }), true)
  assert.equal(packAnswerUsesRadianTrig({ text: '0', steps: [{ substeps: [{ after: 'sin(x)' }] }] }), true)
  assert.equal(packAnswerUsesRadianTrig({ text: 'sinh(x) + αatan + atan_rate + cos2' }), false)
})

test('QT266 recognized limitations can reuse a working result of the same named operation', () => {
  const request = { v: 2, op: 'calculus.integrate', input: { source: 'int(1/(1+x^2), x)' } }
  const unsupported = { call() { return { ok: false, error: { code: 'UNSUPPORTED', message: 'integrand' } } } }
  const existing = { text: 'atan(x) + C', op: 'integrate', ok: true, plottable: true }
  assert.equal(namedPackAnswer(unsupported, request, 'Indefinite integral', () => existing), existing)
  assert.deepEqual(namedPackAnswer(unsupported, request, 'Indefinite integral', () => null),
    { ok: false, error: 'integrand' })
  const invalid = { call() { return { ok: false, error: { code: 'PARSE_ERROR', message: 'Bad input' } } } }
  assert.deepEqual(namedPackAnswer(invalid, request, 'Indefinite integral', () => existing),
    { ok: false, error: 'Bad input' })
})

test('mathHtml nests right-associative power chains inside one superscript', () => {
  assert.equal(mathHtml('e^x^2'), '<span class="math"><i>e</i><sup><i>x</i><sup>2</sup></sup></span>')
  assert.equal(mathHtml('2^3^2'), '<span class="math">2<sup>3<sup>2</sup></sup></span>')
  assert.equal(mathHtml('e^-x^2'), '<span class="math"><i>e</i><sup>-<i>x</i><sup>2</sup></sup></span>')
  assert.ok(mathHtml('x^2').includes('<sup>2</sup>'))
})

test('mathHtml keeps compound exponents inside one superscript', () => {
  const product = mathHtml('y = C * e^((1/2) * x^2)')
  assert.equal(product, '<span class="math"><i>y</i> = <i>C</i><span class="m-op">\u00b7</span><i>e</i><sup>(1/2)<span class="m-op">\u00b7</span><i>x</i><sup>2</sup></sup></span>')
  assert.equal(mathHtml('e^(x^2 / 2)'), '<span class="math"><i>e</i><sup><i>x</i><sup>2</sup> / 2</sup></span>')
  assert.equal(mathHtml('e^((1/2) * x^2 + x)'), '<span class="math"><i>e</i><sup>(1/2)<span class="m-op">\u00b7</span><i>x</i><sup>2</sup> + <i>x</i></sup></span>')
  assert.equal(mathHtml('e^(-(1/2) * x^2)'), '<span class="math"><i>e</i><sup>-(1/2)<span class="m-op">\u00b7</span><i>x</i><sup>2</sup></sup></span>')
  assert.ok(!mathHtml('y = C * e^((1/2) * x^2)').includes('</sup><span class="m-op">'))
})

test('proseHtml keeps a compound exponent in one math fragment', () => {
  const h = proseHtml('Solve for y: y = C * e^((1/2) * x^2).')
  assert.equal((h.match(/class="math"/g) || []).length, 1)
  assert.ok(h.includes('<i>e</i><sup>(1/2)<span class="m-op">\u00b7</span><i>x</i><sup>2</sup></sup>'))
  assert.ok(h.endsWith('</span>.'))
  const sum = proseHtml('mu(x) = e^((-1/2) * x^2)')
  assert.ok(sum.includes('<i>e</i><sup>(-1/2)<span class="m-op">\u00b7</span><i>x</i><sup>2</sup></sup>'))
})

test('proseHtml keeps nested power exponents with their base', () => {
  assert.equal(proseHtml('giving y = C * e^(x^2)'), 'giving <span class="math"><i>y</i> = <i>C</i><span class="m-op">\u00b7</span><i>e</i><sup><i>x</i><sup>2</sup></sup></span>')
  assert.equal(proseHtml('(x + 1)^2 = 4'), '<span class="math">(<i>x</i> + 1)<sup>2</sup></span> = 4')
  assert.equal(proseHtml('f(x, y) = 1'), 'f(x, y) = 1')
})

test('resultHtml shows an ODE answer with its compound exponent grouped', () => {
  const r = { ok: true, text: 'y = C * e^((1/2) * x^2)', op: 'solve', verified: true, meta: 'Separable', plottable: false, steps: [
    { rule: 'simplify', title: 'Solve for y', explanation: 'Exponentiate both sides.', after: 'y = C * e^((1/2) * x^2)' },
  ] }
  const h = resultHtml("y' = x*y", r)
  assert.ok(h.includes('<div class="answer" data-answer="y = C * e^((1/2) * x^2)">'))
  assert.ok(h.includes('<i>e</i><sup>(1/2)<span class="m-op">\u00b7</span><i>x</i><sup>2</sup></sup>'))
  assert.ok(!h.includes('e</i>^'))
})

test('graph draws hollow open endpoints before filled closed endpoints', () => {
  const graph = Object.create(GraphView.prototype)
  Object.assign(graph, { theme: 'dark', w: 100, h: 100, sx: x => x, sy: y => y })
  graph.curves = [{ color: 0, segments: [], endpoints: [
    { x: 20, y: 30, closed: true },
    { x: 20, y: 30, closed: false },
    { x: 80, y: 10, closed: false },
    { x: 300, y: 10, closed: true },
    { x: NaN, y: 10, closed: true },
  ] }]
  const drawn = []
  let arc
  const c = {
    beginPath() {},
    arc(...args) { arc = args.slice(0, 3) },
    fill() { drawn.push({ arc, fill: this.fillStyle }) },
    stroke() { drawn[drawn.length - 1].stroke = this.strokeStyle },
  }
  graph.drawEndpoints(c, PALETTE.dark)
  const color = curveColor('dark', 0)
  assert.deepEqual(drawn, [
    { arc: [20, 30, 5.5], fill: PALETTE.dark.bg, stroke: color },
    { arc: [80, 10, 5.5], fill: PALETTE.dark.bg, stroke: color },
    { arc: [20, 30, 5.5], fill: color, stroke: color },
  ])
});
