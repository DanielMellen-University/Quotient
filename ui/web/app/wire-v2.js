// Wire protocol v2 host codec (QT-133, docs/ENGINE_API.md).
// Encodes v2 requests from linear source or a structured math document and
// normalizes v1 and v2 responses into typed results with kind tags.

import { ACCENT_MARKS, getSlot, limitApproachSign, presetPostfix, slotNames } from './math-doc.js'
import { toEngineSource, toTree } from './math-serialize.js'

export const PROTOCOL_V2 = 2

export const RESULT_KINDS = Object.freeze([
  'expression', 'equation_set', 'interval', 'matrix', 'vector', 'set', 'truth_table', 'plot', 'text',
])

function hostError(code, message, extra = {}) {
  return {
    v: PROTOCOL_V2,
    id: extra.id ?? null,
    ok: false,
    result: null,
    steps: [],
    error: {
      code,
      kind: '',
      message,
      start: 0,
      end: 0,
      span: { start: 0, end: 0 },
      slot: extra.slot ?? null,
      pack: 'host',
      retryable: false,
    },
  }
}

// The current pack tree schema predates these editor-only accent nodes and
// the display-only complement glyph. Their established source spellings work
// in the same codec without changing the pack or its schema.
function usesHostNotation(node) {
  if (node.type === 'row') return node.children.some(usesHostNotation)
  if (Object.hasOwn(ACCENT_MARKS, node.type) || limitApproachSign(node) || ['prime', 'double-prime'].includes(presetPostfix(node)) ||
      (node.type === 'token' && node.kind === 'symbol' && node.value === '∁')) return true
  return slotNames(node).some(name => usesHostNotation(getSlot(node, name)))
}

// Build a v2 request. input.doc (an editor document) or input.tree sends the
// structured tree when supported; input.source sends text. Returns { ok, request } or
// { ok: false, response } with an INCOMPLETE_INPUT error envelope.
export function encodeV2Request(op, input = {}, settings = {}) {
  if (typeof op !== 'string' || op.length === 0) {
    return { ok: false, response: hostError('INVALID_REQUEST', 'Operation id must be a non-empty string', settings) }
  }
  const request = { v: PROTOCOL_V2 }
  if (settings.id !== undefined && settings.id !== null) request.id = String(settings.id)
  request.op = op
  if (input.doc !== undefined || input.tree !== undefined) {
    if (input.source !== undefined) {
      return { ok: false, response: hostError('INVALID_REQUEST', 'Input holds source or tree, not both', settings) }
    }
    if (input.doc !== undefined) {
      const serialized = toEngineSource(input.doc)
      if (serialized.incomplete) {
        const slot = serialized.emptySlots.length ? serialized.emptySlots[0].path : 'root'
        return { ok: false, response: hostError('INCOMPLETE_INPUT', 'Structured input has an empty slot', { ...settings, slot }) }
      }
      const root = input.doc.root || input.doc
      request.input = serialized.ok && usesHostNotation(root)
        ? { source: serialized.source }
        : { tree: toTree(input.doc) }
    } else {
      request.input = { tree: input.tree }
    }
  } else {
    request.input = { source: typeof input.source === 'string' ? input.source : '' }
  }
  if (settings.options !== undefined) request.options = settings.options
  else if (settings.args !== undefined) request.args = settings.args
  return { ok: true, request }
}

function normalizeError(error) {
  if (!error || typeof error !== 'object') return null
  const start = Number.isFinite(error.start) ? error.start : 0
  const end = Number.isFinite(error.end) ? error.end : 0
  return {
    code: error.code ?? 'INVALID_REQUEST',
    kind: error.kind ?? '',
    message: error.message ?? '',
    start,
    end,
    span: error.span && typeof error.span === 'object' ? { start: error.span.start ?? start, end: error.span.end ?? end } : { start, end },
    slot: error.slot ?? null,
    pack: error.pack ?? 'engine',
    retryable: error.retryable === true,
  }
}

function isMatrixText(text) {
  return typeof text === 'string' && /^\s*\[\[.*\]\]\s*$/s.test(text)
}

// Give a v1 result a kind tag based on the operation that produced it.
export function tagV1Result(op, result) {
  if (!result || typeof result !== 'object') return { kind: 'text', text: result === null || result === undefined ? '' : String(result) }
  if (result.kind && RESULT_KINDS.includes(result.kind)) return { ...result }
  if (op === 'parse' || op === 'format') {
    if (isMatrixText(result.text)) return { ...result, kind: 'matrix' }
    return { ...result, kind: 'expression' }
  }
  if (op && op.startsWith('plot')) return { ...result, kind: 'plot' }
  if (op === 'solve_linear' || op === 'solve_quadratic' || op === 'find_roots') {
    return { ...result, kind: 'equation_set' }
  }
  if (op === 'classify' && result.kind !== undefined) {
    const { kind, ...rest } = result
    return { kind: 'text', shape: kind, ...rest }
  }
  return { ...result, kind: 'text' }
}

// Normalize a v1 or v2 response object into the v2 envelope shape with a
// typed result. Legacy v1 responses get v kept as 1 and id null.
export function normalizeResponse(response, op = '') {
  if (!response || typeof response !== 'object') {
    return hostError('INVALID_JSON', 'Response is not a JSON object')
  }
  const v = response.v === 2 ? 2 : 1
  const ok = response.ok === true
  const steps = Array.isArray(response.steps) ? response.steps : []
  if (!ok) {
    return { v, id: response.id ?? null, ok: false, result: null, steps: [], error: normalizeError(response.error) }
  }
  let result = response.result
  if (v === 2 && result && typeof result === 'object' && RESULT_KINDS.includes(result.kind)) {
    result = { ...result }
  } else {
    result = tagV1Result(op, result)
  }
  return { v, id: response.id ?? null, ok: true, result, steps, error: null }
}

// Call a pack instance (anything with call(request)) using a v2 request.
export function callV2(pack, op, input = {}, settings = {}) {
  const encoded = encodeV2Request(op, input, settings)
  if (!encoded.ok) return normalizeResponse(encoded.response, op)
  return normalizeResponse(pack.call(encoded.request), op)
}
