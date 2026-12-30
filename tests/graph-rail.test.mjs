import test from 'node:test'
import assert from 'node:assert/strict'
import { GraphView, curveColor } from '../ui/web/app/graph.js'
import { appendGraphRow, GRAPH_ITEM_TYPES, graphItemForKey, graphItemType, graphMenuIndex, isGraphExpression, toggleGraphRow, visibilityLabel, moveGraphRow, graphDropIndex, graphRailScrollStep, graphFolderOf, graphFolderMembers, moveIntoGraphFolder, moveOutOfGraphFolder, placeGraphItem, removeGraphItem, graphRowInRail, graphRowShown, graphDropTarget, graphKeyboardTarget, graphNoteHtml, GRAPH_NOTE_LIMIT } from '../ui/web/app/graph-rail.js'

const createState = () => ({ rows: [], nextId: 1, nextNumber: 1 })

test('graph row IDs, numbers and curve colors survive deletion', () => {
  const state = createState()
  const first = appendGraphRow(state, 'x')
  const second = appendGraphRow(state, 'x^2')
  assert.deepEqual([first.id, first.number, first.color], [1, 1, 0])
  assert.deepEqual([second.id, second.number, second.color], [2, 2, 1])
  state.rows.shift()
  const third = appendGraphRow(state, 'x^3')
  assert.deepEqual([third.id, third.number, third.color], [3, 3, 0])
  assert.deepEqual([second.id, second.number, second.color], [2, 2, 1])
})

test('a new workspace can restart names without reusing graph IDs', () => {
  const state = createState()
  appendGraphRow(state, 'x')
  state.rows = []
  state.nextNumber = 1
  const row = appendGraphRow(state, 'x^2', { color: 4, dashed: true, label: 'Curve' })
  assert.deepEqual([row.id, row.number, row.color, row.dashed, row.label], [2, 1, 4, true, 'Curve'])
})

test('the graph model accepts five distinct item types and rejects unknown ones', () => {
  const state = createState()
  assert.deepEqual(GRAPH_ITEM_TYPES.map(type => type.id), ['expression', 'note', 'table', 'folder', 'image'])
  assert.deepEqual(GRAPH_ITEM_TYPES.map(type => graphItemType(type.id).key), ['e', 'n', 't', 'f', 'i'])
  const rows = GRAPH_ITEM_TYPES.map(type => appendGraphRow(state, '', { type: type.id }))
  assert.deepEqual(rows.filter(isGraphExpression), [rows[0]])
  assert.throws(() => appendGraphRow(state, '', { type: '__proto__' }), RangeError)
  assert.equal(state.nextId, 6)
})

test('visibility describes the available action without changing item identity', () => {
  const state = createState()
  const row = appendGraphRow(state, 'y = x')
  assert.equal(visibilityLabel(row), 'Hide curve 1')
  assert.equal(toggleGraphRow(row), false)
  assert.equal(visibilityLabel(row), 'Show curve 1')
  assert.equal(toggleGraphRow(row), true)
  assert.deepEqual([row.id, row.number, row.color, row.source], [1, 1, 0, 'y = x'])
  assert.equal(visibilityLabel(appendGraphRow(state, '', { type: 'note' })), 'Hide note 2')
})

test('Add Item navigation wraps, honors Home and End, and maps displayed keys', () => {
  assert.equal(graphMenuIndex(4, 'ArrowDown', 5), 0)
  assert.equal(graphMenuIndex(0, 'ArrowUp', 5), 4)
  assert.equal(graphMenuIndex(-1, 'ArrowUp', 5), 4)
  assert.equal(graphMenuIndex(2, 'Home', 5), 0)
  assert.equal(graphMenuIndex(2, 'End', 5), 4)
  assert.equal(graphMenuIndex(2, 'Tab', 5), null)
  assert.equal(graphMenuIndex(0, 'End', 0), null)
  assert.deepEqual(['E', 'n', 'T', 'f', 'i'].map(key => graphItemForKey(key).id),
    ['expression', 'note', 'table', 'folder', 'image'])
  assert.equal(graphItemForKey('x'), undefined)
})

