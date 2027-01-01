import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { advanceOrbit, cameraAxes, cameraMatrix, projectPoint, createCamera, cameraPreset, keyboardCamera, orbit, pan, zoom, wheelScale, FIELD_OF_VIEW, MIN_DISTANCE, MAX_DISTANCE } from '../ui/web/app/graph3d-camera.js'
import { AXES, axisTip, makeScene, sceneColors } from "../ui/web/app/graph3d-scene.js"
import { backingSize, createRenderer, sizeCanvas } from "../ui/web/app/graph3d-render.js"
import { axisMarkers } from "../ui/web/app/graph3d-labels.js"

const nearly = (a, b, eps = 1e-9) => assert(Math.abs(a - b) <= eps, `${a} ≉ ${b}`)
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0)

test('QT-235 fresh cameras do not share a target', () => {
  const camera = createCamera()
  camera.target[0] = 42
  assert.deepEqual(createCamera().target, [0, 0, 0])
})

test('QT-235 orbit wraps yaw and clamps pitch at both poles', () => {
  const initial = createCamera()
  const top = orbit(initial, Math.PI * 12 + 0.2, 50)
  const bottom = orbit(top, -0.2, -50)
  nearly(top.yaw, initial.yaw + 0.2)
  nearly(bottom.yaw, initial.yaw)
  assert.equal(top.pitch, Math.PI / 2)
  assert.equal(bottom.pitch, -Math.PI / 2)
  assert.equal(top.distance, initial.distance)
  assert.equal(orbit(initial, Infinity, 0), initial)
})

test('QT-235 camera basis is orthonormal at arbitrary yaw and both poles', () => {
  for (const pitch of [-Math.PI / 2, -0.7, 0, 0.7, Math.PI / 2]) {
    const axes = Object.values(cameraAxes({ ...createCamera(), yaw: -1.69, pitch }))
    for (const [i, a] of axes.entries()) {
      for (const [j, b] of axes.entries()) nearly(dot(a, b), i === j ? 1 : 0)
    }
  }
})

test('QT-235 screen-plane pan follows the pointer and composes', () => {
  const c = createCamera()
  const { right, up, back } = cameraAxes(c)
  const shifted = pan(c, 100, 20, 400)
  const worldPerPixel = 2 * c.distance * Math.tan(FIELD_OF_VIEW / 2) / 400
  nearly(dot(shifted.target, right), -100 * worldPerPixel)
  nearly(dot(shifted.target, up), 20 * worldPerPixel)
  nearly(dot(shifted.target, back), 0)
  pan(shifted, -100, -20, 400).target.forEach(x => nearly(x, 0))
})

test('QT-235 cursor zoom preserves the target-plane point at that pixel', () => {
  const c = createCamera()
  const { right, up, back } = cameraAxes(c)
  const z = zoom(c, 0.6, 90, -60, 500)
  const before = 2 * Math.tan(FIELD_OF_VIEW / 2) * c.distance / 500
  const after = 2 * Math.tan(FIELD_OF_VIEW / 2) * z.distance / 500
  nearly(dot(z.target, right) + 90 * after, 90 * before)
  nearly(dot(z.target, up) + 60 * after, 60 * before)
  nearly(dot(z.target, back), 0)
  assert.deepEqual(zoom(c, 2, 0, 0, 500).target, c.target)
  assert.equal(zoom(c, 1e-9, 0, 0, 500).distance, MIN_DISTANCE)
  assert.equal(zoom(c, 1e9, 0, 0, 500).distance, MAX_DISTANCE)
  assert.equal(zoom(c, NaN, 0, 0, 500), c)
  assert.equal(pan(c, 1, 2, 0), c)
})

