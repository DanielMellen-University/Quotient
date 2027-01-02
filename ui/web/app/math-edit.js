// QT-125: editing operations on the structured math document.
// Every operation keeps the invariants in docs/V2_ARCHITECTURE.md section 19
// and leaves the caret inside exactly one slot.

import {
  LOGIC_INFIX_GLYPHS, LOGIC_PREFIX_GLYPHS, abs, bracket, ceil, cloneDocument, cloneNode, clonePath, emptyRow, floor, frac, getSlot, hasMatrixCellSeparator, isCallPair, isEmptyRow, paren, parentOf, placeholder, presetPostfix,
  rowAt, samePath, samePos, slotNames, sqrt, sub, subsup, sup, token, typingWordKind, GREEK_KEY_TOKEN, SQUARE_DEFAULT_EXPONENT, KEYBOARD_CALL_PAIR, MATRIX_EDIT_LIMIT, RECIPROCAL_DEFAULT_NUMERATOR,
} from './math-doc.js'

function pos(path, offset) {
  return { path: clonePath(path), offset }
}

export function caretRow(doc) {
  return rowAt(doc.root, doc.caret.path)
}

function normalize(r) {
  if (r.children.length === 0) r.children.push(placeholder())
}

function endOffset(r) {
  return isEmptyRow(r) ? 0 : r.children.length
}

export function clearSelection(doc) {
  doc.anchor = null
}

export function hasSelection(doc) {
  return !!doc.anchor && !samePos(doc.anchor, doc.caret)
}

// Ordered selection ends, or null when nothing is selected.
export function selectionRange(doc) {
  if (!hasSelection(doc)) return null
  const a = doc.anchor
  const f = doc.caret
  const before = comparePositions(doc, a, f) <= 0
  return before ? { start: a, end: f } : { start: f, end: a }
}

// Document order comparison of two positions by walking both paths.
export function comparePositions(doc, a, b) {
  const n = Math.min(a.path.length, b.path.length)
  for (let i = 0; i < n; i++) {
    const sa = a.path[i]
    const sb = b.path[i]
    if (sa.index !== sb.index) return sa.index - sb.index
    if (sa.slot !== sb.slot) {
      const parent = rowAt(doc.root, a.path.slice(0, i))
      const names = slotNames(parent.children[sa.index])
      return names.indexOf(sa.slot) - names.indexOf(sb.slot)
    }
  }
  if (a.path.length === b.path.length) return a.offset - b.offset
  // The shorter path is an ancestor row; compare its offset with the child index.
  if (a.path.length < b.path.length) return a.offset <= b.path[n].index ? -1 : 1
  return b.offset <= a.path[n].index ? 1 : -1
}

function removeRange(r, from, to) {
  r.children.splice(from, to - from)
  normalize(r)
}

// Deletes the selection when it lies in one row. A selection across slots is
// reduced to the part inside the caret row.
export function deleteSelection(doc) {
  const range = selectionRange(doc)
  if (!range) { clearSelection(doc); return false }
  if (samePath(range.start.path, range.end.path)) {
    const r = rowAt(doc.root, range.start.path)
    removeRange(r, range.start.offset, range.end.offset)
    doc.caret = pos(range.start.path, range.start.offset)
  } else {
    // Across slots: work in the lowest row that contains both ends. Children
    // strictly between the two ends are removed; the slots holding the ends
    // lose only the selected part.
    let common = 0
    while (common < range.start.path.length && common < range.end.path.length &&
      range.start.path[common].index === range.end.path[common].index &&
      range.start.path[common].slot === range.end.path[common].slot) common++
    const lcaPath = range.start.path.slice(0, common)
    const lca = rowAt(doc.root, lcaPath)
    const startInside = range.start.path.length > common
    const endInside = range.end.path.length > common
    const startChild = startInside ? range.start.path[common].index : range.start.offset
    const endChild = endInside ? range.end.path[common].index : range.end.offset
    if (startInside) {
      const startRow = rowAt(doc.root, range.start.path)
      removeRange(startRow, range.start.offset, startRow.children.length)
    }
    if (endInside) {
      const endRow = rowAt(doc.root, range.end.path)
      removeRange(endRow, 0, range.end.offset)
    }
    const from = startInside ? startChild + 1 : startChild
    const to = endInside ? endChild : endChild
    if (to > from) lca.children.splice(from, to - from)
    normalize(lca)
    if (startInside && startChild < lca.children.length && lca.children[startChild] !== undefined) {
      doc.caret = pos(range.start.path, range.start.offset)
      const startRow = rowAt(doc.root, range.start.path)
      if (isEmptyRow(startRow)) doc.caret.offset = 0
      else doc.caret.offset = Math.min(doc.caret.offset, startRow.children.length)
    } else {
      doc.caret = pos(lcaPath, Math.min(from, endOffset(lca)))
      if (isEmptyRow(lca)) doc.caret.offset = 0
    }
  }
  clearSelection(doc)
  return true
}

function keyboardCallHead(parent) {
  const pair = parent.node[KEYBOARD_CALL_PAIR]
  const head = parent.row.children[parent.index - 1]
  return pair && head?.[KEYBOARD_CALL_PAIR] === pair ? head : null
}

