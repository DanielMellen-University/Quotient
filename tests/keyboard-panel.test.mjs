import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_KEYBOARD_TAB, KEYBOARD_TABS } from '../ui/web/app/keyboard-panel.js'

test('keyboard panel has the nine approved tab names in order', () => {
  assert.deepEqual(KEYBOARD_TABS.map(tab => tab.label), [
    'Basic', 'Lowercase Greek', 'Uppercase Greek', 'sin cos', 'Operators',
    'Logic and sets', 'Calculus', 'Matrix', 'Numeric keypad',
  ])
  assert.equal(new Set(KEYBOARD_TABS.map(tab => tab.id)).size, 9)
  assert.equal(DEFAULT_KEYBOARD_TAB, 'basic')
  assert.equal(KEYBOARD_TABS.find(tab => tab.id === 'numeric').caption, '')
})
