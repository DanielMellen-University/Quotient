// QT-147: See All subjects, applicability, and command palette commands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OPERATIONS, SUBJECTS, groupBySubject, subjectOf } from '../operation-registry.js'
import { operationApplies, paletteHtml, seeAllHtml, PALETTE_COMMANDS } from '../operations-ui.js'

test('every operation lands in exactly one of the nine subjects', () => {
  assert.equal(SUBJECTS.length, 9)
  const groups = groupBySubject()
  assert.deepEqual(groups.map(g => g.subject), [...SUBJECTS])
  assert.equal(groups.reduce((n, g) => n + g.operations.length, 0), OPERATIONS.length)
  for (const op of OPERATIONS) assert.ok(SUBJECTS.includes(subjectOf(op)), op.id)
})

test('subjects follow the ticket grouping', () => {
  const byId = id => subjectOf(OPERATIONS.find(op => op.id === id))
  assert.equal(byId('algebra.fractions'), 'Pre-Algebra')
  assert.equal(byId('algebra.factor'), 'Algebra')
  assert.equal(byId('precalc.slope'), 'Pre-Calculus')
  assert.equal(byId('functions.domain'), 'Functions')
  assert.equal(byId('precalc.trig_identity'), 'Trigonometry')
  assert.equal(byId('linalg.determinant'), 'Matrices and Vectors')
  assert.equal(byId('stats.mean'), 'Statistics')
  assert.equal(byId('sets.union'), 'Discrete Math')
  assert.equal(byId('number.gcd'), 'Discrete Math')
  assert.equal(byId('ode.solve'), 'Calculus')
})

test('operations that fit the current input are marked as applying', () => {
  const factor = OPERATIONS.find(op => op.id === 'algebra.factor')
  assert.equal(operationApplies(factor, 'x^2 - 1'), true)
  assert.equal(operationApplies(factor, ''), false)
  const pending = OPERATIONS.find(op => op.status !== 'ready')
  assert.equal(operationApplies(pending, 'x^2 - 1'), false)
  const plain = seeAllHtml('')
  assert.ok(!plain.includes('data-applies='))
  const marked = seeAllHtml('', 'x^2 - 1')
  assert.match(marked, /data-op="algebra.factor"[^>]*data-applies="true"/)
  const searched = seeAllHtml('factor', '')
  assert.match(searched, /data-op="algebra.factor"[^>]*data-applies="false"/)
})

test('the palette lists view commands and still lists operations', () => {
  assert.deepEqual(PALETTE_COMMANDS.map(c => c.id), ['view.solve', 'view.graph', 'view.split', 'theme.toggle'])
  const all = paletteHtml('')
  for (const c of PALETTE_COMMANDS) assert.ok(all.includes('data-command="' + c.id + '"'), c.id)
  assert.equal((all.match(/aria-selected="true"/g) || []).length, 1)
  const graph = paletteHtml('switch graph')
  assert.ok(graph.includes('data-command="view.graph"'))
  assert.ok(!graph.includes('data-command="view.solve"'))
  const factor = paletteHtml('factor')
  assert.ok(factor.includes('data-op="algebra.factor"'))
  assert.ok(paletteHtml('zzzzqqq').includes('No commands match'))
})

test('every keyboard action is reachable by name in the palette', () => {
  for (const [query, id] of [['solve for', 'algebra.solve_for'], ['inverse', 'functions.inverse'], ['tangent', 'calculus.tangent'], ['line', 'precalc.line']]) {
    assert.ok(paletteHtml(query).includes('data-op="' + id + '"'), id)
  }
})