// Native selection refreshes rebuild source spans, not the expression.
// Retain an untouched pair only if the whole unspanned tree still matches;
// two call heads with the same spelling are not interchangeable.
export function restoreKeyboardCallPairs(previous, current) {
  const restorations = []
  function collect(oldNode, freshNode) {
    if (!oldNode || !freshNode || oldNode.type !== freshNode.type) return
    if (oldNode.type === 'row') {
      if (oldNode.children.length !== freshNode.children.length) return
      oldNode.children.forEach((node, index) => {
        const fresh = freshNode.children[index]
        if (node?.type === 'paren' && fresh?.type === 'paren' &&
            isEmptyRow(node.body) && isEmptyRow(fresh.body) &&
            keyboardCallHead({ node, row: oldNode, index })) {
          restorations.push([freshNode.children[index - 1], fresh, node[KEYBOARD_CALL_PAIR]])
        }
        collect(node, fresh)
      })
    } else {
      for (const slot of slotNames(oldNode)) collect(getSlot(oldNode, slot), getSlot(freshNode, slot))
    }
  }
  collect(previous, current)
  if (!restorations.length) return false
  const skipSpans = (key, value) => key === 'start' || key === 'end' ? undefined : value
  if (JSON.stringify(previous, skipSpans) !== JSON.stringify(current, skipSpans)) return false
  for (const [head, shell, pair] of restorations) {
    head[KEYBOARD_CALL_PAIR] = pair
    shell[KEYBOARD_CALL_PAIR] = pair
  }
  return true
}

function insertNodes(doc, nodes) {
  if (nodes.length === 0) return
  deleteSelection(doc)
  const r = caretRow(doc)
  if (doc.caret.path.length) {
    const parent = parentOf(doc.root, doc.caret.path)
    const head = keyboardCallHead(parent)
    if (head) {
      // Once an argument is entered the call is no longer untouched, even
      // if the user later erases that argument.
      delete head[KEYBOARD_CALL_PAIR]
      delete parent.node[KEYBOARD_CALL_PAIR]
    }
  }
  if (isEmptyRow(r)) r.children.splice(0, 1)
  const copies = nodes.map(cloneNode)
  r.children.splice(doc.caret.offset, 0, ...copies)
  doc.caret.offset += copies.length
}

export function insertToken(doc, value, kind = 'symbol') {
  insertNodes(doc, [typeof value === 'string' ? token(value, kind) : value])
  return doc
}

export function insertNode(doc, node) {
  insertNodes(doc, [node])
  return doc
}

// First slot of a node that is still a placeholder.
export function firstEmptySlot(node) {
  const names = slotNames(node)
  for (const name of names) {
    const slot = getSlot(node, name)
    if (slot && isEmptyRow(slot)) return name
  }
  return null
}

function enterSlot(doc, path, index, slot, atEnd = false) {
  const childPath = path.concat([{ index, slot }])
  const r = rowAt(doc.root, childPath)
  doc.caret = pos(childPath, atEnd ? endOffset(r) : 0)
}

function precedingTemplateBase(r, end) {
  let start = end - 1
  // Postfix marks are part of their operand, never the operand themselves.
  while (start >= 0 && r.children[start].type === 'token' && r.children[start].value === '!') start--
  const atom = r.children[start]
  if (!atom || atom.type === 'placeholder') return end
  if (atom.type === 'token' && atom.kind !== 'identifier' && atom.kind !== 'number' &&
      !(atom.kind === 'symbol' && (typingWordKind(atom.value) === 'symbol' || /^[\p{L}∞]$/u.test(atom.value)))) return end
  // The editor stores calls as an identifier and its arguments side by side.
  // Preserve that pair rather than turning sin(x)^ into sin*(x)^.
  if (isCallPair(r.children[start - 1], atom)) start--
  return start
}

// Keyboard template: inserts the node and moves the caret into its first
// empty slot. When the template takes a base (superscript, subscript) and the
// caret follows content, that content moves into the base.
export function insertTemplate(doc, node, options = {}) {
  const copy = cloneNode(node)
  const baseSlot = options.baseSlot
  if (baseSlot && options.capturePrevious !== false && !hasSelection(doc) && isEmptyRow(getSlot(copy, baseSlot))) {
    const r = caretRow(doc)
    const end = doc.caret.offset
    const start = precedingTemplateBase(r, end)
    if (start < end) {
      copy[baseSlot] = { type: 'row', children: r.children.splice(start, end - start) }
      doc.caret.offset = start
      normalize(r)
    }
  }
  if (hasSelection(doc)) {
    const nested = options.selectionSlotPath && rowAt({ type: 'row', children: [copy] },
      options.selectionSlotPath.map(slot => ({ index: 0, slot })))
    const picked = (baseSlot || nested) && selectedExpression(doc)
    deleteExpressionSelection(doc)
    if (picked && nested) nested.children = picked.children
    else if (picked) copy[baseSlot] = picked
  }
  const path = clonePath(doc.caret.path)
  insertNodes(doc, [copy])
  const index = doc.caret.offset - 1
  const target = options.focusSlotPath?.map((slot, i) => ({ index: i === 0 ? index : 0, slot }))
  const focusedRow = target && rowAt(doc.root, path.concat(target))
  if (focusedRow && isEmptyRow(focusedRow)) {
    setCaret(doc, path.concat(target), 0)
  } else {
    const slot = firstEmptySlot(copy)
    if (slot) enterSlot(doc, path, index, slot)
  }
  clearSelection(doc)
  return doc
}

