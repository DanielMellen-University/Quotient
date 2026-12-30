import { cameraMatrix, cameraPreset, createCamera, keyboardCamera, orbit, pan, wheelScale, zoom } from './graph3d-camera.js'
import { createRenderer, sizeCanvas } from './graph3d-render.js'

export function mountViewport(dialog) {
  const canvas = dialog.querySelector('#graph3d-canvas')
  const controls = dialog.querySelector('[data-graph3d-controls]')
  const status = dialog.querySelector('[data-graph3d-status]')
  const instructions = dialog.querySelector('#graph3d-instructions')
  const abort = new AbortController()
  const listen = { signal: abort.signal }
  let camera = createCamera()
  let renderer, frame = 0, gesture = null
  const panTool = controls.querySelector('[data-graph3d-pan]')
  let panMode = false

  status.hidden = true
  try { renderer = createRenderer(canvas) } catch { renderer = null }
  if (!renderer) {
    dialog.dataset.state = 'unavailable'
    status.textContent = '3D needs WebGL. The 2D graph is still available.'
    status.hidden = false
    return () => { delete dialog.dataset.state; status.hidden = true }
  }

  controls.hidden = false
  instructions.hidden = false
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
  for (const button of controls.querySelectorAll('[data-graph3d-zoom]')) {
    button.addEventListener('click', () => {
      camera = zoom(camera, button.dataset.graph3dZoom === 'in' ? 0.8 : 1.25, 0, 0, canvas.getBoundingClientRect().height)
      schedule()
    }, listen)
  }
  canvas.addEventListener('wheel', event => {
    if (event.ctrlKey || event.metaKey) return
    const rect = canvas.getBoundingClientRect()
    const scale = wheelScale(event.deltaY, event.deltaMode, rect.height)
    if (scale === 1) return
    event.preventDefault()
    camera = zoom(camera, scale, event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2, rect.height)
    schedule()
  }, { ...listen, passive: false })

  canvas.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const next = keyboardCamera(camera, event.key, event.shiftKey, canvas.getBoundingClientRect().height)
    if (!next) return
    event.preventDefault()
    camera = next
    schedule()
  }, listen)

  panTool.addEventListener('click', () => {
    panMode = !panMode
    panTool.setAttribute('aria-pressed', String(panMode))
    canvas.dataset.tool = panMode ? 'pan' : 'orbit'
    canvas.focus({ preventScroll: true })
  }, listen)

  // Capture this pointer so a drag can finish outside the canvas.
  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || gesture) return
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, pan: panMode || event.shiftKey }
    canvas.setPointerCapture(event.pointerId)
    canvas.dataset.dragging = 'true'
    if (gesture.pan) canvas.dataset.tool = 'pan'
    canvas.focus({ preventScroll: true })
    event.preventDefault()
  }, listen)
  canvas.addEventListener('pointermove', event => {
    if (gesture?.id !== event.pointerId) return
    const dx = event.clientX - gesture.x
    const dy = event.clientY - gesture.y
    gesture.x = event.clientX
    gesture.y = event.clientY
    camera = gesture.pan ? pan(camera, dx, dy, canvas.getBoundingClientRect().height) : orbit(camera, -dx * 0.009, dy * 0.009)
    schedule()
  }, listen)
  function endGesture(event) {
    if (gesture?.id !== event.pointerId) return
    gesture = null
    canvas.dataset.tool = panMode ? 'pan' : 'orbit'
    delete canvas.dataset.dragging
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(name, endGesture, listen)
  }
  const resize = new ResizeObserver(schedule)
  resize.observe(canvas)
  schedule()
  return () => {
    abort.abort()
    if (gesture && canvas.hasPointerCapture(gesture.id)) canvas.releasePointerCapture(gesture.id)
    delete canvas.dataset.dragging
    resize.disconnect()
    cancelAnimationFrame(frame)
    renderer.dispose()
    panTool.setAttribute('aria-pressed', 'false')
    delete canvas.dataset.tool
    controls.hidden = true
    instructions.hidden = true
    status.hidden = true
    delete dialog.dataset.state
  }
}
