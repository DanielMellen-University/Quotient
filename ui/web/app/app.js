// Quotient web app: Solve, Graph, and Split-Screen over the engine bridge.
import { loadEngine } from './engine.js'
import { GraphView, curveColor, fmt } from './graph.js'
import { MAX_POINT_LABEL, MAX_POINT_LIST, MAX_TABLE_COORDINATE, POINT_LABEL_CHOICES, analyzePointList, plotPointList, plotPointTable, pointList, resolvePointLabel, tableCoordinate, updatePointLabel } from './graph-points.js'
import { esc, graphRowBadgesHtml, mathHtml, tidy } from './mathfmt.js'
import { ACTIONS, EXAMPLES, algebraPackInput, emptyHtml, matrixPackAnswer, namedPackAnswer, namedPackInput, packAnswer, packAnswerUsesRadianTrig, resultHtml, withAlgebraSolveDetails, withSolveDetails } from './solve.js'
import { PACKS, createPackLoader, packForSolve, packsFromQuery } from './pack-loader.js'
import { getOperation, operationForChip, packForOperation, validateOperationInputs } from './operation-registry.js'
import { paletteHtml, seeAllHtml } from './operations-ui.js'
import { attachMathEditor, attachRowEditors, createCoreSyntaxCheck, createGraphSyntaxCheck, mathEditorFor } from './math-editor.js'
import { mountMathKeyboard, savedAngleMode, chooseAngleMode, keyboardInput } from './keyboard-panel.js'
import { mountKeyboardActions } from './keyboard-actions.js'
import { appendGraphRow, GRAPH_ITEM_TYPES, GRAPH_NOTE_LIMIT, graphNoteHtml, graphItemForKey, graphItemType, graphMenuIndex, graphDropTarget, graphFolderOf, graphFolderMembers, graphRowInRail, graphRowShown, graphRailScrollStep, graphKeyboardTarget, isGraphExpression, placeGraphItem, removeGraphItem, toggleGraphRow, visibilityLabel } from './graph-rail.js'

const $ = id => document.getElementById(id)
const root = $('surface')
const PRESETS = [
  { name: 'Quadratic roots', view: 'solve', solve: 'x^2 - 5x + 6 = 0' },
  { name: 'Polar rose', view: 'graph', rows: ['r = 2*cos(3*theta)'] },
  { name: 'Wave family', view: 'graph', rows: ['y = a*sin(x)', 'y = cos(x)', 'y = x/4'], sliders: { a: 2 } },
  { name: 'Circles and lines', view: 'graph', rows: ['x^2 + y^2 = 9', 'y = x^2 - 4', '(3*cos(t), 2*sin(t))'] },
  { name: 'Linear system', view: 'split', solve: '2x + y = 5, x - y = 1' },
]
const CURVE_ACTIONS = [['Derivative', 0], ['Integral', 1], ['Roots', 2], ['Extrema', 3], ['Taylor', 4]]

const state = {
  view: 'solve', theme: 'dark', action: 0, solved: null,
  rows: [], nextId: 1, nextNumber: 1, sliders: {}, active: 0, trace: true,
}
let engine
let checkSyntax, checkGraphSyntax
const packs = createPackLoader()
let solveSeq = 0
let pendingSolve = null
let failedPackInput = null
const graph = new GraphView($('graph-canvas'))
let frameQueued = false
let settleTimer = 0
let toastTimer = 0
let keyboardMoveId = null
let cancelRailDrag = () => {}

function fail(err) {
  const box = $('error')
  box.textContent = 'Quotient ran into a problem: ' + (err && err.message ? err.message : String(err))
  box.hidden = false
  $('loading').hidden = true
}

function guard(fn) {
  return (...args) => { try { return fn(...args) } catch (err) { fail(err) } }
}

/* Theme and views */
function setTheme(theme) {
  state.theme = theme
  document.documentElement.dataset.theme = theme
  const dark = theme === 'dark'
  const btn = $('theme-btn')
  btn.setAttribute('aria-label', dark ? 'Dark mode: on' : 'Dark mode: off')
  btn.setAttribute('aria-checked', String(dark))
  $('theme-text').textContent = dark ? 'Dark' : 'Light'
  graph.theme = theme
  for (const el of document.querySelectorAll('[data-color]')) el.style.setProperty('--c', curveColor(theme, Number(el.dataset.color)))
  redraw()
}

function setView(view) {
  state.view = view
  showAddGraphItem(false)
  cancelRailDrag()
  setKeyboardMove(null)
  root.dataset.view = view
  for (const t of document.querySelectorAll('.tab')) t.setAttribute('aria-pressed', String(t.dataset.view === view))
  closeCurveMenu()
  if (view !== 'solve') layoutGraph()
  else {
    graph.pointHover = null
    graph.pointSelected = null
    syncPointInspectionStatus()
  }
}

function getOperationSafe(id) {
  return getOperation(id) || operationForChip(0)
}


/* See All operation picker (QT-132) */
let seeAllQuery = ''
let keyboardRetry = null

function renderSeeAll() {
  $('see-all-menu').innerHTML = seeAllHtml(seeAllQuery, $('solve-input').value)
}

function showSeeAll(open, focusSearch = true) {
  const menu = $('see-all-menu')
  if (open) { seeAllQuery = ''; renderSeeAll() }
  menu.hidden = !open
  $('see-all-btn').setAttribute('aria-expanded', String(open))
  if (open && focusSearch) $('see-all-search').focus()
}

let keyboardActions = null

function chooseOperation(id) {
  const op = getOperation(id)
  if (!op) return
  const returnTo = $('see-all-btn')
  showSeeAll(false)
  // QT-147: with an empty input, an operation with a template fills it in.
  if (op.template.text && !$('solve-input').value.trim() && mathEditorFor($('solve-input'))) {
    state.operation = null
    mathEditorFor($('solve-input')).insertOperationTemplate(op.template.text)
    return
  }
  if (keyboardActions && (id === 'algebra.solve_for' || id === 'calculus.tangent') && $('solve-input').value.trim()) {
    state.operation = null
    state.action = 0
    renderActions()
    returnTo.focus()
    keyboardActions.run(id, returnTo)
    return
  }
  if (op.solveChip) {
    state.operation = null
    state.action = op.legacyMode
    renderActions()
    if ($('solve-input').value.trim()) solveSafely()
    else $('solve-input').focus()
    return
  }
  state.operation = op.id
  runRegistryOperation(op)
}

function runRegistryOperation(op) {
  nextSolveOutput()
  const text = $('solve-input').value.trim()
  const check = validateOperationInputs(op.id, text)
  if (!check.ok) {
    state.solved = null
    $('solve-output').innerHTML = '<div class="card error-card" role="alert"><strong>' + esc(op.label) + '</strong><p>' + esc(check.errors[0].message) + '</p></div>'
    $('solve-input').focus()
    return
  }
  if (op.status === 'pack_pending') {
    state.solved = null
    $('solve-output').innerHTML = '<div class="card" role="status" data-op-pending="' + esc(op.id) + '"><strong>' + esc(op.label) + '</strong><p>This operation is not available yet. It arrives with the ' + esc(PACKS[op.pack].label) + ' pack.</p></div>'
    return
  }
  // Ready operations without a v1 chip run through Auto for now.
  state.action = 0
  renderActions()
  solveSafely()
}


/* Pinned keyboard actions (QT-138) */
function mountActionBars() {
  const solveDock = $('solve-keyboard')
  const graphDock = $('graph-keyboard')
  const base = {
    checkAngle: text => engine.angleMode === 'deg' && (TRIG.test(text) || text.includes('°')) ? UNSUPPORTED_DEGREES : '',
    isAvailable: id => packs.isAvailable(id),
    load: id => packs.load(id),
    onChange: fn => packs.onChange(fn),
    begin: nextSolveOutput,
    isCurrent: ticket => ticket === solveSeq,
    loading(pack) {
      state.solved = null
      $('solve-output').innerHTML = packLoadingHtml(pack)
    },
    show(op, text, result, retry) {
      const r = { ok: true, op: op.label, text: result.text, verified: result.verified, steps: result.steps, meta: op.label, plottable: false }
      if (engine.angleMode === 'deg') {
        if (TRIG.test(result.text)) {
          state.solved = null
          $('solve-output').innerHTML = '<div class="card error-card" role="alert" data-keyboard-result="' + esc(op.id) + '"><strong>' + esc(op.label) + '</strong><p>' + esc(UNSUPPORTED_DEGREES) + '</p></div>'
          return
        }
        r.meta = 'Degrees. ' + r.meta
      }
      state.solved = { text, r, angleMode: engine.angleMode }
      keyboardRetry = retry
      $('solve-output').innerHTML = resultHtml(text, r)
      $('solve-output').firstElementChild?.setAttribute('data-keyboard-result', op.id)
      $('solve-output').scrollIntoView({ block: 'nearest' })
    },
    fail(op, message, retry) {
      state.solved = null
      keyboardRetry = retry || null
      $('solve-output').innerHTML = '<div class="card error-card" role="alert" data-keyboard-result="' + esc(op.id) + '"><strong>' + esc(op.label) + '</strong><p>' + esc(message) + '</p>' +
        (retry ? '<div class="result-actions"><button type="button" class="secondary" data-act="retry-pack">Try again</button></div>' : '') + '</div>'
      $('solve-output').scrollIntoView({ block: 'nearest' })
    },
  }
  let solveActions
  keyboardActions = solveActions = mountKeyboardActions(solveDock, {
    ...base,
    readInput: () => $('solve-input').value,
    cancelled: () => {
      nextSolveOutput()
      state.solved = null
      $('solve-output').innerHTML = emptyHtml()
    },
    activate: id => solveActions.run(id),
  })
  mountKeyboardActions(graphDock, {
    ...base,
    readInput: () => keyboardInput(graphDock)?.value || '',
    activate: id => {
      $('solve-input').value = keyboardInput(graphDock)?.value || ''
      state.action = 0
      state.operation = null
      renderActions()
      updateHint()
      if (state.view === 'graph') setView('solve')
      const panel = $('solve-keyboard-panel')
      if (panel.hidden) solveDock.querySelector('.keyboard-toggle').click()
      const trigger = solveDock.querySelector('[data-keyboard-action="' + id + '"]')
      trigger?.focus()
      solveActions.run(id)
    },
  })
}

