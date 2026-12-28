// Unit checks for the operation registry (QT-132).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  CATEGORIES, OPERATIONS, getOperation, solveChips, pinnedOperations,
} from '../operation-registry.js'
import { PACKS } from '../pack-loader.js'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const FIELDS = ['id', 'label', 'shortLabel', 'category', 'pinned', 'pack', 'engineCommand', 'legacyMode', 'inputs', 'template', 'keywords', 'status', 'result']

test('every entry declares the full schema', () => {
  assert.ok(OPERATIONS.length >= 80, 'expected a broad registry, got ' + OPERATIONS.length)
  for (const op of OPERATIONS) {
    for (const f of FIELDS) assert.ok(f in op, op.id + ' is missing ' + f)
    assert.match(op.id, /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/, 'id is not namespaced: ' + op.id)
    assert.ok(op.label && op.shortLabel && op.engineCommand, op.id + ' has an empty label or command')
    assert.ok(Array.isArray(op.inputs) && op.inputs.length > 0, op.id + ' declares no inputs')
    for (const input of op.inputs) {
      assert.equal(typeof input.name, 'string')
      assert.equal(typeof input.kind, 'string')
      assert.equal(typeof input.required, 'boolean')
    }
    assert.ok(op.inputs.some(i => i.required), op.id + ' has no required input')
    assert.equal(typeof op.template.text, 'string')
    assert.ok(op.keywords.length > 0, op.id + ' has no keywords')
    assert.ok(['ready', 'pack_pending'].includes(op.status), op.id + ' has status ' + op.status)
    assert.ok(Object.isFrozen(op), op.id + ' is not frozen')
  }
})

test('operation ids and keys are unique', () => {
  const ids = OPERATIONS.map(op => op.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const op of OPERATIONS) assert.equal(getOperation(op.id), op)
})

test('every pack id is one of the architecture packs', () => {
  for (const op of OPERATIONS) assert.ok(PACKS[op.pack], op.id + ' names unknown pack ' + op.pack)
  assert.equal(getOperation('solve.auto').pack, 'core')
})

test('categories are the nine See All categories, with no chemistry', () => {
  assert.deepEqual([...CATEGORIES], [
    'Algebra', 'Pre-Calculus & Functions', 'Calculus', 'ODEs & Transforms', 'Series',
    'Linear Algebra & Matrices', 'Logic & Sets', 'Probability & Statistics', 'Number Theory',
  ])
  for (const op of OPERATIONS) assert.ok(CATEGORIES.includes(op.category), op.id + ' has category ' + op.category)
  for (const c of CATEGORIES) assert.ok(OPERATIONS.some(op => op.category === c), 'empty category ' + c)
  assert.ok(!OPERATIONS.some(op => /chem|periodic/i.test(op.id + op.label + op.category)))
})

test('pinned chips and the Solve chip row match the current UI', () => {
  assert.deepEqual(solveChips().map(op => op.label), ['Auto', 'Simplify', 'Factor', 'Expand', 'Solve'])
  assert.deepEqual(solveChips().map(op => op.legacyMode), [0, 1, 2, 3, 4])
  const pinned = pinnedOperations().map(op => op.key).sort()
  assert.deepEqual(pinned, ['auto', 'expand', 'factor', 'inverse', 'line', 'simplify', 'solve', 'solve_for', 'tangent'])
})

const { validateOperationInputs } = await import('../operation-registry.js')

test('validation reports missing required inputs as INCOMPLETE_INPUT', () => {
  const missing = validateOperationInputs('algebra.solve_for', 'x + y = 1')
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'INCOMPLETE_INPUT')
  assert.deepEqual(missing.errors.map(e => e.input), ['variable'])

  const empty = validateOperationInputs('algebra.factor', '   ')
  assert.equal(empty.code, 'INCOMPLETE_INPUT')
  assert.equal(validateOperationInputs('algebra.factor', {}).code, 'INCOMPLETE_INPUT')
  assert.equal(validateOperationInputs('algebra.factor', null).code, 'INCOMPLETE_INPUT')

  const line = validateOperationInputs('precalc.line', { point2: '(1, 2)' })
  assert.deepEqual(line.errors.map(e => e.input), ['point1'])
})

