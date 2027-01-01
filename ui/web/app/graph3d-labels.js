import { projectPoint } from './graph3d-camera.js'
import { AXES, axisTip } from './graph3d-scene.js'

// Leave a small gap beyond each projected arrow tip. Hide labels for
// foreshortened axes instead of piling them on the origin in the XY preset.
export function axisMarkers(clip, width, height) {
  const center = projectPoint(clip, [0, 0, 0], width, height)
  return AXES.map((axis, i) => {
    const tip = projectPoint(clip, axisTip(i), width, height)
    if (!center || !tip) return { axis, point: null }
    const dx = tip.x - center.x, dy = tip.y - center.y
    const length = Math.hypot(dx, dy)
    if (length < 12) return { axis, point: null }
    const x = tip.x + dx * 13 / length, y = tip.y + dy * 13 / length
    const point = x >= 12 && x <= width - 12 && y >= 12 && y <= height - 12 ? { x, y } : null
    return { axis, point }
  })
}
