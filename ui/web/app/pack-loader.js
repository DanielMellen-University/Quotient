// Lazy loader for Quotient WASM packs (docs/V2_ARCHITECTURE.md sections 11 and 12).
import { toEngineSource } from './math-serialize.js'

export const PROTOCOL = 1

// Pack ids and files from section 2.
export const PACKS = Object.freeze({
  core: Object.freeze({ id: 'core', file: 'quotient_core.wasm', label: 'core', domain: false }),
  algebra: Object.freeze({ id: 'algebra', file: 'quotient_algebra.wasm', label: 'algebra', domain: true }),
  calculus: Object.freeze({ id: 'calculus', file: 'quotient_calculus.wasm', label: 'calculus', domain: true }),
  linalg: Object.freeze({ id: 'linalg', file: 'quotient_linalg.wasm', label: 'linear algebra', domain: true }),
  rewrite: Object.freeze({ id: 'rewrite', file: 'quotient_rewrite.wasm', label: 'rewrite', domain: true }),
  discrete: Object.freeze({ id: 'discrete', file: 'quotient_discrete.wasm', label: 'discrete math and statistics', domain: true }),
  graph2d: Object.freeze({ id: 'graph2d', file: 'quotient_graph2d.wasm', label: 'graph analysis', domain: true }),
  graph3d: Object.freeze({ id: 'graph3d', file: 'quotient_graph3d.wasm', label: '3D graphing', domain: true }),
})

// Packs that the web bundle contains today. The algebra and calculus packs
// are split out and load on the first solve of their kind, and the graph
// analysis pack loads on the first graph plot; other domain packs join the
// list when they are split out.
export const SHIPPED = Object.freeze(['core', 'algebra', 'calculus', 'graph2d', 'linalg', 'rewrite'])

export const DOMAIN_PACKS = Object.freeze(Object.values(PACKS).filter(p => p.domain).map(p => p.id))

// Relative to this module, which sits next to index.html, so the URL stays
// under the /Quotient/ prefix on GitHub Pages.
export function packUrl(id, base = import.meta.url) {
  const pack = PACKS[id]
  if (!pack) throw new Error('Unknown pack ' + id)
  return new URL('./packs/' + pack.file, base).href
}


// The algebra, calculus, graph, and linalg packs decode v2 source input only, because the
// structured tree decoder does not fit their size budgets. The loader turns input.tree into the
// same engine source the editor serializes, so tree requests still work.
function callDomainPack(id, exports, request) {
  let parsed = request
  if (typeof request === 'string') {
    try { parsed = JSON.parse(request) } catch { parsed = null }
  }
  let outgoing = request
  if (parsed && typeof parsed === 'object' && parsed.v === 2 && parsed.input && typeof parsed.input === 'object' && parsed.input.tree !== undefined && parsed.input.source === undefined) {
    const tree = parsed.input.tree && parsed.input.tree.root && parsed.input.tree.type === undefined ? parsed.input.tree.root : parsed.input.tree
    const serialized = toEngineSource(tree)
    if (serialized.ok) {
      const copy = JSON.parse(JSON.stringify(parsed))
      copy.input = { source: serialized.source }
      outgoing = copy
    }
  }
  const bytes = encoder.encode(typeof outgoing === 'string' ? outgoing : JSON.stringify(outgoing))
  const size = Math.max(1, bytes.length)
  const ptr = exports.blood_alloc(size, 1) >>> 0
  if (!ptr) throw new Error('Out of memory in the ' + id + ' pack')
  try {
    new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes)
    const packed = exports.quotient_call(ptr, bytes.length)
    const responsePtr = Number(BigInt.asUintN(64, packed) >> 32n)
    const responseLength = Number(packed & 0xffffffffn)
    return JSON.parse(decoder.decode(new Uint8Array(exports.memory.buffer, responsePtr, responseLength)))
  } finally {
    exports.blood_free(ptr, size)
  }
}

