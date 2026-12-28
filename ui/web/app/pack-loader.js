// Lazy loader for Quotient WASM packs (docs/V2_ARCHITECTURE.md sections 11 and 12).

export const PROTOCOL = 1

// Pack ids and files from section 2.
export const PACKS = Object.freeze({
  core: Object.freeze({ id: 'core', file: 'quotient_core.wasm', label: 'core', domain: false }),
  algebra: Object.freeze({ id: 'algebra', file: 'quotient_algebra.wasm', label: 'algebra', domain: true }),
  calculus: Object.freeze({ id: 'calculus', file: 'quotient_calculus.wasm', label: 'calculus', domain: true }),
  linalg: Object.freeze({ id: 'linalg', file: 'quotient_linalg.wasm', label: 'linear algebra', domain: true }),
  discrete: Object.freeze({ id: 'discrete', file: 'quotient_discrete.wasm', label: 'discrete math and statistics', domain: true }),
  graph2d: Object.freeze({ id: 'graph2d', file: 'quotient_graph2d.wasm', label: 'graph analysis', domain: true }),
  graph3d: Object.freeze({ id: 'graph3d', file: 'quotient_graph3d.wasm', label: '3D graphing', domain: true }),
})

export const DOMAIN_PACKS = Object.freeze(Object.values(PACKS).filter(p => p.domain).map(p => p.id))

// Relative to this module, which sits next to index.html, so the URL stays
// under the /Quotient/ prefix on GitHub Pages.
export function packUrl(id, base = import.meta.url) {
  const pack = PACKS[id]
  if (!pack) throw new Error('Unknown pack ' + id)
  return new URL('./packs/' + pack.file, base).href
}
