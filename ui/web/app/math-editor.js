// QT-134: WYSIWYG structured math editor for the Solve input and the Graph
// expression rail.
//
// Each native <input> stays in the DOM as the text and accessibility layer,
// so input.value, labels, focus, typing, and Enter keep working exactly as
// before. The input's glyphs are made transparent and a typeset view of the
// structured document (math-typing.js + math-render.js) is drawn over it.

import { gapAtPoint, renderMath } from './math-render.js'
import { cloneDocument, getSlot, GREEK_KEY_TOKEN, hasMatrixCellSeparator, isEmptyRow, pathKey, slotNames } from './math-doc.js'
import {
  EditorHistory, backspaceExpression, deleteExpressionSelection, deleteForward, insertExpressionDelimiter, insertNotation, insertTypedExpression,
  hasSelection, matrixCellAt, moveArrow, moveMatrixCellByTab, movePlaceholder, pasteMatrixCells, placeholderPositions, replaceExpression, resizeMatrix, restoreKeyboardCallPairs, selectAll, selectedExpression, selectionEnvelope, setSelection, toggleIntegralBounds,
} from './math-edit.js'
import { emptySlots, expressionClipboard, MATH_CLIPBOARD_LIMIT, MATH_CLIPBOARD_TYPE, toEditorSource, rememberDegrees } from './math-serialize.js'
import { insertNode, insertTemplate } from './math-edit.js'
import { insertScientificKey, insertSizedMatrix, insertTemplateByName } from './math-templates.js'
import { documentFromInputSelection, documentFromMathClipboard, documentFromTyping, matrixClipboardRows, matrixSourceKeepsShape, offsetForPosition, sourceRange } from './math-typing.js'

// A same-source selection refresh rebuilds spans, not user input. Carry
// over keyboard-glyph provenance only at an unchanged matching token path.
function restoreGreekKeyTokens(previous, current) {
  if (!previous || !current || previous.type !== current.type) return false
  if (previous.type === 'token') {
    if (!previous[GREEK_KEY_TOKEN] || previous.kind !== current.kind || previous.value !== current.value) return false
    current[GREEK_KEY_TOKEN] = true
    return true
  }
  let restored = false
  if (previous.type === 'row') {
    if (previous.children.length !== current.children.length) return false
    previous.children.forEach((node, i) => {
      restored = restoreGreekKeyTokens(node, current.children[i]) || restored
    })
  } else {
    for (const slot of slotNames(previous)) {
      restored = restoreGreekKeyTokens(getSlot(previous, slot), getSlot(current, slot)) || restored
    }
  }
  return restored
}

// The source serializer may spell an implicit product as '*'. The native
// parser then sees an extra operator. Match the original model first, and
// remove only extra separators in the scratch parse; explicit operators
// remain matched one-to-one. No mutation occurs on a mismatched tree.
function reconcileGreekKeySource(previous, current) {
  const glyphs = []
  const separators = []
  const isProduct = node => node?.type === 'token' && node.kind === 'operator' && node.value === '*'

  function match(before, after) {
    if (!before || !after || before.type !== after.type) return false
    if (before.type === 'token') {
      if (before.kind !== after.kind || before.value !== after.value) return false
      if (before[GREEK_KEY_TOKEN]) glyphs.push(after)
      return true
    }
    if (before.type === 'row') {
      let index = 0
      for (const node of before.children) {
        if (!isProduct(node) && isProduct(after.children[index])) {
          separators.push([after.children, index++])
        }
        if (!match(node, after.children[index++])) return false
      }
      return index === after.children.length
    }
    if (before.op !== after.op || before.kind !== after.kind) return false
    const slots = slotNames(before)
    const freshSlots = slotNames(after)
    return slots.length === freshSlots.length && slots.every((slot, index) =>
      slot === freshSlots[index] && match(getSlot(before, slot), getSlot(after, slot)))
  }

  if (!match(previous, current) || !glyphs.length) return false
  for (const [children, index] of separators.reverse()) children.splice(index, 1)
  for (const node of glyphs) node[GREEK_KEY_TOKEN] = true
  return true
}

