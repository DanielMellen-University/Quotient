// Bounded, domain-specific parsing for a literal list of graph points.
// Keep component math as source and let the existing plot bridge evaluate it.
export const MAX_POINT_LIST = 64

function splitTopLevel(source) {
  const parts = [], stack = []
  const close = { '(': ')', '[': ']', '{': '}' }
  let start = 0
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (Object.hasOwn(close, ch)) stack.push(close[ch])
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.pop() !== ch) return null
    } else if (ch === ',' && stack.length === 0) {
      parts.push(source.slice(start, i).trim())
      if (parts.length >= MAX_POINT_LIST) return null
      start = i + 1
    }
  }
  if (stack.length) return null
  parts.push(source.slice(start).trim())
  return parts
}

export function pointList(source) {
  const text = source.trim()
  if (text[0] !== '[' || text.at(-1) !== ']') return null
  const values = splitTopLevel(text.slice(1, -1))
  if (!values || !values.every(value => {
    if (value[0] !== '(' || value.at(-1) !== ')') return false
    const pair = splitTopLevel(value.slice(1, -1))
    return pair?.length === 2 && pair.every(Boolean)
  })) return null
  return values
}