export class PackLoadError extends Error {
  constructor(pack, reason, message) {
    super(message)
    this.name = 'PackLoadError'
    this.pack = pack
    this.reason = reason
  }
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function unpack(packed) {
  const bits = BigInt.asUintN(64, BigInt(packed))
  return [Number(bits >> 32n), Number(bits & 0xffffffffn)]
}

// Wraps one instantiated pack behind the shared pack ABI (section 20).
export function wrapPack(id, exports) {
  for (const name of ['blood_alloc', 'blood_free', 'quotient_call', 'quotient_pack_info']) {
    if (typeof exports[name] !== 'function') throw new PackLoadError(id, 'abi', 'missing export ' + name)
  }
  if (!(exports.memory instanceof WebAssembly.Memory)) throw new PackLoadError(id, 'abi', 'missing memory export')
  if (typeof exports.__wasm_call_ctors === 'function') exports.__wasm_call_ctors()

  function readPacked(packed) {
    const [ptr, len] = unpack(packed)
    if (!ptr) throw new PackLoadError(id, 'abi', 'the pack returned an empty buffer')
    try {
      return decoder.decode(new Uint8Array(exports.memory.buffer, ptr, len))
    } finally {
      exports.blood_free(ptr, len)
    }
  }

  return {
    id,
    exports,
    info() {
      return JSON.parse(readPacked(exports.quotient_pack_info()))
    },
    protocol() {
      return typeof exports.quotient_version === 'function' ? exports.quotient_version() : null
    },
    call(request) {
      if (id === 'algebra' || id === 'calculus' || id === 'graph2d' || id === 'linalg' || id === 'rewrite') return callDomainPack(id, exports, request)
      const bytes = encoder.encode(typeof request === 'string' ? request : JSON.stringify(request))
      const size = Math.max(1, bytes.length)
      const ptr = exports.blood_alloc(size, 1) >>> 0
      if (!ptr) throw new Error('Out of memory in the ' + id + ' pack')
      try {
        new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes)
        return JSON.parse(readPacked(exports.quotient_call(ptr, bytes.length)))
      } finally {
        exports.blood_free(ptr, size)
      }
    },
  }
}

function labelOf(id) {
  return PACKS[id] ? PACKS[id].label : id
}

export function packErrorMessage(id, reason, detail) {
  const label = labelOf(id)
  let why
  if (reason === 'http') why = 'the server answered ' + detail
  else if (reason === 'network') why = 'the download failed'
  else if (reason === 'instantiate') why = 'the file could not be started'
  else if (reason === 'protocol') why = 'it uses an unsupported protocol version'
  else if (reason === 'mismatch') why = 'the file is not the ' + label + ' pack'
  else why = 'it could not be loaded'
  return 'Could not load the ' + label + ' pack because ' + why + '. The rest of Quotient still works. Try again.'
}

async function instantiateResponse(response, instantiate) {
  if (instantiate) return instantiate(await response.arrayBuffer())
  const type = (response.headers && response.headers.get('content-type')) || ''
  if (type.includes('application/wasm') && typeof WebAssembly.instantiateStreaming === 'function') {
    // Clone so the bytes are still readable if streaming is refused.
    const copy = typeof response.clone === 'function' ? response.clone() : null
    try {
      return await WebAssembly.instantiateStreaming(copy || response, {})
    } catch (err) {
      if (!copy || err instanceof WebAssembly.CompileError || err instanceof WebAssembly.LinkError) throw err
    }
  }
  return WebAssembly.instantiate(await response.arrayBuffer(), {})
}