/* Command palette (QT-132), Ctrl+K or Cmd+K */
let paletteQuery = ''
let paletteReturn = null

function activatePaletteItem(button) {
  showPalette(false)
  const command = button.dataset.command
  if (command === 'view.solve' || command === 'view.graph' || command === 'view.split') {
    setView(command.slice(5))
    const tab = document.querySelector('.tab[data-view="' + command.slice(5) + '"]')
    tab?.focus()
    return
  }
  if (command === 'theme.toggle') {
    setTheme(state.theme === 'dark' ? 'light' : 'dark')
    $('theme-btn').focus()
    return
  }
  if (button.dataset.op) chooseOperation(button.dataset.op)
}

function renderPalette() {
  $('palette-results').innerHTML = paletteHtml(paletteQuery)
}

function showPalette(open) {
  const box = $('command-palette')
  const wasOpen = !box.hidden
  if (open) {
    cancelRailDrag()
    const focused = document.activeElement
    paletteReturn = $('add-item-menu').contains(focused) ? $('add-row') : focused
    showAddGraphItem(false)
    paletteQuery = ''
    $('palette-search').value = ''
    renderPalette()
    showSeeAll(false)
  }
  box.hidden = !open
  if (open) $('palette-search').focus()
  else if (wasOpen) {
    const fallback = state.view === 'graph' ? document.querySelector('.tab[data-view="graph"]') : $('solve-input')
    const target = paletteReturn?.getClientRects().length ? paletteReturn : fallback
    paletteReturn = null
    target?.focus()
  }
}

/* Solve */
function renderActions() {
  $('action-chips').innerHTML = ACTIONS.map((a, i) => '<button type="button" class="chip" data-i="' + i + '" aria-pressed="' + (i === state.action) + '">' + a + '</button>').join('')
}

function syntaxStatusText(result, empty = 'Enter an expression') {
  if (result.kind === 'empty') return empty
  if (result.kind === 'incomplete') return 'Fill the empty math slots.'
  if (result.kind === 'invalid') return result.message
  if (result.kind === 'unavailable') return result.message || 'Live syntax check unavailable.'
  if (result.kind === 'valid') return 'Detected: ' + result.intent
  return ''
}

function renderSolveSyntax(result) {
  const hint = $('solve-hint')
  const bad = result.kind === 'invalid'
  $('solve-form').classList.toggle('invalid', bad)
  hint.classList.toggle('error', bad)
  hint.dataset.validation = result.kind
  hint.textContent = syntaxStatusText(result)
}

// The action bar still uses its existing applicability checks. Live syntax
// is driven by editor snapshots, not by action, angle, or Solve state.
function updateHint() {
  queueMicrotask(() => keyboardActions?.refresh())
}

function packLoadingHtml(id) {
  return '<div class="pack-loading" role="status" data-pack-loading="' + esc(id) + '"><span class="pack-spinner" aria-hidden="true"></span>Loading the ' + esc(PACKS[id].label) + ' pack...</div>'
}

function packErrorHtml(message) {
  return '<div class="card error-card pack-error" role="alert"><strong>Pack failed to load</strong><p>' + esc(message) + '</p>' +
    '<div class="result-actions"><button type="button" class="secondary" data-act="retry-pack">Try again</button></div></div>'
}

function nextSolveOutput() {
  pendingSolve = null
  failedPackInput = null
  keyboardRetry = null
  return ++solveSeq
}

function cancelPendingSolve() {
  if (pendingSolve?.seq !== solveSeq) return false
  nextSolveOutput()
  if ($('solve-output').querySelector('.pack-loading')) $('solve-output').innerHTML = emptyHtml()
  return true
}

async function solve(previous) {
  const text = previous?.text ?? $('solve-input').value.trim()
  const seq = nextSolveOutput()
  const action = previous?.action ?? state.action
  const angleMode = engine.angleMode
  const opId = previous?.opId ?? state.operation
  const op = opId ? getOperationSafe(opId) : operationForChip(action)
  const packId = packForOperation(op.id, text, t => packForSolve(t, action))
  pendingSolve = { seq, text }
  // Show the indicator only when this solve has to wait for a pack download.
  if (packs.isAvailable(packId) && !packs.isLoaded(packId)) {
    state.solved = null
    $('solve-output').innerHTML = packLoadingHtml(packId)
  }
  const got = await packs.load(packId)
  if (seq !== solveSeq) return
  pendingSolve = null
  if (got.status === 'error') {
    state.solved = null
    failedPackInput = text
    $('solve-output').innerHTML = packErrorHtml(got.message)
    return
  }
  let r
  const angleSensitive = TRIG.test(text) || text.includes('°')
  const packAngleSafe = angleMode === 'rad' || !angleSensitive
  if (packAngleSafe && op.id === 'solve.auto' && packId === 'linalg' && got.status === 'ready' && got.instance) {
    try {
      const response = got.instance.call({ v: 2, op: 'linalg.matrix', input: { source: text } })
      r = matrixPackAnswer(response, text)
    } catch { /* ordinary solver still serves requests the pack cannot answer */ }
  }
  const namedRequest = namedPackInput(op, packId, text)
  if (!r && namedRequest && got.status === 'ready') {
    if (packAngleSafe) {
      r = namedPackAnswer(got.instance, namedRequest, op.label, () => {
        if (angleMode === 'deg') engine.bind(bindings())
        const existing = engine.solve(text, action)
        // Only reuse the bridge if the submitted expression actually ran the
        // requested operation. A plain integrand being simplified is not an integral.
        if (existing.ok && 'calculus.' + existing.op === namedRequest.op) return existing
        return angleMode === 'deg' && existing.error === UNSUPPORTED_DEGREES ? existing : null
      })
    } else if (packId === 'calculus') r = { ok: false, error: UNSUPPORTED_DEGREES }
  }
  if (angleMode === 'deg' && r?.ok && packAnswerUsesRadianTrig(r)) r = { ok: false, error: UNSUPPORTED_DEGREES }
  if (!r) {
    if (angleMode === 'deg') engine.bind(bindings())
    const bridge = engine.solve(text, action)
    r = bridge
    if (angleMode === 'rad' && op.id === 'solve.auto' && packId === 'calculus' && got.status === 'ready') {
      try {
        const response = got.instance.call({ v: 2, op: 'calculus.auto', input: { source: text } })
        r = withSolveDetails(packAnswer(response, response?.result?.op || 'Calculus'), bridge)
      } catch { /* an unavailable pack answer cannot replace a supported bridge result */ }
    }
    if (angleMode === 'rad' && op.solveChip && packId === 'algebra' && got.status === 'ready') {
      try {
        const response = got.instance.call(algebraPackInput(text, op.engineCommand, bridge.op))
        r = withAlgebraSolveDetails(packAnswer(response, response?.result?.op || 'Algebra'), bridge)
      } catch { /* preserve the bridge result for unsupported pack responses */ }
    }
  }
  const replayPack = got.status === 'ready' && ['algebra', 'calculus', 'linalg'].includes(packId)
  state.solved = { text, r, action, angleMode, opId: op.id, replayPack }
  $('solve-output').innerHTML = resultHtml(text, r)
  if (!previous && state.view === 'split' && r.ok && r.plottable) graphThis()
}

function solveSafely(previous) {
  solve(previous).catch(fail)
}

function useExample(ex) {
  $('solve-input').value = ex.text
  state.action = ex.action
  state.operation = null
  renderActions()
  updateHint()
  solveSafely()
}

/* Rows */
function addRow(source = '', opts = {}) {
  return appendGraphRow(state, source, opts)
}

function bindings() {
  const out = {}
  for (const [k, v] of Object.entries(state.sliders)) out[k] = v
  // A reorder must not change which duplicate slider definition wins.
  for (const r of [...state.rows].sort((a, b) => a.number - b.number)) {
    if (!isGraphExpression(r)) continue
    const m = /^\s*([A-Za-z_]\w*)\s*=\s*(-?\d*\.?\d+)\s*$/.exec(r.source)
    if (m && engine.analyze(r.source).kind === 'slider') out[m[1]] = Number(m[2])
  }
  return out
}

const WAVE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12c3-8 6-8 9 0s6 8 9 0"/></svg>'
const ITEM_ICONS = {
  expression: WAVE,
  note: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v12l-4 4H5zM8 9h8m-8 4h8"/></svg>',
  table: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zm0 5h16m-8-5v14"/></svg>',
  folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h6l2 2h8v10H4z"/></svg>',
  image: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zm1 13 5-5 4 3 3-4 2 2"/></svg>',
}
const REORDER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01"/></svg>'
const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'

