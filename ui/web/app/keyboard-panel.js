// The shared web math keyboard, including the pinned insertion row (QT-137).
import { mathEditorFor } from './math-editor.js'
import { createDocument } from './math-doc.js'
import { renderMath } from './math-render.js'
import { BASIC_TEMPLATES, buildTemplate, CALCULUS_KEY_FAMILIES, GREEK_LOWER_KEYS, GREEK_UPPER_KEYS, LOGIC_KEY_FAMILIES, MATRIX_PRESETS, PINNED_TOP_TEMPLATES, TRIG_KEY_FAMILIES, SCIENTIFIC_KEYS } from './math-templates.js'

export const KEYBOARD_TABS = Object.freeze([
  ['basic', 'Basic', 'Basic'],
  ['greek-lower', 'Lowercase Greek', 'α–ω'],
  ['greek-upper', 'Uppercase Greek', 'Α–Ω'],
  ['trig', 'sin cos', 'sin cos'],
  ['operators', 'Operators', 'Operators'],
  ['logic', 'Logic and sets', 'Logic & sets'],
  ['calculus', 'Calculus', 'Calculus'],
  ['matrix', 'Matrix', 'Matrix'],
  ['numeric', 'Numeric keypad', ''],
].map(([id, label, caption]) => Object.freeze({ id, label, caption })))

export const DEFAULT_KEYBOARD_TAB = KEYBOARD_TABS[0].id

export function keyboardTab(id) {
  return KEYBOARD_TABS.find(tab => tab.id === id)?.id ?? DEFAULT_KEYBOARD_TAB
}

export function readKeyboardPreference(storage, key) {
  try {
    const saved = JSON.parse(storage?.getItem(key) ?? 'null')
    return { open: saved?.open === true, tab: keyboardTab(saved?.tab) }
  } catch {
    return { open: false, tab: DEFAULT_KEYBOARD_TAB }
  }
}

export function writeKeyboardPreference(storage, key, { open, tab }) {
  try {
    storage?.setItem(key, JSON.stringify({ open: open === true, tab: keyboardTab(tab) }))
  } catch {
    // Storage can be disabled or full. Ephemeral keyboard state still works.
  }
}

export function keyboardTabForKey(current, key) {
  const n = KEYBOARD_TABS.length
  const i = KEYBOARD_TABS.findIndex(tab => tab.id === keyboardTab(current))
  const target = {
    ArrowLeft: (i + n - 1) % n,
    ArrowRight: (i + 1) % n,
    Home: 0,
    End: n - 1,
  }
  return Object.hasOwn(target, key) ? KEYBOARD_TABS[target[key]].id : null
}

function node(doc, name, className, text) {
  const el = doc.createElement(name)
  if (className) el.className = className
  if (text) el.textContent = text
  return el
}

function keyboardIcon(doc, keypad = false) {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  svg.classList.add('keyboard-icon')
  const drawing = doc.createElementNS(svg.namespaceURI, 'path')
  drawing.setAttribute('d', keypad
    ? 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 7h2m4 0h2m-8 5h2m4 0h2m-8 5h2m4 0h2'
    : 'M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M6 10h1m4 0h1m4 0h1M6 14h2m3 0h6')
  svg.append(drawing)
  return svg
}

export function browserKeyboardStorage(win) {
  try { return win.localStorage } catch { return null }
}

// Resolve at activation time; graph rows may have been reordered, deleted,
// or redrawn since the dock opened. Never send a graph key to Solve.
export function keyboardInput(dock) {
  const owner = dock.ownerDocument
  if (dock.id === 'solve-keyboard') return owner.getElementById('solve-input')
  if (dock.id !== 'graph-keyboard') return null
  const rows = owner.getElementById('rows')
  if (!rows) return null
  const focused = owner.activeElement
  if (focused?.matches('input.row-input') && rows.contains(focused)) return focused
  const active = rows.querySelector('.row.active')
  // A selected note, table, folder or image is not permission to edit the
  // first curve. Only an unselected list can use the normal first-row fallback.
  return active ? active.querySelector('input.row-input') : rows.querySelector('input.row-input')
}

