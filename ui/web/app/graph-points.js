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

export function analyzePointList(parts, engine) {
  const params = new Set()
  for (const source of parts) {
    const analysis = engine.analyze(source)
    if (analysis.state !== 'valid' || analysis.kind !== 'point') return null
    for (const param of analysis.params) params.add(param)
  }
  return [...params]
}

export function plotPointList(parts, engine, view) {
  const segments = [], pointKeys = []
  for (const [index, source] of parts.entries()) {
    const result = engine.plot(source, view)
    if (!result.ok || result.kind !== 'point') continue
    for (const point of result.segments) {
      if (point.length === 2 && point.every(Number.isFinite)) {
        segments.push(point)
        pointKeys.push(index)
        break
      }
    }
  }
  return { ok: segments.length !== 0, kind: 'point', segments, pointKeys }
}

const TEMPLATE = /\$\{\s*([A-Za-z_][A-Za-z_0-9]*)\s*\}/g
export const MAX_POINT_LABEL = 96

export function resolvePointLabel(source, bindings, format = String) {
  return source.slice(0, MAX_POINT_LABEL).replace(TEMPLATE, (_, name) =>
    Object.hasOwn(bindings, name) && Number.isFinite(bindings[name]) ? format(bindings[name]) : '?')
}

export const POINT_LABEL_DEFAULTS = Object.freeze({ text: '', visibility: 'inspect', position: 'auto', size: 'medium' })
export const POINT_LABEL_CHOICES = Object.freeze({
  visibility: Object.freeze({ inspect: 'On hover or click', always: 'Always', hidden: 'Hidden' }),
  position: Object.freeze({ auto: 'Auto', above: 'Above', below: 'Below', left: 'Left', right: 'Right' }),
  size: Object.freeze({ small: 'Small', medium: 'Medium', large: 'Large' }),
})

export function updatePointLabel(style, field, value) {
  if (typeof value !== 'string') return false
  if (field === 'text') {
    style.text = value.slice(0, MAX_POINT_LABEL)
    return true
  }
  if (!Object.hasOwn(POINT_LABEL_CHOICES, field) || !Object.hasOwn(POINT_LABEL_CHOICES[field], value)) return false
  style[field] = value
  return true
}

const TABLE_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
export const MAX_TABLE_COORDINATE = 32

export function tableCoordinate(value) {
  const text = value.trim()
  if (!TABLE_NUMBER.test(text)) return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

export function plotPointTable(cells) {
  const segments = [], pointKeys = []
  for (const [index, row] of cells.entries()) {
    const x = tableCoordinate(row.x), y = tableCoordinate(row.y)
    if (x === null || y === null) continue
    segments.push([x, y])
    pointKeys.push(index)
  }
  return { ok: segments.length !== 0, kind: 'point', segments, pointKeys }
}