test('moving a row changes only its place, retaining visibility, color and cached curve', () => {
  const state = createState()
  const a = appendGraphRow(state, 'x')
  const b = appendGraphRow(state, 'x^2')
  const c = appendGraphRow(state, '', { type: 'note' })
  b.visible = false
  b.cache = { ok: true, data: [1, 2, 3] }
  assert.equal(moveGraphRow(state.rows, b.id, 2), true)
  assert.deepEqual(state.rows, [a, c, b])
  assert.equal(state.rows[2], b)
  assert.deepEqual([b.number, b.color, b.visible, b.cache.data], [2, 1, false, [1, 2, 3]])
  assert.equal(moveGraphRow(state.rows, b.id, 2), false)
  assert.equal(moveGraphRow(state.rows, b.id, -1), false)
  assert.equal(moveGraphRow(state.rows, 99, 0), false)
  assert.deepEqual(state.rows, [a, c, b])
})

test('drop indices are stable for unequal rows and moves across the original position', () => {
  const rects = [{ id: 1, top: 12, bottom: 52 }, { id: 2, top: 52, bottom: 142 }, { id: 3, top: 142, bottom: 166 }]
  assert.equal(graphDropIndex(rects, 2, 10), 0)
  assert.equal(graphDropIndex(rects, 2, 110), 1)
  assert.equal(graphDropIndex(rects, 2, 160), 2)
  assert.equal(graphDropIndex(rects, 1, 96), 0)
  assert.equal(graphDropIndex(rects, 1, 97), 1)
  assert.equal(graphDropIndex(rects, 1, NaN), null)
})

test('drag auto-scroll uses bounded edge zones even in a short mobile rail', () => {
  assert.equal(graphRailScrollStep(50, 250, 150), 0)
  assert.equal(graphRailScrollStep(50, 250, 50), -14)
  assert.equal(graphRailScrollStep(50, 250, 249), 14)
  assert.equal(graphRailScrollStep(50, 250, 250), 0)
  assert.ok(graphRailScrollStep(50, 70, 51) < 0)
  assert.ok(graphRailScrollStep(50, 70, 69) > 0)
  assert.equal(graphRailScrollStep(50, 70, 60), 0)
})

test('owned pins follow visibility, restore on show, and keep their original curve color after reorder', () => {
  const plot = Object.create(GraphView.prototype)
  const first = { id: 10, color: 2 }
  const second = { id: 20, color: 4 }
  const painted = []
  Object.assign(plot, {
    theme: 'dark', w: 200, h: 200, sx: x => x, sy: y => y,
    pins: [{ x: 50, y: 50, label: 'root', rowIds: [10, 20] }, { x: 75, y: 75, label: 'point', rowIds: [10] }],
    dot() {},
    pill(_c, _p, text, _x, _y, color) { painted.push([text, color]) },
  })
  const draw = curves => {
    plot.curves = curves
    painted.length = 0
    plot.drawPins({}, {})
    return [...painted]
  }
  assert.deepEqual(draw([second, first]), [['root', curveColor('dark', 2)], ['point', curveColor('dark', 2)]])
  assert.deepEqual(draw([second]), [['root', curveColor('dark', 4)]])
  assert.deepEqual(draw([]), [])
  assert.deepEqual(draw([first]), [['root', curveColor('dark', 2)], ['point', curveColor('dark', 2)]])
  assert.equal(plot.pins.length, 2)
})


test('folders start expanded and all new graph items start at the root', () => {
  const state = createState()
  const folder = appendGraphRow(state, '', { type: 'folder' })
  const expression = appendGraphRow(state, 'x')
  const note = appendGraphRow(state, '', { type: 'note' })
  assert.deepEqual([folder.parentId, folder.title, folder.collapsed], [null, '', false])
  assert.deepEqual([expression.parentId, note.parentId], [null, null])
  assert.equal('collapsed' in note, false)
})


