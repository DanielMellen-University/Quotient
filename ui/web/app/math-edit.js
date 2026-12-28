// QT-125: editing operations on the structured math document.
// Every operation keeps the invariants in docs/V2_ARCHITECTURE.md section 19
// and leaves the caret inside exactly one slot.

import {
  cloneNode, clonePath, emptyRow, getSlot, isEmptyRow, parentOf, placeholder,
  rowAt, samePath, samePos, slotNames, token,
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
  const before = samePath(a.path, f.path) ? a.offset <= f.offset : comparePaths(doc, a, f) <= 0
  return before ? { start: a, end: f } : { start: f, end: a }
}

// Document order comparison of two positions by walking both paths.
function comparePaths(doc, a, b) {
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
    // Across slots: clear every slot the selection touches between its ends,
    // then place the caret at the start.
    const startRow = rowAt(doc.root, range.start.path)
    removeRange(startRow, range.start.offset, startRow.children.length)
    const endRow = rowAt(doc.root, range.end.path)
    if (endRow) removeRange(endRow, 0, range.end.offset)
    doc.caret = pos(range.start.path, Math.min(range.start.offset, endOffset(startRow)))
    if (isEmptyRow(startRow)) doc.caret.offset = 0
  }
  clearSelection(doc)
  return true
}

function insertNodes(doc, nodes) {
  if (nodes.length === 0) return
  deleteSelection(doc)
  const r = caretRow(doc)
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

// First slot of a node that is still a placeholder, else its first slot.
export function firstEmptySlot(node) {
  const names = slotNames(node)
  for (const name of names) {
    const slot = getSlot(node, name)
    if (slot && isEmptyRow(slot)) return name
  }
  return names[0] || null
}

function enterSlot(doc, path, index, slot, atEnd = false) {
  const childPath = path.concat([{ index, slot }])
  const r = rowAt(doc.root, childPath)
  doc.caret = pos(childPath, atEnd ? endOffset(r) : 0)
}

// Keyboard template: inserts the node and moves the caret into its first
// empty slot. When the template takes a base (superscript, subscript) and the
// caret follows content, that content moves into the base.
export function insertTemplate(doc, node, options = {}) {
  const copy = cloneNode(node)
  const baseSlot = options.baseSlot
  if (baseSlot && !hasSelection(doc)) {
    const r = caretRow(doc)
    if (doc.caret.offset > 0 && !isEmptyRow(r)) {
      const prev = r.children[doc.caret.offset - 1]
      if (prev.type !== 'placeholder' && isEmptyRow(getSlot(copy, baseSlot))) {
        copy[baseSlot] = { type: 'row', children: [cloneNode(prev)] }
        r.children.splice(doc.caret.offset - 1, 1)
        doc.caret.offset -= 1
        normalize(r)
      }
    }
  }
  if (baseSlot && hasSelection(doc) && samePath(doc.anchor.path, doc.caret.path)) {
    const range = selectionRange(doc)
    const r = rowAt(doc.root, range.start.path)
    const picked = r.children.slice(range.start.offset, range.end.offset).map(cloneNode)
    deleteSelection(doc)
    copy[baseSlot] = { type: 'row', children: picked }
  }
  const path = clonePath(doc.caret.path)
  insertNodes(doc, [copy])
  const index = doc.caret.offset - 1
  const slot = firstEmptySlot(copy)
  if (slot) enterSlot(doc, path, index, slot)
  clearSelection(doc)
  return doc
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