const selectionStyles = new WeakSet()
function installSelectionStyle(owner) {
  if (selectionStyles.has(owner)) return
  const style = owner.createElement('style')
  style.textContent = '.mq-host.mq-struct-selected > input.mq-source::selection { background: transparent; }'
  owner.head.appendChild(style)
  selectionStyles.add(owner)
}

export class MathEditor {
  constructor(input, options = {}) {
    this.input = input
    const owner = input.ownerDocument
    this.nativeValue = Object.getOwnPropertyDescriptor(owner.defaultView.HTMLInputElement.prototype, 'value')
    installSelectionStyle(owner)
    this.compact = !!options.compact
    this.host = owner.createElement('span')
    this.host.className = 'mq-host' + (this.compact ? ' mq-host-compact' : '')
    input.parentNode.insertBefore(this.host, input)
    this.host.appendChild(input)
    this.view = owner.createElement('span')
    this.view.className = 'mq-view'
    this.view.setAttribute('aria-hidden', 'true')
    this.host.appendChild(this.view)
    input.classList.add('mq-source')
    input.dataset.mathEditor = 'true'
    this.doc = null
    this.docValue = null
    this.structuredCaret = false
    this.modelOwned = false
    this.mirroredSelection = null
    this.writingNativeSelection = false
    this.history = new EditorHistory()
    this.pendingNativeEdit = null
    this.watchValue()
    input.addEventListener('keydown', event => this.handleNavigation(event))
    input.addEventListener('beforeinput', event => this.handleEdit(event))
    input.addEventListener('copy', event => this.copyExpression(event))
    input.addEventListener('cut', event => this.copyExpression(event, true))
    input.addEventListener('paste', event => this.pasteExpression(event))
    input.addEventListener('input', () => {
      const pending = this.pendingNativeEdit
      this.pendingNativeEdit = null
      if (pending && pending.value !== this.value) this.history.record(pending)
      else if (pending?.replacesWholeValue) {
        // User-authored replacement is not a selection refresh, even when
        // its bytes match the previous keyboard-generated source exactly.
        this.structuredCaret = false
        this.modelOwned = false
        this.mirroredSelection = null
      }
    })
    input.addEventListener('pointerdown', event => this.beginPointer(event))
    input.addEventListener('pointermove', event => this.movePointer(event))
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      input.addEventListener(name, event => {
        if (this.pointer?.id === event.pointerId) this.pointer = null
      })
    }
    const sync = () => this.sync()
    for (const name of ['input', 'keyup', 'keydown', 'click', 'select', 'focus', 'blur', 'scroll']) {
      input.addEventListener(name, sync)
    }
    owner.addEventListener('selectionchange', () => {
      if (owner.activeElement === input) this.sync()
    })
    this.sync()
  }

  enableSyntaxValidation({ check, report, descriptionId }) {
    this.disableSyntaxValidation()
    this.syntaxDescription = null
    const ids = (this.input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)
    if (descriptionId && !ids.includes(descriptionId)) {
      this.syntaxDescription = descriptionId
      this.input.setAttribute('aria-describedby', [...ids, descriptionId].join(' '))
    }
    const queue = createSyntaxQueue(check, result => {
      if (this.syntaxQueue !== queue || !this.input.isConnected || this.value !== result.source) return
      this.syntaxResult = result.kind === 'valid' ? { ...result, intent: detectSyntaxIntent(this.doc, result) } : result
      this.paintSyntaxFeedback()
      report?.(this.syntaxResult)
    })
    this.syntaxQueue = queue
    this.onSyntaxInput = event => {
      if (!event.isComposing) this.refreshSyntaxValidation()
    }
    this.onSyntaxStart = () => {
      this.syntaxComposing = true
      queue.reset()
      this.syntaxResult = { source: this.value, kind: 'pending' }
      this.paintSyntaxFeedback()
      report?.(this.syntaxResult)
    }
    this.onSyntaxEnd = () => {
      this.syntaxComposing = false
      this.refreshSyntaxValidation()
    }
    this.input.addEventListener('input', this.onSyntaxInput)
    this.input.addEventListener('compositionstart', this.onSyntaxStart)
    this.input.addEventListener('compositionend', this.onSyntaxEnd)
    this.refreshSyntaxValidation()
  }

  disableSyntaxValidation() {
    if (!this.syntaxQueue) return
    this.input.removeEventListener('input', this.onSyntaxInput)
    this.input.removeEventListener('compositionstart', this.onSyntaxStart)
    this.input.removeEventListener('compositionend', this.onSyntaxEnd)
    this.syntaxComposing = false
    this.syntaxQueue.reset()
    this.syntaxQueue = null
    this.syntaxResult = null
    this.input.removeAttribute('aria-invalid')
    if (this.syntaxDescription) {
      const ids = (this.input.getAttribute('aria-describedby') || '').split(/\s+/)
        .filter(id => id && id !== this.syntaxDescription)
      if (ids.length) this.input.setAttribute('aria-describedby', ids.join(' '))
      else this.input.removeAttribute('aria-describedby')
      this.syntaxDescription = null
    }
  }

  refreshSyntaxValidation() {
    if (this.syntaxQueue && !this.syntaxComposing) this.syntaxQueue.update(this.value, localSyntaxState(this.value, this.doc))
  }

  paintSyntaxFeedback() {
    if (!this.syntaxQueue) return
    // Updating a diagnostic does not rebuild the math DOM or disturb the
    // caret, selection, pointer capture, or scroll position of the editor.
    for (const mark of this.view.querySelectorAll('.mq-syntax-error, .mq-syntax-opening')) {
      mark.classList.remove('mq-syntax-error', 'mq-syntax-opening')
    }
    const syntax = this.syntaxResult
    const text = this.value
    const invalid = syntax?.kind === 'invalid' && syntax.source === text
    if (invalid) {
      this.input.setAttribute('aria-invalid', 'true')
      const targets = syntaxTargets(text, this.doc, syntax.range, syntax.parserKind)
      if (targets.size) paintSyntaxTargets(this.view, targets)
    } else this.input.removeAttribute('aria-invalid')
  }

  // Programmatic writes to input.value do not fire input events, so wrap the
  // setter and redraw after each write.
  watchValue() {
    const editor = this
    Object.defineProperty(this.input, 'value', {
      configurable: true,
      get() { return editor.nativeValue.get.call(this) },
      set(v) {
        const changed = String(v) !== editor.value
        editor.nativeValue.set.call(this, v)
        if (changed) {
          editor.history.reset()
          editor.pendingNativeEdit = null
          editor.structuredCaret = false
          editor.modelOwned = false
        }
        editor.sync()
        if (changed) editor.refreshSyntaxValidation()
      },
    })
  }

  get value() {
    return this.nativeValue.get.call(this.input)
  }

  // Only handle the clipboard data explicitly delivered with the user's
  // copy/cut/paste event. Never ask for browser clipboard permissions.
  copyExpression(event, cut = false) {
    const transfer = event.clipboardData
    if (!transfer || event.defaultPrevented) return
    this.sync()
    const data = expressionClipboard(selectedExpression(this.doc))
    if (!data) return
    try { transfer.setData('text/plain', data.plain) } catch { return }
    try { transfer.setData('text/latex', data.latex) } catch {}
    if (data.structure) {
      try { transfer.setData(MATH_CLIPBOARD_TYPE, data.structure) } catch {}
    }
    event.preventDefault()
    if (cut) this.applyEdit(deleteExpressionSelection)
  }

  pasteExpression(event) {
    const transfer = event.clipboardData
    if (!transfer || event.defaultPrevented) return
    const plain = transfer.getData('text/plain')
    const latex = transfer.getData('text/latex') || transfer.getData('text/x-latex')
    const structure = transfer.getData(MATH_CLIPBOARD_TYPE)
    this.sync()
    let pasted = documentFromMathClipboard({ latex, structure })
    if (!pasted && matrixCellAt(this.doc)) {
      const cells = matrixClipboardRows(plain)
      if (cells !== undefined) {
        event.preventDefault()
        if (cells) this.applyEdit(doc => pasteMatrixCells(doc, cells) && matrixSourceKeepsShape(doc))
        return
      }
    }
    pasted ??= documentFromMathClipboard({ plain })
    if (!pasted) {
      if (plain.length > MATH_CLIPBOARD_LIMIT) event.preventDefault()
      return
    }
    event.preventDefault()
    this.applyEdit(doc => {
      const position = selectionEnvelope(doc) ?? doc.caret
      const cell = matrixCellAt(doc, position)
      if (cell && position.path.length === cell.depth + 1 && hasMatrixCellSeparator(pasted.root)) return false
      return replaceExpression(doc, pasted.root) && (!cell || matrixSourceKeepsShape(doc))
    })
  }

  beginPointer(event) {
    if (event.button !== 0 || event.pointerType === 'touch' || event.ctrlKey || event.metaKey) return
    this.input.focus()
    this.sync()
    const focus = gapAtPoint(this.view, event.clientX, event.clientY)
    const anchor = event.shiftKey ? this.doc.anchor || this.doc.caret : focus
    setSelection(this.doc, anchor, focus)
    this.pointer = { id: event.pointerId, anchor }
    this.input.setPointerCapture?.(event.pointerId)
    event.preventDefault()
    this.structuredCaret = true
    this.mirrorCaret()
    this.sync()
  }

  movePointer(event) {
    if (this.pointer?.id !== event.pointerId) return
    const focus = gapAtPoint(this.view, event.clientX, event.clientY)
    setSelection(this.doc, this.pointer.anchor, focus)
    this.mirrorCaret()
    this.sync()
  }

  wholeSelection() {
    const range = selectionEnvelope(this.doc)
    return !!range && range.path.length === 0 && range.from === 0 && range.to === this.doc.root.children.length
  }

  // A pinned key is one normal editor edit: one history entry, one source
  // notification and the same visible caret as ordinary keyboard typing.
  insertKeyboardTemplate(name) {
    this.input.focus({ preventScroll: true })
    this.sync()
    this.applyEdit(doc => insertTemplateByName(doc, name, { insertNode, insertTemplate }))
  }

  toggleKeyboardIntegralBounds() {
    this.input.focus({ preventScroll: true })
    this.sync()
    this.applyEdit(toggleIntegralBounds)
  }

  insertKeyboardMatrix(rows, cols) {
    this.input.focus({ preventScroll: true })
    this.sync()
    this.applyEdit(doc => insertSizedMatrix(doc, rows, cols))
  }

  resizeKeyboardMatrix(axis, delta) {
    this.input.focus({ preventScroll: true })
    this.sync()
    this.applyEdit(doc => resizeMatrix(doc, axis, delta))
  }

  // QT-147: insert an operation template such as factor([]) and put the
  // caret in its first empty slot.
  insertOperationTemplate(source) {
    this.input.focus({ preventScroll: true })
    this.sync()
    this.applyEdit(doc => {
      const parsed = documentFromTyping(source)
      if (isEmptyRow(parsed.root)) return false
      const start = doc.root.children.length
      const atEnd = doc.caret.path.length === 0 && doc.caret.offset === start && !hasSelection(doc)
      if (!replaceExpression(doc, parsed.root)) return false
      const index = atEnd ? start : doc.caret.offset - parsed.root.children.length
      const last = index + parsed.root.children.length
      const slot = placeholderPositions(doc).find(p => p.path.length && p.path[0].index >= index && p.path[0].index < last)
      if (slot) doc.caret = { path: slot.path, offset: 0 }
      return true
    })
  }

  pressScientificKey(key) {
    this.input.focus({ preventScroll: true })
    this.sync()
    this.applyEdit(doc => insertScientificKey(doc, key))
  }

  applyEdit(change) {
    const before = this.doc
    const next = cloneDocument(before)
    if (change(next) === false) return
    const changed = JSON.stringify(next.root) !== JSON.stringify(before.root)
    this.doc = next
    this.structuredCaret = true
    if (changed) {
      this.history.record({ value: this.value, doc: before })
      this.pendingNativeEdit = null
      this.modelOwned = true
      this.docValue = toEditorSource(next)
      this.nativeValue.set.call(this.input, this.docValue)
      rememberDegrees(next, this.docValue)
    }
    this.mirrorCaret()
    this.sync()
    if (changed) this.input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  handleEdit(event) {
    if (!event.cancelable || event.defaultPrevented || event.isComposing) return
    this.sync()
    this.pendingNativeEdit = null
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault()
      this.restoreEdit(event.inputType === 'historyRedo')
      return
    }
    const text = event.data
    const selection = selectionEnvelope(this.doc)
    const structured = this.structuredCaret && (this.modelOwned || this.doc.caret.path.length > 0 || selection)
    let edit
    if (event.inputType === 'insertText' && typeof text === 'string') {
      if (['/', '^', '_'].includes(text)) edit = doc => insertNotation(doc, text)
      // Brace characters use native input so the source keeps them and the
      // reparsed view can distinguish literal braces from grouping braces.
      else if (structured && !this.wholeSelection() && text !== '{' && text !== '}') {
        const inserted = documentFromTyping(text).root
        if (!isEmptyRow(inserted)) edit = doc => insertExpressionDelimiter(doc, text) ||
          insertTypedExpression(doc, inserted, [...text].length === 1)
      }
    } else if (event.inputType === 'deleteContentBackward' && (structured || this.doc.caret.path.length > 0)) {
      edit = backspaceExpression
    } else if (event.inputType === 'deleteContentForward' && structured) {
      edit = doc => deleteExpressionSelection(doc) || deleteForward(doc)
    }
    if (!edit) {
      this.pendingNativeEdit = {
        value: this.value,
        doc: cloneDocument(this.doc),
        replacesWholeValue: typeof text === 'string' && event.inputType.startsWith('insert') && this.wholeSelection(),
      }
      return
    }
    event.preventDefault()
    this.applyEdit(edit)
  }

  restoreEdit(redo) {
    this.sync()
    const state = this.history[redo ? 'redo' : 'undo']({ value: this.value, doc: this.doc })
    if (!state) return
    this.pendingNativeEdit = null
    this.doc = state.doc
    this.docValue = state.value
    this.structuredCaret = true
    this.modelOwned = true
    this.nativeValue.set.call(this.input, state.value)
    this.mirrorCaret()
    this.sync()
    this.input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  handleNavigation(event) {
    if (event.isComposing || event.defaultPrevented || event.altKey) return
    this.sync()
    const key = event.key.toLowerCase()
    if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
      event.preventDefault()
      this.restoreEdit(key === 'y' || event.shiftKey)
      return
    }
    let handled
    if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey) {
      const direction = event.shiftKey ? -1 : 1
      handled = moveMatrixCellByTab(this.doc, direction) ?? movePlaceholder(this.doc, direction)
    } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'a') {
      selectAll(this.doc)
      handled = true
    } else if (!event.ctrlKey && !event.metaKey) {
      handled = moveArrow(this.doc, event.key, event.shiftKey)
    }
    if (!handled) return
    event.preventDefault()
    this.structuredCaret = true
    this.mirrorCaret()
    this.sync()
  }

  nativeSelection() {
    const length = this.value.length
    const start = this.input.selectionStart ?? length
    const end = this.input.selectionEnd ?? start
    return { start, end, direction: this.input.selectionDirection || 'none' }
  }

  mirrorCaret() {
    const length = this.value.length
    // Fresh spans reflect the current serialized value. An edited tree can
    // retain stale source spans from the expression it was built from.
    const source = this.modelOwned ? documentFromTyping(this.value) : this.doc
    if (this.modelOwned) reconcileGreekKeySource(this.doc.root, source.root)
    const focus = offsetForPosition(source, this.doc.caret, length)
    const anchor = this.doc.anchor ? offsetForPosition(source, this.doc.anchor, length) : focus
    const all = this.wholeSelection()
    this.writingNativeSelection = true
    try {
      this.input.setSelectionRange(all ? 0 : Math.min(anchor, focus), all ? length : Math.max(anchor, focus),
        anchor > focus ? 'backward' : 'forward')
      this.mirroredSelection = this.nativeSelection()
    } finally {
      this.writingNativeSelection = false
    }
  }

  sync() {
    const text = this.value
    const focused = this.input.ownerDocument.activeElement === this.input
    const current = this.nativeSelection()
    const expected = this.mirroredSelection
    // Home/End, platform word-navigation, touch and assistive software can
    // change native selection without a corresponding structured command.
    // Prefer that selection when it is no longer the range we mirrored.
    const movedNatively = focused && expected && !this.writingNativeSelection &&
      (current.start !== expected.start || current.end !== expected.end || current.direction !== expected.direction)
    const unchangedKeyboardTree = movedNatively && text === this.docValue && this.modelOwned ? this.doc.root : null
    if (text !== this.docValue || movedNatively) {
      this.structuredCaret = false
      this.modelOwned = false
      this.mirroredSelection = null
    }
    if (!this.structuredCaret) {
      const start = focused ? current.start : text.length
      const end = focused ? current.end : start
      const parsed = unchangedKeyboardTree ? documentFromTyping(text) : null
      const reconciledGreekKeys = parsed && reconcileGreekKeySource(unchangedKeyboardTree, parsed.root)
      this.doc = documentFromInputSelection(text, start, end, current.direction, parsed)
      this.docValue = text
      const restoredGreekKeys = reconciledGreekKeys || restoreGreekKeyTokens(unchangedKeyboardTree, this.doc.root)
      const restoredCalls = restoreKeyboardCallPairs(unchangedKeyboardTree, this.doc.root)
      if (restoredGreekKeys || restoredCalls) {
        this.structuredCaret = true
        this.modelOwned = true
        this.mirroredSelection = current
      }
    }
    const empty = text.length === 0
    const caret = focused && !empty ? this.doc.caret : null
    const selection = caret ? selectionEnvelope(this.doc) : null
    this.view.innerHTML = empty ? '' : renderMath(this.doc, caret, selection)
    this.paintSyntaxFeedback()
    // The native input keeps its selection for platform integration, but
    // only the typeset range should be painted when that range is visible.
    this.host.classList.toggle('mq-struct-selected', !!selection && selection.from < selection.to)
    this.view.classList.toggle('mq-empty', empty)
    this.host.classList.toggle('mq-focused', focused)
    this.view.scrollLeft = this.input.scrollLeft
    return this.doc
  }
}