function connectEditorButton(button, dock, activate) {
  const doc = dock.ownerDocument
  // Don't blur an active editor on mouse-down. Its live structured
  // selection remains intact until click; touch still scrolls naturally.
  button.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button === 0 &&
        doc.activeElement === keyboardInput(dock)) event.preventDefault()
  })
  button.addEventListener('click', () => {
    const editor = mathEditorFor(keyboardInput(dock))
    if (editor) activate(editor)
  })
}

function connectTemplateButton(button, dock, id) {
  connectEditorButton(button, dock, editor => editor.insertKeyboardTemplate(id))
}

function mountBasicKeys(doc, dock, group) {
  for (const { id, label, caption, structured } of BASIC_TEMPLATES) {
    const button = node(doc, 'button', 'keyboard-basic-key')
    button.type = 'button'
    button.dataset.basicTemplate = id
    button.setAttribute('aria-label', label)
    button.title = label
    const math = node(doc, 'span', 'keyboard-basic-preview')
    math.setAttribute('aria-hidden', 'true')
    if (structured && id !== 'compose') {
      // Typeset only the fixed key definition. Do not include editor content.
      math.innerHTML = renderMath(createDocument(buildTemplate(id).nodes))
    } else {
      math.textContent = caption
    }
    button.append(math)
    connectTemplateButton(button, dock, id)
    group.append(button)
  }
}

function mountTrigGroup(dock, contents) {
  const doc = dock.ownerDocument
  for (const { id, label, keys } of TRIG_KEY_FAMILIES) {
    const family = node(doc, 'div', 'keyboard-trig-family')
    family.dataset.trigFamily = id
    family.setAttribute('role', 'group')
    const heading = node(doc, 'span', 'keyboard-trig-family-name', label)
    heading.id = contents.id + '-family-' + id
    family.setAttribute('aria-labelledby', heading.id)
    family.append(heading)
    for (const name of keys) {
      const button = node(doc, 'button', 'keyboard-trig-key', name)
      button.type = 'button'
      button.dataset.trigKey = name
      button.setAttribute('aria-label', 'Insert ' + name)
      connectTemplateButton(button, dock, name)
      family.append(button)
    }
    contents.append(family)
  }
}

function mountLogicKeys(dock, contents) {
  const doc = dock.ownerDocument
  for (const { id, label, keys } of LOGIC_KEY_FAMILIES) {
    const family = node(doc, 'div', 'keyboard-logic-family')
    family.dataset.logicFamily = id
    family.setAttribute('role', 'group')
    const heading = node(doc, 'span', 'keyboard-logic-name', label)
    heading.id = contents.id + '-family-' + id
    family.setAttribute('aria-labelledby', heading.id)
    family.append(heading)
    for (const key of keys) {
      const button = node(doc, 'button', 'keyboard-template', key.caption)
      button.type = 'button'
      button.dataset.logicKey = key.id
      button.setAttribute('aria-label', key.label)
      button.title = key.label
      connectTemplateButton(button, dock, key.id)
      family.append(button)
    }
    contents.append(family)
  }
}

function mountCalculusKeys(dock, contents) {
  const doc = dock.ownerDocument
  for (const { id, label, keys } of CALCULUS_KEY_FAMILIES) {
    const family = node(doc, 'div', 'keyboard-calculus-family')
    family.dataset.calculusFamily = id
    family.setAttribute('role', 'group')
    const heading = node(doc, 'span', 'keyboard-calculus-name', label)
    heading.id = contents.id + '-family-' + id
    family.setAttribute('aria-labelledby', heading.id)
    family.append(heading)
    for (const { id, caption, label } of keys) {
      const button = node(doc, 'button', 'keyboard-template', caption)
      button.type = 'button'
      button.dataset.calculusKey = id
      button.setAttribute('aria-label', label)
      button.title = label
      connectTemplateButton(button, dock, id)
      family.append(button)
    }
    if (id === 'integrals') {
      const bounds = node(doc, 'button', 'keyboard-template keyboard-integral-bounds', 'Bounds')
      bounds.type = 'button'
      bounds.dataset.calculusBounds = ''
      bounds.setAttribute('aria-label', 'Toggle bounds for the integral at the caret')
      bounds.title = 'Add bounds, or remove them when both are empty'
      connectEditorButton(bounds, dock, editor => editor.toggleKeyboardIntegralBounds())
      family.append(bounds)
    }
    contents.append(family)
  }
}

