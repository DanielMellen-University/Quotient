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