test('folder lookup uses stable IDs rather than label, color or position', () => {
  const state = createState()
  const f = appendGraphRow(state, '', { type: 'folder' })
  const g = appendGraphRow(state, '', { type: 'folder' })
  const first = appendGraphRow(state, '', { type: 'note' })
  const other = appendGraphRow(state, 'x')
  first.parentId = f.id
  other.parentId = g.id
  assert.equal(graphFolderOf(state.rows, first), f)
  assert.deepEqual(graphFolderMembers(state.rows, f), [first])
  assert.deepEqual(graphFolderMembers(state.rows, g), [other])
  first.parentId = other.id
  assert.equal(graphFolderOf(state.rows, first), undefined)
  assert.deepEqual(graphFolderMembers(state.rows, f), [])
  assert.deepEqual(graphFolderMembers(state.rows, other), [])
})


test('entering a folder appends within its block, preserves row state, and rejects nesting', () => {
  const state = createState()
  const x = appendGraphRow(state, 'x')
  const f = appendGraphRow(state, '', { type: 'folder' })
  const y = appendGraphRow(state, 'y')
  const g = appendGraphRow(state, '', { type: 'folder' })
  const n = appendGraphRow(state, 'label', { type: 'note' })
  x.visible = false
  x.cache = { ok: true }
  assert.equal(moveIntoGraphFolder(state.rows, x.id, f.id), true)
  assert.equal(moveIntoGraphFolder(state.rows, n.id, f.id), true)
  assert.deepEqual(state.rows, [f, x, n, y, g])
  assert.deepEqual([x.parentId, x.visible, x.cache.ok, n.source], [f.id, false, true, 'label'])
  assert.equal(moveIntoGraphFolder(state.rows, f.id, g.id), false)
  assert.equal(moveIntoGraphFolder(state.rows, x.id, f.id), false)
  assert.equal(moveIntoGraphFolder(state.rows, y.id, x.id), false)
  assert.equal(moveIntoGraphFolder(state.rows, 999, g.id), false)
  assert.equal(moveIntoGraphFolder(state.rows, x.id, g.id), true)
  assert.deepEqual(state.rows, [f, n, y, g, x])
})

test('moving out keeps the folder block contiguous and puts the item directly after it', () => {
  const state = createState()
  const f = appendGraphRow(state, '', { type: 'folder' })
  const x = appendGraphRow(state, 'x')
  const y = appendGraphRow(state, 'y')
  const n = appendGraphRow(state, 'note', { type: 'note' })
  moveIntoGraphFolder(state.rows, x.id, f.id)
  moveIntoGraphFolder(state.rows, y.id, f.id)
  assert.equal(moveOutOfGraphFolder(state.rows, x.id), true)
  assert.deepEqual(state.rows, [f, y, x, n])
  assert.equal(x.parentId, null)
  assert.equal(y.parentId, f.id)
  assert.equal(moveOutOfGraphFolder(state.rows, x.id), false)
  assert.equal(moveOutOfGraphFolder(state.rows, 99), false)
})

test('anchored placement moves whole folders and adopts only explicit shallow membership', () => {
  const state = createState()
  const x = appendGraphRow(state, 'x')
  const f = appendGraphRow(state, '', { type: 'folder' })
  const y = appendGraphRow(state, 'y')
  const g = appendGraphRow(state, '', { type: 'folder' })
  const n = appendGraphRow(state, '', { type: 'note' })
  moveIntoGraphFolder(state.rows, x.id, f.id)
  moveIntoGraphFolder(state.rows, n.id, g.id)
  assert.equal(placeGraphItem(state.rows, f.id, n.id, 'after'), true)
  assert.deepEqual(state.rows, [y, g, n, f, x])
  assert.equal(placeGraphItem(state.rows, f.id, x.id, 'before'), false)
  assert.equal(placeGraphItem(state.rows, x.id, n.id, 'before'), true)
  assert.deepEqual(state.rows, [y, g, x, n, f])
  assert.equal(x.parentId, g.id)
  assert.equal(placeGraphItem(state.rows, x.id, g.id, 'after'), true)
  assert.deepEqual(state.rows, [y, g, n, x, f])
  assert.equal(x.parentId, null)
  assert.equal(placeGraphItem(state.rows, x.id, f.id, 'before'), false)
  assert.equal(placeGraphItem(state.rows, x.id, f.id, 'invalid'), false)
})

