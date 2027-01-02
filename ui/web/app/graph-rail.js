// Model helpers for the graph expression list. No DOM or engine calls here.
import { POINT_LABEL_DEFAULTS } from './graph-points.js'
import { esc, mathHtml } from './mathfmt.js'
export const GRAPH_ITEM_TYPES = Object.freeze([
  Object.freeze({ id: 'expression', label: 'Expression', key: 'e' }),
  Object.freeze({ id: 'note', label: 'Note', key: 'n' }),
  Object.freeze({ id: 'table', label: 'Table', key: 't' }),
  Object.freeze({ id: 'folder', label: 'Folder', key: 'f' }),
  Object.freeze({ id: 'image', label: 'Image', key: 'i' }),
])

export function graphItemType(id) {
  return GRAPH_ITEM_TYPES.find(type => type.id === id)
}

export function isGraphExpression(row) {
  return row.type === 'expression'
}
export function appendGraphRow(state, source = '', opts = {}) {
  const type = opts.type ?? 'expression'
  if (!graphItemType(type)) throw new RangeError('Unknown graph item type: ' + type)
  const used = new Set(state.rows.map(row => row.color))
  let color = 0
  while (used.has(color) && color < 64) color++
  const row = {
    id: state.nextId++, number: state.nextNumber++, type, source, color: opts.color ?? color,
    parentId: null, visible: true, dashed: !!opts.dashed, label: opts.label || '', cache: null, key: '',
    pointLabel: { ...POINT_LABEL_DEFAULTS },
    ...(type === 'table' ? { pointTable: [{ x: '', y: '' }] } : {}),
  }
  if (type === 'folder') Object.assign(row, { title: '', collapsed: false })
  state.rows.push(row)
  return row
}

export function visibilityLabel(row) {
  const label = isGraphExpression(row) ? 'curve' : graphItemType(row.type).label.toLowerCase()
  return (row.visible ? 'Hide ' : 'Show ') + label + ' ' + row.number
}

export function toggleGraphRow(row) {
  row.visible = !row.visible
  return row.visible
}

export function graphMenuIndex(index, key, count) {
  if (count <= 0) return null
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'ArrowDown') return (index + 1) % count
  if (key === 'ArrowUp') return index < 0 ? count - 1 : (index + count - 1) % count
  return null
}

export function graphItemForKey(key) {
  return GRAPH_ITEM_TYPES.find(type => type.key === key.toLowerCase())
}

export function moveGraphRow(rows, id, to) {
  const from = rows.findIndex(row => row.id === id)
  if (from < 0 || !Number.isInteger(to) || to < 0 || to >= rows.length || from === to) return false
  const [row] = rows.splice(from, 1)
  rows.splice(to, 0, row)
  return true
}

// The insertion index is measured after omitting the moving row.
export function graphDropIndex(rects, id, y) {
  if (!Number.isFinite(y)) return null
  const choices = rects.filter(rect => rect.id !== id)
  const before = choices.findIndex(rect => y < (rect.top + rect.bottom) / 2)
  return before < 0 ? choices.length : before
}

export function graphRailScrollStep(top, bottom, y) {
  if (y < top || y >= bottom || bottom <= top) return 0
  const edge = Math.min(36, (bottom - top) / 4)
  if (y < top + edge) return -Math.ceil((1 - (y - top) / edge) * 14)
  if (y > bottom - edge) return Math.ceil((1 - (bottom - y) / edge) * 14)
  return 0
}


export function graphFolderOf(rows, row) {
  return row.parentId == null ? undefined
    : rows.find(parent => parent.id === row.parentId && parent.type === 'folder')
}

export function graphFolderMembers(rows, folder) {
  return folder.type === 'folder' ? rows.filter(row => row.parentId === folder.id) : []
}


// Root-level folder rows and their shallow children are one contiguous block.
function graphFolderEnd(rows, folder) {
  let end = rows.indexOf(folder) + 1
  while (rows[end]?.parentId === folder.id) end++
  return end
}

export function moveIntoGraphFolder(rows, id, folderId) {
  const row = rows.find(item => item.id === id)
  const folder = rows.find(item => item.id === folderId)
  if (!row || row.type === 'folder' || folder?.type !== 'folder' ||
      folder.parentId != null || row.parentId === folderId) return false
  rows.splice(rows.indexOf(row), 1)
  row.parentId = folder.id
  rows.splice(graphFolderEnd(rows, folder), 0, row)
  return true
}

export function moveOutOfGraphFolder(rows, id) {
  const row = rows.find(item => item.id === id)
  const folder = row && graphFolderOf(rows, row)
  if (!folder || row.type === 'folder') return false
  rows.splice(rows.indexOf(row), 1)
  row.parentId = null
  rows.splice(graphFolderEnd(rows, folder), 0, row)
  return true
}