// The closest integral owns the command, even if the caret is inside a
// fraction or another editor structure. Populated bounds are never erased.
export function toggleIntegralBounds(doc) {
  for (let path = doc.caret.path; path.length; path = path.slice(0, -1)) {
    const parent = parentOf(doc.root, path)
    const node = parent?.node
    if (node?.type !== 'bigop' || node.op !== 'integral') continue
    const surrounding = path.slice(0, -1)
    if (node.lower !== undefined || node.upper !== undefined) {
      if ((node.lower !== undefined && !isEmptyRow(node.lower)) ||
          (node.upper !== undefined && !isEmptyRow(node.upper))) return false
      delete node.lower
      delete node.upper
      setCaret(doc, [...surrounding, { index: parent.index, slot: 'body' }], 0)
    } else {
      node.lower = emptyRow()
      node.upper = emptyRow()
      setCaret(doc, [...surrounding, { index: parent.index, slot: 'lower' }], 0)
    }
    return true
  }
  return false
}

function structureIsEmpty(node) {
  return slotNames(node).every(name => {
    const slot = getSlot(node, name)
    return !slot || isEmptyRow(slot)
  })
}

function lastSlot(node) {
  const names = slotNames(node)
  return names[names.length - 1]
}

function firstSlot(node) {
  return slotNames(node)[0]
}

export function deleteBackward(doc) {
  if (deleteSelection(doc)) return doc
  const r = caretRow(doc)
  const path = doc.caret.path
  if (doc.caret.offset > 0 && !isEmptyRow(r)) {
    const prev = r.children[doc.caret.offset - 1]
    if (prev.type === 'token') {
      r.children.splice(doc.caret.offset - 1, 1)
      doc.caret.offset -= 1
      normalize(r)
      if (isEmptyRow(r)) doc.caret.offset = 0
    } else if (structureIsEmpty(prev)) {
      r.children.splice(doc.caret.offset - 1, 1)
      doc.caret.offset -= 1
      normalize(r)
      if (isEmptyRow(r)) doc.caret.offset = 0
    } else {
      enterSlot(doc, path, doc.caret.offset - 1, lastSlot(prev), true)
    }
    return doc
  }
  if (path.length === 0) return doc
  const parent = parentOf(doc.root, path)
  if (isEmptyRow(r) && structureIsEmpty(parent.node)) {
    parent.row.children.splice(parent.index, 1)
    normalize(parent.row)
    doc.caret = pos(path.slice(0, -1), parent.index)
    if (isEmptyRow(parent.row)) doc.caret.offset = 0
    return doc
  }
  // Leave the slot to just before the structure.
  doc.caret = pos(path.slice(0, -1), parent.index)
  return doc
}

export function deleteForward(doc) {
  if (deleteSelection(doc)) return doc
  const r = caretRow(doc)
  const path = doc.caret.path
  if (!isEmptyRow(r) && doc.caret.offset < r.children.length) {
    const next = r.children[doc.caret.offset]
    if (next.type === 'token' || structureIsEmpty(next)) {
      r.children.splice(doc.caret.offset, 1)
      normalize(r)
      if (isEmptyRow(r)) doc.caret.offset = 0
    } else {
      enterSlot(doc, path, doc.caret.offset, firstSlot(next))
    }
    return doc
  }
  if (path.length === 0) return doc
  const parent = parentOf(doc.root, path)
  if (isEmptyRow(r) && structureIsEmpty(parent.node)) {
    parent.row.children.splice(parent.index, 1)
    normalize(parent.row)
    doc.caret = pos(path.slice(0, -1), parent.index)
    if (isEmptyRow(parent.row)) doc.caret.offset = 0
    return doc
  }
  doc.caret = pos(path.slice(0, -1), parent.index + 1)
  return doc
}

function exitSlot(doc, side) {
  const path = doc.caret.path
  const parent = parentOf(doc.root, path)
  const names = slotNames(parent.node)
  const at = names.indexOf(parent.slot)
  if (side < 0 && at > 0) {
    enterSlot(doc, path.slice(0, -1), parent.index, names[at - 1], true)
    return
  }
  if (side > 0 && at < names.length - 1) {
    enterSlot(doc, path.slice(0, -1), parent.index, names[at + 1])
    return
  }
  doc.caret = pos(path.slice(0, -1), side < 0 ? parent.index : parent.index + 1)
}

export function moveLeft(doc) {
  if (hasSelection(doc)) {
    const range = selectionRange(doc)
    doc.caret = pos(range.start.path, range.start.offset)
    clearSelection(doc)
    return doc
  }
  clearSelection(doc)
  const r = caretRow(doc)
  const path = doc.caret.path
  if (doc.caret.offset > 0 && !isEmptyRow(r)) {
    const prev = r.children[doc.caret.offset - 1]
    if (prev.type === 'token') doc.caret.offset -= 1
    else enterSlot(doc, path, doc.caret.offset - 1, lastSlot(prev), true)
    return doc
  }
  if (path.length > 0) exitSlot(doc, -1)
  return doc
}

