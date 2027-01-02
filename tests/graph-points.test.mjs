import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_POINT_LABEL, MAX_POINT_LIST, POINT_LABEL_DEFAULTS, updatePointLabel, tableCoordinate, plotPointTable, analyzePointList, plotPointList, pointList, resolvePointLabel } from '../ui/web/app/graph-points.js'

test('QT216 keeps nested commas inside each point coordinate', () => {
  assert.deepEqual(pointList(' [ (sin(a), max(2, 3)), (0, (2 + 4)) ] '),
    ['(sin(a), max(2, 3))', '(0, (2 + 4))'])
})

test('QT216 rejects malformed lists without changing non-list grammar', () => {
  for (const source of ['(1,2)', '[]', '[(1,)]', '[(1,2,3)]', '[(1,2),]', '[(1,2], (3,4)]', '[x, y]']) {
    assert.equal(pointList(source), null, source)
  }
  assert.equal(pointList('[' + Array(MAX_POINT_LIST + 1).fill('(0,0)').join(',') + ']'), null)
  assert.equal(pointList('[' + Array(MAX_POINT_LIST).fill('(0,0)').join(',') + ']').length, MAX_POINT_LIST)
})

test('QT216 resolves each scalar point through the existing graph bridge', () => {
  const parts = ['(a,0)', '(a,b)']
  const seen = []
  const engine = {
    analyze(source) {
      return { state: 'valid', kind: 'point', params: source === parts[0] ? ['a'] : ['a', 'b'] }
    },
    plot(source, view) {
      seen.push([source, view])
      return source === parts[0]
        ? { ok: true, kind: 'point', segments: [[2, 0], [NaN, 1], [1, 2, 3]] }
        : { ok: false, kind: 'point', segments: [] }
    },
  }
  const view = { x0: -4, x1: 4, y0: -4, y1: 4 }
  assert.deepEqual(analyzePointList(parts, engine), ['a', 'b'])
  assert.deepEqual(plotPointList(parts, engine, view), { ok: true, kind: 'point', segments: [[2, 0]], pointKeys: [0] })
  assert.deepEqual(seen, parts.map(part => [part, view]))
})

test('QT216 never treats another sampled curve as a point', () => {
  const engine = {
    analyze: () => ({ state: 'valid', kind: 'parametric', params: [] }),
    plot: () => ({ ok: true, kind: 'parametric', segments: [[0, 1, 2, 3]] }),
  }
  assert.equal(analyzePointList(['(cos(t),sin(t))'], engine), null)
  assert.deepEqual(plotPointList(['(cos(t),sin(t))'], engine, {}), { ok: false, kind: 'point', segments: [], pointKeys: [] })
})

test('QT216 point labels substitute only finite own graph bindings', () => {
  const bindings = Object.assign(Object.create({ inherited: 4 }), { a: 2, A: 7.125, bad: Infinity })
  const d = '$'
  const source = d + '{a}: Area ' + d + '{A}; ' + d + '{inherited} ' + d + '{bad} ' + d + '{missing}'
  assert.equal(resolvePointLabel(source, bindings, n => n.toFixed(2)), '2.00: Area 7.13; ? ? ?')
  assert.equal(resolvePointLabel('literal <b> ' + d + '{a + 2}', bindings), 'literal <b> ' + d + '{a + 2}')
  assert.equal(resolvePointLabel('a'.repeat(300), {}).length, MAX_POINT_LABEL)
})

test('QT216 label preferences accept only known choices and stay row-local', () => {
  const style = { ...POINT_LABEL_DEFAULTS }
  assert.equal(updatePointLabel(style, 'visibility', 'always'), true)
  assert.equal(updatePointLabel(style, 'position', 'right'), true)
  assert.equal(updatePointLabel(style, 'size', 'large'), true)
  assert.equal(updatePointLabel(style, 'text', 'point'), true)
  assert.equal(updatePointLabel(style, '__proto__', 'always'), false)
  assert.equal(updatePointLabel(style, 'position', 'constructor'), false)
  assert.deepEqual(style, { text: 'point', visibility: 'always', position: 'right', size: 'large' })
  assert.equal(POINT_LABEL_DEFAULTS.visibility, 'inspect')
})

import { GraphView, PALETTE } from '../ui/web/app/graph.js'

test('QT216 label pill respects position and size and constrains long text', () => {
  const graph = Object.assign(Object.create(GraphView.prototype), { theme: 'dark', w: 160, h: 180 })
  const boxes = [], text = []
  const c = {
    measureText: () => ({ width: 40 }), save() {}, restore() {}, beginPath() {}, fill() {}, stroke() {},
    roundRect(...args) { boxes.push(args) },
    fillText(...args) { text.push(args) },
  }
  graph.pill(c, PALETTE.dark, 'A', 70, 80, '#ffffff', [], { position: 'right', size: 'large' })
  assert.deepEqual(boxes[0].slice(0, 4), [82, 64, 60, 32])
  assert.match(c.font, /16px/)
  assert.equal(text[0][3], 48)
  c.measureText = () => ({ width: 500 })
  graph.pill(c, PALETTE.dark, 'long', 70, 80, '#ffffff', [], { position: 'below', size: 'small' })
  assert.deepEqual(boxes[1].slice(0, 4), [6, 92, 148, 26])
  assert.match(c.font, /11px/)
})

