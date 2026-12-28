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
    'quotient_core.wasm', 'quotient_algebra.wasm', 'quotient_calculus.wasm', 'quotient_linalg.wasm',
    'quotient_discrete.wasm', 'quotient_graph2d.wasm', 'quotient_graph3d.wasm',
  ])
  assert.deepEqual([...SHIPPED], ['core'])
  assert.deepEqual([...DOMAIN_PACKS], ['algebra', 'calculus', 'linalg', 'discrete', 'graph2d', 'graph3d'])
})

test('web app sources use only relative asset paths and imports', () => {
  const dir = new URL('../ui/web/app/', import.meta.url)
  for (const file of ['app.js', 'engine.js', 'graph.js', 'mathfmt.js', 'solve.js', 'pack-loader.js']) {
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
  for (const id of DOMAIN_PACKS) {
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