test('validation accepts complete payloads and trims strings', () => {
  const ok = validateOperationInputs('algebra.solve_for', { equation: ' x + y = 1 ', variable: 'y' })
  assert.equal(ok.ok, true)
  assert.equal(ok.code, null)
  assert.deepEqual(ok.values, { equation: 'x + y = 1', variable: 'y' })
  const str = validateOperationInputs('factor', 'x^2 - 1')
  assert.equal(str.ok, true)
  assert.equal(str.operation, 'algebra.factor')
  // Optional inputs may be left out.
  assert.equal(validateOperationInputs('calculus.derivative', 'x^2').ok, true)
})

test('validation rejects values of the wrong kind', () => {
  assert.equal(validateOperationInputs('algebra.solve_for', { equation: 'x + y = 1', variable: '2y' }).code, 'INVALID_INPUT')
  assert.equal(validateOperationInputs('calculus.higher_derivative', { expression: 'x^3', order: 'two' }).code, 'INVALID_INPUT')
  assert.equal(validateOperationInputs('calculus.higher_derivative', { expression: 'x^3', order: '2' }).ok, true)
  assert.equal(validateOperationInputs('probability.binomial', { n: 10, k: 3, p: 'half' }).code, 'INVALID_INPUT')
  assert.equal(validateOperationInputs('probability.binomial', { n: 10, k: 3, p: 0.5 }).ok, true)
})

test('validation rejects unknown operations', () => {
  const r = validateOperationInputs('algebra.nope', 'x')
  assert.equal(r.ok, false)
  assert.equal(r.code, 'UNKNOWN_OPERATION')
})

const { groupByCategory, operationsForPack, operationsInCategory, searchOperations, commandPaletteItems } = await import('../operation-registry.js')

test('category grouping keeps category order and covers every operation once', () => {
  const groups = groupByCategory()
  assert.deepEqual(groups.map(g => g.category), [...CATEGORIES])
  const flat = groups.flatMap(g => g.operations.map(op => op.id))
  assert.equal(flat.length, OPERATIONS.length)
  assert.equal(new Set(flat).size, OPERATIONS.length)
  for (const g of groups) for (const op of g.operations) assert.equal(op.category, g.category)
  assert.equal(operationsInCategory('Series').length, 6)
  assert.deepEqual(groupByCategory(operationsInCategory('Series')).map(g => g.category), ['Series'])
})

test('operations route to the pack that owns their category', () => {
  const expect = {
    'Algebra': 'algebra', 'Pre-Calculus & Functions': 'algebra', 'Calculus': 'calculus',
    'ODEs & Transforms': 'calculus', 'Series': 'calculus', 'Linear Algebra & Matrices': 'linalg',
    'Logic & Sets': 'discrete', 'Probability & Statistics': 'discrete', 'Number Theory': 'discrete',
  }
  for (const op of OPERATIONS) {
    if (op.id === 'solve.auto') continue
    assert.equal(op.pack, expect[op.category], op.id + ' is in pack ' + op.pack)
  }
  assert.equal(operationsForPack('core').length, 1)
  assert.equal(operationsForPack('graph3d').length, 0)
})

test('search ranks label matches first and matches keywords', () => {
  assert.equal(searchOperations('factor')[0].id, 'algebra.factor')
  assert.equal(searchOperations('tangent')[0].id, 'calculus.tangent')
  assert.equal(searchOperations('gcd')[0].id, 'number.gcd')
  assert.equal(searchOperations('solve for')[0].id, 'algebra.solve_for')
  assert.ok(searchOperations('eigen').map(op => op.id).includes('linalg.eigenvectors'))
  assert.ok(searchOperations('maclaurin').some(op => op.id === 'series.taylor'))
  assert.deepEqual(searchOperations('zzzzqqq'), [])
  assert.equal(searchOperations('').length, OPERATIONS.length)
  assert.equal(searchOperations('e', { limit: 3 }).length, 3)
  assert.ok(searchOperations('simplify', { category: 'Logic & Sets' }).every(op => op.category === 'Logic & Sets'))
})

test('command palette items come from the registry', () => {
  const items = commandPaletteItems('')
  assert.equal(items.length, OPERATIONS.length)
  for (const item of items) {
    const op = getOperation(item.id)
    assert.ok(op)
    assert.equal(item.title, op.label)
    assert.equal(item.subtitle, op.category)
    assert.equal(item.pack, op.pack)
  }
  assert.equal(commandPaletteItems('laplace')[0].id, 'transform.laplace')
  assert.equal(commandPaletteItems('', { limit: 5 }).length, 5)
})

const { operationForChip, packForOperation } = await import('../operation-registry.js')
const { packForSolve } = await import('../pack-loader.js')
const { seeAllHtml, paletteHtml } = await import('../operations-ui.js')

