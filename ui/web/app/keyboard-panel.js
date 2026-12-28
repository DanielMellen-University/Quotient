// QT-136: the web math keyboard shell. Key definitions belong to follow-up tickets.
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