function mountGreekKeys(dock, group, keys) {
  const doc = dock.ownerDocument
  for (const { id, label, caption } of keys) {
    const button = node(doc, 'button', 'keyboard-template keyboard-greek-key')
    button.type = 'button'
    button.dataset.greekTemplate = id
    button.setAttribute('aria-label', label)
    button.title = label
    const letter = node(doc, 'span', 'keyboard-key-preview', caption)
    letter.setAttribute('aria-hidden', 'true')
    button.append(letter)
    connectTemplateButton(button, dock, id)
    group.append(button)
  }

}

function mountMatrixKeys(dock, group) {
  for (const { id, rows, cols, family } of MATRIX_PRESETS) {
    const size = `${rows}×${cols}`
    const button = node(dock.ownerDocument, 'button', 'keyboard-template', size)
    button.type = 'button'
    button.dataset.matrixTemplate = id
    button.setAttribute('aria-label', family + ' ' + size)
    connectTemplateButton(button, dock, id)
    group.append(button)
  }
  const tools = node(dock.ownerDocument, 'div', 'matrix-tools')
  tools.setAttribute('role', 'group')
  tools.setAttribute('aria-label', 'Edit matrix at the caret')
  for (const axis of ['row', 'column']) {
    for (const [verb, delta, sign] of [['Add', 1, '+'], ['Remove', -1, '−']]) {
      const button = node(dock.ownerDocument, 'button', 'keyboard-template', sign + ' ' + axis)
      button.type = 'button'
      button.dataset.matrixResize = axis + ':' + delta
      button.setAttribute('aria-label', verb + ' matrix ' + axis)
      button.title = verb + ' matrix ' + axis + ' at the caret'
      connectEditorButton(button, dock, editor => editor.resizeKeyboardMatrix(axis, delta))
      tools.append(button)
    }
  }
  group.append(tools)
  return mountMatrixPicker(dock, group)
}

const MATRIX_PICKER_EDGE = 7