test('QT216 always-visible labels paint only eligible on-screen points', () => {
  const graph = Object.assign(Object.create(GraphView.prototype), {
    w: 80, h: 80, theme: 'dark', sx: x => x, sy: y => y,
    curves: [
      { kind: 'point', color: 0, segments: [[30, 40], [300, 400]], pointStyle: { text: 'area', visibility: 'always' } },
      { kind: 'point', color: 1, segments: [[15, 25]], pointStyle: { text: 'secret', visibility: 'hidden' } },
      { kind: 'parametric', color: 1, segments: [[15, 25]], pointStyle: { text: 'not a point', visibility: 'always' } },
    ],
  })
  const labels = []
  graph.pill = (_c, _p, label, x, y) => labels.push([label, x, y])
  graph.drawPointLabels({}, PALETTE.dark)
  assert.deepEqual(labels, [['area', 30, 40]])
})

test('QT216 hits the nearest discrete point, never a nearby line', () => {
  const graph = Object.assign(Object.create(GraphView.prototype), {
    sx: x => x, sy: y => y,
    curves: [
      { id: 1, kind: 'point', segments: [[10, 20], [70, 80]] },
      { id: 2, kind: 'point', pointKeys: [3], segments: [[10, 20]] },
      { id: 3, kind: 'explicit', segments: [[13, 20, 40, 40]] },
    ],
  })
  assert.deepEqual(graph.hitPoint(13, 20), { id: 2, key: 3 })
  assert.deepEqual(graph.hitPoint(70, 80), { id: 1, key: 1 })
  assert.equal(graph.hitPoint(40, 40), null)
})

test('QT216 a list member keeps its source identity when another member is undefined', () => {
  const engine = { plot: value => value === 'ok'
    ? { ok: true, kind: 'point', segments: [[5, 6]] }
    : { ok: false } }
  const plot = plotPointList(['bad', 'ok'], engine, {})
  assert.deepEqual(plot.segments, [[5, 6]])
  assert.deepEqual(plot.pointKeys, [1])
})

test('QT216 inspection tracks current coordinates and keeps hidden labels hidden', () => {
  const graph = Object.assign(Object.create(GraphView.prototype), {
    theme: 'dark', sx: x => x, sy: y => y, w: 100, h: 100, placed: [],
    pointSelected: { id: 4, key: 3 }, pointHover: { id: 4, key: 3 },
    curves: [{ id: 4, kind: 'point', color: 0, pointKeys: [3], segments: [[8, 9]],
      pointStyle: { text: 'A', visibility: 'inspect' } }],
  })
  graph.dot = () => {}
  const labels = []
  graph.pill = (_c, _p, label) => labels.push(label)
  graph.drawInspectedPoints({}, PALETTE.dark)
  graph.curves[0].segments = [[8, 12]]
  graph.curves[0].pointStyle.visibility = 'hidden'
  graph.drawInspectedPoints({}, PALETTE.dark)
  graph.curves[0].pointKeys = [2]
  graph.drawInspectedPoints({}, PALETTE.dark)
  assert.deepEqual(labels, ['A  (8, 9)', '(8, 12)'])
})

test('QT216 table coordinates accept finite decimals and scientific notation only', () => {
  for (const [text, value] of [['0', 0], [' -.5 ', -.5], ['+2.', 2], ['1e-4', .0001]]) {
    assert.equal(tableCoordinate(text), value)
  }
  for (const text of ['', ' ', '-', '3/2', '0x10', 'Infinity', '1e999', '1 2']) {
    assert.equal(tableCoordinate(text), null, text)
  }
})

test('QT216 table rows only plot complete finite pairs with stable row identity', () => {
  assert.deepEqual(plotPointTable([
    { x: '', y: '7' }, { x: '0', y: '0' }, { x: '1e999', y: '2' }, { x: '-2', y: '.5' },
  ]), { ok: true, kind: 'point', segments: [[0, 0], [-2, .5]], pointKeys: [1, 3] })
})

test('QT216 discrete points never hit the generic calculus curve target', () => {
  const graph = Object.assign(Object.create(GraphView.prototype), {
    sx: x => x, sy: y => y, wx: x => x, wy: y => y,
    curves: [{ id: 4, kind: 'point', segments: [[20, 40]] }],
  })
  assert.equal(graph.hitPoint(31, 40), null)
  assert.equal(graph.hit(31, 40, 14), null)
  assert.deepEqual(graph.hitPoint(20, 40), { id: 4, key: 0 })
  graph.curves.push({ id: 5, kind: 'explicit', segments: [[0, 40, 40, 40]], color: 1 })
  assert.equal(graph.hit(31, 40, 14)?.curve.id, 5)
})
