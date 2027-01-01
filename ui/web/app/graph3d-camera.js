// QT-235: a z-up camera. Yaw is independent of pitch so the XY preset
// remains well-defined even when the viewing direction is exactly vertical.
const TAU = Math.PI * 2
const HALF_PI = Math.PI / 2

export const DEFAULT_YAW = Math.PI / 5
export const DEFAULT_PITCH = Math.PI / 6
export const DEFAULT_DISTANCE = 11

const clamp = (value, lower, upper) => Math.min(upper, Math.max(lower, value))
const wrap = angle => ((angle + Math.PI) % TAU + TAU) % TAU - Math.PI

export function createCamera() {
  return { yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, distance: DEFAULT_DISTANCE, target: [0, 0, 0] }
}

export function orbit(camera, deltaYaw, deltaPitch) {
  if (!Number.isFinite(deltaYaw) || !Number.isFinite(deltaPitch)) return camera
  return {
    ...camera,
    yaw: wrap(camera.yaw + deltaYaw),
    pitch: clamp(camera.pitch + deltaPitch, -HALF_PI, HALF_PI),
  }
}

export function cameraAxes(camera) {
  const c = Math.cos(camera.yaw), s = Math.sin(camera.yaw)
  const p = Math.sin(camera.pitch), h = Math.cos(camera.pitch)
  return {
    right: [c, s, 0],
    up: [-s * p, c * p, h],
    back: [s * h, -c * h, p],
  }
}

export const FIELD_OF_VIEW = Math.PI / 4
export const MIN_DISTANCE = 2.4
export const MAX_DISTANCE = 54

function targetShift(camera, pixelX, pixelY, height, deltaDistance) {
  const scale = 2 * Math.tan(FIELD_OF_VIEW / 2) * deltaDistance / height
  const { right, up } = cameraAxes(camera)
  return camera.target.map((value, i) => value + scale * (pixelX * right[i] - pixelY * up[i]))
}

function validScreenInput(x, y, height) {
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(height) && height > 0
}

// Width is unnecessary: perspective uses the same world units per CSS pixel
// on both axes. Move the target opposite the drag to move the scene with it.
export function pan(camera, deltaX, deltaY, height) {
  if (!validScreenInput(deltaX, deltaY, height)) return camera
  return { ...camera, target: targetShift(camera, -deltaX, -deltaY, height, camera.distance) }
}

// Anchor the point under the cursor on the plane through the orbit target.
// The ray's depth relative to other terrain may change as perspective changes.
export function zoom(camera, scale, cursorX, cursorY, height) {
  if (!Number.isFinite(scale) || scale <= 0 || !validScreenInput(cursorX, cursorY, height)) return camera
  const distance = clamp(camera.distance * scale, MIN_DISTANCE, MAX_DISTANCE)
  if (distance === camera.distance) return camera
  return { ...camera, distance, target: targetShift(camera, cursorX, cursorY, height, camera.distance - distance) }
}

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0)

// Column-major perspective × view, ready for uniformMatrix4fv(false).
export function cameraMatrix(camera, aspect) {
  const { right, up, back } = cameraAxes(camera)
  const f = 1 / Math.tan(FIELD_OF_VIEW / 2)
  const near = 0.08, far = 128
  const a = (near + far) / (near - far), b = 2 * near * far / (near - far)
  const out = new Float32Array(16)
  for (let i = 0; i < 4; i++) {
    const x = i < 3 ? right[i] : -dot(right, camera.target)
    const y = i < 3 ? up[i] : -dot(up, camera.target)
    const z = i < 3 ? back[i] : -dot(back, camera.target) - camera.distance
    out.set([x * f / aspect, y * f, a * z + (i === 3 ? b : 0), -z], i * 4)
  }
  return out
}

export function projectPoint(clip, point, width, height) {
  const row = i => point[0] * clip[i] + point[1] * clip[i + 4] + point[2] * clip[i + 8] + clip[i + 12]
  const w = row(3)
  if (!(w > 0)) return null
  const depth = row(2) / w
  if (depth < -1 || depth > 1) return null
  return { x: (1 + row(0) / w) * width / 2, y: (1 - row(1) / w) * height / 2 }
}

export function cameraPreset(camera, name) {
  if (name === 'home') return createCamera()
  if (name === 'xy') return { ...camera, yaw: 0, pitch: HALF_PI }
  return camera
}

export function wheelScale(deltaY, deltaMode, height) {
  if (!Number.isFinite(deltaY) || !Number.isFinite(height) || height <= 0) return 1
  const pixels = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? height : 1)
  return Math.exp(clamp(pixels * 0.0018, -1.5, 1.5))
}

const ARROWS = new Map([
  ['ArrowLeft', [-1, 0]], ['ArrowRight', [1, 0]],
  ['ArrowUp', [0, -1]], ['ArrowDown', [0, 1]],
])

export function keyboardCamera(camera, key, shift, height) {
  const direction = ARROWS.get(key)
  if (direction) {
    const [x, y] = direction
    return shift ? pan(camera, x * 24, y * 24, height) : orbit(camera, -x * 0.12, y * 0.12)
  }
  if (key === '+' || key === '=') return zoom(camera, 0.8, 0, 0, height)
  if (key === '-' || key === '−') return zoom(camera, 1.25, 0, 0, height)
  return null
}

// Exact exponential integration keeps damping stable when frame cadence
// changes. Limit a single elapsed step after backgrounding the tab.
export function advanceOrbit(camera, velocity, elapsed) {
  const dt = clamp(elapsed, 0, 64)
  const decay = 0.010
  const retention = Math.exp(-dt * decay)
  const displacement = (1 - retention) / decay
  const next = orbit(camera, velocity.yaw * displacement, velocity.pitch * displacement)
  const speed = { yaw: velocity.yaw * retention, pitch: velocity.pitch * retention }
  return {
    camera: next,
    velocity: Math.hypot(speed.yaw, speed.pitch) > 0.00005 ? speed : null,
  }
}
