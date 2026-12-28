// Builds a tiny WASM module that speaks the pack ABI, so loader tests can
// serve a domain pack before the real domain packs are split out.
// Exports: memory, blood_alloc, blood_free, quotient_version,
// quotient_call, quotient_pack_info.

function uleb(n) {
  const out = []
  do {
    let b = n & 0x7f
    n >>>= 7
    if (n) b |= 0x80
    out.push(b)
  } while (n)
  return out
}
function sleb(n) {
  const out = []
  for (;;) {
    const b = n & 0x7f
    n >>= 7
    const done = (n === 0 && (b & 0x40) === 0) || (n === -1 && (b & 0x40) !== 0)
    out.push(done ? b : b | 0x80)
    if (done) return out
  }
}
function vec(items) { return [...uleb(items.length), ...items.flat()] }
function str(s) { const b = [...Buffer.from(s, 'utf8')]; return [...uleb(b.length), ...b] }
function section(id, body) { return [id, ...uleb(body.length), ...body] }

const INFO_PTR = 1024
const HEAP = 4096

export function fixturePack(name, protocol = 1) {
  const info = Buffer.from(JSON.stringify({ pack: name, version: '0.0.0-fixture', protocol }), 'utf8')
  const types = vec([
    [0x60, ...vec([[0x7f], [0x7f]]), ...vec([[0x7f]])], // (i32, i32) -> i32
    [0x60, ...vec([[0x7f], [0x7f]]), ...vec([])],       // (i32, i32) -> ()
    [0x60, ...vec([]), ...vec([[0x7f]])],               // () -> i32
    [0x60, ...vec([]), ...vec([[0x7e]])],               // () -> i64
    [0x60, ...vec([[0x7f], [0x7f]]), ...vec([[0x7e]])], // (i32, i32) -> i64
  ])
  const funcs = vec([[0], [1], [2], [3], [4]])
  const mem = vec([[0x00, ...uleb(2)]])
  const globals = vec([[0x7f, 0x01, 0x41, ...sleb(HEAP), 0x0b]])
  const exports = vec([
    [...str('memory'), 0x02, 0x00],
    [...str('blood_alloc'), 0x00, 0x00],
    [...str('blood_free'), 0x00, 0x01],
    [...str('quotient_version'), 0x00, 0x02],
    [...str('quotient_pack_info'), 0x00, 0x03],
    [...str('quotient_call'), 0x00, 0x04],
  ])
  const packed = ptr => [0x42, ...sleb(ptr), 0x42, ...sleb(32), 0x86, 0x42, ...sleb(info.length), 0x84, 0x0b]
  const bodies = [
    // blood_alloc: bump pointer, ignoring alignment
    [0x00, 0x23, 0x00, 0x23, 0x00, 0x20, 0x00, 0x6a, 0x24, 0x00, 0x0b],
    // blood_free: no-op
    [0x00, 0x0b],
    // quotient_version
    [0x00, 0x41, ...sleb(protocol), 0x0b],
    // quotient_pack_info
    [0x00, ...packed(INFO_PTR)],
    // quotient_call: echo the pack info
    [0x00, ...packed(INFO_PTR)],
  ].map(b => [...uleb(b.length), ...b])
  const code = vec(bodies)
  const data = vec([[0x00, 0x41, ...sleb(INFO_PTR), 0x0b, ...uleb(info.length), ...info]])
  return Buffer.from([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...section(1, types),
    ...section(3, funcs),
    ...section(5, mem),
    ...section(6, globals),
    ...section(7, exports),
    ...section(10, code),
    ...section(11, data),
  ])
}