test('QT-235 reference geometry has 16 XY grid lines, 12 cube edges and three colored axes', () => {
  const scene = makeScene('dark')
  const lines = Array.from({ length: scene.length / 12 }, (_, i) => scene.slice(i * 12, i * 12 + 12))
  assert.equal(lines.length, 16 + 12 + 3 * 5)
  const check = (line, color) => {
    line.slice(3, 6).forEach((c, i) => nearly(c, color[i], 1e-7))
    assert.deepEqual(line.slice(3, 6), line.slice(9, 12))
  }
  for (const line of lines.slice(0, 16)) {
    assert.equal(line[2], 0)
    assert.equal(line[8], 0)
    check(line, sceneColors('dark').grid)
  }
  const edges = new Set()
  for (const line of lines.slice(16, 28)) {
    assert.equal([0, 1, 2].filter(i => line[i] !== line[i + 6]).length, 1)
    edges.add([...line.slice(0, 3), ...line.slice(6, 9)].join(','))
    check(line, sceneColors('dark').cube)
  }
  assert.equal(edges.size, 12)
  AXES.forEach((name, i) => {
    const axis = lines[28 + i * 5]
    axisTip(i).forEach((v, j) => {
      nearly(axis[j], -v, 1e-7)
      nearly(axis[j + 6], v, 1e-7)
    })
    check(axis, sceneColors('dark')[name])
  })
})

test('QT-235 light palette preserves every line location', () => {
  const dark = makeScene('dark'), light = makeScene('light')
  assert.equal(dark.length, light.length)
  for (let i = 0; i < dark.length; i++) {
    if (i % 6 < 3) assert.equal(dark[i], light[i])
  }
  assert.notDeepEqual(light, dark)
})

test('QT-235 perspective matrix follows the target and clips behind the eye', () => {
  const c = { ...createCamera(), target: [3, -4, 1] }
  for (const [w, h] of [[1000, 500], [320, 480]]) {
    const clip = cameraMatrix(c, w / h)
    const center = projectPoint(clip, c.target, w, h)
    nearly(center.x, w / 2, 1e-4)
    nearly(center.y, h / 2, 1e-4)
    const { right, up, back } = cameraAxes(c)
    const offset = c.target.map((x, i) => x + right[i] + up[i])
    const p = projectPoint(clip, offset, w, h)
    nearly(p.x - center.x, center.y - p.y, 1e-4)
    assert(p.x > center.x && p.y < center.y)
    assert.equal(projectPoint(clip, c.target.map((x, i) => x + back[i] * 20), w, h), null)
  }
})

function fakeGL(overrides = {}) {
  const calls = []
  const recorded = (name, value) => (...args) => { calls.push([name, ...args]); return value }
  const gl = Object.fromEntries(['VERTEX_SHADER', 'FRAGMENT_SHADER', 'COMPILE_STATUS', 'LINK_STATUS',
    'COLOR_BUFFER_BIT', 'DEPTH_BUFFER_BIT', 'DEPTH_TEST', 'LEQUAL', 'ARRAY_BUFFER', 'STATIC_DRAW', 'FLOAT', 'LINES']
    .map((key, i) => [key, 1 << i]))
  for (const name of ['shaderSource', 'compileShader', 'deleteShader', 'attachShader', 'linkProgram',
    'deleteProgram', 'deleteBuffer', 'viewport', 'clearColor', 'clear', 'enable', 'depthFunc',
    'useProgram', 'bindBuffer', 'bufferData', 'enableVertexAttribArray', 'vertexAttribPointer',
    'uniformMatrix4fv', 'drawArrays']) gl[name] = recorded(name)
  gl.createShader = kind => (calls.push(['createShader', kind]), { kind })
  gl.createProgram = recorded('createProgram', { program: true })
  gl.createBuffer = recorded('createBuffer', { buffer: true })
  gl.getShaderParameter = recorded('getShaderParameter', true)
  gl.getProgramParameter = recorded('getProgramParameter', true)
  gl.getAttribLocation = (_p, name) => name === 'a_position' ? 0 : 1
  gl.getUniformLocation = recorded('getUniformLocation', { uniform: true })
  gl.isContextLost = () => false
  return [Object.assign(gl, overrides), calls]
}

