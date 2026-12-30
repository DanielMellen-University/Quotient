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
