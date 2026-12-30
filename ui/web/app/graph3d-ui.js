import { cameraMatrix, cameraPreset, createCamera } from './graph3d-camera.js'
import { createRenderer, sizeCanvas } from './graph3d-render.js'

export function mountViewport(dialog) {
  const canvas = dialog.querySelector('#graph3d-canvas')
  const controls = dialog.querySelector('[data-graph3d-controls]')
  const status = dialog.querySelector('[data-graph3d-status]')
  const abort = new AbortController()
  const listen = { signal: abort.signal }
  let camera = createCamera()
  let renderer, frame = 0

  status.hidden = true
  try { renderer = createRenderer(canvas) } catch { renderer = null }
  if (!renderer) {
    dialog.dataset.state = 'unavailable'
    status.textContent = '3D needs WebGL. The 2D graph is still available.'
    status.hidden = false
    return () => { delete dialog.dataset.state; status.hidden = true }
  }

  controls.hidden = false
  dialog.dataset.state = 'ready'
  function render() {
    frame = 0
    const { width, height } = canvas.getBoundingClientRect()
    if (!sizeCanvas(canvas, width, height, devicePixelRatio)) return
    const clip = cameraMatrix(camera, width / height)
    renderer.draw(clip, document.documentElement.dataset.theme)
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(render)
  }
  for (const button of controls.querySelectorAll('[data-graph3d-view]')) {
    button.addEventListener('click', () => {
      camera = cameraPreset(camera, button.dataset.graph3dView)
      schedule()
    }, listen)
  }
  const resize = new ResizeObserver(schedule)
  resize.observe(canvas)
  schedule()
  return () => {
    abort.abort()
    resize.disconnect()
    cancelAnimationFrame(frame)
    renderer.dispose()
    controls.hidden = true
    status.hidden = true
    delete dialog.dataset.state
  }
}