// Before/after a root folder means outside the entire folder; next to a
// child means inside its folder unless the moving item is itself a folder.
export function placeGraphItem(rows, id, targetId, where) {
  if (where === 'inside') return moveIntoGraphFolder(rows, id, targetId)
  const row = rows.find(item => item.id === id)
  const target = rows.find(item => item.id === targetId)
  if (!row || !target || row === target || !['before', 'after'].includes(where)) return false

  const movingFolder = row.type === 'folder'
  const targetFolder = graphFolderOf(rows, target)
  if (movingFolder && targetFolder === row) return false
  const anchor = movingFolder && targetFolder ? targetFolder : target
  const from = rows.indexOf(row)
  const end = movingFolder ? graphFolderEnd(rows, row) : from + 1
  const to = where === 'before' ? rows.indexOf(anchor)
    : anchor.type === 'folder' ? graphFolderEnd(rows, anchor) : rows.indexOf(anchor) + 1
  const scope = movingFolder ? null : targetFolder?.id ?? null
  if ((to === from || to === end) && row.parentId === scope) return false

  const moving = rows.splice(from, end - from)
  row.parentId = scope
  rows.splice(to <= from ? to : to - moving.length, 0, ...moving)
  return true
}

export function removeGraphItem(rows, id) {
  const index = rows.findIndex(row => row.id === id)
  if (index < 0) return -1
  const [row] = rows.splice(index, 1)
  for (const child of graphFolderMembers(rows, row)) child.parentId = null
  return index
}

export function graphRowInRail(rows, row) {
  return !graphFolderOf(rows, row)?.collapsed
}

export function graphRowShown(rows, row) {
  return row.visible && graphFolderOf(rows, row)?.visible !== false
}

// Rectangles carry only visible rows. The middle half of a folder header
// accepts a child; its edges still allow a root-level reorder.
export function graphDropTarget(rows, rects, id, y) {
  if (!Number.isFinite(y)) return null
  const moving = rows.find(row => row.id === id)
  if (!moving) return null
  // A small drag inside the grabbed row is not a request to cross a
  // folder boundary. Its visible children are part of a grabbed folder.
  const inMovingBlock = rects.some(rect => {
    if (y < rect.top || y >= rect.bottom) return false
    if (rect.id === id) return true
    const item = moving.type === 'folder' && rows.find(row => row.id === rect.id)
    return item && item.parentId === id && graphRowInRail(rows, item)
  })
  if (inMovingBlock) return null
  let last
  for (const rect of rects) {
    const item = rows.find(row => row.id === rect.id)
    if (!item || item === moving || rect.top >= rect.bottom || !graphRowInRail(rows, item) ||
        (moving.type === 'folder' && item.parentId === id)) continue
    if (y < rect.bottom) {
      const ratio = (y - rect.top) / (rect.bottom - rect.top)
      const where = moving.type !== 'folder' && item.type === 'folder' && ratio >= .25 && ratio < .75
        ? 'inside' : ratio < .5 ? 'before' : 'after'
      return { id: item.id, where }
    }
    last = item
  }
  if (!last) return null
  return { id: (graphFolderOf(rows, last) ?? last).id, where: 'after' }
}

export const GRAPH_NOTE_LIMIT = 2000

// Notes are always prose except for explicitly paired \( and \) markers.
export function graphNoteHtml(source) {
  const text = String(source).slice(0, GRAPH_NOTE_LIMIT)
  const inline = /\\\(([^\\\r\n]{1,120})\\\)/g
  let out = '', offset = 0
  for (const match of text.matchAll(inline)) {
    out += esc(text.slice(offset, match.index)) + mathHtml(match[1])
    offset = match.index + match[0].length
  }
  return out + esc(text.slice(offset))
}

export function graphKeyboardTarget(rows, row, key) {
  const siblings = rows.filter(item => item.parentId === row.parentId)
  const index = siblings.indexOf(row)
  if (index < 0) return null
  if (key === 'ArrowLeft') {
    const folder = graphFolderOf(rows, row)
    return folder ? { id: folder.id, where: 'after' } : null
  }
  if (key === 'ArrowRight') {
    if (row.type === 'folder' || row.parentId !== null) return null
    const folder = [siblings[index - 1], siblings[index + 1]].find(item => item?.type === 'folder')
    return folder ? { id: folder.id, where: 'inside' } : null
  }
  const offset = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0
  const target = offset && siblings[index + offset]
  return target ? { id: target.id, where: offset < 0 ? 'before' : 'after' } : null
}