const editors = new WeakMap()

export function attachMathEditor(input, options = {}) {
  if (!input) return null
  if (editors.has(input)) return editors.get(input)
  const editor = new MathEditor(input, options)
  editors.set(input, editor)
  return editor
}

export function mathEditorFor(input) {
  return editors.get(input) || null
}

// Attaches editors to every graph rail row input that does not have one.
export function attachRowEditors(container) {
  const out = []
  for (const input of container.querySelectorAll('input.row-input')) out.push(attachMathEditor(input, { compact: true }))
  return out
}

const syntaxEncoder = new TextEncoder()
const MAX_SYNTAX_SOURCE = 8192
const MAX_SYNTAX_REQUEST = 32768
const syntaxLimit = () => ({ kind: 'unavailable', message: 'This input exceeds the live parser limits.' })

// Live feedback uses the same core pack as the shipped application. Do not
// trim the snapshot: its leading bytes are part of every diagnostic span.
export function createCoreSyntaxCheck(pack) {
  return source => {
    if (!pack || typeof pack.call !== 'function') return { kind: 'unavailable' }
    try {
      if (source.length > MAX_SYNTAX_SOURCE || syntaxEncoder.encode(source).length > MAX_SYNTAX_SOURCE) return syntaxLimit()
      const request = { v: 2, op: 'core.parse', input: { source }, options: { steps: false } }
      // Escaping control characters may make the envelope larger than the source.
      if (syntaxEncoder.encode(JSON.stringify(request)).length > MAX_SYNTAX_REQUEST) return syntaxLimit()
      return normalizeSyntaxCheck(source, pack.call(request))
    } catch {
      // A missing or incompatible parser is not a mistake in the user's math.
    }
    return { kind: 'unavailable' }
  }
}