function graphItemShell(r, preview, editor = '') {
  const { label } = graphItemType(r.type)
  return '<div class="row-kind" tabindex="-1" aria-label="' + label + ' ' + r.number +
    '"><strong class="row-kind-title">' + label + '</strong>' + editor +
    '<div class="row-item-preview"' + (r.visible ? '' : ' hidden') + '>' + preview + '</div></div>'
}

function pointLabelControls(r, hidden = false) {
  const style = r.pointLabel
  const select = (key, name) => '<label>' + name + '<select data-point-label="' + key + '">' +
    Object.entries(POINT_LABEL_CHOICES[key]).map(([value, label]) =>
      '<option value="' + value + '"' + (style[key] === value ? ' selected' : '') + '>' + label + '</option>').join('') +
    '</select></label>'
  return '<details class="point-label-controls"' + (hidden ? ' hidden' : '') +
    '><summary>Point labels</summary><label>Label text<input data-point-label="text" type="text" maxlength="' +
    MAX_POINT_LABEL + '" value="' + esc(style.text) + '" placeholder="Area: &#36;{a}"></label>' +
    '<small>Use &#36;{a} for a live slider value.</small><div class="point-label-choices">' +
    select('visibility', 'Visibility') + select('position', 'Position') + select('size', 'Size') +
    '</div></details>'
}

function isInvalidTableCoordinate(text) {
  return !!text.trim() && tableCoordinate(text) === null
}

function folderCollapseLabel(row) {
  return (row.collapsed ? 'Expand' : 'Collapse') + ' folder ' + row.number
}

function folderCount(row) {
  const count = graphFolderMembers(state.rows, row).length
  return count + (count === 1 ? ' item' : ' items')
}

function notePreview(source) {
  return source ? '<div class="note-preview">' + graphNoteHtml(source) + '</div>'
    : '<span class="row-kind-empty">Empty note</span>'
}

function graphItemBody(r) {
  if (r.type === 'table') {
    return graphItemShell(r, '<table class="row-table-preview point-table" aria-label="x and y points for Table ' +
      r.number + '"><thead><tr><th scope="col">x</th><th scope="col">y</th><th scope="col">Edit</th></tr></thead><tbody>' +
      r.pointTable.map((pair, i) => '<tr>' + ['x', 'y'].map(axis =>
        '<td><input type="text" inputmode="decimal" maxlength="' + MAX_TABLE_COORDINATE +
        '" aria-label="' + axis + ' coordinate ' + (i + 1) + '" data-point-cell="' + axis +
        '" data-point-index="' + i + '" aria-invalid="' + String(isInvalidTableCoordinate(pair[axis])) +
        '" placeholder="—" value="' + esc(pair[axis]) + '"></td>').join('') +
        '<td><button type="button" class="ghost point-table-delete" data-point-index="' + i +
        '" aria-label="Remove coordinate row ' + (i + 1) + '">×</button></td></tr>').join('') +
      '</tbody></table><button type="button" class="ghost point-table-add"' +
      (r.pointTable.length >= MAX_POINT_LIST ? ' disabled' : '') + '>Add point</button>' + pointLabelControls(r))
  }
  if (r.type === 'folder') return graphItemShell(r, '<span class="row-kind-empty folder-count">' +
    folderCount(r) + '</span>', '<input class="folder-title" aria-label="Folder name ' +
      r.number + '" maxlength="80" placeholder="Untitled folder" value="' + esc(r.title) + '">' +
      '<button type="button" class="folder-collapse" aria-expanded="' + !r.collapsed + '" aria-label="' +
      folderCollapseLabel(r) + '">' + (r.collapsed ? 'Show items' : 'Collapse items') + '</button>')
  if (r.type === 'image') {
    return graphItemShell(r, '<span class="row-image-placeholder">' + ITEM_ICONS.image + 'No image</span>')
  }
  if (r.type === 'note') return graphItemShell(r, notePreview(r.source),
    '<textarea class="note-input" aria-label="Edit note ' + r.number + '" maxlength="' + GRAPH_NOTE_LIMIT +
    '" rows="2" placeholder="Inline math: \\(x^2\\)">\n' + esc(r.source) + '</textarea>')
  return '<div><input class="row-input" type="text" aria-label="Math input ' + r.number +
    '" spellcheck="false" autocapitalize="off" placeholder="y = x^2" value="' + esc(r.source) +
    '"><div class="row-sub" id="row-hint-' + r.id + '" aria-live="polite">' +
    '<div class="row-validation"><span></span></div><div class="row-plot"></div></div>' + pointLabelControls(r, true) + '</div>'
}

function renderRows() {
  cancelRailDrag()
  keyboardMoveId = null
  for (const field of $('rows').querySelectorAll('.row-input')) mathEditorFor(field)?.disableSyntaxValidation()
  $('rows').innerHTML = state.rows.map(r =>
    '<div role="listitem" class="row' + (r.id === state.active ? ' active' : '') + '" data-id="' + r.id +
    '" data-type="' + r.type + '" data-number="' + r.number + '" data-color="' + r.color +
    '" style="--c:' + curveColor(state.theme, r.color) + '">' +
    '<div class="row-badge"><span class="row-number" aria-hidden="true">' + r.number +
    '</span><button type="button" class="swatch" aria-pressed="' + r.visible +
    '" aria-label="' + visibilityLabel(r) + '" title="' + visibilityLabel(r) + '">' + ITEM_ICONS[r.type] + '</button></div>' +
    graphItemBody(r) +
    '<div class="row-actions"><button type="button" class="icon-only row-reorder" aria-label="Move ' +
    graphItemType(r.type).label.toLowerCase() + ' ' + r.number +
    '" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight" aria-pressed="false" title="Drag, or use Alt + arrows to move in, out, up or down">' + REORDER + '</button>' +
    '<button type="button" class="icon-only del" aria-label="Delete ' + graphItemType(r.type).label.toLowerCase() +
    ' ' + r.number + '" title="Delete">' + CROSS + '</button></div></div>').join('')
  for (const editor of attachRowEditors($('rows'))) {
    const id = Number(editor.input.closest('.row').dataset.id)
    const item = state.rows.find(row => row.id === id && isGraphExpression(row))
    if (!item) continue
    editor.enableSyntaxValidation({
      check: checkGraphSyntax, descriptionId: 'row-hint-' + id,
      report: () => {
        if (rowEl(item)?.querySelector('.row-input') === editor.input) renderRowSyntax(item)
      },
    })
    renderSub(item)
  }
  refreshFolderRail()
  renderSliders()
  renderLegend()
}

function analyzeGraphRow(source) {
  const pointSources = pointList(source)
  if (!pointSources) return engine.analyze(source)
  const params = analyzePointList(pointSources, engine)
  return params === null
    ? { state: 'invalid', hint: 'A point list needs coordinate pairs, such as [(1,2),(3,4)].' }
    : { state: 'valid', kind: 'point', params, pointSources, hint: 'Point list' }
}

function rowEl(r) { return $('rows').querySelector('.row[data-id="' + r.id + '"]') }

function renderRowSyntax(r) {
  const el = rowEl(r)
  const sub = el?.querySelector('.row-sub')
  if (!sub) return
  const result = mathEditorFor(el.querySelector('.row-input'))?.syntaxResult
  const syntax = result?.source === r.source ? result : null
  const status = sub.querySelector('.row-validation > span')
  const plot = sub.querySelector('.row-plot')
  const kind = syntax?.kind || 'pending'
  const intent = kind === 'valid' && syntax.intent
  const message = intent || kind !== 'valid' && kind !== 'pending'
    ? syntaxStatusText(syntax, 'Enter an equation') : ''
  const className = kind === 'invalid' ? 'err' : intent ? 'validation-intent' : ''
  if (sub.dataset.validation !== kind) sub.dataset.validation = kind
  if (status.className !== className) status.className = className
  if (status.textContent !== message) {
    status.textContent = message
    status.title = message
  }
  // A debounced result must not move the Graph keyboard while the user
  // reaches for it. Hide conflicting plot hints without collapsing the slot.
  plot.inert = kind === 'invalid' || kind === 'incomplete'
}

function refreshFolderRail() {
  let focusFolder
  const focused = document.activeElement
  for (const row of state.rows) {
    const el = rowEl(row)
    if (!el) continue
    const folder = graphFolderOf(state.rows, row)
    el.hidden = !graphRowInRail(state.rows, row)
    if (folder) el.dataset.parentId = folder.id
    else delete el.dataset.parentId
    const inherited = folder?.visible === false
    el.toggleAttribute('data-folder-hidden', inherited)
    const badge = el.querySelector('.swatch')
    if (folder) badge.setAttribute('aria-description', (inherited ? 'Hidden by folder ' : 'In folder ') + folder.number)
    else badge.removeAttribute('aria-description')
    const preview = el.querySelector('.row-item-preview')
    if (preview) preview.hidden = row.type !== 'folder' && !graphRowShown(state.rows, row)
    if (el.hidden) {
      if (state.active === row.id) state.active = folder.id
      if (el.contains(focused)) focusFolder = folder
    }
    if (row.type === 'folder') {
      const button = el.querySelector('.folder-collapse')
      button.setAttribute('aria-expanded', String(!row.collapsed))
      button.setAttribute('aria-label', folderCollapseLabel(row))
      button.textContent = row.collapsed ? 'Show items' : 'Collapse items'
      el.querySelector('.folder-count').textContent = folderCount(row)
    }
  }
  for (const el of $('rows').children) el.classList.toggle('active', Number(el.dataset.id) === state.active)
  if (focusFolder) rowEl(focusFolder)?.querySelector('.folder-collapse').focus({ preventScroll: true })
}

