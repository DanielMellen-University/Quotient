// Unit checks for the web pack loader (QT-120). fetch and instantiation are
// mocked where the behavior under test does not need real WASM bytes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import {
  PACKS, SHIPPED, DOMAIN_PACKS, packUrl, packForSolve, packsFromQuery, createPackLoader, packErrorMessage,
} from '../ui/web/app/pack-loader.js'
import { fixturePack } from './fixtures/pack-fixture.mjs'

const BASE = 'https://danielmellen-university.github.io/Quotient/pack-loader.js'

function wasmResponse(bytes, status = 200, type = 'application/wasm') {
  return new Response(bytes, { status, headers: { 'content-type': type } })
}

// Records every requested URL and answers from a route table.
function fakeFetch(routes, log = []) {
  const fn = async url => {
    log.push(String(url))
    const route = routes[new URL(url).pathname.split('/').pop()]
    if (!route) return new Response('not found', { status: 404 })
    return route()
  }
  fn.log = log
  return fn
}

test('pack URLs are relative to the module and stay under /Quotient/', () => {
  assert.equal(packUrl('core', BASE), 'https://danielmellen-university.github.io/Quotient/packs/quotient_core.wasm')
  assert.equal(packUrl('graph3d', 'http://127.0.0.1:8000/pack-loader.js'), 'http://127.0.0.1:8000/packs/quotient_graph3d.wasm')
  assert.throws(() => packUrl('nope', BASE), /Unknown pack/)
})

test('the catalog matches the architecture pack names', () => {
  assert.deepEqual(Object.values(PACKS).map(p => p.file), [
    'quotient_core.wasm', 'quotient_algebra.wasm', 'quotient_calculus.wasm', 'quotient_linalg.wasm', 'quotient_rewrite.wasm',
    'quotient_discrete.wasm', 'quotient_graph2d.wasm', 'quotient_graph3d.wasm',
  ])
  assert.deepEqual([...SHIPPED], ['core', 'algebra', 'calculus', 'graph2d', 'linalg', 'rewrite'])
  assert.deepEqual([...DOMAIN_PACKS], ['algebra', 'calculus', 'linalg', 'rewrite', 'discrete', 'graph2d', 'graph3d'])
})