// The general core parser treats an outer coordinate pair as a parenthesized
// scalar and rejects its comma. Only the existing Graph analyzer can confirm
// the complete pair, including any restriction. Keep every other diagnostic.
export function createGraphSyntaxCheck(checkCore, analyzeGraph) {
  return source => {
    const result = checkCore(source)
    if (result.kind !== 'invalid' || result.parserKind !== 'UnexpectedToken' || !result.range ||
        !source.trimStart().startsWith('(') || source.slice(result.range.start, result.range.end) !== ',') return result
    try {
      const graph = analyzeGraph(source)
      if (graph?.state === 'valid' && (graph.kind === 'point' || graph.kind === 'parametric')) {
        return { kind: 'valid', graphPair: true }
      }
    } catch {
      // No positive Graph verdict: preserve the original core diagnostic.
    }
    return result
  }
}

// The parser reports UTF-8 byte boundaries; the editor uses UTF-16 offsets.
// Reject spans inside a scalar instead of guessing a neighboring glyph.
export function syntaxCharacterRange(source, span) {
  if (!Number.isSafeInteger(span?.start) || !Number.isSafeInteger(span?.end) ||
      span.start < 0 || span.end < span.start) return null
  let byte = 0
  let offset = 0
  let start = null
  for (const scalar of source) {
    if (byte === span.start) start = offset
    if (byte === span.end) return start === null ? null : { start, end: offset }
    if (byte > span.end) return null
    const point = scalar.codePointAt(0)
    byte += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4
    offset += scalar.length
  }
  if (byte === span.start) start = offset
  return byte === span.end && start !== null ? { start, end: offset } : null
}