test('folder deletion releases rather than deletes its ordered children', () => {
  const state = createState()
  const f = appendGraphRow(state, '', { type: 'folder' })
  const a = appendGraphRow(state, 'x')
  const n = appendGraphRow(state, 'notes', { type: 'note' })
  const b = appendGraphRow(state, 'x^2')
  moveIntoGraphFolder(state.rows, a.id, f.id)
  moveIntoGraphFolder(state.rows, n.id, f.id)
  a.visible = false
  assert.equal(removeGraphItem(state.rows, f.id), 0)
  assert.deepEqual(state.rows, [a, n, b])
  assert.deepEqual([a.parentId, n.parentId, a.visible, n.source], [null, null, false, 'notes'])
  assert.equal(removeGraphItem(state.rows, f.id), -1)
})

test('collapsed folders remove descendants from the rail projection only', () => {
  const state = createState()
  const f = appendGraphRow(state, '', { type: 'folder' })
  const a = appendGraphRow(state, 'x')
  const b = appendGraphRow(state, 'x^2')
  moveIntoGraphFolder(state.rows, a.id, f.id)
  f.collapsed = true
  assert.deepEqual(state.rows.filter(row => graphRowInRail(state.rows, row)), [f, b])
  assert.equal(a.visible, true)
  assert.equal(a.parentId, f.id)
  f.collapsed = false
  assert.deepEqual(state.rows.filter(row => graphRowInRail(state.rows, row)), [f, a, b])
})

test('inherited hide preserves each child visibility and is independent of collapse', () => {
  const state = createState()
  const f = appendGraphRow(state, '', { type: 'folder' })
  const a = appendGraphRow(state, 'x')
  const b = appendGraphRow(state, 'x^2')
  moveIntoGraphFolder(state.rows, a.id, f.id)
  moveIntoGraphFolder(state.rows, b.id, f.id)
  b.visible = false
  f.visible = false
  assert.equal(graphRowShown(state.rows, a), false)
  assert.equal(graphRowInRail(state.rows, a), true)
  f.collapsed = true
  f.visible = true
  assert.equal(graphRowShown(state.rows, a), true)
  assert.equal(graphRowShown(state.rows, b), false)
  assert.equal(graphRowInRail(state.rows, a), false)
})

test('drop hit testing distinguishes header entry, root edges, collapsed children and gutter', () => {
  const state = createState()
  const a = appendGraphRow(state, 'x')
  const f = appendGraphRow(state, '', { type: 'folder' })
  const n = appendGraphRow(state, 'n', { type: 'note' })
  const g = appendGraphRow(state, '', { type: 'folder' })
  moveIntoGraphFolder(state.rows, n.id, f.id)
  const rects = [
    { id: a.id, top: 0, bottom: 30 }, { id: f.id, top: 30, bottom: 70 },
    { id: n.id, top: 70, bottom: 150 }, { id: g.id, top: 150, bottom: 190 },
  ]
  assert.deepEqual(graphDropTarget(state.rows, rects, a.id, 35), { id: f.id, where: 'before' })
  assert.deepEqual(graphDropTarget(state.rows, rects, a.id, 50), { id: f.id, where: 'inside' })
  assert.deepEqual(graphDropTarget(state.rows, rects, a.id, 65), { id: f.id, where: 'after' })
  assert.deepEqual(graphDropTarget(state.rows, rects, a.id, 125), { id: n.id, where: 'after' })
  assert.deepEqual(graphDropTarget(state.rows, rects.slice(0, 3), a.id, 151), { id: f.id, where: 'after' })
  assert.notEqual(graphDropTarget(state.rows, rects, g.id, 50).where, 'inside')
  f.collapsed = true
  assert.deepEqual(graphDropTarget(state.rows, rects, a.id, 125), { id: g.id, where: 'before' })
  assert.equal(graphDropTarget(state.rows, rects, null, 50), null)
})

