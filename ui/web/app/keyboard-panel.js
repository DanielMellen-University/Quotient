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
