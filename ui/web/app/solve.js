// Solve view: input analysis, operation chips, result card, and steps.
import { esc, mathHtml, proseHtml, describeStep } from './mathfmt.js'
import { solveChips } from './operation-registry.js'

// Action chip labels come from the operation registry (QT-132).
export const ACTIONS = solveChips().map(op => op.label)
export const EXAMPLES = [
  { text: 'x^2 - 5x + 6 = 0', action: 0, note: 'Quadratic equation' },
  { text: 'factor(x^3 - 8)', action: 2, note: 'Factor a cubic' },
  { text: '2x + y = 5, x - y = 1', action: 0, note: 'Linear system' },
  { text: 'x^2 - 4 < 0', action: 0, note: 'Quadratic inequality' },
  { text: 'diff(x^3 - 2x, x)', action: 0, note: 'Derivative' },
]

const OPS = { solve: 'Solve', simplify: 'Simplify', factor: 'Factor', expand: 'Expand', system: 'System', inequality: 'Inequality', diff: 'Derivative', integrate: 'Integral' }

function stepHtml(step, i) {
  const d = describeStep(step)
  const subs = step.substeps || []
  return '<li class="step" data-step="' + (i + 1) + '">' +
    '<span class="step-n" aria-label="Step ' + (i + 1) + '">' + (i + 1) + '</span>' +
    '<div><div class="step-top"><div class="step-title">' + proseHtml(d.title) + '</div><span class="tag">' + esc(d.tag) + '</span></div>' +
    (d.body ? '<p class="step-body">' + proseHtml(d.body) + '</p>' : '') +
    (d.formula ? '<div class="formula">' + mathHtml(d.formula) + '</div>' : '') +
    (subs.length ? '<details class="substeps"><summary>' + subs.length + ' more detail' + (subs.length > 1 ? 's' : '') + '</summary><ol>' +
      subs.map(s => '<li>' + esc(s.title) + (s.after ? ': ' + mathHtml(s.after) : '') + '</li>').join('') + '</ol></details>' : '') +
    '</div></li>'
}

export function stepsHtml(steps) {
  if (!steps.length) return ''
  return '<section class="steps-wrap" aria-label="Steps"><div class="steps-head"><h2>Steps</h2><span class="muted">' + steps.length + ' step' + (steps.length > 1 ? 's' : '') + '</span></div>' +
    '<ol class="steps">' + steps.map(stepHtml).join('') + '</ol></section>'
}

export function emptyHtml() {
  return '<div class="empty">' +
    '<div class="card"><h3>Algebra</h3><p>Equations, systems, factoring, and inequalities.</p></div>' +
    '<div class="card"><h3>Calculus</h3><p>Try diff(x^2, x), int(x^2, x), or limit(sin(x)/x, x, 0).</p></div>' +
    '<div class="card"><h3>Graph it</h3><p>Send any plottable answer to the graph with its roots pinned.</p></div>' +
    '</div>'
}

// Pack wire steps spell their source fields differently from the Solve bridge.
function packSteps(steps) {
  return Array.isArray(steps) ? steps.map(step => ({
    ...step,
    before: step.before_text ?? step.before,
    after: step.after_text ?? step.after,
    substeps: packSteps(step.substeps),
  })) : []
}

// Convert a successful v2 pack response into the existing answer card shape.
export function packAnswer(response, label) {
  const result = response?.result
  if (response?.ok !== true || typeof result?.text !== 'string' || !result.text.trim()) return null
  const steps = packSteps(response.steps)
  const meta = 'Solved with ' + label + (steps.length
    ? ', ' + steps.length + ' step' + (steps.length === 1 ? '' : 's') + ' recorded'
    : '')
  return {
    ok: true, text: result.text, latex: result.latex, op: result.op || label,
    verified: result.verified === true, meta, plottable: false, steps,
  }
}

// Route ready menu choices only where a shipped pack implements the same
// command. A registry label alone is not a new pack operation.
const MENU_PACK_COMMANDS = {
  calculus: new Set(['diff', 'integrate', 'limit']),
}
export function namedPackInput(op, pack, source) {
  if (op.solveChip || op.status !== 'ready' || op.pack !== pack || !MENU_PACK_COMMANDS[pack]?.has(op.engineCommand)) return null
  return { v: 2, op: pack + '.' + op.engineCommand, input: { source } }
}

// The bridge unwraps these four input forms before dispatch. Use the same
// source and action for the algebra pack, including Solve on systems/inequalities.
export function algebraPackInput(source, command, detected) {
  const wrapped = /^(factor|simplify|expand|solve)\(([\s\S]*)\)$/.exec(source)
  if (wrapped?.[2].trim()) {
    command = wrapped[1]
    source = wrapped[2].trim()
  }
  if (command === 'solve' && (detected === 'system' || detected === 'inequality')) command = detected
  return { v: 2, op: 'algebra.' + command, input: { source } }
}