function renderSub(r) {
  if (!isGraphExpression(r)) return
  const el = rowEl(r)
  const plot = el?.querySelector('.row-plot')
  if (!plot) return
  const a = analyzeGraphRow(r.source)
  const controls = el.querySelector('.point-label-controls')
  if (controls) controls.hidden = a.state !== 'valid' || a.kind !== 'point'
  let html = ''
  if (a.state === 'invalid') html = '<span>' + esc(a.hint) + '</span>'
  if (a.state === 'valid') {
    const bound = bindings()
    const missing = a.params.filter(p => !(p in bound))
    html = mathHtml(r.label && r.label.startsWith("y'") ? r.label : a.hint) + graphRowBadgesHtml(a.kind)
    for (const p of missing) html += '<button type="button" class="offer" data-param="' + esc(p) + '">Add slider: ' + esc(p) + '</button>'
    if (!missing.length && r.cache && !r.cache.ok && a.kind !== 'slider') html += '<span class="err">Nothing to plot here</span>'
  }
  if (plot.innerHTML !== html) plot.innerHTML = html
  renderRowSyntax(r)
}

function renderLegend() {
  $('legend').innerHTML = state.rows.filter(r => isGraphExpression(r) && graphRowShown(state.rows, r) && r.source.trim()).map(r =>
    '<div class="legend-item" data-color="' + r.color + '" style="--c:' + curveColor(state.theme, r.color) + '"><i class="dot"></i>' + mathHtml(r.label || r.source) + '</div>').join('')
}

function renderSliders() {
  const names = Object.keys(state.sliders)
  $('sliders').innerHTML = names.length ? '<span class="eyebrow">Parameters</span>' + names.map(n => {
    const v = state.sliders[n]
    const lo = Math.min(-10, Math.floor(v)), hi = Math.max(10, Math.ceil(v))
    return '<div class="slider" data-param="' + esc(n) + '"><div class="slider-top"><span class="slider-name">' + esc(n) + '</span><span class="muted">=</span>' +
      '<input class="slider-value" type="text" inputmode="decimal" aria-label="Slider value-' + esc(n) + '" value="' + fmt(v, 2) + '"><span class="spacer"></span>' +
      '<button type="button" class="icon-only play" aria-label="Animate ' + esc(n) + '" aria-pressed="false" title="Animate"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg></button>' +
      '<button type="button" class="icon-only drop" aria-label="Remove slider ' + esc(n) + '" title="Remove">' + CROSS + '</button></div>' +
      '<div class="slider-track"><span>' + lo + '</span><input type="range" min="' + lo + '" max="' + hi + '" step="0.1" value="' + v + '" style="--fill:' + ((v - lo) / (hi - lo) * 100) + '%" aria-label="Slider ' + esc(n) + '"><span>' + hi + '</span></div></div>'
  }).join('') : ''
}

function setParam(name, value, from) {
  if (!Number.isFinite(value)) return
  state.sliders[name] = value
  const el = $('sliders').querySelector('.slider[data-param="' + CSS.escape(name) + '"]')
  if (el) {
    const range = el.querySelector('input[type=range]'), field = el.querySelector('.slider-value')
    if (from !== range) range.value = value
    range.style.setProperty('--fill', ((range.value - range.min) / (range.max - range.min) * 100) + '%')
    if (from !== field) field.value = fmt(value, 2)
  }
  resample(true)
}

const playing = new Map()
function togglePlay(name, btn) {
  if (playing.has(name)) { cancelAnimationFrame(playing.get(name)); playing.delete(name); btn.setAttribute('aria-pressed', 'false'); return }
  btn.setAttribute('aria-pressed', 'true')
  let dir = 1, last = performance.now()
  const tick = now => {
    if (!(name in state.sliders)) { playing.delete(name); return }
    let v = state.sliders[name] + dir * (now - last) / 1000 * 4
    last = now
    if (v > 10 || v < -10) { dir = -dir; v = Math.max(-10, Math.min(10, v)) }
    setParam(name, v)
    playing.set(name, requestAnimationFrame(guard(tick)))
  }
  playing.set(name, requestAnimationFrame(guard(tick)))
}

/* Graph sampling */
function layoutGraph() {
  if (graph.resize()) resample(false)
}

function covers(outer, inner) {
  return outer && outer.x0 <= inner.x0 && outer.x1 >= inner.x1 && outer.y0 <= inner.y0 && outer.y1 >= inner.y1
}

// The graph analysis pack loads the first time the Graph view plots a row
// and then stays instantiated. Plots are still computed by the engine
// bridge until the bridge moves to the pack router.
let graphPackRequested = false
function loadGraphPack() {
  if (graphPackRequested || !packs.isAvailable('graph2d')) return
  graphPackRequested = true
  packs.load('graph2d').then(got => {
    if (got.status === 'error') graphPackRequested = false
  })
}

function graphPointStyle(row, bound) {
  return { ...row.pointLabel, text: resolvePointLabel(row.pointLabel.text, bound, fmt) }
}

function resample(coarse) {
  if (state.view === 'solve' || graph.w <= 1) return
  loadGraphPack()
  const b = bindings()
  engine.bind(b)
  const view = graph.bounds()
  const wide = graph.bounds(0.5)
  const curves = []
  for (const r of state.rows) {
    if (!graphRowShown(state.rows, r)) continue
    if (r.type === 'table') {
      const plot = plotPointTable(r.pointTable)
      if (plot.ok) curves.push({ ...plot, id: r.id, color: r.color, pointStyle: graphPointStyle(r, b) })
      continue
    }
    if (!isGraphExpression(r) || !r.source.trim()) continue
    const a = analyzeGraphRow(r.source)
    if (a.state !== 'valid' || a.kind === 'slider') continue
    const params = a.params.map(p => p + '=' + b[p]).join(',')
    const key = engine.angleMode + '|' + r.source + '|' + params + '|' + (a.kind === 'point' ? JSON.stringify(b) : '')
    const c = r.cache
    const stale = !c || c.angleMode !== engine.angleMode || r.key !== key || !covers(c.view, view) || Math.abs(Math.log(c.scale / graph.scale)) > 0.35 || (c.coarse && !coarse)
    if (stale) {
      const heavy = a.kind === 'implicit' || a.kind === 'inequality'
      const useCoarse = coarse && heavy
      const area = heavy ? graph.bounds(0.1) : wide
      const res = a.pointSources ? plotPointList(a.pointSources, engine, area) : engine.plot(r.source, area, useCoarse)
      r.cache = { ...res, view: area, scale: graph.scale, coarse: useCoarse, angleMode: engine.angleMode }
      r.key = key
      if (!c || c.ok !== res.ok) renderSub(r)
    }
    if (r.cache.ok) {
      const pointStyle = r.cache.kind === 'point' ? graphPointStyle(r, b) : null
      curves.push({
        id: r.id, color: r.color, kind: r.cache.kind, segments: r.cache.segments,
        fill: r.cache.fill, rects: r.cache.rects, endpoints: r.cache.endpoints,
        dashed: r.dashed || r.cache.strict, pointStyle, pointKeys: r.cache.pointKeys,
      })
    }
  }
  if (graph.selected && !curves.some(curve => curve.id === graph.selected)) closeCurveMenu()
  if (graph.hover && graph.curves.some(old => !curves.some(curve => curve.id === old.id))) {
    graph.hover = null
    graph.canvas.classList.remove('on-curve')
  }
  graph.curves = curves
  if (!graph.pointByKey(graph.pointSelected)) graph.pointSelected = null
  if (!graph.pointByKey(graph.pointHover)) graph.pointHover = null
  syncPointInspectionStatus()
  if (coarse) {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(guard(() => resample(false)), 160)
  }
  redraw()
}

function redraw() {
  if (frameQueued) return
  frameQueued = true
  requestAnimationFrame(guard(() => { frameQueued = false; if (state.view !== 'solve') graph.draw() }))
}

function clearPins() {
  graph.pins = []
  graph.bands = []
}

function graphThis() {
  if (!state.solved) return
  const { text } = state.solved
  const inner = text.replace(/^(factor|simplify|expand|solve)\((.*)\)$/, '$2')
  const plan = engine.plan(inner)
  if (!plan.ok) { toast(plan.reason || 'That result cannot be graphed.'); return }
  state.rows = []
  state.nextNumber = 1
  const list = plan.curves.filter((c, i) => !(i > 0 && c.source.trim() === '0' && plan.kind !== 'system'))
  for (const c of list) {
    const src = tidy(c.source)
    const row = addRow(c.implicit || /^[a-z]\w*\s*=/.test(src) ? src : 'y = ' + src, { dashed: c.dashed, label: tidy(c.label) })
    row.color = state.rows.length - 1
    row.pinned = true
  }
  const region = plan.region ? addRow(tidy(plan.region)) : null
  state.active = state.rows[0] ? state.rows[0].id : 0
  const pinnedRows = state.rows.filter(row => row.pinned).map(row => row.id)
  graph.pointSelected = null
  graph.pointHover = null
  syncPointInspectionStatus()
  graph.pins = plan.pins.map(p => ({ ...p, rowIds: pinnedRows }))
  // Definite-integral shading belongs to the integrand, not to whichever
  // unrelated curve happens to be first after a reorder or folder hide.
  const bandRows = plan.bandsToAxis ? pinnedRows.slice(0, 1)
    : pinnedRows.length ? pinnedRows : region ? [region.id] : []
  graph.bands = plan.bands.map(([x0, x1]) => ({
    x0: x0 ?? -Infinity, x1: x1 ?? Infinity, toAxis: plan.bandsToAxis,
    rowIds: bandRows.length ? bandRows : undefined,
  }))
  renderRows()
  if (state.view !== 'split') setView('graph')
  else layoutGraph()
  graph.frame(graph.pins)
  resample(false)
}

