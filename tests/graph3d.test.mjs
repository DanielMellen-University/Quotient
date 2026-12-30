import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraAxes, createCamera, orbit } from '../ui/web/app/graph3d-camera.js'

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