function mountMatrixPicker(dock, group) {
  const doc = dock.ownerDocument
  const toggle = node(doc, 'button', 'keyboard-template', 'Custom')
  toggle.type = 'button'
  toggle.dataset.matrixCustom = ''
  toggle.setAttribute('aria-expanded', 'false')
  toggle.setAttribute('aria-label', 'Custom matrix size')
  toggle.setAttribute('aria-controls', group.id + '-picker')
  let picker
  function close() {
    picker?.parentElement.remove()
    picker = null
    toggle.setAttribute('aria-expanded', 'false')
  }
  toggle.addEventListener('click', () => {
    if (picker) { close(); return }
    const editor = mathEditorFor(keyboardInput(dock))
    if (!editor) return
    picker = node(doc, 'div')
    picker.id = group.id + '-picker'
    picker.setAttribute('role', 'grid')
    picker.setAttribute('aria-label', 'Choose matrix dimensions')
    const preview = node(doc, 'div', 'matrix-picker-preview')
    const buttons = []
    function show(rows, cols) {
      preview.textContent = rows + ' × ' + cols + ' matrix'
      for (const [i, button] of buttons.entries()) {
        button.toggleAttribute('data-matrix-highlight', Math.floor(i / MATRIX_PICKER_EDGE) < rows &&
          i % MATRIX_PICKER_EDGE < cols)
      }
    }
    preview.id = picker.id + '-preview'
    picker.setAttribute('aria-describedby', preview.id)
    const wrapper = node(doc, 'div', 'matrix-picker')
    wrapper.append(preview, picker)
    for (let rows = 1; rows <= MATRIX_PICKER_EDGE; rows++) {
      const line = node(doc, 'div', 'matrix-picker-row')
      line.setAttribute('role', 'row')
      for (let cols = 1; cols <= MATRIX_PICKER_EDGE; cols++) {
        const size = `${rows}×${cols}`
        const button = node(doc, 'button', 'keyboard-template', size)
        button.type = 'button'
        button.tabIndex = -1
        button.dataset.matrixSize = size
        button.setAttribute('aria-label', `Insert ${rows} by ${cols} matrix`)
        button.addEventListener('pointerenter', event => {
          if (event.pointerType !== 'touch') show(rows, cols)
        })
        button.addEventListener('focus', () => {
          for (const key of buttons) key.tabIndex = key === button ? 0 : -1
          show(rows, cols)
        })
        buttons.push(button)
        button.addEventListener('click', () => {
          close()
          if (editor === mathEditorFor(keyboardInput(dock))) editor.insertKeyboardMatrix(rows, cols)
          else toggle.focus({ preventScroll: true })
        })
        const cell = node(doc, 'div')
        cell.setAttribute('role', 'gridcell')
        cell.append(button)
        line.append(cell)
      }
      picker.append(line)
    }
    toggle.setAttribute('aria-expanded', 'true')
    group.append(wrapper)
    picker.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
        toggle.focus({ preventScroll: true })
        return
      }
      const index = buttons.indexOf(event.target)
      if (index < 0) return
      if (event.key === 'Enter') {
        event.preventDefault()
        buttons[index].click()
        return
      }
      const row = Math.floor(index / MATRIX_PICKER_EDGE)
      const col = index % MATRIX_PICKER_EDGE
      const target = {
        ArrowUp: [row - 1, col], ArrowDown: [row + 1, col],
        ArrowLeft: [row, col - 1], ArrowRight: [row, col + 1],
        Home: [row, 0], End: [row, MATRIX_PICKER_EDGE - 1],
      }[event.key]
      if (!Array.isArray(target)) return
      event.preventDefault()
      const within = n => Math.max(0, Math.min(MATRIX_PICKER_EDGE - 1, n))
      buttons[within(target[0]) * MATRIX_PICKER_EDGE + within(target[1])].focus()
    })
    buttons[0].focus()
  })
  group.append(toggle)
  return close
}

const ANGLE_KEY = 'quotient.angleMode'

export function savedAngleMode(win = globalThis) {
  try { return win.sessionStorage.getItem(ANGLE_KEY) === 'deg' ? 'deg' : 'rad' }
  catch { return 'rad' }
}

export function chooseAngleMode(mode, win = globalThis) {
  if (mode !== 'rad' && mode !== 'deg') return
  try { win.sessionStorage.setItem(ANGLE_KEY, mode) } catch { /* Keep the choice in memory. */ }
  win.document.dispatchEvent(new win.CustomEvent('quotient-angle-mode', { detail: mode }))
}

function scientificAngleStatus(dock) {
  const doc = dock.ownerDocument
  const win = doc.defaultView
  const status = node(doc, 'div', 'scientific-angle')
  status.setAttribute('role', 'group')
  status.setAttribute('aria-label', 'Angle mode')
  const note = node(doc, 'small', 'scientific-angle-note', '')
  note.setAttribute('aria-live', 'polite')
  const buttons = []
  for (const [mode, label, cls] of [['rad', 'Radians', 'scientific-radians'], ['deg', 'Degrees', 'scientific-degrees']]) {
    const button = node(doc, 'button', cls, label)
    button.type = 'button'
    button.dataset.angleMode = mode
    button.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button === 0 &&
          doc.activeElement === keyboardInput(dock)) event.preventDefault()
    })
    button.addEventListener('click', () => chooseAngleMode(mode, win))
    buttons.push(button)
    status.append(button)
  }
  function show(mode) {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.angleMode === mode))
    note.textContent = mode === 'deg' ? 'Degrees active' : 'Radians active'
  }
  show(savedAngleMode(win))
  doc.addEventListener('quotient-angle-mode', event => show(event.detail))
  status.append(note)
  return status
}

