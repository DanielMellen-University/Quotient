import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from "node:fs"
import { DEFAULT_KEYBOARD_TAB, KEYBOARD_TABS, browserKeyboardStorage, keyboardInput, keyboardTabForKey, readKeyboardPreference, writeKeyboardPreference } from '../ui/web/app/keyboard-panel.js'

test('keyboard panel has the nine approved tab names in order', () => {
  assert.deepEqual(KEYBOARD_TABS.map(tab => tab.label), [
    'Basic', 'Lowercase Greek', 'Uppercase Greek', 'sin cos', 'Operators',
    'Logic and sets', 'Calculus', 'Matrix', 'Numeric keypad',
  ])
  assert.equal(new Set(KEYBOARD_TABS.map(tab => tab.id)).size, 9)
  assert.equal(DEFAULT_KEYBOARD_TAB, 'basic')
  assert.equal(KEYBOARD_TABS.find(tab => tab.id === 'numeric').caption, '')
})

test('keyboard preferences keep each surface separate and survive invalid storage', () => {
  const values = new Map()
  const store = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) }
  writeKeyboardPreference(store, 'solve', { open: true, tab: 'calculus' })
  assert.deepEqual(readKeyboardPreference(store, 'solve'), { open: true, tab: 'calculus' })
  assert.deepEqual(readKeyboardPreference(store, 'graph'), { open: false, tab: 'basic' })
  values.set('graph', '{')
  assert.deepEqual(readKeyboardPreference(store, 'graph'), { open: false, tab: 'basic' })
  values.set('graph', '{"open":"true","tab":"chemistry"}')
  assert.deepEqual(readKeyboardPreference(store, 'graph'), { open: false, tab: 'basic' })
  const disabled = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.doesNotThrow(() => writeKeyboardPreference(disabled, 'graph', { open: true, tab: 'matrix' }))
  assert.deepEqual(readKeyboardPreference(disabled, 'graph'), { open: false, tab: 'basic' })
})

test('keyboard tab navigation wraps and supports Home and End', () => {
  assert.equal(keyboardTabForKey('basic', 'ArrowLeft'), 'numeric')
  assert.equal(keyboardTabForKey('numeric', 'ArrowRight'), 'basic')
  assert.equal(keyboardTabForKey('basic', 'ArrowRight'), 'greek-lower')
  assert.equal(keyboardTabForKey('matrix', 'Home'), 'basic')
  assert.equal(keyboardTabForKey('basic', 'End'), 'numeric')
  assert.equal(keyboardTabForKey('missing', 'ArrowRight'), 'greek-lower')
  assert.equal(keyboardTabForKey('basic', 'Tab'), null)
  assert.equal(keyboardTabForKey('basic', 'constructor'), null)
})

test('inaccessible localStorage is treated as ephemeral mode', () => {
  const win = { get localStorage() { throw new Error('denied') } }
  assert.equal(browserKeyboardStorage(win), null)
  assert.doesNotThrow(() => writeKeyboardPreference(null, 'solve', { open: true, tab: 'basic' }))
})

test('both keyboard docks sit below their inputs and before results or sliders', () => {
  const html = readFileSync(new URL('../ui/web/index.html', import.meta.url), 'utf8')
  for (const [input, dock, after] of [
    ['solve-form', 'solve-keyboard', 'solve-output'],
    ['add-row', 'graph-keyboard', 'sliders'],
  ]) {
    const at = key => html.indexOf('id="' + key + '"')
    assert.ok(at(input) >= 0 && at(input) < at(dock) && at(dock) < at(after))
  }
})


test('keyboard edit targeting never escapes its workspace or depends on a stale graph row', () => {
  const solve = {}
  const first = {}
  const active = {}
  const focused = { matches: selector => selector === 'input.row-input' }
  const outside = { matches: selector => selector === 'input.row-input' }
  const rows = {
    contains: input => input === focused,
    querySelector: selector => selector.startsWith('.row.active') ? active : first,
  }
  const ownerDocument = { activeElement: focused, getElementById: id => ({ rows, 'solve-input': solve })[id] }
  const dock = id => ({ id, ownerDocument })
  assert.equal(keyboardInput(dock('solve-keyboard')), solve)
  assert.equal(keyboardInput(dock('graph-keyboard')), focused)
  ownerDocument.activeElement = outside
  assert.equal(keyboardInput(dock('graph-keyboard')), active)
  rows.querySelector = selector => selector.startsWith('.row.active') ? null : first
  assert.equal(keyboardInput(dock('graph-keyboard')), first)
  assert.equal(keyboardInput(dock('other')), null)
})