export function moveRight(doc) {
  if (hasSelection(doc)) {
    const range = selectionRange(doc)
    doc.caret = pos(range.end.path, range.end.offset)
    clearSelection(doc)
    return doc
  }
  clearSelection(doc)
  const r = caretRow(doc)
  const path = doc.caret.path
  if (!isEmptyRow(r) && doc.caret.offset < r.children.length) {
    const next = r.children[doc.caret.offset]
    if (next.type === 'token') doc.caret.offset += 1
    else enterSlot(doc, path, doc.caret.offset, firstSlot(next))
    return doc
  }
  if (path.length > 0) exitSlot(doc, 1)
  return doc
}

// Vertical neighbour slot inside the same structure, if any.
function verticalTarget(node, slot, dir) {
  if (node.type === 'matrix') {
    const [, r, c] = slot.split(':').map(Number)
    const nr = r + dir
    if (nr < 0 || nr >= node.rows) return null
    return 'cell:' + nr + ':' + c
  }
  if (node.type === 'frac') {
    if (slot === 'numerator' && dir > 0) return 'denominator'
    if (slot === 'denominator' && dir < 0) return 'numerator'
    return null
  }
  if (node.type === 'sup' || node.type === 'sub' || node.type === 'subsup' || node.type === 'logbase') {
    const names = slotNames(node)
    if (slot === 'base') {
      if (dir < 0 && names.includes('upper')) return 'upper'
      if (dir > 0 && names.includes('lower')) return 'lower'
      return null
    }
    return 'base'
  }
  if (node.type === 'nthroot') {
    if (slot === 'index' && dir > 0) return 'radicand'
    if (slot === 'radicand' && dir < 0) return 'index'
    return null
  }
  if (node.type === 'bigop') {
    if (slot === 'body') {
      if (dir < 0 && node.upper !== undefined) return 'upper'
      if (dir > 0 && node.lower !== undefined) return 'lower'
      return null
    }
    if (slot === 'upper' && dir > 0) return 'body'
    if (slot === 'lower' && dir < 0) return 'body'
    return null
  }
  if (node.type === 'derivative') {
    if (slot === 'body' && dir < 0 && node.order !== undefined) return 'order'
    if (slot === 'order' && dir > 0) return 'body'
    return null
  }
  if (node.type === 'piecewise') {
    const order = slotNames(node)
    const lines = []
    for (const name of order) {
      const line = name === 'otherwise' ? 'otherwise' : name.split(':')[1]
      if (!lines.includes(line)) lines.push(line)
    }
    const line = slot === 'otherwise' ? 'otherwise' : slot.split(':')[1]
    const kind = slot === 'otherwise' ? 'value' : slot.split(':')[0]
    const at = lines.indexOf(line) + dir
    if (at < 0 || at >= lines.length) return null
    const target = lines[at]
    if (target === 'otherwise') return 'otherwise'
    const same = kind + ':' + target
    return order.includes(same) ? same : 'value:' + target
  }
  return null
}

function moveVertical(doc, dir) {
  clearSelection(doc)
  let path = clonePath(doc.caret.path)
  let offset = doc.caret.offset
  while (path.length > 0) {
    const parent = parentOf(doc.root, path)
    const target = verticalTarget(parent.node, parent.slot, dir)
    if (target) {
      const targetPath = path.slice(0, -1).concat([{ index: parent.index, slot: target }])
      const r = rowAt(doc.root, targetPath)
      doc.caret = pos(targetPath, Math.min(offset, endOffset(r)))
      return doc
    }
    offset = parent.index
    path = path.slice(0, -1)
  }
  return doc
}

export function moveUp(doc) {
  return moveVertical(doc, -1)
}

export function moveDown(doc) {
  return moveVertical(doc, 1)
}

export function setCaret(doc, path, offset) {
  const r = rowAt(doc.root, path)
  if (!r) throw new Error('caret path does not resolve')
  doc.caret = pos(path, Math.max(0, Math.min(offset, endOffset(r))))
  clearSelection(doc)
  return doc
}

export function setSelection(doc, anchor, focus) {
  if (!rowAt(doc.root, anchor.path) || !rowAt(doc.root, focus.path)) throw new Error('selection path does not resolve')
  doc.anchor = pos(anchor.path, anchor.offset)
  doc.caret = pos(focus.path, focus.offset)
  if (samePos(doc.anchor, doc.caret)) doc.anchor = null
  return doc
}

export function selectAll(doc) {
  doc.anchor = pos([], 0)
  doc.caret = pos([], endOffset(doc.root))
  if (samePos(doc.anchor, doc.caret)) doc.anchor = null
  return doc
}

// Children covered by a selection inside one row, or null.
export function selectedNodes(doc) {
  const range = selectionRange(doc)
  if (!range || !samePath(range.start.path, range.end.path)) return null
  const r = rowAt(doc.root, range.start.path)
  if (isEmptyRow(r)) return []
  return r.children.slice(range.start.offset, range.end.offset).map(cloneNode)
}