/* Curve actions */
function closeCurveMenu() {
  $('curve-menu').hidden = true
  graph.selected = 0
  graph.pois = []
  redraw()
}

function openCurveMenu(row, px, py) {
  graph.selected = row.id
  // Collapsing is a list operation: the curve can still be clicked, but
  // the Graph dock must not target its hidden editor.
  const railRow = graphRowInRail(state.rows, row) ? row : graphFolderOf(state.rows, row)
  state.active = railRow.id
  for (const el of $('rows').children) el.classList.toggle('active', Number(el.dataset.id) === state.active)
  const a = engine.analyze(row.source)
  engine.bind(bindings())
  graph.pois = a.kind === 'explicit' ? engine.poi(row.source, graph.bounds()).points.filter(p => !graph.pins.some(q => Math.hypot(graph.sx(q.x) - graph.sx(p.x), graph.sy(q.y) - graph.sy(p.y)) < 6)) : []
  const menu = $('curve-menu')
  menu.dataset.id = row.id
  menu.innerHTML = CURVE_ACTIONS.map(([label, i]) => '<button type="button" data-i="' + i + '">' + label + '</button>').join('')
  menu.hidden = false
  const w = menu.offsetWidth, h = menu.offsetHeight
  menu.style.left = Math.max(12, Math.min(graph.w - w - 12, px - w / 2)) + 'px'
  menu.style.top = Math.max(12, Math.min(graph.h - h - 12, py + 70 + h < graph.h ? py + 70 : py - 70 - h)) + 'px'
  redraw()
}

function toast(html, ms = 5000) {
  const t = $('toast')
  t.innerHTML = html
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { t.hidden = true }, ms)
}

function runCurveAction(index) {
  const row = state.rows.find(r => r.id === Number($('curve-menu').dataset.id))
  if (!row) return
  if (engine.angleMode === 'deg') engine.bind(bindings())
  const res = engine.action(row.source, index, graph.bounds())
  closeCurveMenu()
  if (!res.ok) { toast(esc(res.error)); return }
  const answer = tidy(res.answer)
  if (index === 0 || index === 1 || index === 4) {
    const body = answer.replace(/\s*\+\s*C$/, '')
    const prefix = index === 0 ? "y' = " : index === 1 ? 'F(x) = ' : 'T(x) = '
    addRow(body, { dashed: true, label: prefix + body })
    renderRows()
    resample(false)
    const lead = index === 0 ? 'd/dx = ' : index === 1 ? '\u222b = ' : 'Taylor: '
    toast('<span class="toast-lead">' + lead + '</span>' + mathHtml(answer))
    return
  }
  nextSolveOutput()
  state.solved = { text: res.problem, angleMode: engine.angleMode, curve: { id: row.id, index }, r: { ok: true, text: answer, op: res.action, verified: false, meta: res.steps.length + ' steps recorded', plottable: false, steps: res.steps } }
  $('solve-input').value = res.problem
  updateHint()
  $('solve-output').innerHTML = resultHtml(res.problem, state.solved.r)
  if (state.view !== 'split') setView('solve')
}

/* Pointer handling */
function syncPointInspectionStatus() {
  const live = $('point-inspection-status')
  const point = graph.pointByKey(graph.pointSelected)
  const style = point?.curve.pointStyle
  const text = point
    ? [style?.visibility === 'hidden' ? '' : style?.text?.trim(), '(' + fmt(point.x, 3) + ', ' + fmt(point.y, 3) + ')'].filter(Boolean).join(' ')
    : ''
  if (live.textContent !== text) live.textContent = text
}

function wireGraph() {
  const cv = graph.canvas
  const pointers = new Map()
  let drag = null
  const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  cv.addEventListener('pointerdown', guard(e => {
    if (e.isTrusted) cv.setPointerCapture(e.pointerId)
    const [x, y] = local(e)
    pointers.set(e.pointerId, [x, y])
    drag = { x, y, sx: x, sy: y, moved: false }
  }))
  cv.addEventListener('pointermove', guard(e => {
    const [x, y] = local(e)
    const readout = $('readout')
    readout.hidden = false
    readout.textContent = '(' + fmt(graph.wx(x), 2) + ', ' + fmt(graph.wy(y), 2) + ')'
    if (pointers.has(e.pointerId) && pointers.size === 2) {
      const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)[1]
      const prev = pointers.get(e.pointerId)
      const d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]), d1 = Math.hypot(x - other[0], y - other[1])
      pointers.set(e.pointerId, [x, y])
      if (d0 > 0) { graph.zoomAt((x + other[0]) / 2, (y + other[1]) / 2, d1 / d0); resample(true) }
      if (drag) drag.moved = true
      return
    }
    if (drag && pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, [x, y])
      if (!drag.moved && Math.hypot(x - drag.sx, y - drag.sy) > 4) { drag.moved = true; cv.classList.add('dragging'); closeCurveMenu(); graph.hover = null; graph.pointHover = null }
      if (drag.moved) { graph.pan(x - drag.x, y - drag.y); resample(true) }
      drag.x = x; drag.y = y
      return
    }
    const point = graph.hitPoint(x, y)
    const wasPoint = graph.pointHover
    graph.pointHover = point
    if (point) {
      cv.classList.add('on-curve')
      graph.hover = null
      redraw()
      return
    }
    const poi = graph.hitPoi(x, y)
    const hit = state.trace ? graph.hit(x, y) : null
    const sel = graph.curves.find(c => c.id === graph.selected)
    const next = poi ? { x: poi.x, y: poi.y, color: sel ? sel.color : 0 } : hit ? { x: hit.x, y: hit.y, color: hit.color } : null
    cv.classList.toggle('on-curve', !!next)
    if (next || graph.hover || wasPoint) { graph.hover = next; redraw() }
  }))
  const up = guard(e => {
    const [x, y] = local(e)
    pointers.delete(e.pointerId)
    cv.classList.remove('dragging')
    if (!drag) return
    const moved = drag.moved
    drag = null
    if (moved || e.type === 'pointercancel') return
    const point = graph.hitPoint(x, y)
    const pinned = graph.pointSelected
    graph.pointSelected = point && (!pinned || pinned.id !== point.id || pinned.key !== point.key) ? point : null
    syncPointInspectionStatus()
    if (point) {
      closeCurveMenu()
      graph.hover = null
      if (!graph.pointSelected) graph.pointHover = null
      redraw()
      return
    }
    const poi = graph.hitPoi(x, y)
    if (poi) {
      graph.pins.push({ x: poi.x, y: poi.y, label: '(' + fmt(poi.x, 3) + ', ' + fmt(poi.y, 3) + ')', closed: true, rowIds: [graph.selected] })
      graph.pois = graph.pois.filter(q => q !== poi)
      redraw()
      return
    }
    const hit = graph.hit(x, y, 14)
    const row = hit && state.rows.find(r => r.id === hit.curve.id)
    if (row) { graph.hover = null; openCurveMenu(row, x, y) } else closeCurveMenu()
  })
  cv.addEventListener('pointerup', up)
  cv.addEventListener('pointercancel', up)
  cv.addEventListener('pointerleave', () => {
    $('readout').hidden = true
    if (graph.hover || graph.pointHover) {
      graph.hover = null
      graph.pointHover = null
      redraw()
    }
  })
  cv.addEventListener('wheel', guard(e => {
    e.preventDefault()
    const [x, y] = local(e)
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
    graph.zoomAt(x, y, Math.exp(-dy * 0.0015))
    closeCurveMenu()
    resample(true)
  }), { passive: false })
  const zoom = f => guard(() => { closeCurveMenu(); graph.zoomAt(graph.w / 2, graph.h / 2, f); resample(false) })
  $('zoom-in').addEventListener('click', zoom(1.5))
  $('zoom-out').addEventListener('click', zoom(1 / 1.5))
  $('zoom-reset').addEventListener('click', guard(() => { closeCurveMenu(); graph.reset(); resample(false) }))
  $('curve-menu').addEventListener('click', guard(e => { const b = e.target.closest('button'); if (b) runCurveAction(Number(b.dataset.i)) }))
  new ResizeObserver(guard(() => { if (state.view !== 'solve') layoutGraph() })).observe($('plane'))
}

function showAddGraphItem(open, focusIndex = 0) {
  const menu = $('add-item-menu')
  menu.hidden = !open
  $('add-row').setAttribute('aria-expanded', String(open))
  if (open) menu.children[focusIndex]?.focus()
}

function announceGraphItem(row, detail) {
  $('graph-list-status').textContent = graphItemType(row.type).label + ' ' + row.number + ' ' + detail
}

function addGraphItem(type) {
  const row = addRow('', { type })
  state.active = row.id
  showAddGraphItem(false)
  renderRows()
  rowEl(row).querySelector('.row-input, .row-kind').focus()
  announceGraphItem(row, 'added')
}