test('keyboard moves remain in the current group until a horizontal container move', () => {
  const state = createState()
  const f = appendGraphRow(state, '', { type: 'folder' })
  const g = appendGraphRow(state, '', { type: 'folder' })
  const a = appendGraphRow(state, 'x')
  const b = appendGraphRow(state, 'y')
  assert.deepEqual(graphKeyboardTarget(state.rows, a, 'ArrowRight'), { id: g.id, where: 'inside' })
  moveIntoGraphFolder(state.rows, a.id, f.id)
  moveIntoGraphFolder(state.rows, b.id, f.id)
  assert.equal(graphKeyboardTarget(state.rows, a, 'ArrowUp'), null)
  assert.deepEqual(graphKeyboardTarget(state.rows, a, 'ArrowDown'), { id: b.id, where: 'after' })
  assert.deepEqual(graphKeyboardTarget(state.rows, a, 'ArrowLeft'), { id: f.id, where: 'after' })
  assert.deepEqual(graphKeyboardTarget(state.rows, f, 'ArrowDown'), { id: g.id, where: 'after' })
  assert.equal(graphKeyboardTarget(state.rows, f, 'ArrowRight'), null)
})

test('note preview is escaped prose except for bounded explicit inline math', () => {
  const text = graphNoteHtml(String.raw`Plain x^2 <b>hello</b> \(y^2 + <em>z</em>\) \\).`)
  assert.ok(text.startsWith('Plain x^2 &lt;b&gt;hello&lt;/b&gt; '))
  assert.equal(text.match(/<sup>/g).length, 1)
  assert.ok(!text.includes('<em>') && !text.includes('<b>'))
  assert.equal(graphNoteHtml('\\(x and line\n\\)'), '\\(x and line\n\\)')
  assert.equal(graphNoteHtml('\\(' + 'a'.repeat(121) + '\\)'), '\\(' + 'a'.repeat(121) + '\\)')
  assert.equal(graphNoteHtml('a'.repeat(GRAPH_NOTE_LIMIT + 1)).length, GRAPH_NOTE_LIMIT)
})


test('pointer movement inside its own row or folder block is not a membership change', () => {
  const state = createState()
  const folder = appendGraphRow(state, '', { type: 'folder' })
  const child = appendGraphRow(state, 'x')
  const root = appendGraphRow(state, 'x^2')
  moveIntoGraphFolder(state.rows, child.id, folder.id)
  const rects = [
    { id: folder.id, top: 0, bottom: 48 },
    { id: child.id, top: 48, bottom: 96 },
    { id: root.id, top: 96, bottom: 144 },
  ]
  assert.equal(graphDropTarget(state.rows, rects.slice(0, 2), child.id, 76), null)
  assert.equal(graphDropTarget(state.rows, rects, child.id, 76), null)
  assert.equal(graphDropTarget(state.rows, rects, folder.id, 30), null)
  assert.equal(graphDropTarget(state.rows, rects, folder.id, 76), null)
  assert.deepEqual(graphDropTarget(state.rows, rects, child.id, 10), { id: folder.id, where: 'before' })
  assert.deepEqual(graphDropTarget(state.rows, rects, folder.id, 121), { id: root.id, where: 'after' })
  assert.equal(child.parentId, folder.id)
})


test('owned bands hide with their curves and never shade an unrelated curve after reorder', () => {
  const graph = Object.create(GraphView.prototype)
  const fills = []
  const canvas = {
    fillRect(...rect) { fills.push(['band', ...rect]) },
    beginPath() {}, moveTo() {},
    lineTo(x, y) { fills.push(['curve', x, y]) },
    fill() {},
  }
  const first = { id: 10, color: 2, segments: [[1, 3, 2, 5]] }
  const other = { id: 20, color: 4, segments: [[1, 30, 2, 50]] }
  Object.assign(graph, { theme: 'dark', w: 200, h: 100, sx: x => x, sy: y => y,
    bands: [
      { x0: 1, x1: 2, toAxis: false, rowIds: [10] },
      { x0: 1, x1: 2, toAxis: true, rowIds: [10] },
    ],
  })
  const paint = curves => {
    graph.curves = curves
    fills.length = 0
    graph.drawFills(canvas, {})
    return [...fills]
  }
  assert.deepEqual(paint([other]), [])
  assert.deepEqual(paint([]), [])
  const both = [['band', 1, 0, 1, 100], ['curve', 1, 3], ['curve', 2, 5], ['curve', 2, 0]]
  assert.deepEqual(paint([other, first]), both)
  assert.deepEqual(paint([first]), both)
  assert.equal(graph.bands.length, 2)
})