// Wraps the selection in a structure. kind: frac, sqrt, nthroot, sup, paren,
// bracket, abs, floor, ceil. Without a selection the wrapper is inserted
// empty. The caret lands in the wrapper's first empty slot, or after the
// wrapper when every slot is filled.
export function wrapSelection(doc, kind, make) {
  const picked = selectedNodes(doc)
  const wrapper = make(picked && picked.length ? picked : undefined)
  if (picked && picked.length) deleteSelection(doc)
  const path = clonePath(doc.caret.path)
  insertNodes(doc, [wrapper])
  const index = doc.caret.offset - 1
  const slot = firstEmptySlot(wrapper)
  if (slot) enterSlot(doc, path, index, slot)
  clearSelection(doc)
  return doc
}

// A matrix action belongs to the innermost matrix that actually owns a
// cell in the caret path, not a sibling or a matrix enclosing that one.
export function matrixCellAt(doc, position = doc.caret) {
  let row = doc.root, cell = null
  for (const [depth, { index, slot }] of position.path.entries()) {
    const value = row.children[index]
    if (!value) return null
    row = getSlot(value, slot)
    if (!row) return null
    if (value.type === 'matrix') {
      const [, r, c] = slot.split(':')
      cell = { value, r: Number(r), c: Number(c), depth, index }
    }
  }
  return cell
}

function hasMatrixCellSelection(doc, cell) {
  if (!hasSelection(doc)) return true
  const anchor = matrixCellAt(doc, doc.anchor)
  return anchor?.value === cell.value && anchor.r === cell.r && anchor.c === cell.c
}

export function resizeMatrix(doc, axis, delta) {
  const cell = matrixCellAt(doc)
  if (!cell || !hasMatrixCellSelection(doc, cell) || !['row', 'column'].includes(axis) || ![1, -1].includes(delta)) return false
  const { value, r, c, depth, index } = cell
  let nextR = r, nextC = c
  if (axis === 'row') {
    if (delta > 0) {
      if (value.rows >= MATRIX_EDIT_LIMIT) return false
      value.cells.splice(++nextR, 0, Array.from({ length: value.cols }, () => emptyRow()))
    } else {
      if (value.rows === 1) return false
      value.cells.splice(r, 1)
      nextR = Math.min(r, value.rows - 2)
    }
    value.rows += delta
  } else {
    if (delta > 0) {
      if (value.cols >= MATRIX_EDIT_LIMIT) return false
      nextC++
      for (const line of value.cells) line.splice(nextC, 0, emptyRow())
    } else {
      if (value.cols === 1) return false
      for (const line of value.cells) line.splice(c, 1)
      nextC = Math.min(c, value.cols - 2)
    }
    value.cols += delta
  }
  return setCaret(doc, [...doc.caret.path.slice(0, depth), { index, slot: `cell:${nextR}:${nextC}` }], 0)
}

// All rows are prepared before editing. An out-of-bounds grid is never
// clipped and never rewrites the surrounding expression.
export function pasteMatrixCells(doc, cells) {
  const cell = matrixCellAt(doc)
  const width = cells[0]?.length
  if (!cell || !hasMatrixCellSelection(doc, cell) || !width ||
      cells.some(line => line.length !== width || line.some(hasMatrixCellSeparator))) return false
  const { value, r, c, depth, index } = cell
  if (r + cells.length > value.rows || c + width > value.cols) return false
  for (const [dr, line] of cells.entries()) {
    for (const [dc, row] of line.entries()) value.cells[r + dr][c + dc] = cloneNode(row)
  }
  const lastR = r + cells.length - 1, lastC = c + width - 1
  const path = [...doc.caret.path.slice(0, depth), { index, slot: `cell:${lastR}:${lastC}` }]
  return setCaret(doc, path, endOffset(value.cells[lastR][lastC]))
}

// Matrix tabs visit filled as well as empty cells. A null result means
// the caret is outside a matrix; false lets the browser move focus at edges.
export function moveMatrixCellByTab(doc, direction) {
  const cell = matrixCellAt(doc)
  if (!cell) return null
  const { value, r, c, depth, index } = cell
  const next = r * value.cols + c + direction
  if (next < 0 || next >= value.rows * value.cols) return false
  const slot = `cell:${Math.floor(next / value.cols)}:${next % value.cols}`
  setCaret(doc, [...doc.caret.path.slice(0, depth), { index, slot }], 0)
  return true
}

// Tab follows reading order and releases native focus at either end.
export function placeholderPositions(doc) {
  const out = []
  function visit(row, path) {
    if (isEmptyRow(row)) {
      if (path.length) out.push({ path, offset: 0 })
      return
    }
    for (const [index, node] of row.children.entries()) {
      for (const slot of slotNames(node)) {
        visit(getSlot(node, slot), [...path, { index, slot }])
      }
    }
  }
  visit(doc.root, [])
  return out
}

export function movePlaceholder(doc, direction) {
  const positions = placeholderPositions(doc)
  if (direction < 0) positions.reverse()
  const next = positions.find(pos => direction * comparePositions(doc, pos, doc.caret) > 0)
  if (!next) return false
  setCaret(doc, next.path, next.offset)
  return true
}