test('chip indexes map to registry entries and Auto keeps classifier routing', () => {
  assert.equal(operationForChip(2).id, 'algebra.factor')
  assert.equal(operationForChip(99).id, 'solve.auto')
  assert.equal(packForOperation('solve.auto', 'diff(x^2, x)', packForSolve), 'calculus')
  assert.equal(packForOperation('solve.auto', 'x^2 = 1', packForSolve), 'algebra')
  assert.equal(packForOperation('linalg.svd', 'x', packForSolve), 'linalg')
  assert.equal(packForOperation('number.gcd', 'x', packForSolve), 'discrete')
})

test('See All markup lists every operation under its category', () => {
  const html = seeAllHtml('')
  for (const c of CATEGORIES) assert.ok(html.includes('aria-label="' + c.replace(/&/g, '&amp;') + '"') || html.includes('aria-label="' + c + '"'), 'missing category ' + c)
  for (const op of OPERATIONS) assert.ok(html.includes('data-op="' + op.id + '"'), 'See All is missing ' + op.id)
  const filtered = seeAllHtml('eigen')
  assert.ok(filtered.includes('data-op="linalg.eigenvalues"'))
  assert.ok(!filtered.includes('data-op="algebra.factor"'))
  assert.ok(seeAllHtml('<b>').includes('&lt;b&gt;'))
  assert.ok(seeAllHtml('zzzzqqq').includes('No operations match'))
})

test('palette markup lists registry operations', () => {
  const html = paletteHtml('factor')
  assert.ok(html.includes('data-op="algebra.factor"'))
  assert.ok(paletteHtml('zzzzqqq').includes('No commands match'))
})

test('the web app reads chips, See All, and the palette from the registry', () => {
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8')
  const solve = readFileSync(new URL('../solve.js', import.meta.url), 'utf8')
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  assert.match(solve, /solveChips\(\)/)
  assert.doesNotMatch(solve, /\['Auto', 'Simplify', 'Factor', 'Expand', 'Solve'\]/)
  assert.match(app, /packForOperation\(/)
  assert.match(app, /seeAllHtml\(/)
  assert.match(app, /paletteHtml\(/)
  assert.match(html, /id="see-all-btn"/)
  assert.match(html, /id="command-palette"/)
  const build = readFileSync(new URL('../../../../scripts/build-ui-web.sh', import.meta.url), 'utf8')
  for (const f of ['operation-registry.js', 'operations-data.js', 'operations-ui.js']) assert.ok(build.includes(f), 'bundle misses ' + f)
})

test('registry sources use relative imports only', () => {
  for (const f of ['operation-registry.js', 'operations-data.js', 'operations-ui.js']) {
    const src = readFileSync(new URL('../' + f, import.meta.url), 'utf8')
    for (const m of src.matchAll(/(?:from\s+|import\()\s*['"]([^'"]+)['"]/g)) assert.ok(m[1].startsWith('./'), f + ' import ' + m[1])
    assert.doesNotMatch(src, /[\u2013\u2014]/, f + ' contains a dash character')
  }
})

test('the registry is data outside the core pack', () => {
  // Registry modules are plain JS data and lookups, with no engine calls.
  for (const f of ['operations-data.js', 'operation-registry.js']) {
    const src = readFileSync(new URL('../' + f, import.meta.url), 'utf8')
    assert.doesNotMatch(src, /WebAssembly|\.wasm['"]|quotient_call/)
  }
  const core = process.env.QUOTIENT_CORE_WASM
  if (core && existsSync(core)) {
    const size = statSync(core).size
    assert.ok(size <= 450000, 'core pack is ' + size + ' bytes')
    assert.equal(size, 273248, 'core pack size changed: ' + size + ' bytes, expected 273248')
  }
})

test('no engine source changed for the registry', () => {
  // The registry lives in ui/web/app, so engine stays as it was on main.
  // packs/core is left out because later protocol work (QT-133) changes it.
  let changed = null
  for (const base of ['origin/main', 'main']) {
    try {
      changed = execFileSync('git', ['diff', '--name-only', base, '--', 'engine'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
      break
    } catch { /* base ref not present in this checkout */ }
  }
  if (changed !== null) assert.equal(changed, '', 'engine sources changed: ' + changed)
  for (const f of ['operations-data.js', 'operation-registry.js', 'operations-ui.js']) {
    assert.ok(existsSync(new URL('../' + f, import.meta.url)))
  }
})
