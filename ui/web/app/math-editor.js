// QT-134: WYSIWYG structured math editor for the Solve input and the Graph
// expression rail.
//
// Each native <input> stays in the DOM as the text and accessibility layer,
// so input.value, labels, focus, typing, and Enter keep working exactly as
// before. The input's glyphs are made transparent and a typeset view of the
// structured document (math-typing.js + math-render.js) is drawn over it.

import { gapAtPoint, renderMath } from './math-render.js'
import { cloneDocument, getSlot, isEmptyRow, pathKey, slotNames } from './math-doc.js'
import {
  EditorHistory, backspaceExpression, deleteExpressionSelection, deleteForward, insertExpressionDelimiter, insertNotation, insertTypedExpression,
  moveArrow, movePlaceholder, replaceExpression, selectAll, selectedExpression, selectionEnvelope, setSelection,
} from './math-edit.js'
import { emptySlots, expressionClipboard, MATH_CLIPBOARD_LIMIT, MATH_CLIPBOARD_TYPE, toEditorSource } from './math-serialize.js'
import { insertNode, insertTemplate } from './math-edit.js'
import { insertTemplateByName } from './math-templates.js'
import { documentFromInputSelection, documentFromMathClipboard, documentFromTyping, offsetForPosition, sourceRange } from './math-typing.js'
import { callV2 } from './wire-v2.js'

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
    if (descriptionId) {
      this.syntaxDescription = { previous: this.input.getAttribute('aria-describedby') }
      const ids = (this.input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)
      if (!ids.includes(descriptionId)) ids.push(descriptionId)
      this.input.setAttribute('aria-describedby', ids.join(' '))
    }
    this.syntaxQueue = createSyntaxQueue(check, result => {
      if (!this.input.isConnected || this.value !== result.source) return
      this.syntaxResult = result.kind === 'valid'
        ? { ...result, intent: detectSyntaxIntent(this.doc, result) }
        : result
      this.sync()
      report?.(this.syntaxResult)
    })
    this.onSyntaxInput = event => {
      if (!event.isComposing) this.refreshSyntaxValidation()
    }
    this.onSyntaxStart = () => {
      this.syntaxComposing = true
      this.syntaxQueue.reset()
      this.syntaxResult = { source: this.value, kind: 'pending' }
      this.sync()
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
    if (this.onSyntaxInput) {
      this.input.removeEventListener('input', this.onSyntaxInput)
      this.input.removeEventListener('compositionstart', this.onSyntaxStart)
      this.input.removeEventListener('compositionend', this.onSyntaxEnd)
      this.input.removeAttribute('aria-invalid')
      if (this.syntaxDescription) {
        if (this.syntaxDescription.previous === null) this.input.removeAttribute('aria-describedby')
        else this.input.setAttribute('aria-describedby', this.syntaxDescription.previous)
      }
    }
    this.syntaxDescription = null
    this.syntaxComposing = false
    this.onSyntaxInput = null
    this.syntaxQueue?.reset()
    this.syntaxQueue = null
    this.syntaxResult = null
  }

  refreshSyntaxValidation() {
    if (!this.syntaxQueue || this.syntaxComposing) return
    this.syntaxQueue.update(this.value, localSyntaxState(this.value, this.doc))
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
    const pasted = documentFromMathClipboard({ plain, latex, structure })
    if (!pasted) {
      if (plain.length > MATH_CLIPBOARD_LIMIT) event.preventDefault()
      return
    }
    event.preventDefault()
    this.sync()
    this.applyEdit(doc => replaceExpression(doc, pasted.root))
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
      else if (structured && !this.wholeSelection()) {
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
      this.pendingNativeEdit = { value: this.value, doc: cloneDocument(this.doc) }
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
      handled = movePlaceholder(this.doc, event.shiftKey ? -1 : 1)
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
    if (text !== this.docValue || movedNatively) {
      this.structuredCaret = false
      this.modelOwned = false
      this.mirroredSelection = null
    }
    if (!this.structuredCaret) {
      const start = focused ? current.start : text.length
      const end = focused ? current.end : start
      this.doc = documentFromInputSelection(text, start, end, current.direction)
      this.docValue = text
    }
    const empty = text.length === 0
    const caret = focused && !empty ? this.doc.caret : null
    const selection = caret ? selectionEnvelope(this.doc) : null
    const invalid = this.syntaxResult?.source === text && this.syntaxResult.kind === 'invalid'
    const marked = invalid ? syntaxTargets(text, this.doc, this.syntaxResult.range, this.syntaxResult.parserKind) : null
    if (this.syntaxQueue) {
      if (invalid) this.input.setAttribute('aria-invalid', 'true')
      else this.input.removeAttribute('aria-invalid')
    }
    this.view.innerHTML = empty ? '' : renderMath(this.doc, caret, selection, marked)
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

// Core parser offsets are UTF-8 byte boundaries, while browser input and
// the editor's source ranges use UTF-16 code units.
const syntaxEncoder = new TextEncoder()
const MAX_SYNTAX_BYTES = 8192 // docs/ENGINE_API.md; larger input is not parsed live

export function syntaxCharacterRange(source, span) {
  if (!Number.isSafeInteger(span?.start) || !Number.isSafeInteger(span?.end) ||
      span.start < 0 || span.end < span.start) return null
  let byte = 0
  let character = 0
  let start = null
  for (const scalar of source) {
    if (byte === span.start) start = character
    if (byte === span.end) return start === null ? null : { start, end: character }
    const code = scalar.codePointAt(0)
    byte += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
    character += scalar.length
  }
  if (byte === span.start) start = character
  return byte === span.end && start !== null ? { start, end: character } : null
}

export function normalizeSyntaxCheck(source, response) {
  if (response?.ok === true) return { kind: 'valid', matrix: response.result?.kind === 'matrix' }
  if (response?.error?.code !== 'PARSE_ERROR') return { kind: 'unavailable' }
  const error = response.error
  return {
    kind: 'invalid',
    message: typeof error.message === 'string' && error.message ? error.message : 'Check the expression.',
    range: syntaxCharacterRange(source, error.span ?? error),
    ...(error.kind === 'UnclosedDelimiter' ? { parserKind: error.kind } : {}),
  }
}

// Use the core pack already loaded by the app, not Graph's scalar-only
// classify operation or a second JavaScript syntax validator.
export function createCoreSyntaxCheck(pack) {
  return source => {
    if (!pack || typeof pack.call !== 'function') return { kind: 'unavailable' }
    try {
      return normalizeSyntaxCheck(source, callV2(pack, 'core.parse', { source }))
    } catch {
      // A missing/incompatible pack is not a mistake in the user's math.
      return { kind: 'unavailable' }
    }
  }
}

// Graph's classifier describes plot shapes, not all accepted expressions.
// Take the typed matrix kind directly from the successful syntax response.
export function detectSyntaxIntent(doc, syntax) {
  if (syntax?.kind !== 'valid') return null
  if (syntax.matrix) return 'Matrix'
  const root = doc.root || doc
  let outer = root
  while (outer.children.length === 1 && outer.children[0].type === 'paren') outer = outer.children[0].body
  // An '=' inside a function argument is not an outer equation.
  if (outer.children.some(node => node.type === 'token' && node.value === '=')) return 'Equation'
  const containsIntegral = row => row.children.some(node =>
    node.type === 'bigop' && node.op === 'integral' ||
    slotNames(node).some(slot => containsIntegral(getSlot(node, slot))))
  return containsIntegral(root) ? 'Integral' : 'Expression'
}

export function localSyntaxState(source, doc) {
  if (source.length > MAX_SYNTAX_BYTES || syntaxEncoder.encode(source).length > MAX_SYNTAX_BYTES) {
    return { kind: 'unavailable', message: 'Input is too long for live validation.' }
  }
  if (!source.trim() && isEmptyRow(doc.root || doc)) return { kind: 'empty' }
  if (emptySlots(doc).length) return { kind: 'incomplete' }
  return null
}

function sameSyntaxNode(parsed, visible) {
  if (!visible || parsed.type !== visible.type) return false
  if (parsed.type === 'token') return parsed.value === visible.value
  if (parsed.type === 'matrix') return parsed.rows === visible.rows && parsed.cols === visible.cols
  if (parsed.type === 'bigop') return parsed.op === visible.op
  if (parsed.type === 'derivative') return parsed.kind === visible.kind
  return true
}

// Align the exact source snapshot with the visible editor, not stale spans
// retained on a node during a structured insertion or undo.
function renderedOpening(node, prefix) {
  switch (node.type) {
    case 'paren': return prefix === '('
    case 'bracket': case 'matrix': return prefix === '['
    case 'abs': return prefix === '|'
    case 'floor': return prefix === '⌊'
    case 'ceil': return prefix === '⌈'
    default: return false
  }
}

export function syntaxTargets(source, doc, range, parserKind) {
  if (!range) return new Set()
  if (range.start === range.end) {
    // A parser error at end-of-input has no glyph to mark. Use the final
    // visible source character on the same line, never an arbitrary neighbor.
    if (range.end !== source.length) return new Set()
    const end = source.trimEnd().length
    const last = [...source.slice(0, end)].at(-1)
    if (!last) return new Set()
    range = { start: end - last.length, end }
  }
  const missingClose = parserKind === 'UnclosedDelimiter'
  const written = documentFromTyping(source).root
  const visible = doc.root || doc
  const targets = new Set()
  function collect(parsed, displayed, path) {
    if (!parsed.children.every((node, index) => sameSyntaxNode(node, displayed.children[index])) ||
        parsed.children.length !== displayed.children.length) {
      // A serializer can add an outer grouping around a structured slot
      // without adding a node to the editor (for example 1/(x + @)).
      const grouping = parsed.children.length === 1 && parsed.children[0]
      const inner = grouping?.type === 'paren' ? grouping.body : null
      if (inner?.children.length === displayed.children.length &&
          inner.children.every((node, index) => sameSyntaxNode(node, displayed.children[index]))) {
        collect(inner, displayed, path)
      }
      return
    }
    parsed.children.forEach((node, index) => {
      const shown = displayed.children[index]
      const span = sourceRange(node)
      if (!span || span.start >= range.end || span.end <= range.start || !sameSyntaxNode(node, shown)) return
      const key = pathKey(path) + '#' + index
      if (missingClose && range.end - range.start === 1 &&
          renderedOpening(shown, source.slice(span.start, range.end))) {
        targets.add(key + ':opening')
        return
      }
      // Recurse only when the full offending range is inside a printed slot.
      // A range hitting the delimiter or operator belongs to the enclosing expression.
      const slot = slotNames(node).find(name => {
        const inside = sourceRange(getSlot(node, name))
        return inside && inside.start <= range.start && inside.end >= range.end &&
          slotNames(shown).includes(name)
      })
      const before = targets.size
      if (slot) collect(getSlot(node, slot), getSlot(shown, slot), path.concat({ index, slot }))
      // Some source delimiters disappear in the display (for example a
      // opening parenthesis when rendered as a radical or integral operator).
      // Keep the parser's hint, without marking an unrelated visible body.
      if (targets.size === before && (!missingClose || shown.type === 'token')) targets.add(key)
    })
  }
  collect(written, visible, [])
  return targets
}

export const SYNTAX_CHECK_DELAY = 180

// Coalesce edit bursts while keeping each editor's work independent.
export function createSyntaxQueue(check, report, {
  delay = SYNTAX_CHECK_DELAY, schedule = setTimeout, cancel = clearTimeout,
} = {}) {
  let timer = null
  let latest
  function reset() {
    if (timer !== null) cancel(timer)
    timer = null
    latest = undefined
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
        try {
          const result = check(source)
          if (typeof result?.then === 'function') {
            result.then(publish, () => publish({ kind: 'unavailable' }))
          } else publish(result)
        } catch {
          publish({ kind: 'unavailable' })
        }
      }, delay)
    },
    reset,
  }
}