function wireAddGraphItem() {
  const menu = $('add-item-menu')
  menu.innerHTML = GRAPH_ITEM_TYPES.map(type =>
    '<button type="button" role="menuitem" tabindex="-1" data-type="' + type.id +
    '" aria-keyshortcuts="' + type.key.toUpperCase() + '">' + type.label + '<kbd aria-hidden="true">' +
    type.key.toUpperCase() + '</kbd></button>').join('')
  const trigger = $('add-row')
  trigger.addEventListener('click', guard(() => showAddGraphItem(menu.hidden)))
  trigger.addEventListener('keydown', guard(event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    showAddGraphItem(true, event.key === 'ArrowUp' ? menu.children.length - 1 : 0)
  }))
  menu.addEventListener('keydown', guard(event => {
    if (event.key === 'Tab') {
      showAddGraphItem(false)
      trigger.focus()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      showAddGraphItem(false)
      trigger.focus()
      return
    }
    const options = [...menu.children]
    const index = graphMenuIndex(options.indexOf(event.target), event.key, options.length)
    if (index !== null) {
      event.preventDefault()
      options[index].focus()
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.repeat) return
    const type = graphItemForKey(event.key)
    if (!type) return
    event.preventDefault()
    addGraphItem(type.id)
  }))
  menu.addEventListener('click', guard(event => {
    const option = event.target.closest('[role=menuitem]')
    if (option) addGraphItem(option.dataset.type)
  }))
  const dismissOutside = event => {
    if (!menu.hidden && !$('rail-add').contains(event.target)) showAddGraphItem(false)
  }
  document.addEventListener('pointerdown', dismissOutside)
  document.addEventListener('focusin', dismissOutside)
  document.addEventListener('keydown', guard(event => {
    if (event.defaultPrevented || event.repeat || event.isComposing || state.view !== 'graph') return
    // A hidden rail or active modal must never take focus off the visible control.
    if ($('graph-pane').classList.contains('collapsed') ||
        !$('command-palette').hidden || document.querySelector('dialog[open]')) return
    if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyA') {
      event.preventDefault()
      showAddGraphItem(true)
    }
  }))
}

function setKeyboardMove(id) {
  keyboardMoveId = id
  for (const el of $('rows').children) {
    el.querySelector('.row-reorder').setAttribute('aria-pressed', String(Number(el.dataset.id) === id))
  }
}

function placeGraphItemAt(row, target) {
  const el = rowEl(row)
  const oldParent = row.parentId
  if (!el || !target || !placeGraphItem(state.rows, row.id, target.id, target.where)) return false
  const members = graphFolderMembers(state.rows, row)
  const position = state.rows.indexOf(row)
  const related = [el, ...members.map(rowEl)]
  const following = state.rows[position + related.length]
  let before = following ? rowEl(following) : null
  const list = $('rows')
  const keepKeyboardMode = keyboardMoveId === row.id
  for (let i = related.length - 1; i >= 0; i--) {
    const node = related[i]
    if (node.nextElementSibling !== before) {
      if (list.moveBefore) list.moveBefore(node, before)
      else list.insertBefore(node, before)
    }
    before = node
  }
  refreshFolderRail()
  const folder = graphFolderOf(state.rows, row)
  const focus = el.hidden ? rowEl(folder).querySelector('.folder-collapse') : el.querySelector('.row-reorder')
  focus.focus({ preventScroll: true })
  if (!el.hidden && keepKeyboardMode) setKeyboardMove(row.id)
  else setKeyboardMove(null)
  focus.closest('.row').scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const detail = oldParent !== row.parentId && folder ? 'moved into folder ' + folder.number
    : oldParent !== row.parentId ? 'moved out of its folder'
    : 'moved to position ' + (position + 1) + ' of ' + state.rows.length
  announceGraphItem(row, detail)
  renderLegend()
  resample(false)
  return true
}

function wireKeyboardReorder(rows, rowOf) {
  rows.addEventListener('click', guard(event => {
    const handle = event.target.closest('.row-reorder')
    if (!handle || event.detail !== 0) return
    const row = rowOf(handle)
    if (row) setKeyboardMove(keyboardMoveId === row.id ? null : row.id)
  }))
  rows.addEventListener('keydown', guard(event => {
    const handle = event.target.closest('.row-reorder')
    if (!handle || event.ctrlKey || event.metaKey || event.isComposing) return
    const row = rowOf(handle)
    if (!row) return
    if ((event.key === 'Enter' || event.key === ' ') && !event.altKey) {
      event.preventDefault()
      if (!event.repeat) setKeyboardMove(keyboardMoveId === row.id ? null : row.id)
      return
    }
    if (event.key === 'Escape' && keyboardMoveId === row.id) {
      event.preventDefault()
      event.stopPropagation()
      setKeyboardMove(null)
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key) ||
        (!event.altKey && keyboardMoveId !== row.id)) return
    event.preventDefault()
    placeGraphItemAt(row, graphKeyboardTarget(state.rows, row, event.key))
  }))
  rows.addEventListener('focusout', event => {
    if (event.relatedTarget?.closest('.row-reorder') === event.target) return
    if (keyboardMoveId !== null && event.target.closest('.row-reorder')) setKeyboardMove(null)
  })
}

function wirePointerReorder(rows, rowOf) {
  let drag = null
  let marker = null
  let scrollFrame = 0
  const rail = $('rail')
  const railHeader = rail.querySelector('.rail-head')

  function railDropBounds() {
    const rect = rail.getBoundingClientRect()
    const top = Math.max(rect.top, railHeader.getBoundingClientRect().bottom)
    return { left: rect.left, right: rect.right, top, bottom: rect.bottom }
  }

  function clearMarker() {
    marker?.classList.remove('drop-before', 'drop-after', 'drop-inside')
    marker = null
  }

  function showDrop(event) {
    clearMarker()
    const rect = railDropBounds()
    if (event.clientX < rect.left || event.clientX >= rect.right ||
        event.clientY < rect.top || event.clientY >= rect.bottom) return null
    const regions = [...rows.children].filter(el => !el.hidden).map(el => {
      const { top, bottom } = el.getBoundingClientRect()
      return { id: Number(el.dataset.id), top, bottom }
    })
    const to = graphDropTarget(state.rows, regions, drag.row.id, event.clientY)
    if (!to) return null
    const item = state.rows.find(row => row.id === to.id)
    const folder = drag.row.type === 'folder' ? graphFolderOf(state.rows, item) : null
    const target = folder ?? item
    const edge = to.where === 'after' && target.type === 'folder'
      ? graphFolderMembers(state.rows, target).filter(row => graphRowInRail(state.rows, row)).at(-1) : null
    marker = rowEl(edge ?? target)
    marker?.classList.add('drop-' + to.where)
    return to
  }

  function scrollDuringDrag() {
    scrollFrame = 0
    if (!drag?.active || !drag.point) return
    const { clientX, clientY } = drag.point
    const rect = railDropBounds()
    if (clientX < rect.left || clientX >= rect.right) return
    const step = graphRailScrollStep(rect.top, rect.bottom, clientY)
    if (!step) return
    const before = rail.scrollTop
    rail.scrollTop += step
    showDrop(drag.point)
    if (rail.scrollTop !== before) scrollFrame = requestAnimationFrame(scrollDuringDrag)
  }

  rows.addEventListener('pointerdown', guard(event => {
    const handle = event.target.closest('.row-reorder')
    if (!handle || !event.isPrimary || event.button !== 0 || drag) return
    const row = rowOf(handle)
    if (!row) return
    // Capture first: on a cancelled or stale pointer there is no drag to track.
    try {
      handle.setPointerCapture(event.pointerId)
    } catch (error) {
      if (error.name === 'NotFoundError' || error.name === 'InvalidStateError') return
      throw error
    }
    if (!handle.hasPointerCapture(event.pointerId)) return
    setKeyboardMove(null)
    drag = { row, handle, id: event.pointerId, start: event.clientY, active: false, point: null }
  }))

  rows.addEventListener('pointermove', guard(event => {
    if (!drag || event.pointerId !== drag.id) return
    if (!drag.active && Math.abs(event.clientY - drag.start) < 5) return
    drag.active = true
    rowEl(drag.row)?.classList.add('row-moving')
    drag.point = { clientX: event.clientX, clientY: event.clientY }
    showDrop(drag.point)
    if (!scrollFrame) scrollFrame = requestAnimationFrame(scrollDuringDrag)
  }))

  cancelRailDrag = () => {
    if (!drag) return
    const { row, handle, id } = drag
    drag = null
    cancelAnimationFrame(scrollFrame)
    scrollFrame = 0
    clearMarker()
    rowEl(row)?.classList.remove('row-moving')
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id)
  }

  function finish(event, commit) {
    if (!drag || event.pointerId !== drag.id) return
    const { row, active } = drag
    const to = active && commit ? showDrop(event) : null
    cancelRailDrag()
    if (to !== null) placeGraphItemAt(row, to)
  }

  document.addEventListener('keydown', guard(event => {
    if (event.key !== 'Escape' || !drag) return
    event.preventDefault()
    event.stopPropagation()
    const { handle } = drag
    cancelRailDrag()
    handle.focus({ preventScroll: true })
  }), true)
  window.addEventListener('blur', cancelRailDrag)

  rows.addEventListener('pointerup', guard(event => finish(event, true)))
  rows.addEventListener('pointercancel', guard(event => finish(event, false)))
  rows.addEventListener('lostpointercapture', guard(event => finish(event, false)))
}

