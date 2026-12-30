import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraAxes, createCamera, orbit, pan, zoom, FIELD_OF_VIEW, MIN_DISTANCE, MAX_DISTANCE } from '../ui/web/app/graph3d-camera.js'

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
