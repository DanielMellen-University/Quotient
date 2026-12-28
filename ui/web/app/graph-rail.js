// Model helpers for the graph expression list. No DOM or engine calls here.
export function appendGraphRow(state, source = '', opts = {}) {
  const used = new Set(state.rows.map(row => row.color))
  let color = 0
  while (used.has(color) && color < 64) color++
  const row = {
    id: state.nextId++, number: state.nextNumber++, source, color: opts.color ?? color,
    visible: true, dashed: !!opts.dashed, label: opts.label || '', cache: null, key: '',
  }
  state.rows.push(row)
  return row
}
