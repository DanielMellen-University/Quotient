import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraAxes, cameraMatrix, projectPoint, createCamera, orbit, pan, zoom, FIELD_OF_VIEW, MIN_DISTANCE, MAX_DISTANCE } from '../ui/web/app/graph3d-camera.js'
import { AXES, axisTip, makeScene, sceneColors } from "../ui/web/app/graph3d-scene.js"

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
