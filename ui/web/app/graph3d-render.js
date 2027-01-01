import { makeScene, sceneColors } from './graph3d-scene.js'

const VERTEX = `
attribute vec3 a_position;
attribute vec3 a_color;
uniform mat4 u_clip;
varying mediump vec3 v_color;
void main() {
  v_color = a_color;
  gl_Position = u_clip * vec4(a_position, 1.0);
}`
const FRAGMENT = `
precision mediump float;
varying mediump vec3 v_color;
void main() {
  gl_FragColor = vec4(v_color, 1.0);
}`

function shader(gl, kind, source) {
  const handle = gl.createShader(kind)
  if (!handle) throw new Error('3D shader allocation failed')
  gl.shaderSource(handle, source)
  gl.compileShader(handle)
  if (gl.getShaderParameter(handle, gl.COMPILE_STATUS)) return handle
  gl.deleteShader(handle)
  throw new Error('3D shader could not compile')
}

function program(gl) {
  const handle = gl.createProgram()
  if (!handle) throw new Error('3D program allocation failed')
  const shaders = []
  try {
    shaders.push(shader(gl, gl.VERTEX_SHADER, VERTEX))
    shaders.push(shader(gl, gl.FRAGMENT_SHADER, FRAGMENT))
    for (const s of shaders) gl.attachShader(handle, s)
    gl.linkProgram(handle)
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new Error('3D program could not link')
    return handle
  } catch (error) {
    gl.deleteProgram(handle)
    throw error
  } finally {
    for (const s of shaders) gl.deleteShader(s)
  }
}

// Owns only this canvas's buffer and program. Never touch the 2D graph canvas.
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true, depth: true })
  if (!gl || gl.isContextLost()) return null
  const handle = program(gl)
  const geometry = gl.createBuffer()
  if (!geometry) {
    gl.deleteProgram(handle)
    throw new Error('3D buffer allocation failed')
  }
  const position = gl.getAttribLocation(handle, 'a_position')
  const color = gl.getAttribLocation(handle, 'a_color')
  const clip = gl.getUniformLocation(handle, 'u_clip')
  let vertexCount = 0, theme, disposed = false

  function draw(matrix, nextTheme = 'dark') {
    if (disposed || gl.isContextLost()) return false
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(...sceneColors(nextTheme).background, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    gl.useProgram(handle)
    gl.bindBuffer(gl.ARRAY_BUFFER, geometry)
    if (theme !== nextTheme) {
      theme = nextTheme
      const data = makeScene(theme)
      vertexCount = data.length / 6
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    }
    gl.enableVertexAttribArray(position)
    gl.enableVertexAttribArray(color)
    gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 24, 0)
    gl.vertexAttribPointer(color, 3, gl.FLOAT, false, 24, 12)
    gl.uniformMatrix4fv(clip, false, matrix)
    gl.drawArrays(gl.LINES, 0, vertexCount)
    return true
  }

  function dispose() {
    if (disposed) return
    disposed = true
    if (!gl.isContextLost()) {
      gl.useProgram(null)
      gl.bindBuffer(gl.ARRAY_BUFFER, null)
    }
    gl.deleteBuffer(geometry)
    gl.deleteProgram(handle)
  }

  return { draw, dispose }
}

// Keep the first viewport bounded on high-DPI phones and large windows.
// CSS coordinates (pointer, overlay) stay independent of backing pixels.
export function backingSize(width, height, pixelRatio) {
  if (![width, height].every(n => Number.isFinite(n) && n > 0)) return null
  const requested = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1
  const scale = Math.min(requested, 2, 2560 / Math.max(width, height), Math.sqrt(3_200_000 / (width * height)))
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) }
}

export function sizeCanvas(canvas, width, height, pixelRatio) {
  const size = backingSize(width, height, pixelRatio)
  if (!size) return false
  if (canvas.width !== size.width) canvas.width = size.width
  if (canvas.height !== size.height) canvas.height = size.height
  return true
}