function moveVerticalEdge(doc, dir) {
  // Outward movement crosses the edge of a fraction or script rather
  // than trapping the caret in the last vertical slot.
  if (doc.caret.path.length) {
    const parent = parentOf(doc.root, doc.caret.path)
    if (['frac', 'sup', 'sub', 'subsup'].includes(parent.node.type)) {
      const before = dir < 0
      doc.caret = pos(doc.caret.path.slice(0, -1), parent.index + (before ? 0 : 1))
      return doc
    }
  }
  const r = caretRow(doc)
  const candidates = dir < 0 ? [doc.caret.offset, doc.caret.offset - 1] : [doc.caret.offset - 1, doc.caret.offset]
  for (const index of candidates) {
    const node = r.children[index]
    if (!node) continue
    const slot = node.type === 'frac' ? (dir < 0 ? 'numerator' : 'denominator')
      : node.type === 'sup' || node.type === 'subsup' ? (dir < 0 ? 'upper' : node.type === 'subsup' ? 'lower' : null)
      : node.type === 'sub' && dir > 0 ? 'lower' : null
    if (slot) {
      enterSlot(doc, doc.caret.path, index, slot, index < doc.caret.offset)
      break
    }
  }
  return doc
}

const ARROWS = new Map([
  ['ArrowLeft', moveLeft], ['ArrowRight', moveRight],
  ['ArrowUp', moveUp], ['ArrowDown', moveDown],
])

export function moveArrow(doc, key, extend = false) {
  const move = ARROWS.get(key)
  if (!move) return false
  const start = doc.anchor || doc.caret
  const anchor = extend ? pos(start.path, start.offset) : null
  if (extend) doc.anchor = null
  const before = pos(doc.caret.path, doc.caret.offset)
  move(doc)
  if (samePos(doc.caret, before) && (key === 'ArrowUp' || key === 'ArrowDown')) {
    moveVerticalEdge(doc, key === 'ArrowUp' ? -1 : 1)
  }
  if (anchor) setSelection(doc, anchor, doc.caret)
  return true
}

// For a selection spanning different slots, the shared containing expression
// is the atomic unit. The live anchor/focus remain fine-grained so reversing
// the drag or Shift-arrow can shrink back into the original slot.
export function selectionEnvelope(doc) {
  const range = selectionRange(doc)
  if (!range) return null
  const { start, end } = range
  let depth = 0
  while (depth < start.path.length && depth < end.path.length &&
    start.path[depth].index === end.path[depth].index && start.path[depth].slot === end.path[depth].slot) depth++
  return {
    path: start.path.slice(0, depth),
    from: depth < start.path.length ? start.path[depth].index : start.offset,
    to: depth < end.path.length ? end.path[depth].index + 1 : end.offset,
  }
}

export function selectedExpression(doc) {
  const range = selectionEnvelope(doc)
  if (!range || range.from === range.to) return null
  const source = rowAt(doc.root, range.path)
  return { type: 'row', children: source.children.slice(range.from, range.to).map(cloneNode) }
}

// Unlike the low-level partial-slot delete, editor selections display and
// delete the same whole expression when crossing between slots.
export function deleteExpressionSelection(doc) {
  const range = selectionEnvelope(doc)
  if (!range || range.from === range.to) return false
  const r = rowAt(doc.root, range.path)
  removeRange(r, range.from, range.to)
  setCaret(doc, range.path, range.from)
  return true
}

export function backspaceExpression(doc) {
  if (deleteExpressionSelection(doc)) return doc
  const path = doc.caret.path
  const active = caretRow(doc)
  if (doc.caret.offset > 0) {
    const index = doc.caret.offset - 1
    const previous = active.children[index]
    if (previous?.type === 'token' && !previous[GREEK_KEY_TOKEN] && ['identifier', 'number'].includes(previous.kind)) {
      const glyphs = [...previous.value]
      if (glyphs.length > 1) {
        active.children[index] = token(glyphs.slice(0, -1).join(''), previous.kind)
        return doc
      }
    }
    return deleteBackward(doc)
  }
  if (path.length === 0) return doc
  const parent = parentOf(doc.root, path)
  if (parent.slot === 'body' && isEmptyRow(active) && keyboardCallHead(parent)) {
    removeRange(parent.row, parent.index - 1, parent.index + 1)
    setCaret(doc, path.slice(0, -1), parent.index - 1)
    return doc
  }
  // Cancel empty bases without exporting the keyboard's preset mark.
  // A user-edited exponent is still ordinary content.
  const upper = parent.node.type === 'sup' ? parent.node.upper.children : null
  if (parent.slot === 'base' && isEmptyRow(active) && (presetPostfix(parent.node) || (upper?.length === 1 && upper[0][SQUARE_DEFAULT_EXPONENT]))) {
    removeRange(parent.row, parent.index, parent.index + 1)
    setCaret(doc, path.slice(0, -1), parent.index)
    return doc
  }
  const numerator = parent.node.type === 'frac' ? parent.node.numerator.children : null
  if (parent.slot === 'denominator' && isEmptyRow(active) && numerator?.length === 1 &&
      numerator[0][RECIPROCAL_DEFAULT_NUMERATOR]) {
    removeRange(parent.row, parent.index, parent.index + 1)
    setCaret(doc, path.slice(0, -1), parent.index)
    return doc
  }
  const peel = ['frac', 'sub', 'sup', 'subsup'].includes(parent.node.type) && isEmptyRow(active) ||
    ['sqrt', 'paren', 'bracket', 'abs', 'floor', 'ceil', 'overline', 'vector'].includes(parent.node.type)
  if (!peel || structureIsEmpty(parent.node)) return deleteBackward(doc)
  const nodes = []
  let offset = 0
  for (const name of slotNames(parent.node)) {
    if (name === parent.slot) offset = nodes.length
    const slot = getSlot(parent.node, name)
    if (!isEmptyRow(slot)) nodes.push(...slot.children)
  }
  parent.row.children.splice(parent.index, 1, ...nodes)
  normalize(parent.row)
  setCaret(doc, path.slice(0, -1), parent.index + offset)
  return doc
}