export function createPackLoader(options = {}) {
  const fetchFn = options.fetch || ((url, init) => fetch(url, init))
  const instantiate = options.instantiate || null
  const base = options.baseUrl || import.meta.url
  const protocol = options.protocol ?? PROTOCOL
  const shipped = new Set(options.shipped || SHIPPED)
  const cache = new Map()
  const inflight = new Map()
  const fetches = new Map()
  const failures = new Map()
  const listeners = new Set()

  async function fetchOne(id) {
    fetches.set(id, (fetches.get(id) || 0) + 1)
    let response
    try {
      response = await fetchFn(packUrl(id, base), { credentials: 'same-origin' })
    } catch (err) {
      throw new PackLoadError(id, 'network', packErrorMessage(id, 'network'))
    }
    if (!response || !response.ok) {
      const status = response ? response.status : 0
      throw new PackLoadError(id, 'http', packErrorMessage(id, 'http', 'HTTP ' + status))
    }
    let instance
    let info
    try {
      const result = await instantiateResponse(response, instantiate)
      const exports = result.instance ? result.instance.exports : result.exports
      instance = wrapPack(id, exports)
      info = instance.info()
    } catch (err) {
      throw new PackLoadError(id, 'instantiate', packErrorMessage(id, 'instantiate'))
    }
    if (!info || info.pack !== id) throw new PackLoadError(id, 'mismatch', packErrorMessage(id, 'mismatch'))
    if (info.protocol !== protocol || (instance.protocol() !== null && instance.protocol() !== protocol)) {
      throw new PackLoadError(id, 'protocol', packErrorMessage(id, 'protocol'))
    }
    instance.packInfo = info
    return instance
  }

  function emit(event) {
    for (const fn of listeners) {
      try { fn(event) } catch { /* a listener must not break loading */ }
    }
  }

  function load(id) {
    if (!PACKS[id]) return Promise.resolve({ status: 'error', pack: id, reason: 'unknown', message: 'Unknown pack ' + id + '.' })
    if (PACKS[id].domain && !shipped.has(id)) return Promise.resolve({ status: 'fallback', pack: id, reason: 'not-split' })
    if (cache.has(id)) return Promise.resolve({ status: 'ready', pack: id, instance: cache.get(id), cached: true })
    if (inflight.has(id)) return inflight.get(id)
    emit({ type: 'start', pack: id })
    const pending = fetchOne(id).then(instance => {
      cache.set(id, instance)
      failures.delete(id)
      emit({ type: 'ready', pack: id })
      return { status: 'ready', pack: id, instance, cached: false }
    }, err => {
      const reason = err instanceof PackLoadError ? err.reason : 'unknown'
      const message = err instanceof PackLoadError ? err.message : packErrorMessage(id, 'unknown')
      failures.set(id, { reason, message })
      emit({ type: 'error', pack: id, reason, message })
      return { status: 'error', pack: id, reason, message }
    }).finally(() => inflight.delete(id))
    inflight.set(id, pending)
    return pending
  }

  return { isAvailable: id => shipped.has(id), load, prefetch: id => load(id), isLoading: id => inflight.has(id), fetchCount: id => fetches.get(id) || 0, failure: id => failures.get(id) || null,
    setAvailable(id, on = true) {
      if (!PACKS[id]) return
      if (on) shipped.add(id)
      else shipped.delete(id)
    },
    onChange(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    }, isLoaded: id => cache.has(id), loaded: () => [...cache.keys()] }
}

// Picks the domain pack that owns a Solve request. Until the operation
// registry lands, the input text and the action chip decide.
export function packForSolve(text, action = 0) {
  const t = String(text || '').toLowerCase()
  if (/\b(diff|derivative|ddx|int|integrate|integral|limit|series|taylor|ode|dsolve)\s*\(/.test(t)) return 'calculus'
  if (/\b(scientific|exponents|exponent_rules|to_radical|fractional)\s*\(/.test(t)) return 'rewrite'
  if (/\b(det|inv|inverse|transpose|eigen\w*|rref|rank|matrix)\s*\(/.test(t) || /^\s*\[\s*\[/.test(t)) return 'linalg'
  if (/\b(mean|median|variance|stdev|stddev|regress\w*|prob|probability|gcd|lcm|isprime|factorint|truth\s*table)\s*\(/.test(t)) return 'discrete'
  return 'algebra'
}

// Reads ?packs=algebra,calculus as a list of extra domain packs to treat as
// shipped. Used to exercise pack loading before the domain packs are split.
export function packsFromQuery(search) {
  const raw = new URLSearchParams(search || '').get('packs') || ''
  return raw.split(',').map(s => s.trim()).filter(id => PACKS[id] && PACKS[id].domain)
}
