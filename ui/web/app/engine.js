// Loads surface.wasm and calls the engine bridge exported by ui/web_frame.blood.
import { degreeMarkedSource } from './math-serialize.js'

// Half float helpers for wasm-ld 19 links, matching host/window.js.
const f32view = new DataView(new ArrayBuffer(4))
function extendHfsf2(h) {
  const sign = (h & 0x8000) << 16
  const exp = (h >> 10) & 0x1f
  const frac = h & 0x3ff
  let bits
  if (exp === 0) {
    if (frac === 0) bits = sign
    else {
      let e = -14, f = frac
      while ((f & 0x400) === 0) { f <<= 1; e-- }
      bits = sign | ((e + 127) << 23) | ((f & 0x3ff) << 13)
    }
  } else if (exp === 31) {
    bits = sign | 0x7f800000 | (frac ? 0x400000 | (frac << 13) : 0)
  } else {
    bits = sign | ((exp + 112) << 23) | (frac << 13)
  }
  f32view.setUint32(0, bits >>> 0)
  return f32view.getFloat32(0)
}
function truncSfhf2(x) {
  f32view.setFloat32(0, x)
  const bits = f32view.getUint32(0)
  const sign = (bits >> 16) & 0x8000
  const exp = ((bits >> 23) & 0xff) - 127
  const frac = bits & 0x7fffff
  if (exp >= 16) return exp === 128 && frac ? sign | 0x7e00 : sign | 0x7c00
  if (exp < -24) return sign
  if (exp < -14) {
    const m = frac | 0x800000
    const shift = -14 - exp + 13
    let half = m >> shift
    const rest = m & ((1 << shift) - 1)
    const halfway = 1 << (shift - 1)
    if (rest > halfway || (rest === halfway && (half & 1))) half++
    return sign | half
  }
  let half = sign | ((exp + 15) << 10) | (frac >> 13)
  const rest = frac & 0x1fff
  if (rest > 0x1000 || (rest === 0x1000 && (half & 1))) half++
  return half
}
const OP = { analyze: 0, solve: 1, plan: 2, plot: 3, action: 4, poi: 5, hint: 6 }
const encoder = new TextEncoder()
const decoder = new TextDecoder()

export async function loadEngine(url = 'surface.wasm') {
  const res = await fetch(url)
  if (!res.ok) throw new Error('Could not load ' + url + ' (HTTP ' + res.status + ')')
  return createEngine(await res.arrayBuffer())
}

export async function createEngine(bytes) {
  const { instance: { exports: e } } = await WebAssembly.instantiate(bytes, { env: { __extendhfsf2: extendHfsf2, __truncsfhf2: truncSfhf2 } })
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors()
  const handle = e.open_bridge()
  if (!handle) throw new Error('Could not open the engine bridge')
  const buffers = { in: { ptr: 0, cap: 0 }, out: { ptr: 0, cap: 0 } }
  function ensure(b, n) {
    if (n <= b.cap) return b.ptr
    if (b.ptr) e.blood_free(b.ptr, b.cap)
    let cap = Math.max(1024, b.cap)
    while (cap < n) cap *= 2
    b.ptr = e.blood_alloc(cap, 16) >>> 0
    if (!b.ptr) throw new Error('Out of memory in the engine bridge')
    b.cap = cap
    return b.ptr
  }
  function write(text) {
    const data = encoder.encode(text)
    const ptr = ensure(buffers.in, Math.max(1, data.length))
    new Uint8Array(e.memory.buffer, ptr, data.length).set(data)
    return [ptr, data.length]
  }
  function call(op, text, arg = 0, v = { x0: -10, x1: 10, y0: -10, y1: 10 }) {
    const [ptr, len] = write(text)
    const n = e.bridge_call(handle, op, arg, ptr, len, v.x0, v.x1, v.y0, v.y1) >>> 0
    if (!n) throw new Error('Empty engine response')
    const out = ensure(buffers.out, n)
    e.bridge_read(handle, out, n)
    return JSON.parse(decoder.decode(new Uint8Array(e.memory.buffer, out, n)))
  }
  const analyzed = new Map()
  let angleMode = 'rad'
  const prepared = text => angleMode === 'deg' ? degreeMarkedSource(text) : text
  function angled(op, text, arg = 0, v = undefined) {
    if (e.bridge_angle_mode) {
      const ok = e.bridge_angle_mode(handle, angleMode === 'deg' ? 1 : 0)
      if (!ok) throw new Error('Could not set the angle mode')
    } else if (angleMode === 'deg') {
      throw new Error('This engine does not support degrees')
    }
    return call(op, prepared(text), arg, v)
  }
  return {
    get angleMode() { return angleMode },
    setAngleMode(mode) {
      if (mode !== 'rad' && mode !== 'deg') throw new Error('Angle mode must be rad or deg')
      if (mode === angleMode) return
      if (e.bridge_angle_mode) {
        if (!e.bridge_angle_mode(handle, mode === 'deg' ? 1 : 0)) throw new Error('Could not set the angle mode')
      } else if (mode === 'deg') {
        throw new Error('This engine does not support degrees')
      }
      angleMode = mode
      analyzed.clear()
    },
    analyze(text) {
      const key = angleMode + ':' + prepared(text)
      let hit = analyzed.get(key)
      if (!hit) {
        hit = angled(OP.analyze, text)
        if (analyzed.size > 256) analyzed.clear()
        analyzed.set(key, hit)
      }
      return hit
    },
    hint: text => angled(OP.hint, text),
    solve: (text, action = 0) => angled(OP.solve, text, action),
    plan: text => angled(OP.plan, text),
    plot: (text, view, coarse = false) => angled(OP.plot, text, coarse ? 1 : 0, view),
    action: (text, index = 0, view = undefined) => angled(OP.action, text, index, view),
    poi: (text, view) => angled(OP.poi, text, 0, view),
    bind(params) {
      const [p0] = write('')
      e.bridge_bind(handle, p0, 0, 0)
      for (const [name, value] of Object.entries(params)) {
        const [ptr, len] = write(name)
        e.bridge_bind(handle, ptr, len, value)
      }
    },
  }
}