const syntaxLimits = new Set(['InputLimit', 'TokenLimit', 'DepthLimit', 'NumberLimit'])

export function normalizeSyntaxCheck(source, response) {
  if (response?.v !== 2) return { kind: 'unavailable' }
  if (response.ok === true && ['expression', 'matrix'].includes(response.result?.kind)) {
    return { kind: 'valid', matrix: response.result.kind === 'matrix' }
  }
  const error = response.error
  if (response.ok !== false || error?.code !== 'PARSE_ERROR') return { kind: 'unavailable' }
  if (syntaxLimits.has(error.kind)) return syntaxLimit()
  return {
    kind: 'invalid',
    message: typeof error.message === 'string' && error.message ? error.message : 'Check the expression.',
    range: syntaxCharacterRange(source, error.span),
    parserKind: error.kind,
  }
}

export const SYNTAX_CHECK_DELAY = 180

// A queue is owned by one editor, not shared across the expression rail.
export function createSyntaxQueue(check, report, {
  delay = SYNTAX_CHECK_DELAY, schedule = setTimeout, cancel = clearTimeout,
} = {}) {
  let timer = null
  let latest = null
  function reset() {
    if (timer !== null) cancel(timer)
    timer = null
    latest = null
  }
  return {
    update(source, local = null) {
      if (latest?.source === source && latest.local === local?.kind) return
      reset()
      const request = { source, local: local?.kind }
      latest = request
      const publish = result => {
        if (latest === request) report({ ...result, source })
      }
      if (local) { publish(local); return }
      publish({ kind: 'pending' })
      timer = schedule(() => {
        if (latest !== request) return
        timer = null
        const unavailable = () => publish({ kind: 'unavailable' })
        try {
          const result = check(source)
          if (typeof result?.then === 'function') Promise.resolve(result).then(publish, unavailable)
          else publish(result)
        } catch { unavailable() }
      }, delay)
    },
    reset,
  }
}