test('QT-235 renderer draws the exact scene, reuses geometry and cleans up once', () => {
  const [gl, calls] = fakeGL()
  const c = { width: 920, height: 520, getContext: (kind, opts) => {
    assert.equal(kind, 'webgl')
    assert.deepEqual(opts, { alpha: false, antialias: true, depth: true })
    return gl
  } }
  const renderer = createRenderer(c)
  const clip = cameraMatrix(createCamera(), 920 / 520)
  assert(renderer.draw(clip))
  assert(renderer.draw(clip))
  assert(renderer.draw(clip, 'light'))
  assert.deepEqual(calls.filter(([name]) => name === 'drawArrays'), Array.from({ length: 3 }, () => ['drawArrays', gl.LINES, 0, 86]))
  assert.deepEqual(calls.filter(([name]) => name === 'bufferData').map(row => row[2]), [makeScene('dark'), makeScene('light')])
  assert(calls.some(row => row[0] === 'uniformMatrix4fv' && row[2] === false && row[3] === clip))
  renderer.dispose()
  renderer.dispose()
  assert.equal(renderer.draw(clip), false)
  assert.equal(calls.filter(([name]) => name === 'deleteBuffer').length, 1)
  assert.equal(calls.filter(([name]) => name === 'deleteProgram').length, 1)
})

test('QT-235 renderer rejects unavailable WebGL and frees shaders on setup failure', () => {
  assert.equal(createRenderer({ getContext: () => null }), null)
  const [gl, calls] = fakeGL({ getProgramParameter: () => false })
  assert.throws(() => createRenderer({ getContext: () => gl }), /could not link/)
  assert.equal(calls.filter(([name]) => name === 'deleteShader').length, 2)
  assert.equal(calls.filter(([name]) => name === 'deleteProgram').length, 1)
  assert.equal(calls.filter(([name]) => name === 'createBuffer').length, 0)
})

test('QT-235 canvas sizing caps DPR, dimensions and total backing pixels', () => {
  assert.deepEqual(backingSize(320, 240, 3), { width: 640, height: 480 })
  assert.deepEqual(backingSize(5000, 1000, 2), { width: 2560, height: 512 })
  const large = backingSize(9000, 8000, 4)
  assert(large.width * large.height <= 3_200_000)
  nearly(large.width / large.height, 9 / 8, 0.002)
  assert.equal(backingSize(0, 320, 1), null)
  assert.deepEqual(backingSize(480, 640, NaN), { width: 480, height: 640 })
  const writes = []
  const c = new Proxy({ width: 960, height: 1280 }, {
    set(o, k, v) { o[k] = v; writes.push(k); return true },
  })
  assert.equal(sizeCanvas(c, 480, 640, 2), true)
  assert.deepEqual(writes, [])
  assert.equal(sizeCanvas(c, 480, 600, 2), true)
  assert.deepEqual(writes, ['height'])
  assert.equal(sizeCanvas(c, 480, 0, 2), false)
})

test('QT-235 XY is aligned to +X right and +Y up without discarding pan or zoom', () => {
  const c = zoom(pan(createCamera(), 9, 20, 400), 1.25, 22, -8, 400)
  const xy = cameraPreset(c, 'xy')
  assert.equal(xy.distance, c.distance)
  assert.deepEqual(xy.target, c.target)
  const basis = Object.values(cameraAxes(xy))
  basis.forEach((axis, i) => axis.forEach((n, j) => nearly(n, i === j ? 1 : 0)))
  const clip = cameraMatrix(xy, 1.5)
  const center = projectPoint(clip, xy.target, 600, 400)
  const pX = projectPoint(clip, xy.target.map((x, i) => x + (i === 0 ? 1 : 0)), 600, 400)
  const pY = projectPoint(clip, xy.target.map((x, i) => x + (i === 1 ? 1 : 0)), 600, 400)
  assert(pX.x > center.x && pY.y < center.y)
  nearly(pX.y, center.y)
  nearly(pY.x, center.x)
  assert.deepEqual(cameraPreset(xy, 'home'), createCamera())
  assert.equal(cameraPreset(xy, 'unknown'), xy)
})