function wireRail() {
  const rows = $('rows')
  const rowOf = el => { const r = el.closest('.row'); return r && state.rows.find(x => x.id === Number(r.dataset.id)) }
  wireKeyboardReorder(rows, rowOf)
  wirePointerReorder(rows, rowOf)
  rows.addEventListener('input', guard(e => {
    const r = rowOf(e.target)
    if (r?.type === 'table' && e.target.matches('[data-point-cell]')) {
      const axis = e.target.dataset.pointCell
      const cell = r.pointTable[Number(e.target.dataset.pointIndex)]
      if (cell && (axis === 'x' || axis === 'y')) {
        cell[axis] = e.target.value.slice(0, MAX_TABLE_COORDINATE)
        e.target.setAttribute('aria-invalid', String(isInvalidTableCoordinate(cell[axis])))
        resample(false)
      }
      return
    }
    if (r && e.target.matches('[data-point-label]')) {
      if (updatePointLabel(r.pointLabel, e.target.dataset.pointLabel, e.target.value)) resample(false)
      return
    }
    if (r?.type === 'note' && e.target.matches('.note-input')) {
      r.source = e.target.value.slice(0, GRAPH_NOTE_LIMIT)
      rowEl(r).querySelector('.row-item-preview').innerHTML = notePreview(r.source)
      return
    }
    if (r?.type === 'folder' && e.target.matches('.folder-title')) {
      r.title = e.target.value.slice(0, 80)
      return
    }
    if (!r || !isGraphExpression(r) || !e.target.matches('.row-input')) return
    r.source = e.target.value
    if (graph.pointSelected?.id === r.id) graph.pointSelected = null
    if (graph.pointHover?.id === r.id) graph.pointHover = null
    r.label = ''
    r.dashed = false
    if (r.pinned) { r.pinned = false; clearPins() }
    closeCurveMenu()
    renderSub(r)
    renderLegend()
    resample(true)
  }))
  rows.addEventListener('focusin', e => {
    const r = rowOf(e.target)
    if (!r) return
    state.active = r.id
    for (const el of rows.children) el.classList.toggle('active', Number(el.dataset.id) === r.id)
  })
  rows.addEventListener('click', guard(e => {
    const b = e.target.closest('button')
    const r = b && rowOf(b)
    if (!r) return
    if (r.type === 'table' && (b.classList.contains('point-table-add') || b.classList.contains('point-table-delete'))) {
      let index = Number(b.dataset.pointIndex)
      if (b.classList.contains('point-table-add')) {
        if (r.pointTable.length >= MAX_POINT_LIST) return
        index = r.pointTable.length
        r.pointTable.push({ x: '', y: '' })
      } else {
        if (!Number.isSafeInteger(index) || !r.pointTable[index]) return
        r.pointTable.splice(index, 1)
        if (!r.pointTable.length) r.pointTable.push({ x: '', y: '' })
        if (graph.pointSelected?.id === r.id) graph.pointSelected = null
        if (graph.pointHover?.id === r.id) graph.pointHover = null
        index = Math.min(index, r.pointTable.length - 1)
      }
      renderRows()
      rowEl(r).querySelector('[data-point-index="' + index + '"][data-point-cell="x"]').focus()
      resample(false)
      return
    }
    if (b.classList.contains('folder-collapse') && r.type === 'folder') {
      cancelRailDrag()
      setKeyboardMove(null)
      r.collapsed = !r.collapsed
      refreshFolderRail()
      announceGraphItem(r, r.collapsed ? 'collapsed' : 'expanded')
      return
    }
    if (b.classList.contains('swatch')) {
      b.setAttribute('aria-pressed', String(toggleGraphRow(r)))
      b.setAttribute('aria-label', visibilityLabel(r))
      b.title = visibilityLabel(r)
      announceGraphItem(r, r.visible ? 'shown' : 'hidden')
      refreshFolderRail()
      if (!isGraphExpression(r) && r.type !== 'folder' && r.type !== 'table') return
      renderLegend()
    } else if (b.classList.contains('del')) {
      const removedEl = rowEl(r)
      // In-place removal does not run renderRows' validator cleanup.
      mathEditorFor(removedEl?.querySelector('.row-input'))?.disableSyntaxValidation()
      cancelRailDrag()
      setKeyboardMove(null)
      const removedAt = removeGraphItem(state.rows, r.id)
      if (r.pinned) clearPins()
      else graph.pins = graph.pins.filter(pin => !pin.rowIds?.includes(r.id))
      if (!state.rows.length) {
        const next = addRow('')
        state.active = next.id
        renderRows()
        rowEl(next).querySelector('.row-input').focus()
      } else {
        removedEl.remove()
        const next = state.rows.slice(removedAt).find(row => graphRowInRail(state.rows, row))
          ?? state.rows.findLast(row => graphRowInRail(state.rows, row))
        state.active = next.id
        refreshFolderRail()
        rowEl(next).querySelector('.row-input, .row-kind').focus()
        renderLegend()
        for (const row of state.rows) renderSub(row)
      }
      closeCurveMenu()
      announceGraphItem(r, 'deleted')
    } else if (b.classList.contains('offer')) {
      state.sliders[b.dataset.param] = 1
      renderSliders()
      for (const x of state.rows) renderSub(x)
    }
    resample(false)
  }))
  wireAddGraphItem()
  const sl = $('sliders')
  sl.addEventListener('input', guard(e => {
    const name = e.target.closest('.slider').dataset.param
    if (e.target.type === 'range') setParam(name, Number(e.target.value), e.target)
  }))
  sl.addEventListener('change', guard(e => {
    if (!e.target.classList.contains('slider-value')) return
    const name = e.target.closest('.slider').dataset.param
    const v = Number(e.target.value)
    if (Number.isFinite(v)) { setParam(name, v); e.target.value = fmt(v, 2) }
  }))
  sl.addEventListener('click', guard(e => {
    const b = e.target.closest('button')
    if (!b) return
    const name = b.closest('.slider').dataset.param
    if (b.classList.contains('play')) togglePlay(name, b)
    if (b.classList.contains('drop')) {
      delete state.sliders[name]
      renderSliders()
      for (const x of state.rows) renderSub(x)
      resample(false)
    }
  }))
  const collapse = on => guard(() => { if (on) { showAddGraphItem(false); cancelRailDrag(); setKeyboardMove(null) } $('graph-pane').classList.toggle('collapsed', on); $('rail-open').hidden = !on; layoutGraph() })
  $('rail-toggle').addEventListener('click', collapse(true))
  $('rail-open').addEventListener('click', collapse(false))
}

function applyPreset(p) {
  if (p.rows) {
    state.rows = []
    state.nextNumber = 1
    state.sliders = { ...(p.sliders || {}) }
    for (const s of p.rows) addRow(s)
    clearPins()
    renderRows()
    setView(p.view)
    graph.reset()
    resample(false)
    return
  }
  setView(p.view)
  $('solve-input').value = p.solve
  state.action = 0
  renderActions()
  updateHint()
  solveSafely()
}