// A successful parse confirms syntax, not whether Graph can plot the input.
// Detect editor intent only after success and honor the typed matrix result.
export function detectSyntaxIntent(doc, syntax) {
  // A Graph pair displays its plot tag rather than a duplicate scalar intent.
  if (syntax?.kind !== 'valid' || syntax.graphPair) return null
  if (syntax.matrix) return 'Matrix'
  const root = doc.root || doc
  let outer = root
  while (outer.children.length === 1 && outer.children[0].type === 'paren') outer = outer.children[0].body
  if (outer.children.some(node => node.type === 'token' && node.value === '=')) return 'Equation'
  const containsIntegral = row => row.children.some(node =>
    node.type === 'bigop' && node.op === 'integral' ||
    slotNames(node).some(slot => containsIntegral(getSlot(node, slot))))
  return containsIntegral(root) ? 'Integral' : 'Expression'
}

export function localSyntaxState(source, doc) {
  if (source.length > MAX_SYNTAX_SOURCE || syntaxEncoder.encode(source).length > MAX_SYNTAX_SOURCE) return syntaxLimit()
  if (!source.trim() && isEmptyRow(doc.root || doc)) return { kind: 'empty' }
  if (!emptySlots(doc).length) return null
  // The typing parser pads short matrix rows for rendering. Do not let
  // those source-less artificial cells suppress the real ragged-array error.
  const ragged = row => row.children.some(node =>
    node.type === 'matrix' && sourceRange(node) &&
      node.cells.some(line => line.some(cell => !sourceRange(cell))) ||
    slotNames(node).some(slot => ragged(getSlot(node, slot))))
  if (ragged(documentFromTyping(source).root)) return null
  return { kind: 'incomplete' }
}

