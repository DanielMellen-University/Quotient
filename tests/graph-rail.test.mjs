import test from 'node:test'
import assert from 'node:assert/strict'
import { appendGraphRow, GRAPH_ITEM_TYPES, graphItemForKey, graphItemType, graphMenuIndex, isGraphExpression, toggleGraphRow, visibilityLabel } from '../ui/web/app/graph-rail.js'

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