test('web app sources use only relative asset paths and imports', () => {
  const dir = new URL('../ui/web/app/', import.meta.url)
  for (const file of ['app.js', 'engine.js', 'graph.js', 'mathfmt.js', 'solve.js', 'pack-loader.js', 'operation-registry.js', 'operations-data.js', 'operations-ui.js']) {
    const lines = readFileSync(new URL(file, dir), 'utf8').split('\n')
    lines.forEach((line, i) => {
      for (const m of line.matchAll(/(?:from\s+|import\()\s*['"]([^'"]+)['"]/g)) {
        assert.ok(m[1].startsWith('./'), file + ':' + (i + 1) + ' import is not relative: ' + m[1])
      }
      assert.ok(!/['"`]\/(packs|ui)\//.test(line), file + ':' + (i + 1) + ' uses a root-relative asset path')
    })
  }
  const html = readFileSync(new URL('../ui/web/index.html', import.meta.url), 'utf8')
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.ok(m[1].startsWith('data:') || (!m[1].startsWith('/') && !m[1].includes('://')), 'index.html asset is not relative: ' + m[1])
  }
})

test('a domain pack that is not split out falls back without fetching', async () => {
  const log = []
  const loader = createPackLoader({ baseUrl: BASE, fetch: fakeFetch({}, log) })
  for (const id of DOMAIN_PACKS.filter(id => !SHIPPED.includes(id))) {
    assert.deepEqual(await loader.load(id), { status: 'fallback', pack: id, reason: 'not-split' })
  }
  assert.equal(log.length, 0)
})

test('an unknown pack id reports an error instead of fetching', async () => {
  const log = []
  const loader = createPackLoader({ baseUrl: BASE, fetch: fakeFetch({}, log) })
  const r = await loader.load('chemistry')
  assert.equal(r.status, 'error')
  assert.equal(log.length, 0)
})

test('loads, validates, and caches a domain pack', async () => {
  const log = []
  const loader = createPackLoader({
    baseUrl: BASE, shipped: ['core', 'algebra'],
    fetch: fakeFetch({ 'quotient_algebra.wasm': () => wasmResponse(fixturePack('algebra')) }, log),
  })
  const first = await loader.load('algebra')
  assert.equal(first.status, 'ready')
  assert.equal(first.cached, false)
  assert.deepEqual(first.instance.packInfo, { pack: 'algebra', version: '0.0.0-fixture', protocol: 1 })
  const second = await loader.load('algebra')
  assert.equal(second.cached, true)
  assert.equal(second.instance, first.instance)
  assert.equal(log.length, 1)
  assert.equal(log[0], 'https://danielmellen-university.github.io/Quotient/packs/quotient_algebra.wasm')
  assert.deepEqual(loader.loaded(), ['algebra'])
})

test('concurrent loads share one fetch', async () => {
  let calls = 0
  let release
  const gate = new Promise(r => { release = r })
  const loader = createPackLoader({
    baseUrl: BASE, shipped: ['algebra'],
    fetch: async () => { calls++; await gate; return wasmResponse(fixturePack('algebra')) },
  })
  const pending = [loader.load('algebra'), loader.load('algebra'), loader.prefetch('algebra'), loader.load('algebra')]
  assert.equal(loader.isLoading('algebra'), true)
  release()
  const results = await Promise.all(pending)
  assert.equal(calls, 1)
  assert.equal(loader.fetchCount('algebra'), 1)
  for (const r of results) {
    assert.equal(r.status, 'ready')
    assert.equal(r.instance, results[0].instance)
  }
  assert.equal(loader.isLoading('algebra'), false)
})

test('different packs load independently', async () => {
  const log = []
  const loader = createPackLoader({
    baseUrl: BASE, shipped: ['algebra', 'calculus'],
    fetch: fakeFetch({
      'quotient_algebra.wasm': () => wasmResponse(fixturePack('algebra')),
      'quotient_calculus.wasm': () => wasmResponse(fixturePack('calculus')),
    }, log),
  })
  const [a, c] = await Promise.all([loader.load('algebra'), loader.load('calculus')])
  assert.equal(a.status, 'ready')
  assert.equal(c.status, 'ready')
  assert.equal(log.length, 2)
})

test('a 404 is a clear error, is not cached, and the next call retries', async () => {
  let status = 404
  let calls = 0
  const loader = createPackLoader({
    baseUrl: BASE, shipped: ['algebra'],
    fetch: async () => { calls++; return status === 200 ? wasmResponse(fixturePack('algebra')) : new Response('nope', { status }) },
  })
  const failed = await loader.load('algebra')
  assert.equal(failed.status, 'error')
  assert.equal(failed.reason, 'http')
  assert.match(failed.message, /Could not load the algebra pack because the server answered HTTP 404/)
  assert.match(failed.message, /rest of Quotient still works/)
  assert.equal(loader.isLoaded('algebra'), false)
  assert.equal(loader.failure('algebra').reason, 'http')
  status = 200
  const retried = await loader.load('algebra')
  assert.equal(retried.status, 'ready')
  assert.equal(calls, 2)
  assert.equal(loader.failure('algebra'), null)
})

test('a network error is reported and can be retried', async () => {
  let fail = true
  const loader = createPackLoader({
    baseUrl: BASE, shipped: ['calculus'],
    fetch: async () => { if (fail) throw new TypeError('Failed to fetch'); return wasmResponse(fixturePack('calculus')) },
  })
  const failed = await loader.load('calculus')
  assert.equal(failed.status, 'error')
  assert.equal(failed.reason, 'network')
  assert.match(failed.message, /calculus pack because the download failed/)
  fail = false
  assert.equal((await loader.load('calculus')).status, 'ready')
})

test('concurrent callers of a failing load all see the same error and one fetch', async () => {
  let calls = 0
  const loader = createPackLoader({
    baseUrl: BASE, shipped: ['algebra'],
    fetch: async () => { calls++; return new Response('', { status: 503 }) },
  })
  const rs = await Promise.all([loader.load('algebra'), loader.load('algebra'), loader.load('algebra')])
  assert.equal(calls, 1)
  for (const r of rs) assert.equal(r.reason, 'http')
})

test('invalid WASM bytes are an instantiation error', async () => {
  const loader = createPackLoader({
    baseUrl: BASE, shipped: ['algebra'],
    fetch: async () => wasmResponse(Buffer.from('not wasm')),
  })
  const r = await loader.load('algebra')
  assert.equal(r.status, 'error')
  assert.equal(r.reason, 'instantiate')
})

test('a pack with the wrong name or protocol is rejected', async () => {
  const wrongName = createPackLoader({ baseUrl: BASE, shipped: ['algebra'], fetch: async () => wasmResponse(fixturePack('calculus')) })
  const a = await wrongName.load('algebra')
  assert.equal(a.reason, 'mismatch')
  assert.equal(wrongName.isLoaded('algebra'), false)
  const wrongProto = createPackLoader({ baseUrl: BASE, shipped: ['algebra'], fetch: async () => wasmResponse(fixturePack('algebra', 7)) })
  const b = await wrongProto.load('algebra')
  assert.equal(b.reason, 'protocol')
})

test('a response without the WASM content type still instantiates from bytes', async () => {
  const loader = createPackLoader({ baseUrl: BASE, shipped: ['algebra'], fetch: async () => wasmResponse(fixturePack('algebra'), 200, 'application/octet-stream') })
  assert.equal((await loader.load('algebra')).status, 'ready')
})

test('an injected instantiate function receives the downloaded bytes', async () => {
  let seen = 0
  const loader = createPackLoader({
    baseUrl: BASE, shipped: ['algebra'],
    fetch: async () => wasmResponse(fixturePack('algebra')),
    instantiate: bytes => { seen = bytes.byteLength; return WebAssembly.instantiate(bytes, {}) },
  })
  assert.equal((await loader.load('algebra')).status, 'ready')
  assert.ok(seen > 8)
})

test('change listeners see start, ready, and error events', async () => {
  const events = []
  let ok = true
  const loader = createPackLoader({
    baseUrl: BASE, shipped: ['algebra'],
    fetch: async () => ok ? wasmResponse(fixturePack('algebra')) : new Response('', { status: 404 }),
  })
  const off = loader.onChange(e => events.push(e.type + ':' + e.pack))
  loader.onChange(() => { throw new Error('listener failure') })
  await loader.load('algebra')
  off()
  ok = false
  loader.setAvailable('calculus', true)
  await loader.load('calculus')
  assert.deepEqual(events, ['start:algebra', 'ready:algebra'])
})

test('the core pack loads through the loader when it has been built', async t => {
  const path = new URL('../build/engine/quotient_core.wasm', import.meta.url)
  if (!existsSync(path)) { t.skip('core pack not built'); return }
  const bytes = readFileSync(path)
  const loader = createPackLoader({ baseUrl: BASE, fetch: async () => wasmResponse(bytes) })
  const r = await loader.load('core')
  assert.equal(r.status, 'ready')
  assert.equal(r.instance.packInfo.pack, 'core')
  const parsed = r.instance.call({ v: 1, op: 'parse', input: 'x + 1' })
  assert.equal(parsed.ok, true)
})

test('solve requests map to their domain pack', () => {
  assert.equal(packForSolve('x^2 - 5x + 6 = 0'), 'algebra')
  assert.equal(packForSolve('factor(x^3 - 8)', 2), 'algebra')
  assert.equal(packForSolve('diff(x^3 - 2x, x)'), 'calculus')
  assert.equal(packForSolve('limit(sin(x)/x, x, 0)'), 'calculus')
  assert.equal(packForSolve('det([[1, 2], [3, 4]])'), 'linalg')
  assert.equal(packForSolve('mean(1, 2, 3)'), 'discrete')
})

test('the packs query lists known domain packs only', () => {
  assert.deepEqual(packsFromQuery('?packs=algebra,calculus'), ['algebra', 'calculus'])
  assert.deepEqual(packsFromQuery('?packs=core,chemistry,'), [])
  assert.deepEqual(packsFromQuery(''), [])
})

test('error messages name the pack', () => {
  assert.match(packErrorMessage('linalg', 'network'), /linear algebra pack/)
  assert.match(packErrorMessage('graph3d', 'instantiate'), /3D graphing pack/)
})

test('exponent requests route to the rewrite pack', () => {
  assert.equal(packForSolve('scientific(12300)'), 'rewrite')
  assert.equal(packForSolve('exponents(x^2 * x^3)'), 'rewrite')
  assert.equal(packForSolve('x^2 * x^3'), 'algebra')
  assert.match(packErrorMessage('rewrite', 'network'), /rewrite pack/)
})
