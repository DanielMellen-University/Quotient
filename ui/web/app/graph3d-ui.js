import { advanceOrbit, cameraMatrix, cameraPreset, createCamera, keyboardCamera, orbit, pan, wheelScale, zoom } from './graph3d-camera.js'
import { createRenderer, sizeCanvas } from './graph3d-render.js'
import { axisMarkers } from './graph3d-labels.js'

export function mountViewport(dialog) {
  const canvas = dialog.querySelector('#graph3d-canvas')
  const controls = dialog.querySelector('[data-graph3d-controls]')
  const status = dialog.querySelector('[data-graph3d-status]')
  const instructions = dialog.querySelector('#graph3d-instructions')
  const labels = [...dialog.querySelectorAll('[data-graph3d-labels] span')]
  const abort = new AbortController()
  const listen = { signal: abort.signal }
  let camera = createCamera()
  let renderer, frame = 0, gesture = null, inertia = null
  const panTool = controls.querySelector('[data-graph3d-pan]')
  let panMode = false
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

  function showState(state, text = '') {
    const ready = state === 'ready'
    dialog.dataset.state = state
    controls.hidden = !ready
    instructions.hidden = !ready
    canvas.tabIndex = ready ? 0 : -1
    status.hidden = ready
    status.textContent = text
    if (!ready) for (const label of labels) label.hidden = true
  }
  function beginRenderer() {
    try { renderer = createRenderer(canvas) } catch { renderer = null }
    if (renderer) {
      showState('ready')
      schedule()
    } else {
      showState('unavailable', '3D needs WebGL. The 2D graph is still available.')
    }
  }
  function render(now) {
    frame = 0
    if (!renderer) return
    if (inertia && reducedMotion.matches) inertia = null
    if (inertia) {
      const step = advanceOrbit(camera, inertia, now - inertia.at)
      camera = step.camera
      inertia = step.velocity ? { ...step.velocity, at: now } : null
    }
    const { width, height } = canvas.getBoundingClientRect()
    if (!sizeCanvas(canvas, width, height, devicePixelRatio)) return
    const clip = cameraMatrix(camera, width / height)
    if (renderer.draw(clip, document.documentElement.dataset.theme)) {
      for (const [i, { point }] of axisMarkers(clip, width, height).entries()) {
        labels[i].hidden = !point
        if (point) labels[i].style.transform = `translate(${point.x}px, ${point.y}px) translate(-50%, -50%)`
      }
    }
    if (inertia) schedule()
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(render)
  }
  for (const button of controls.querySelectorAll('[data-graph3d-view]')) {
    button.addEventListener('click', () => {
      inertia = null
      camera = cameraPreset(camera, button.dataset.graph3dView)
      schedule()
    }, listen)
  }
  for (const button of controls.querySelectorAll('[data-graph3d-zoom]')) {
    button.addEventListener('click', () => {
      inertia = null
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
    inertia = null
    camera = zoom(camera, scale, event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2, rect.height)
    schedule()
  }, { ...listen, passive: false })

  canvas.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const next = keyboardCamera(camera, event.key, event.shiftKey, canvas.getBoundingClientRect().height)
    if (!next) return
    event.preventDefault()
    inertia = null
    camera = next
    schedule()
  }, listen)

  panTool.addEventListener('click', () => {
    cancelGesture()
    panMode = !panMode
    panTool.setAttribute('aria-pressed', String(panMode))
    canvas.dataset.tool = panMode ? 'pan' : 'orbit'
    canvas.focus({ preventScroll: true })
  }, listen)

  // Capture this pointer so a drag can finish outside the canvas.
  canvas.addEventListener('pointerdown', event => {
    if (!renderer || !event.isPrimary || event.button !== 0 || gesture) return
    inertia = null
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, pan: panMode || event.shiftKey, at: event.timeStamp, motion: null }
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
    if (gesture.pan) {
      camera = pan(camera, dx, dy, canvas.getBoundingClientRect().height)
    } else {
      const yaw = -dx * 0.009, pitch = dy * 0.009
      const elapsed = Math.max(10, event.timeStamp - gesture.at)
      const limit = speed => Math.max(-0.004, Math.min(0.004, speed))
      gesture.motion = { yaw: limit(yaw / elapsed), pitch: limit(pitch / elapsed) }
      camera = orbit(camera, yaw, pitch)
    }
    gesture.at = event.timeStamp
    schedule()
  }, listen)
  function endGesture(event) {
    if (gesture?.id !== event.pointerId) return
    if (event.type === 'pointerup' && !reducedMotion.matches && gesture.motion && event.timeStamp - gesture.at < 90) {
      inertia = { ...gesture.motion, at: event.timeStamp }
      schedule()
    }
    gesture = null
    canvas.dataset.tool = panMode ? 'pan' : 'orbit'
    delete canvas.dataset.dragging
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(name, endGesture, listen)
  }
  function cancelGesture() {
    const id = gesture?.id
    gesture = null
    inertia = null
    if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    delete canvas.dataset.dragging
    canvas.dataset.tool = panMode ? 'pan' : 'orbit'
  }
  window.addEventListener('blur', cancelGesture, listen)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelGesture()
  }, listen)
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    cancelGesture()
    renderer?.dispose()
    renderer = null
    showState('lost', 'The 3D graphics context was lost. Waiting for it to recover.')
  }, listen)
  canvas.addEventListener('webglcontextrestored', () => {
    renderer?.dispose()
    beginRenderer()
  }, listen)
  const resize = new ResizeObserver(schedule)
  resize.observe(canvas)
  window.addEventListener('resize', schedule, listen)
  const theme = new MutationObserver(schedule)
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  beginRenderer()
  return () => {
    abort.abort()
    cancelGesture()
    resize.disconnect()
    theme.disconnect()
    cancelAnimationFrame(frame)
    renderer?.dispose()
    panTool.setAttribute('aria-pressed', 'false')
    delete canvas.dataset.tool
    controls.hidden = true
    instructions.hidden = true
    for (const label of labels) label.hidden = true
    status.hidden = true
    delete dialog.dataset.state
  }
}