const LOGIC_BOUNDARIES = new Set(LOGIC_INFIX_GLYPHS + LOGIC_PREFIX_GLYPHS)
const TERM_BOUNDARIES = new Set(['+', '-', '=', '<', '>', '<=', '>=', '!=', ',', ';', ...LOGIC_BOUNDARIES])

export function insertNotation(doc, key) {
  if (!['/', '^', '_'].includes(key)) return false
  const selected = selectedExpression(doc)
  if (selected) deleteExpressionSelection(doc)
  const r = caretRow(doc)
  const end = doc.caret.offset
  let start = end
  if (!selected && end > 0 && !LOGIC_BOUNDARIES.has(r.children[end - 1].value)) {
    start--
    if (key === '/') {
      while (start > 0 && !TERM_BOUNDARIES.has(r.children[start - 1].value)) start--
      const previous = r.children[start - 1]
      const before = r.children[start - 2]
      if (previous && ['+', '-'].includes(previous.value) &&
        (!before || before.kind === 'operator' || before.value === ',')) start--
    } else if (r.children[start].value === '!' && start > 0) {
      start--
    }
  }
  const picked = selected ? selected.children : r.children.slice(start, end)
  const base = picked.length ? { type: 'row', children: picked } : undefined
  let node
  let slot
  if (key === '/') {
    node = frac(base)
    slot = base ? 'denominator' : 'numerator'
  } else if (key === '^' && picked.length === 1 && picked[0].type === 'sub') {
    node = subsup(picked[0].base, picked[0].lower)
    slot = 'upper'
  } else if (key === '_' && picked.length === 1 && picked[0].type === 'sup') {
    node = subsup(picked[0].base, undefined, picked[0].upper)
    slot = 'lower'
  } else {
    node = key === '^' ? sup(base) : sub(base)
    slot = base ? key === '^' ? 'upper' : 'lower' : 'base'
  }
  if (isEmptyRow(r)) r.children.splice(0, 1, node)
  else r.children.splice(start, end - start, node)
  enterSlot(doc, doc.caret.path, start, slot)
  clearSelection(doc)
  return true
}

export class EditorHistory {
  constructor(limit = 80) {
    this.limit = limit
    this.past = []
    this.future = []
  }

  snapshot(state) {
    return { value: state.value, doc: cloneDocument(state.doc) }
  }

  record(state) {
    this.future.length = 0
    this.push(this.past, state)
  }

  push(stack, state) {
    stack.push(this.snapshot(state))
    if (stack.length > this.limit) stack.shift()
  }

  undo(current) {
    if (!this.past.length) return null
    this.push(this.future, current)
    return this.past.pop()
  }

  redo(current) {
    if (!this.future.length) return null
    this.push(this.past, current)
    return this.future.pop()
  }

  reset() {
    this.past.length = 0
    this.future.length = 0
  }
}

export function replaceExpression(doc, source) {
  if (!source || isEmptyRow(source)) return false
  deleteExpressionSelection(doc)
  insertNodes(doc, source.children)
  return true
}

function joinedTypedToken(left, right) {
  if (left?.type !== 'token' || right?.type !== 'token' || left[GREEK_KEY_TOKEN] || right[GREEK_KEY_TOKEN]) return null
  const combined = left.value + right.value
  if (['<=', '>=', '!='].includes(combined)) return token(combined, 'operator')
  const isWord = kind => kind === 'identifier' || kind === 'symbol'
  if (isWord(left.kind) && isWord(right.kind) && /^[A-Za-z]+$/.test(combined)) {
    return token(combined, typingWordKind(combined))
  }
  if (left.kind === 'number' && right.kind === 'number' && /^\d*(?:\.\d*)?$/.test(combined)) {
    return token(combined, 'number')
  }
  return null
}