// The old bridge still owns graph hand-off and can supply richer workings
// for an equivalent answer. The displayed answer comes from the current pack.
export function withSolveDetails(answer, bridge) {
  if (!answer || (bridge.ok && bridge.op !== answer.op)) return bridge
  const steps = bridge.ok && bridge.text === answer.text && bridge.steps.length > answer.steps.length
    ? bridge.steps
    : answer.steps
  const meta = steps === bridge.steps ? bridge.meta : answer.meta
  return { ...answer, steps, meta, plottable: bridge.ok && bridge.plottable }
}

// A compact algebra route can return a less accurate approximation than the
// working Solve bridge. Keep that existing result unless the fresh one agrees
// exactly, or the bridge had no answer at all.
export function withAlgebraSolveDetails(answer, bridge) {
  if (answer && bridge.ok && answer.text !== bridge.text) return bridge
  return withSolveDetails(answer, bridge)
}

// Computation errors are different from transport errors and are not retried
// just by reloading a WASM file. An unknown operation can still fall back.
export function packComputationError(response) {
  const error = response?.error
  if (response?.ok !== false || error?.code === 'UNKNOWN_OP' || typeof error?.message !== 'string' || !error.message.trim()) return null
  return { ok: false, error: error.message }
}

// Matrix syntax can parse a named function without implementing it. A
// symbolic echo of the submitted command is not a computed matrix answer.
function hasNamedMatrixCall(source) {
  if (typeof source !== 'string') return false
  const calls = source.matchAll(/([A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\u0080-\uFFFF]*)\s*(?=\()/g)
  return [...calls].some(([, name]) => /^(?:det|inv|inverse|transpose|eigen\w*|rref|rank|matrix)$/i.test(name))
}
export function matrixPackAnswer(response, source) {
  if (response?.result?.kind === 'expression' && hasNamedMatrixCall(source) && hasNamedMatrixCall(response.result.text)) return null
  return packAnswer(response, 'Linear algebra') || packComputationError(response)
}

// Keep the same symbolic degree boundary as the web bridge, including
// trigonometry introduced by the answer or nested explanation steps.
const TRIG_NAMES = new Set(('sin cos tan csc sec cot asin acos atan acsc asec acot atan2 arctan2 arcsin arccos arctan arccsc arcsec arccot').split(' '))
function hasRadianTrig(text) {
  return typeof text === 'string' &&
    (text.match(/[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\u0080-\uFFFF]*/g) || []).some(name => TRIG_NAMES.has(name))
}
function stepsUseRadianTrig(steps = []) {
  return steps.some(step => [step.title, step.explanation, step.before, step.after].some(hasRadianTrig) || stepsUseRadianTrig(step.substeps))
}
export function packAnswerUsesRadianTrig(answer) {
  return hasRadianTrig(answer.text) || stepsUseRadianTrig(answer.steps)
}

// A deliberately selected operation must not display a different, legacy
// operation just because the first pack response could not be rendered.
export function namedPackAnswer(instance, request, label, onUnsupported) {
  try {
    const response = instance.call(request)
    const answer = packAnswer(response, label)
    if (answer) return answer
    if (response?.error?.code === 'UNSUPPORTED') {
      const existing = onUnsupported?.()
      if (existing) return existing
    }
    const error = packComputationError(response)
    if (error) return error
  } catch { /* A computation failure is not a failed download. */ }
  return { ok: false, error: label + ' could not return an answer for this input.' }
}

export function resultHtml(problem, r) {
  if (!r.ok) return '<div class="card error-card"><strong>Could not solve that</strong><p>' + esc(r.error) + '</p></div>'
  const op = OPS[r.op] || r.op
  return '<article class="card result" aria-label="Answer">' +
    '<div class="result-head"><span class="eyebrow">Answer</span><span class="tag accent">' + esc(op) + '</span>' +
    (r.verified ? '<span class="tag ok">Verified</span>' : '') + '</div>' +
    '<div class="answer" data-answer="' + esc(r.text) + '">' + mathHtml(r.text) + '</div>' +
    '<div class="problem">' + mathHtml(problem) + '</div>' +
    '<div class="result-foot"><span class="meta">' + esc(r.meta) + '</span><div class="result-actions">' +
    '<button type="button" class="secondary" data-act="copy">Copy</button>' +
    (r.plottable ? '<button type="button" class="primary" data-act="graph">Graph this</button>' : '') +
    '</div></div></article>' + stepsHtml(r.steps || [])
}