function mountScientificKeys(dock, contents) {
  const doc = dock.ownerDocument
  const grid = node(doc, 'div', 'scientific-grid')
  grid.setAttribute('role', 'group')
  grid.setAttribute('aria-label', 'Scientific keys')
  for (const { key, caption, label } of SCIENTIFIC_KEYS) {
    const button = node(doc, 'button', 'keyboard-template', caption)
    if (key === 'sqrt' || key === 'root') {
      const preview = node(doc, 'span', 'keyboard-key-preview')
      // Use the shipped, fixed radical template, not content from the editor.
      preview.innerHTML = renderMath(createDocument(buildTemplate(key === 'sqrt' ? 'sqrt' : 'nthroot').nodes))
      preview.setAttribute('aria-hidden', 'true')
      button.replaceChildren(preview)
    }
    button.type = 'button'
    button.dataset.scientificKey = key
    button.setAttribute('aria-label', label)
    button.title = label
    button.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button === 0 &&
          doc.activeElement === keyboardInput(dock)) event.preventDefault()
    })
    button.addEventListener('click', () => {
      mathEditorFor(keyboardInput(dock))?.pressScientificKey(key)
    })
    grid.append(button)
  }
  contents.append(scientificAngleStatus(dock), grid)
}

export function mountMathKeyboard(dock, storage = browserKeyboardStorage(dock.ownerDocument.defaultView)) {
  const doc = dock.ownerDocument
  const key = 'quotient.keyboard.' + dock.id
  const prefs = readKeyboardPreference(storage, key)
  const toggle = node(doc, 'button', 'keyboard-toggle', 'Math keyboard')
  toggle.type = 'button'
  toggle.prepend(keyboardIcon(doc))
  const angleBadge = node(doc, 'span', 'keyboard-angle-badge', 'Degrees')
  angleBadge.hidden = savedAngleMode(doc.defaultView) !== 'deg'
  toggle.append(angleBadge)
  doc.addEventListener('quotient-angle-mode', event => { angleBadge.hidden = event.detail !== 'deg' })
  const panel = node(doc, 'section', 'keyboard-panel')
  panel.id = dock.id + '-panel'
  panel.setAttribute('aria-label', 'Math keyboard')
  toggle.setAttribute('aria-controls', panel.id)
  const tabList = node(doc, 'div', 'keyboard-tabs')
  tabList.setAttribute('role', 'tablist')
  tabList.setAttribute('aria-label', 'Math key groups')
  const groups = new Map()
  let closeMatrixPicker
  for (const tab of KEYBOARD_TABS) {
    const button = node(doc, 'button', 'keyboard-tab', tab.caption || tab.label)
    button.id = panel.id + '-tab-' + tab.id
    button.type = 'button'
    if (tab.id === 'numeric') button.replaceChildren(keyboardIcon(doc, true))
    button.setAttribute('role', 'tab')
    button.setAttribute('aria-label', tab.label)
    const contents = node(doc, 'div', 'keyboard-group')
    contents.id = panel.id + '-group-' + tab.id
    contents.setAttribute('role', 'tabpanel')
    contents.setAttribute('aria-labelledby', button.id)
    contents.dataset.keyboardGroup = tab.id
    if (tab.id === 'basic') mountBasicKeys(doc, dock, contents)
    else if (tab.id === 'logic') mountLogicKeys(dock, contents)
    else if (tab.id === 'calculus') mountCalculusKeys(dock, contents)
    else if (tab.id === 'trig') mountTrigGroup(dock, contents)
    else if (tab.id === 'matrix') closeMatrixPicker = mountMatrixKeys(dock, contents)
    else if (tab.id === 'greek-lower') mountGreekKeys(dock, contents, GREEK_LOWER_KEYS)
    else if (tab.id === 'greek-upper') mountGreekKeys(dock, contents, GREEK_UPPER_KEYS)
    if (tab.id === 'numeric') mountScientificKeys(dock, contents)
    button.setAttribute('aria-controls', contents.id)
    button.addEventListener('click', () => {
      select(tab.id)
      writeKeyboardPreference(storage, key, prefs)
    })
    tabList.append(button)
    groups.set(tab.id, { button, contents })
  }
  const top = node(doc, 'div', 'keyboard-pinned')
  top.dataset.keyboardRegion = 'top'
  top.setAttribute('role', 'group')
  top.setAttribute('aria-label', 'Pinned templates')
  for (const { id, label, caption, structured } of PINNED_TOP_TEMPLATES) {
    const button = node(doc, 'button', 'keyboard-template')
    button.type = 'button'
    button.dataset.keyboardTemplate = id
    button.setAttribute('aria-label', label)
    button.title = label
    const symbol = node(doc, 'span', 'keyboard-key-preview')
    if (structured) {
      // Render only the fixed, shipped key definition (not input markup).
      symbol.innerHTML = renderMath(createDocument(buildTemplate(id).nodes))
    } else {
      symbol.textContent = caption
    }
    symbol.setAttribute('aria-hidden', 'true')
    button.append(symbol)
    connectTemplateButton(button, dock, id)
    top.append(button)
  }
  const bottom = node(doc, 'div', 'keyboard-pinned')
  bottom.dataset.keyboardRegion = 'bottom'
  bottom.setAttribute('role', 'group')
  bottom.setAttribute('aria-label', 'Pinned actions')
  panel.append(top, tabList, ...Array.from(groups.values(), group => group.contents), bottom)
  const phone = doc.defaultView.matchMedia?.('(max-width: 760px)')
  function revealSelectedTab() {
    if (!phone?.matches || panel.hidden || !tabList.clientWidth) return
    const tab = groups.get(prefs.tab)?.button
    if (!tab) return
    const row = tabList.getBoundingClientRect()
    const box = tab.getBoundingClientRect()
    const start = row.left + tabList.clientLeft
    const end = start + tabList.clientWidth
    const fade = tabList.scrollWidth > tabList.clientWidth + 1 ? 28 : 0
    if (box.left < start + 3) tabList.scrollLeft -= start + 3 - box.left
    else if (box.right > end - fade) tabList.scrollLeft += box.right - (end - fade)
  }
  function select(id) {
    prefs.tab = id
    if (id !== 'matrix') closeMatrixPicker?.()
    for (const [groupId, { button, contents }] of groups) {
      const active = groupId === id
      button.setAttribute('aria-selected', String(active))
      button.tabIndex = active ? 0 : -1
      contents.hidden = !active
    }
    revealSelectedTab()
  }
  select(prefs.tab)
  tabList.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return
    const active = groups.get(prefs.tab)?.button
    if (event.target !== active) return
    const next = keyboardTabForKey(prefs.tab, event.key)
    if (!next) return
    event.preventDefault()
    select(next)
    writeKeyboardPreference(storage, key, prefs)
    groups.get(next).button.focus()
  })
  function setOpen(open) {
    prefs.open = open
    panel.hidden = !open
    if (!open) closeMatrixPicker?.()
    toggle.setAttribute('aria-expanded', String(open))
    if (open) revealSelectedTab()
  }
  setOpen(prefs.open)
  const updateOpen = open => {
    setOpen(open)
    writeKeyboardPreference(storage, key, prefs)
  }
  toggle.addEventListener('click', () => updateOpen(panel.hidden))
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    updateOpen(false)
    toggle.focus()
  })
  dock.replaceChildren(toggle, panel)
  const Observer = doc.defaultView.ResizeObserver
  if (Observer && phone) {
    let previousWidth = 0
    new Observer(() => {
      const width = tabList.clientWidth
      if (width && width !== previousWidth) revealSelectedTab()
      previousWidth = width
    }).observe(tabList)
  }
}