function wireShell() {
  for (const t of document.querySelectorAll('.tab')) t.addEventListener('click', guard(() => setView(t.dataset.view)))
  $('theme-btn').addEventListener('click', guard(() => setTheme(state.theme === 'dark' ? 'light' : 'dark')))
  $('solve-form').addEventListener('submit', guard(e => { e.preventDefault(); solveSafely() }))
  $('solve-input').addEventListener('input', guard(() => {
    const text = $('solve-input').value.trim()
    if (pendingSolve && pendingSolve.text !== text) cancelPendingSolve()
    if (failedPackInput !== null && failedPackInput !== text) {
      nextSolveOutput()
      $('solve-output').innerHTML = emptyHtml()
    }
    updateHint()
  }))
  $('solve-input').addEventListener('keydown', guard(e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); solveSafely() }
  }))
  $('clear-btn').addEventListener('click', guard(() => {
    keyboardActions?.cancel()
    nextSolveOutput()
    $('solve-input').value = ''
    state.solved = null
    $('solve-output').innerHTML = emptyHtml()
    updateHint()
    $('solve-input').focus()
  }))
  $('action-chips').addEventListener('click', guard(e => {
    const b = e.target.closest('button')
    if (!b) return
    state.action = Number(b.dataset.i)
    state.operation = null
    renderActions()
    if (state.solved || pendingSolve?.seq === solveSeq) solveSafely()
  }))

  $('see-all-btn').addEventListener('click', guard(() => showSeeAll($('see-all-menu').hidden)))
  $('see-all-menu').addEventListener('click', guard(e => {
    const b = e.target.closest('button[data-op]')
    if (b) chooseOperation(b.dataset.op)
  }))
  // QT-147: arrow keys move through the See All operations, Enter picks one.
  $('see-all-menu').addEventListener('keydown', guard(e => {
    if (e.isComposing || !['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return
    const items = [...$('see-all-menu').querySelectorAll('button[data-op]')]
    if (!items.length) return
    const at = items.indexOf(document.activeElement)
    let next = at
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = at < 0 ? 0 : Math.min(items.length - 1, at + 1)
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = at <= 0 ? -1 : at - 1
    if (e.key === 'Home') next = 0
    if (e.key === 'End') next = items.length - 1
    e.preventDefault()
    if (next < 0) $('see-all-search').focus()
    else { items[next].focus(); items[next].scrollIntoView({ block: 'nearest' }) }
  }))
  $('see-all-menu').addEventListener('input', guard(e => {
    if (e.target.id !== 'see-all-search') return
    seeAllQuery = e.target.value
    renderSeeAll()
    const box = $('see-all-search')
    box.focus()
    box.setSelectionRange(box.value.length, box.value.length)
  }))
  document.addEventListener('click', guard(e => {
    if (!$('see-all-menu').hidden && !e.target.closest('.see-all-wrap')) showSeeAll(false)
  }))

  $('palette-search').addEventListener('input', guard(e => { paletteQuery = e.target.value; renderPalette() }))
  $('palette-search').addEventListener('keydown', guard(e => {
    if (e.isComposing) return
    const items = [...$('palette-results').querySelectorAll('button[data-op], button[data-command]')]
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return
      e.preventDefault()
      const at = items.findIndex(b => b.closest('[aria-selected="true"]'))
      const next = e.key === 'ArrowDown' ? Math.min(items.length - 1, at + 1) : Math.max(0, at - 1)
      for (const b of items) b.closest('[role="option"]').setAttribute('aria-selected', String(b === items[next]))
      items[next].scrollIntoView({ block: 'nearest' })
      return
    }
    if (e.key !== 'Enter') return
    e.preventDefault()
    const picked = $('palette-results').querySelector('[aria-selected="true"] button') || items[0]
    if (picked) activatePaletteItem(picked)
  }))
  $('palette-results').addEventListener('click', guard(e => {
    const b = e.target.closest('button[data-op], button[data-command]')
    if (b) activatePaletteItem(b)
  }))
  $('command-palette').addEventListener('click', guard(e => { if (e.target.id === 'command-palette') showPalette(false) }))
  $('example-chips').innerHTML = EXAMPLES.map((ex, i) => '<button type="button" class="chip" data-i="' + i + '">' + esc(ex.text) + '</button>').join('')
  $('example-chips').addEventListener('click', guard(e => { const b = e.target.closest('button'); if (b) useExample(EXAMPLES[Number(b.dataset.i)]) }))
  $('solve-output').addEventListener('click', guard(e => {
    const b = e.target.closest('[data-act]')
    if (!b) return
    if (b.dataset.act === 'graph') graphThis()
    if (b.dataset.act === 'retry-pack') { if (keyboardRetry) keyboardRetry(); else solveSafely() }
    if (b.dataset.act === 'copy' && state.solved) {
      const done = () => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy' }, 1200) }
      if (navigator.clipboard) navigator.clipboard.writeText(tidy(state.solved.r.text)).then(done, () => {})
    }
  }))
  const menu = $('examples-menu'), mbtn = $('examples-btn')
  menu.innerHTML = PRESETS.map((p, i) => '<button type="button" role="menuitem" data-i="' + i + '">' + esc(p.name) + '<small>' + esc(p.solve || p.rows.join(', ')) + '</small></button>').join('')
  const showMenu = on => { menu.hidden = !on; mbtn.setAttribute('aria-expanded', String(on)) }
  mbtn.addEventListener('click', () => showMenu(menu.hidden))
  menu.addEventListener('click', guard(e => { const b = e.target.closest('button'); if (b) { showMenu(false); applyPreset(PRESETS[Number(b.dataset.i)]) } }))
  document.addEventListener('pointerdown', e => { if (!menu.hidden && !e.target.closest('.menu-wrap')) showMenu(false) })
  const panel = $('settings'), sbtn = $('settings-btn')
  const showSettings = on => { panel.hidden = !on; sbtn.setAttribute('aria-expanded', String(on)) }
  sbtn.addEventListener('click', () => showSettings(panel.hidden))
  $('settings-close').addEventListener('click', () => showSettings(false))
  $('opt-grid').addEventListener('change', e => { graph.showGrid = e.target.checked; redraw() })
  $('opt-polar').addEventListener('change', e => { graph.polarGrid = e.target.checked; redraw() })
  $('opt-trace').addEventListener('change', e => { state.trace = e.target.checked; graph.hover = null; redraw() })
  document.addEventListener('keydown', guard(e => {
    if (e.key === 'Escape') {
      showMenu(false); showSettings(false); closeCurveMenu(); showSeeAll(false); showPalette(false)
      graph.pointSelected = null
      graph.pointHover = null
      syncPointInspectionStatus()
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') { e.preventDefault(); showPalette($('command-palette').hidden); return }
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      const n = /^(?:Digit|Numpad)([123])$/.exec(e.code)
      if (n) { e.preventDefault(); setView(['solve', 'graph', 'split'][Number(n[1]) - 1]) }
    }
    if (e.ctrlKey && e.shiftKey && e.code === 'KeyP') { e.preventDefault(); toggleHud() }
  }))
}

/* Frame timing HUD */
const frames = []
let hudOn = false
function toggleHud(force) {
  hudOn = force ?? !hudOn
  $('perf-hud').hidden = !hudOn
  if (!hudOn) return
  let last = 0
  const loop = t => {
    if (!hudOn) return
    if (last) { frames.push(t - last); if (frames.length > 120) frames.shift() }
    last = t
    const s = frames.slice().sort((a, b) => a - b)
    const at = q => s.length ? s[Math.max(0, Math.ceil(q * s.length) - 1)] : 0
    $('perf-hud').textContent = 'frame p50 ' + at(0.5).toFixed(2) + ' ms  p95 ' + at(0.95).toFixed(2) + ' ms\ncurves ' + graph.curves.length
    requestAnimationFrame(loop)
  }
  $('perf-hud').textContent = 'frame p50 0.00 ms  p95 0.00 ms'
  requestAnimationFrame(loop)
}

/* Angle mode */
const TRIG = /(?:^|[^A-Za-z_])(?:a|arc)?(?:sin|cos|tan|csc|sec|cot)(?:2)?(?![A-Za-z_])/
const UNSUPPORTED_DEGREES = 'Symbolic trigonometry and calculus with trigonometric functions are not supported in degrees. Switch to radians, where d/dx sin(x) = cos(x).'

function angleModeLabel(mode) {
  $('graph-angle-mode').hidden = mode !== 'deg'
  root.dataset.angleMode = mode
}

function wireAngleMode() {
  engine.setAngleMode(savedAngleMode(window))
  angleModeLabel(engine.angleMode)
  document.addEventListener('quotient-angle-mode', guard(event => {
    const mode = event.detail === 'deg' ? 'deg' : 'rad'
    if (mode === engine.angleMode) return
    const previous = state.solved
    const displayed = $('solve-output').querySelector('.result, .error-card, .pack-loading')
    const keyboardResult = !!$('solve-output').querySelector('[data-keyboard-result]')
    engine.setAngleMode(mode)
    angleModeLabel(mode)
    nextSolveOutput()
    for (const r of state.rows) { r.cache = null; r.key = '' }
    // Remove overlays derived in the previous mode before computing new ones.
    clearPins()
    graph.hover = null
    graph.curves = []
    closeCurveMenu()
    $('toast').hidden = true
    for (const r of state.rows) renderSub(r)
    resample(false)
    redraw()
    updateHint()
    if (!previous && !displayed) return
    state.solved = null
    if (previous?.replayPack && !keyboardResult) {
      solveSafely(previous)
      return
    }
    if (previous && !keyboardResult) {
      engine.bind(bindings())
      if (engine.angleMode === 'deg' || previous.action !== undefined || previous.curve) {
        if (previous.curve) {
          const row = state.rows.find(r => r.id === previous.curve.id)
          const source = row ? row.source : previous.text
          const res = engine.action(source, previous.curve.index, graph.bounds())
          const r = res.ok
            ? { ok: true, text: tidy(res.answer), op: res.action, verified: false, meta: (mode === 'deg' ? 'Degrees' : 'Radians'), plottable: false, steps: res.steps }
            : { ok: false, error: res.error }
          state.solved = { text: previous.text, r, angleMode: mode, curve: previous.curve }
        } else {
          const action = previous.action ?? state.action
          const r = engine.solve(previous.text, action)
          state.solved = { text: previous.text, r, action, angleMode: mode }
        }
        $('solve-output').innerHTML = resultHtml(state.solved.text, state.solved.r)
        return
      }
    }
    // A previous pinned action or an unfinished request cannot be reused.
    $('solve-output').innerHTML = emptyHtml()
  }))
}

async function boot() {
  engine = await loadEngine()
  for (const id of packsFromQuery(location.search)) packs.setAvailable(id, true)
  globalThis.__quotientPacks = packs
  const core = await packs.load('core')
  checkSyntax = createCoreSyntaxCheck(core.status === 'ready' ? core.instance : null)
  checkGraphSyntax = createGraphSyntaxCheck(checkSyntax, source => engine.analyze(source))
  attachMathEditor($('solve-input')).enableSyntaxValidation({ check: checkSyntax, report: renderSolveSyntax, descriptionId: 'solve-hint' })
  wireAngleMode()
  mountMathKeyboard($('solve-keyboard'))
  mountMathKeyboard($('graph-keyboard'))
  mountActionBars()
  wireShell()
  wireRail()
  wireGraph()
  renderActions()
  updateHint()
  $('solve-output').innerHTML = emptyHtml()
  addRow('y = sin(x)')
  addRow('y = x^2/4 - 2')
  renderRows()
  const q = new URLSearchParams(location.search)
  if (q.get('theme') === 'light') setTheme('light')
  if (['graph', 'split'].includes(q.get('view'))) setView(q.get('view'))
  if (q.get('perf') === '1') toggleHud(true)
  $('loading').hidden = true
  root.dataset.ready = 'true'
}

boot().catch(fail)