// Merge ordinary keystrokes within a typed word or number; pasting a
// structured expression uses replaceExpression and preserves its boundaries.
export function insertTypedExpression(doc, source, singleCharacter = false) {
  if (!replaceExpression(doc, source)) return false
  if (!singleCharacter || source.children.length !== 1 || source.children[0].type !== 'token') return true
  const r = caretRow(doc)
  let index = doc.caret.offset - 1
  const left = r.children[index - 1]
  const inserted = r.children[index]
  const combined = joinedTypedToken(left, inserted)
  if (combined) {
    r.children.splice(index - 1, 2, combined)
    index--
    doc.caret.offset--
  }
  const focus = r.children[index]
  const right = r.children[index + 1]
  const next = joinedTypedToken(focus, right)
  if (next) r.children.splice(index, 2, next)
  return true
}

// Keypad digits take the same typed-token path as physical entry; repeated
// clicks form a single literal, not adjacent number operands.
export function insertScientificDigit(doc, digit) {
  if (typeof digit !== 'string' || !/^[0-9]$/.test(digit)) return false
  return insertTypedExpression(doc, { children: [token(digit, 'number')] }, true)
}

// A standalone decimal starts at 0.; an active number can only have
// one decimal separator. Look after removing a selection so replacement of
// a whole number can still start a new literal.
export function insertScientificDecimal(doc) {
  const next = cloneDocument(doc)
  deleteExpressionSelection(next)
  const r = caretRow(next)
  const left = r.children[next.caret.offset - 1]
  const right = r.children[next.caret.offset]
  const leftNumber = left?.type === 'token' && left.kind === 'number'
  const rightNumber = right?.type === 'token' && right.kind === 'number'
  if ((leftNumber && left.value.includes('.')) || (rightNumber && right.value.includes('.'))) return false
  const literal = leftNumber ? '.' : '0.'
  insertTypedExpression(next, { children: [token(literal, 'number')] }, true)
  Object.assign(doc, next)
  return true
}

const FACTORIAL_GROUPED_OPERANDS = new Set(['frac', 'sup', 'sub', 'subsup'])

function factorialBaseNeedsGroup(nodes) {
  let end = nodes.length
  while (end > 0 && nodes[end - 1].type === 'token' && nodes[end - 1].value === '!') end--
  if (end === 1) return FACTORIAL_GROUPED_OPERANDS.has(nodes[0].type)
  return !(end === 2 && isCallPair(nodes[0], nodes[1]))
}

// The parser binds postfix factorial before powers and division. A keypad
// press after a completed structured operand must therefore group that
// operand; do not change the serialization of ordinary typed keystrokes.
export function insertScientificFactorial(doc) {
  const mark = token('!', 'symbol')
  const selection = selectedExpression(doc)
  if (selection) {
    const nodes = selection.children
    deleteExpressionSelection(doc)
    insertNodes(doc, [...(factorialBaseNeedsGroup(nodes) ? [paren(nodes)] : nodes), mark])
    return true
  }
  const r = caretRow(doc)
  const end = doc.caret.offset
  const start = precedingTemplateBase(r, end)
  if (start === end) return false
  const nodes = r.children.slice(start, end)
  if (factorialBaseNeedsGroup(nodes)) {
    r.children.splice(start, end - start)
    normalize(r)
    doc.caret.offset = start
    insertNodes(doc, [paren(nodes), mark])
  } else {
    insertNodes(doc, [mark])
  }
  return true
}

export function clearScientificExpression(doc) {
  if (isEmptyRow(doc.root)) return false
  doc.root = emptyRow()
  setCaret(doc, [], 0)
  return true
}

const DELIMITER_OPENERS = new Map([['(', paren], ['[', bracket], ['|', abs], ['√', sqrt]])
const PAREN_FUNCTIONS = new Map([['sqrt', sqrt], ['floor', floor], ['ceil', ceil]])
const DELIMITER_ENDS = new Map([
  [')', new Set(['paren', 'sqrt', 'floor', 'ceil'])],
  [']', new Set(['bracket'])],
  ['|', new Set(['abs'])],
])

export function insertExpressionDelimiter(doc, key) {
  const closing = DELIMITER_ENDS.get(key)
  if (closing && !hasSelection(doc)) {
    // A closer leaves the nearest matching wrapper even when the caret
    // inside it has descended into a fraction or an exponent.
    for (let depth = doc.caret.path.length; depth > 0; depth--) {
      const path = doc.caret.path.slice(0, depth)
      const parent = parentOf(doc.root, path)
      if (closing.has(parent.node.type)) {
        setCaret(doc, path.slice(0, -1), parent.index + 1)
        return true
      }
    }
  }
  const opener = DELIMITER_OPENERS.get(key)
  if (!opener) return false
  const selected = selectedExpression(doc)
  if (selected) deleteExpressionSelection(doc)
  const path = doc.caret.path
  const target = caretRow(doc)
  let index = doc.caret.offset
  let make = opener
  const previous = target.children[index - 1]
  if (key === '(' && !selected && previous?.type === 'token' && previous.kind === 'identifier') {
    const specialized = PAREN_FUNCTIONS.get(previous.value)
    if (specialized) {
      target.children.splice(--index, 1)
      doc.caret.offset = index
      normalize(target)
      make = specialized
    }
  }
  const node = make(selected || undefined)
  insertNodes(doc, [node])
  enterSlot(doc, path, index, slotNames(node)[0], !!selected)
  return true
}
