// QT-134: WYSIWYG structured math editor for the Solve input and the Graph
// expression rail.
//
// Each native <input> stays in the DOM as the text and accessibility layer,
// so input.value, labels, focus, typing, and Enter keep working exactly as
// before. The input's glyphs are made transparent and a typeset view of the
// structured document (math-typing.js + math-render.js) is drawn over it.

import { renderMath } from './math-render.js'
import { documentFromTypingAt } from './math-typing.js'

const VALUE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')

export class MathEditor {
  constructor(input, options = {}) {
    this.input = input
    this.compact = !!options.compact
    this.host = document.createElement('span')
    this.host.className = 'mq-host' + (this.compact ? ' mq-host-compact' : '')
    input.parentNode.insertBefore(this.host, input)
    this.host.appendChild(input)
    this.view = document.createElement('span')
    this.view.className = 'mq-view'
    this.view.setAttribute('aria-hidden', 'true')
    this.host.appendChild(this.view)
    input.classList.add('mq-source')
    input.dataset.mathEditor = 'true'
    this.doc = null
    this.watchValue()
    const sync = () => this.sync()
    for (const name of ['input', 'keyup', 'keydown', 'click', 'select', 'focus', 'blur', 'scroll']) {
      input.addEventListener(name, sync)
    }
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === input) this.sync()
    })
    this.sync()
  }

  // Programmatic writes to input.value do not fire input events, so wrap the
  // setter and redraw after each write.
  watchValue() {
    const editor = this
    Object.defineProperty(this.input, 'value', {
      configurable: true,
      get() { return VALUE.get.call(this) },
      set(v) { VALUE.set.call(this, v); editor.sync() },
    })
  }

  get value() {
    return VALUE.get.call(this.input)
  }

  sync() {
    const text = this.value
    const focused = document.activeElement === this.input
    let caretOffset = text.length
    if (focused && this.input.selectionStart != null) caretOffset = this.input.selectionStart
    this.doc = documentFromTypingAt(text, caretOffset)
    const empty = text.length === 0
    const caret = focused && !empty ? this.doc.caret : null
    this.view.innerHTML = empty ? '' : renderMath(this.doc, caret)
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