test('QT-235 label positions work in 3D and cull the end-on Z label in XY', () => {
  const initial = createCamera()
  const normal = cameraMatrix(initial, 4 / 3)
  const markers = axisMarkers(normal, 800, 600)
  assert.deepEqual(markers.map(({ axis }) => axis), ['x', 'y', 'z'])
  assert(markers.every(({ point }) => point))
  const [x, y, z] = axisMarkers(cameraMatrix(cameraPreset(initial, 'xy'), 4 / 3), 800, 600)
  assert(x.point.x > 400 && y.point.y < 300)
  assert.equal(z.point, null)
  assert(axisMarkers(cameraMatrix(pan(initial, 1000, 1000, 600), 4 / 3), 800, 600).every(m => m.point === null))
})

test('QT-235 production asset copy list explicitly includes every viewport asset', () => {
  const build = readFileSync(new URL('../scripts/build-ui-web.sh', import.meta.url), 'utf8')
  const assets = build.match(/cp -- "\$root\/ui\/web\/app\/"\{([^}]+)\}/)[1].split(',')
  for (const name of ['camera.js', 'entry.js', 'labels.js', 'render.js', 'scene.js', 'ui.js']) {
    assert(assets.includes('graph3d-' + name), name)
  }
  assert(assets.includes('graph3d.css'))
  const html = readFileSync(new URL('../ui/web/index.html', import.meta.url), 'utf8')
  assert.match(html, /id="graph3d-open"[^>]*aria-haspopup="dialog"[^>]*aria-controls="graph3d-dialog"/)
  assert.match(html, /<dialog id="graph3d-dialog"[^>]*aria-labelledby="graph3d-title"/)
  assert.match(html, /<script type="module" src="graph3d-entry.js"><\/script>/)
  assert.equal(html.match(/id="graph3d-canvas"/g).length, 1)
})

test('QT-235 wheel normalizes pixels, lines and pages without runaway scaling', () => {
  nearly(wheelScale(-48, 0, 480), wheelScale(-3, 1, 480))
  nearly(wheelScale(480, 0, 480), wheelScale(1, 2, 480))
  assert(wheelScale(-15, 0, 480) < 1)
  assert(wheelScale(1e10, 0, 480) <= Math.exp(1.5))
  assert.equal(wheelScale(NaN, 0, 480), 1)
})

test('QT-235 keyboard steering stays on the camera and leaves unrelated keys alone', () => {
  const c = createCamera()
  const r = keyboardCamera(c, 'ArrowRight', false, 400)
  nearly(r.yaw, c.yaw - 0.12)
  const p = keyboardCamera(r, 'ArrowUp', true, 400)
  assert.equal(p.pitch, r.pitch)
  assert.notDeepEqual(p.target, r.target)
  assert(keyboardCamera(c, '+', true, 400).distance < c.distance)
  assert(keyboardCamera(c, '-', false, 400).distance > c.distance)
  assert.equal(keyboardCamera(c, 'Tab', false, 400), null)
  assert.equal(keyboardCamera(c, 'toString', false, 400), null)
})

test('QT-235 orbit inertia decays independently of ordinary frame cadence', () => {
  const c = createCamera(), velocity = { yaw: 0.003, pitch: -0.001 }
  const whole = advanceOrbit(c, velocity, 60)
  const half = advanceOrbit(c, velocity, 30)
  const pieces = advanceOrbit(half.camera, half.velocity, 30)
  nearly(pieces.camera.yaw, whole.camera.yaw)
  nearly(pieces.camera.pitch, whole.camera.pitch)
  nearly(pieces.velocity.yaw, whole.velocity.yaw)
  const late = advanceOrbit(c, velocity, 3000)
  assert.deepEqual(late, advanceOrbit(c, velocity, 64))
  assert.equal(advanceOrbit(c, { yaw: 0.00004, pitch: 0 }, 10).velocity, null)
})