function sameSyntaxNode(parsed, visible) {
  if (!visible || parsed.type !== visible.type) return false
  if (parsed.type === 'token') return parsed.value === visible.value
  if (parsed.type === 'matrix') return parsed.rows === visible.rows && parsed.cols === visible.cols
  if (parsed.type === 'bigop') return parsed.op === visible.op
  if (parsed.type === 'derivative') return parsed.kind === visible.kind
  return true
}

// Resolve parser spans against freshly parsed source, never against source
// ranges left on the visible tree by a structured edit or an undo.
export function syntaxTargets(source, doc, range, parserKind) {
  const targets = new Set()
  if (!range || range.start === range.end) return targets
  const written = documentFromTyping(source).root
  const displayed = doc.root || doc
  const matches = (row, shown) => row.children.length === shown.children.length &&
    row.children.every((node, i) => sameSyntaxNode(node, shown.children[i]))
  function collect(parsed, visible, path) {
    if (!matches(parsed, visible)) {
      // Serialization may add parentheses around a structured slot, without
      // showing those parentheses in the editor's owned model.
      const group = parsed.children.length === 1 && parsed.children[0]
      if (group?.type === 'paren' && matches(group.body, visible)) collect(group.body, visible, path)
      return
    }
    parsed.children.forEach((node, index) => {
      const span = sourceRange(node)
      if (!span || span.start >= range.end || span.end <= range.start) return
      const shown = visible.children[index]
      const key = pathKey(path) + '#' + index
      if (parserKind === 'UnclosedDelimiter' && range.start === span.start && range.end === span.start + 1) {
        const glyph = { paren: '(', bracket: '[', matrix: '[', abs: '|', floor: '⌊', ceil: '⌈' }[node.type]
        if (glyph === source[range.start]) { targets.add(key + ':opening'); return }
      }
      const inner = slotNames(node).find(name => {
        const slot = sourceRange(getSlot(node, name))
        return slot && slot.start <= range.start && slot.end >= range.end && slotNames(shown).includes(name)
      })
      if (inner) collect(getSlot(node, inner), getSlot(shown, inner), path.concat({ index, slot: inner }))
      else if (parserKind !== 'UnclosedDelimiter' || shown.type === 'token') targets.add(key)
    })
  }
  collect(written, displayed, [])
  return targets
}

// Decorate the existing editor DOM after rendering; the static gallery and
// matrix layout are unchanged when no diagnostic is present.
function paintSyntaxTargets(view, targets) {
  for (const row of view.querySelectorAll('.mq-row')) {
    for (const child of row.children) {
      const index = child.dataset.index
      if (index === undefined) continue
      const key = row.dataset.path + '#' + index
      if (targets.has(key)) child.classList.add('mq-syntax-error')
      if (targets.has(key + ':opening')) {
        child.firstElementChild?.firstElementChild?.classList.add('mq-syntax-opening')
      }
    }
  }
}
