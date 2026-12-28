// Structured keyboard navigation. Tab keeps the normal browser focus order
// once there are no more placeholders in the requested direction.
import { getSlot, isEmptyRow, slotNames } from './math-doc.js'
import { comparePositions, moveDown, moveLeft, moveRight, moveUp, setCaret, setSelection } from './math-edit.js'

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

const ARROWS = new Map([
  ['ArrowLeft', moveLeft], ['ArrowRight', moveRight],
  ['ArrowUp', moveUp], ['ArrowDown', moveDown],
])

export function moveArrow(doc, key, extend = false) {
  const move = ARROWS.get(key)
  if (!move) return false
  const anchor = extend ? doc.anchor || doc.caret : null
  if (extend) doc.anchor = null
  move(doc)
  if (anchor) setSelection(doc, anchor, doc.caret)
  return true
}
