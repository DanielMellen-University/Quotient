// A small, static reference scene. World units and label locations are
// shared with the viewport, but geometry is independent of the renderer.
const SIDE = 2.4
const TIP = 3.2
const ARROW = 0.19
export const AXES = ['x', 'y', 'z']
const points = AXES.map((_, axis) => AXES.map((_, i) => i === axis ? TIP : 0))

const DARK = {
  background: [0.055, 0.074, 0.108],
  grid: [0.235, 0.288, 0.367],
  cube: [0.493, 0.596, 0.741],
  x: [1, 0.46, 0.48],
  y: [0.36, 0.84, 0.64],
  z: [0.40, 0.69, 1],
}
const LIGHT = {
  background: [0.962, 0.973, 0.988],
  grid: [0.752, 0.794, 0.854],
  cube: [0.363, 0.449, 0.580],
  x: [0.66, 0.13, 0.24],
  y: [0.08, 0.41, 0.29],
  z: [0.12, 0.34, 0.72],
}

export function axisTip(axis) {
  return [...points[axis]]
}

export function sceneColors(theme) {
  return theme === 'light' ? LIGHT : DARK
}

export function makeScene(theme) {
  const colors = sceneColors(theme)
  const vertices = []
  const line = (a, b, name) => vertices.push(...a, ...colors[name], ...b, ...colors[name])

  for (let tick = -4; tick <= 4; tick++) {
    // The X/Y axes supply the two central grid lines, in their own colors.
    if (tick === 0) continue
    const d = tick * SIDE / 4
    line([-SIDE, d, 0], [SIDE, d, 0], 'grid')
    line([d, -SIDE, 0], [d, SIDE, 0], 'grid')
  }
  for (let axis = 0; axis < 3; axis++) {
    for (const a of [-SIDE, SIDE]) {
      for (const b of [-SIDE, SIDE]) {
        const start = [a, b]
        start.splice(axis, 0, -SIDE)
        const end = [...start]
        end[axis] = SIDE
        line(start, end, 'cube')
      }
    }
  }
  for (const [axis, name] of AXES.entries()) {
    const tip = axisTip(axis)
    line(tip.map(x => -x), tip, name)
    for (const j of [1, 2]) {
      for (const sign of [-1, 1]) {
        const base = [...tip]
        base[axis] -= ARROW * 1.5
        base[(axis + j) % 3] += sign * ARROW * 0.55
        line(base, tip, name)
      }
    }
  }
  return new Float32Array(vertices)
}
